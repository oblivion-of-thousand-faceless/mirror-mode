import SwiftUI

struct CoachView: View {
    @Environment(\.theme) private var theme
    @Environment(AppModel.self) private var app
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let chat: ChatStore

    @State private var nearBottom = true
    @State private var photo: PhotoRef?

    private let bottom = "bottom"

    var body: some View {
        let items = chat.items
        // Until the first own message the conversation looks like a welcome, with the server's greeting in it.
        let fresh = !items.contains { $0.message.role == .user } && !chat.hasOlder && (chat.loaded || !chat.online)
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 0) {
                    if chat.hasOlder { olderButton(proxy) }
                    if fresh { Greeting(name: app.me?.name, text: items.first?.message.text) }
                    ForEach(Array((fresh ? [] : items).enumerated()), id: \.element.id) { i, item in
                        let previous = i > 0 ? items[i - 1].message : nil
                        if Self.startsDay(item.message, after: previous) { DaySeparator(date: item.message.createdAt) }
                        MessageRow(item: item, chat: chat) { photo = $0 }
                            .padding(.top, Self.gap(item.message, after: previous))
                            .id(item.id)
                    }
                    Color.clear.frame(height: 18).id(bottom).onScrollVisibilityChange(threshold: 0.1) { nearBottom = $0 }
                }
                .padding(.horizontal, 20)
                .padding(.top, 8)
            }
            .defaultScrollAnchor(.bottom, for: .initialOffset)
            .defaultScrollAnchor(nearBottom ? .bottom : nil, for: .sizeChanges)
            .defaultScrollAnchor(.top, for: .alignment)
            .scrollDismissesKeyboard(.interactively)
            .scrollEdgeEffectHidden(true)
            .fadingEdges()
            .onChange(of: chat.pending.count) { old, new in
                if new > old { withAnimation(reduceMotion ? nil : .spring(duration: 0.35)) { proxy.scrollTo(bottom, anchor: .bottom) } }
            }
            .overlay(alignment: .bottom) { // centred, clear of the Undo buttons
                if !nearBottom, !fresh {
                    Button { withAnimation(reduceMotion ? nil : .spring(duration: 0.35)) { proxy.scrollTo(bottom, anchor: .bottom) } } label: {
                        Image(systemName: "arrow.down").font(.body.weight(.semibold)).foregroundStyle(theme.ink).frame(width: 44, height: 44)
                            .background(theme.surfaceRaised, in: Circle()).overlay { Circle().strokeBorder(theme.stroke) }
                    }
                    .padding(.bottom, 10)
                    .accessibilityLabel("Latest messages")
                    .transition(.opacity)
                }
            }
            .animation(.easeOut(duration: 0.2), value: nearBottom)
        }
        .safeAreaInset(edge: .top, spacing: 0) { header }
        .fullScreenCover(item: $photo) { PhotoViewer(ref: $0, media: chat.media) }
        .onAppear { if app.options.screen == "photo" { photo = PhotoRef(key: "demo/bowl.jpg") } }
        .accessibilityIdentifier("coach.scroll")
    }

    private var header: some View {
        HStack(spacing: 11) {
            if chat.items.contains(where: { $0.message.role == .user }) || chat.hasOlder {
                MirrorMark(active: chat.working != nil).frame(width: 30)
                Text("Mirror").font(.title3.bold()).foregroundStyle(theme.ink).accessibilityAddTraits(.isHeader)
            }
            Spacer()
            if !chat.online {
                Label("Offline", systemImage: "wifi.slash").font(.footnote.weight(.semibold)).foregroundStyle(theme.caution)
                    .accessibilityHint("Messages will be sent when you are back online")
            } else if let me = app.me, me.limits.messagesLeft <= 5 {
                Text("\(me.limits.messagesLeft) messages left today").font(.footnote.weight(.semibold)).foregroundStyle(theme.inkSoft)
            }
        }
        .padding(.horizontal, 20).padding(.vertical, 10)
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
    }

    private func olderButton(_ proxy: ScrollViewProxy) -> some View {
        Button {
            let anchor = chat.items.first?.id
            Task {
                await chat.loadOlder()
                if let anchor { proxy.scrollTo(anchor, anchor: .top) }
            }
        } label: {
            Group { if chat.loadingOlder { ProgressView() } else { Text("Earlier messages") } }
                .font(.subheadline.weight(.semibold)).foregroundStyle(theme.inkSoft).frame(maxWidth: .infinity, minHeight: 44)
        }
        .accessibilityIdentifier("coach.older")
    }

    static func startsDay(_ m: Message, after p: Message?) -> Bool {
        guard let p else { return true }
        return !Day.local.isDate(m.createdAt, inSameDayAs: p.createdAt)
    }

    static func gap(_ m: Message, after p: Message?) -> CGFloat {
        guard let p else { return 10 }
        return p.role == m.role ? 6 : 22
    }
}

private struct DaySeparator: View {
    @Environment(\.theme) private var theme
    let date: Date
    var body: some View {
        Text(title).font(.footnote.weight(.semibold)).foregroundStyle(theme.inkSoft)
            .frame(maxWidth: .infinity).padding(.top, 26).padding(.bottom, 4)
            .accessibilityAddTraits(.isHeader)
    }
    private var title: String {
        if Day.local.isDateInToday(date) { return String(localized: "Today") }
        if Day.local.isDateInYesterday(date) { return String(localized: "Yesterday") }
        return date.formatted(.dateTime.weekday(.wide).day().month(.wide))
    }
}

/// The first conversation. Mirror speaks first, the examples show how little is needed.
private struct Greeting: View {
    @Environment(\.theme) private var theme
    let name: String?
    let text: String?
    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            MirrorMark(active: true).frame(width: 84).padding(.bottom, 8)
            if let text, !text.isEmpty {
                Text(MessageRow.rich(text)).font(.title2.weight(.semibold)).foregroundStyle(theme.ink).lineSpacing(3)
            } else {
                Text(name.map { "Hi \($0), I'm Mirror." } ?? "Hi, I'm Mirror.").font(.largeTitle.bold()).tracking(-0.7).foregroundStyle(theme.ink)
                Text("You talk, I keep track. Food, training, sleep, work. No forms, ever.").font(.title3).foregroundStyle(theme.inkSoft).lineSpacing(2)
                Text("So, what would you like to change first?").font(.title3.weight(.semibold)).foregroundStyle(theme.ink).padding(.top, 4)
            }
            VStack(spacing: 10) {
                SayThis(sentence: String(localized: "I want to look fit by summer and still enjoy food"))
                SayThis(sentence: String(localized: "I'm tired by 3 pm and get nothing done after"))
                SayThis(sentence: String(localized: "I want to train, but gyms bore me"))
            }
            .padding(.top, 6)
        }
        .padding(.top, 36)
    }
}
