import SwiftUI

/// Tokens from DESIGN.md. Dark only.
enum Theme {
    static let bg = Color(hex: 0x0C0F11)
    static let surface = Color(hex: 0x161B1E)
    static let surface2 = Color(hex: 0x1D2327)
    static let line = Color(hex: 0x262E33)
    static let ink = Color(hex: 0xEEF2F3)
    static let muted = Color(hex: 0x8B979D)
    static let userBubble = Color(hex: 0x22324F)
    static let load = Color(hex: 0xF2A93B)
    static let deficit = Color(hex: 0x3CC7B4)
    static let surplus = Color(hex: 0xEF7A5D)
    static let sleep = Color(hex: 0x8C93FF)
    static let mind = Color(hex: 0xC7A7FF)

    static func coachColor(_ token: String?) -> Color {
        switch token {
        case "load": load
        case "deficit": deficit
        case "surplus": surplus
        case "sleep": sleep
        case "mind": mind
        default: ink
        }
    }

    static func wordmark(_ size: CGFloat) -> Font { .custom("Righteous-Regular", size: size) }
    static let body = Font.system(size: 17)
    static let secondary = Font.system(size: 15)
    static let caption = Font.system(size: 13)
    static func label(_ size: CGFloat = 10.5) -> Font { .system(size: size, weight: .medium, design: .monospaced) }
}

extension Color {
    init(hex: UInt32, opacity: Double = 1) {
        self.init(
            .sRGB,
            red: Double((hex >> 16) & 0xFF) / 255,
            green: Double((hex >> 8) & 0xFF) / 255,
            blue: Double(hex & 0xFF) / 255,
            opacity: opacity
        )
    }
}

/// Uppercase mono label with tracking, e.g. "GYM COACH".
struct MonoLabel: View {
    let text: String
    var color: Color = Theme.muted
    var size: CGFloat = 10.5
    var body: some View {
        Text(text.uppercased())
            .font(Theme.label(size))
            .tracking(0.8)
            .foregroundStyle(color)
    }
}

/// "3 555" with a thin space, the same in every locale.
func grouped(_ n: Int, sign: Bool = false) -> String {
    let f = NumberFormatter()
    f.numberStyle = .decimal
    f.groupingSeparator = "\u{202F}"
    f.usesGroupingSeparator = true
    let body = f.string(from: NSNumber(value: abs(n))) ?? "\(abs(n))"
    if n < 0 { return "\u{2212}" + body }
    return (sign ? "+" : "") + body
}
