import SwiftUI
import UIKit

@main
struct MirrorModeApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(delegate.model)
                .onChange(of: scenePhase) { _, phase in
                    if phase == .active { delegate.model.becameActive() }
                    if phase == .background { delegate.model.wentToBackground() }
                }
        }
    }
}

final class AppDelegate: NSObject, UIApplicationDelegate {
    let model = AppModel()

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        model.observeHealth() // has to be registered on every launch, also in the background
        return true
    }
}
