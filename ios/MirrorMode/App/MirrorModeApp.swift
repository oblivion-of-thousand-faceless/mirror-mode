import SwiftUI

@main
struct MirrorModeApp: App {
    @State private var store = ChatStore()
    @State private var recorder = VoiceRecorder()
    @State private var player = VoicePlayer()
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(store)
                .environment(recorder)
                .environment(player)
                .onAppear { store.start() }
                .onChange(of: phase) { _, p in if p == .active { store.restart() } }
        }
    }
}
