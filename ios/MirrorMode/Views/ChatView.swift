import SwiftUI

struct ChatView: View {
    @Environment(ChatStore.self) private var store
    @State private var text = ""
    @State private var attachments: [LocalAttachment] = []
    @State private var showSettings = false

    var body: some View {
        VStack(spacing: 0) {
            header
            ScrollView {
                LazyVStack(spacing: 10) {
                    if store.messages.isEmpty && store.loaded {
                        EmptyChat().padding(.top, 120)
                    }
                    ForEach(store.messages) { m in
                        MessageRow(message: m)
                            .id(m.id)
                            .transition(.asymmetric(insertion: .offset(y: 8).combined(with: .opacity), removal: .opacity))
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
            }
            .defaultScrollAnchor(.bottom)
            .scrollDismissesKeyboard(.interactively)

            Composer(text: $text, attachments: $attachments, coaches: store.coaches) {
                store.send(text: text, attachments: attachments)
                text = ""
                attachments = []
            }
            .padding(.horizontal, 12)
            .padding(.top, 6)
            .padding(.bottom, 8)
        }
        .background(Theme.bg)
        .sheet(isPresented: $showSettings) { SettingsSheet().presentationDetents([.medium]) }
    }

    private var header: some View {
        HStack(alignment: .center) {
            Button { showSettings = true } label: {
                Text("mirror_mode")
                    .font(Theme.wordmark(22))
                    .foregroundStyle(Theme.ink)
            }
            .buttonStyle(.plain)
            Spacer()
            HStack(spacing: 6) {
                Circle()
                    .fill(store.link == .online ? Theme.deficit : store.link == .connecting ? Theme.load : Theme.surplus)
                    .frame(width: 7, height: 7)
                MonoLabel(text: store.link == .online ? "connected" : store.link == .connecting ? "connecting" : "offline")
            }
        }
        .padding(.horizontal, 16)
        .padding(.top, 6)
        .padding(.bottom, 10)
        .overlay(alignment: .bottom) { Rectangle().fill(Theme.line).frame(height: 0.5) }
    }
}

struct EmptyChat: View {
    var body: some View {
        VStack(spacing: 10) {
            MonoLabel(text: "dump your day", color: Theme.load)
            Text("Talk, type, or send photos of meals and the scale.\nThe coaches do the rest.")
                .font(Theme.secondary)
                .foregroundStyle(Theme.muted)
                .multilineTextAlignment(.center)
        }
    }
}

struct SettingsSheet: View {
    @Environment(ChatStore.self) private var store
    @State private var url = ""
    @State private var token = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Communicator").font(Theme.wordmark(24)).foregroundStyle(Theme.ink)
            VStack(alignment: .leading, spacing: 6) {
                MonoLabel(text: "laptop address")
                TextField("http://100.x.x.x:8787", text: $url)
                    .textInputAutocapitalization(.never).autocorrectionDisabled()
                    .keyboardType(.URL)
                    .padding(12).background(Theme.surface, in: RoundedRectangle(cornerRadius: 12))
            }
            VStack(alignment: .leading, spacing: 6) {
                MonoLabel(text: "token (~/MirrorMode/config.json)")
                SecureField("token", text: $token)
                    .padding(12).background(Theme.surface, in: RoundedRectangle(cornerRadius: 12))
            }
            HStack {
                MonoLabel(text: store.link == .online ? "connected" : (store.lastError ?? "not connected"), color: store.link == .online ? Theme.deficit : Theme.surplus)
                    .lineLimit(2)
                Spacer()
                Button("Save") {
                    store.serverURL = url.trimmingCharacters(in: .whitespaces)
                    store.token = token.trimmingCharacters(in: .whitespaces)
                }
                .buttonStyle(.borderedProminent)
                .tint(Theme.load)
                .foregroundStyle(Theme.bg)
            }
            Spacer()
        }
        .padding(20)
        .background(Theme.bg)
        .onAppear { url = store.serverURL; token = store.token }
    }
}
