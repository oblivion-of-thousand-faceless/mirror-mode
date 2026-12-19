import SwiftUI

struct CoachView: View {
    @Environment(\.theme) private var theme
    @Environment(AppModel.self) private var app
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let chat: ChatStore

    @State private var place = EndHold.Place(distance: 0, visible: 0, content: 0)
    @State private var hold = EndHold()
    @State private var restoring: Task<Void, Never>?
    @State private var arriving: Task<Void, Never>?
    @State private var turnNote = TurnBox.Note()
    @State private var ownHeight: CGFloat = 0
    @State private var photo: PhotoRef?

    private let end = "end"

    private var nearBottom: Bool { place.distance < 24 }
    private var turnMin: CGFloat { TurnLayout.minHeight(visible: place.visible, own: ownHeight) }

    var body: some View {
        let items = chat.items
        // Until the first own message the conversation looks like a welcome, with the server's greeting in it.
        let fresh = !items.contains { $0.message.role == .user } && !chat.hasOlder && (chat.loaded || !chat.online)
        let turn = chat.turn.flatMap { id in items.firstIndex { $0.id == id } }
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    LazyVStack(alignment: .leading, spacing: 0) {
                        if chat.hasOlder { olderButton(proxy) }
                        if fresh { Greeting(name: app.me?.name, text: items.first?.message.text) }
                        rows(fresh ? [] : items, 0..<(fresh ? 0 : turn ?? items.count))
                    }
                    if let turn {
                        TurnBox(minHeight: turnMin, note: turnNote) {
                            VStack(alignment: .leading, spacing: 0) { rows(items, turn..<items.count) }.padding(.bottom, 18)
                        }
                    } else {
                        Color.clear.frame(height: 18)
                    }
                    // Outside the lazy list, so it can be reached from anywhere in the history.
                    Color.clear.frame(height: 0).id(end)
                }
                .padding(.horizontal, 20)
                .padding(.top, 8)
            }
            // No anchor for `.initialOffset`: SwiftUI holds on to it until the person scrolls, and would follow a growing answer.
            .defaultScrollAnchor(turn == nil && hold.held ? .bottom : nil, for: .sizeChanges)
            .defaultScrollAnchor(.top, for: .alignment)
            .scrollDismissesKeyboard(.interactively)
            .scrollEdgeEffectHidden(true)
            .fadingEdges()
            .onScrollGeometryChange(for: EndHold.Place.self) { g in
                // The container is measured without the insets of the header and the bottom bar.
                .init(distance: (g.contentSize.height - g.contentInsets.top - g.contentOffset.y - g.containerSize.height).rounded(),
                      visible: g.containerSize.height.rounded(), content: g.contentSize.height.rounded())
            } action: { old, new in
                place = new
                hold.moved(from: old, to: new, settling: restoring != nil)
                guard old.visible != new.visible || old.content != new.content else { return }
                restore(from: old, to: new, proxy)
            }
            .onScrollPhaseChange { _, phase in
                guard phase == .interacting else { return } // the finger wins
                restoring?.cancel()
                restoring = nil
                arriving?.cancel()
                hold.touched()
            }
            .onChange(of: chat.sentCount) {
                hold.sent()
                toEnd(proxy)
                arrive(proxy)
            }
            .overlay(alignment: .bottomTrailing) { // in the margin beside the text, so no word is covered
                if !nearBottom, !fresh {
                    Button { toEnd(proxy) } label: {
                        Image(systemName: "arrow.down").font(.system(size: 15, weight: .semibold)).foregroundStyle(theme.ink).frame(width: 36, height: 36)
                            .background(theme.surfaceRaised, in: Circle()).overlay { Circle().strokeBorder(theme.stroke) }
                            .frame(width: 44, height: 44).contentShape(Rectangle())
                    }
                    .padding(.trailing, 4).padding(.bottom, 6)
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

    private func rows(_ items: [ChatItem], _ range: Range<Int>) -> some View {
        ForEach(Array(zip(range, items[range])), id: \.1.id) { i, item in
            let previous = i > 0 ? items[i - 1].message : nil
            VStack(spacing: 0) {
                if Self.startsDay(item.message, after: previous) { DaySeparator(date: item.message.createdAt) }
                MessageRow(item: item, chat: chat) { photo = $0 }.padding(.top, Self.gap(item.message, after: previous))
            }
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { if item.id == chat.turn { ownHeight = $0 } }
            .id(item.id)
        }
    }

    /// Puts the end back after a change of sizes, if that is where the view belongs. A newer change replaces this one.
    private func restore(from old: EndHold.Place, to new: EndHold.Place, _ proxy: ScrollViewProxy) {
        restoring?.cancel()
        restoring = nil
        // Without an exchange the end of the conversation is simply kept, also while the screen opens.
        let fits = { chat.turn == nil || turnNote.fits }
        let fitted = fits()
        guard hold.restores(from: old, to: new, fits: fitted) else { return }
        restoring = Task {
            // While the list is still measuring its rows, calls can be lost: go on until the end is reached, two seconds at most.
            for _ in 0..<40 {
                if Task.isCancelled { return }
                guard hold.held, place.distance > 2, fits() == fitted else { break }
                withTransaction(\.disablesAnimations, true) { proxy.scrollTo(end, anchor: .bottom) }
                try? await Task.sleep(for: .milliseconds(50))
            }
            if !Task.isCancelled { restoring = nil }
        }
    }

    /// From far up in the history the animated way to a new message can be lost as well. Checked until the answer begins, not longer.
    private func arrive(_ proxy: ScrollViewProxy) {
        arriving?.cancel()
        arriving = Task {
            for _ in 0..<5 {
                try? await Task.sleep(for: .milliseconds(400)) // longer than the animation
                let newest = chat.items.last?.message
                guard !Task.isCancelled, place.distance > 2, newest?.role == .user || newest?.text.isEmpty == true else { return }
                proxy.scrollTo(end, anchor: .bottom)
            }
        }
    }

    private func toEnd(_ proxy: ScrollViewProxy) { withAnimation(reduceMotion ? nil : .spring(duration: 0.35)) { proxy.scrollTo(end, anchor: .bottom) } }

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
