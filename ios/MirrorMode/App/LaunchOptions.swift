import Foundation

/// Launch arguments: `-demo`, `-theme <id>`, `-screen <id>`, and in Debug `-dev-name <name>`, `-dev-signin`, `-reset`.
struct LaunchOptions: Sendable {
    var demo = false
    var theme: ThemeID?
    var screen: String?
    var devName = "alex"
    var devSignIn = false
    var reset = false

    static let current = LaunchOptions(ProcessInfo.processInfo.arguments)

    init(_ args: [String]) {
        func value(_ flag: String) -> String? {
            guard let i = args.firstIndex(of: flag), i + 1 < args.count else { return nil }
            return args[i + 1]
        }
        demo = args.contains("-demo")
        theme = value("-theme").flatMap(ThemeID.init)
        screen = value("-screen")
        #if DEBUG
        devName = value("-dev-name") ?? devName
        devSignIn = args.contains("-dev-signin")
        reset = args.contains("-reset")
        #endif
    }
}
