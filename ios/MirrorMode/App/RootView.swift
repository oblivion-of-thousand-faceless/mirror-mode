import SwiftUI

struct RootView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let theme = app.theme
        ZStack {
            Backdrop(strength: app.phase == .main ? 0.5 : 1)
            Group {
                switch app.phase {
                case .launching: MirrorMark(active: true).frame(width: 72).accessibilityLabel(Text("Opening"))
                case .unreachable: UnreachableView()
                case .welcome: WelcomeView()
                case .consent: ConsentView()
                case .main: if let person = app.person { MainView(person: person).id(ObjectIdentifier(person)) }
                }
            }
            .transition(.opacity)
        }
        .animation(reduceMotion ? nil : .easeInOut(duration: 0.35), value: app.phase)
        .environment(\.theme, theme)
        .tint(theme.accent)
        .preferredColorScheme(theme.isDark ? .dark : .light)
        .task { await app.launch() }
    }
}

struct UnreachableView: View {
    @Environment(\.theme) private var theme
    @Environment(AppModel.self) private var app
    @State private var busy = false
    var body: some View {
        VStack(spacing: 20) {
            MirrorMark().frame(width: 72)
            Text("Can't reach Mirror").font(.title2.bold()).foregroundStyle(theme.ink)
            Text("Check your connection. Nothing you said is lost.").foregroundStyle(theme.inkSoft).multilineTextAlignment(.center)
            PrimaryButton(title: "Try again", busy: busy) { Task { busy = true; await app.launch(); busy = false } }.frame(maxWidth: 240)
        }
        .padding(32)
    }
}

extension EnvironmentValues {
    /// Navigation stacks do not pass on the inset of the bottom bar, so scroll views inside them add it themselves.
    @Entry var barHeight: CGFloat = 0
}

/// Three places and one voice. Visited screens stay alive, so coming back never loses your place.
struct MainView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let person: Person
    @State private var visited: Set<AppModel.Tab> = []
    @State private var barHeight: CGFloat = 76

    var body: some View {
        @Bindable var chat = person.chat
        @Bindable var app = app
        ZStack {
            screen(.today) { TodayView(dashboard: person.dashboard) }
            screen(.coach) { CoachView(chat: person.chat) }
            screen(.you) { YouView(person: person) }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) { BottomBar(chat: person.chat).onGeometryChange(for: CGFloat.self) { $0.size.height } action: { barHeight = $0 } }
        .environment(\.barHeight, barHeight)
        .onAppear { visited.insert(app.tab) }
        .onChange(of: app.tab) { _, t in visited.insert(t) }
        .sheet(item: $app.openSession) { SessionView(item: $0).environment(\.theme, app.theme) }
        .sensoryFeedback(.selection, trigger: app.tab)
        .sensoryFeedback(.success, trigger: person.chat.savedCount)
        .alert("Can't undo this one", isPresented: $chat.undoConflict) {
            Button("OK", role: .cancel) {}
        } message: { Text("It was changed later. Tell Mirror what is wrong and it will be fixed.") }
        .alert("This could not be sent.", isPresented: $chat.retryProblem) { Button("OK", role: .cancel) {} } message: { Text("Check your connection and try again.") }
        .alert("Message not saved", isPresented: $chat.sendProblem) {
            Button("OK", role: .cancel) {}
        } message: { Text("Your phone may be out of storage.") }
    }

    @ViewBuilder
    private func screen(_ tab: AppModel.Tab, @ViewBuilder _ content: () -> some View) -> some View {
        let on = app.tab == tab
        if on || visited.contains(tab) {
            content()
                .opacity(on ? 1 : 0)
                .allowsHitTesting(on)
                .accessibilityHidden(!on)
                .animation(reduceMotion ? nil : .easeInOut(duration: 0.2), value: on)
        }
    }
}
