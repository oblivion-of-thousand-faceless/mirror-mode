import SwiftUI

struct RootView: View {
    enum Tab: Hashable { case me, chat }
    @State private var tab: Tab = .chat
    @State private var keyboardUp = false

    var body: some View {
        VStack(spacing: 0) {
            ZStack {
                MeView().opacity(tab == .me ? 1 : 0).allowsHitTesting(tab == .me)
                ChatView().opacity(tab == .chat ? 1 : 0).allowsHitTesting(tab == .chat)
            }
            if !keyboardUp { TabBar(tab: $tab) }
        }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in keyboardUp = true }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in keyboardUp = false }
        .background(Theme.bg.ignoresSafeArea())
        .preferredColorScheme(.dark)
    }
}

struct TabBar: View {
    @Binding var tab: RootView.Tab
    var body: some View {
        HStack {
            item(.me, "Me", "figure.stand")
            item(.chat, "Chat", "bubble.left.and.text.bubble.right")
        }
        .padding(.top, 8)
        .padding(.bottom, 2)
        .background(Color(hex: 0x0A0D0F).ignoresSafeArea(edges: .bottom))
        .overlay(alignment: .top) { Rectangle().fill(Theme.line).frame(height: 0.5) }
    }

    private func item(_ t: RootView.Tab, _ title: String, _ icon: String) -> some View {
        Button {
            withAnimation(.snappy(duration: 0.2)) { tab = t }
        } label: {
            VStack(spacing: 3) {
                Image(systemName: icon).font(.system(size: 19, weight: tab == t ? .semibold : .regular))
                Text(title).font(.system(size: 10.5, weight: .medium))
            }
            .foregroundStyle(tab == t ? Theme.ink : Theme.muted)
            .frame(maxWidth: .infinity)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .sensoryFeedback(.selection, trigger: tab)
    }
}

