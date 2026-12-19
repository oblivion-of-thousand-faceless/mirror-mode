import SwiftUI

/// The slow light behind everything. Glows at the top, settles into the page colour below.
struct Backdrop: View {
    @Environment(\.theme) private var theme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var lowPower = ProcessInfo.processInfo.isLowPowerModeEnabled
    /// 0 is calm, 1 is the welcome screen.
    var strength = 0.55

    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 15, paused: reduceMotion || lowPower)) { context in
            let t = reduceMotion || lowPower ? 0 : context.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 3600)
            mesh(Float(t))
        }
        .overlay { Grain().opacity(theme.isDark ? 0.05 : 0.035).blendMode(theme.isDark ? .screen : .multiply) }
        .background(theme.base)
        .ignoresSafeArea()
        .accessibilityHidden(true)
        .onReceive(NotificationCenter.default.publisher(for: .NSProcessInfoPowerStateDidChange).receive(on: RunLoop.main)) { _ in
            lowPower = ProcessInfo.processInfo.isLowPowerModeEnabled
        }
    }

    private func mesh(_ t: Float) -> some View {
        let a = sin(t * 0.21) * 0.10, b = cos(t * 0.17) * 0.08, c = sin(t * 0.13 + 1) * 0.06
        let s = Float(strength)
        return MeshGradient(
            width: 3, height: 4,
            points: [
                [0, 0], [0.5 + a, 0], [1, 0],
                [0, 0.12 + 0.16 * s + c], [0.56 + b, 0.10 + 0.20 * s + c], [1, 0.20 + 0.22 * s + a],
                [0, 0.30 + 0.34 * s], [0.46 + a, 0.34 + 0.36 * s + b], [1, 0.42 + 0.36 * s],
                [0, 1], [0.5, 1], [1, 1],
            ],
            colors: [
                theme.glowB, theme.glowA, theme.glowA,
                theme.glowC, theme.glowB, theme.glowB,
                theme.base, theme.glowC, theme.glowC,
                theme.base, theme.base, theme.base,
            ],
            smoothsColors: true
        )
    }
}

/// Fine noise. Keeps large dark gradients from showing bands.
private struct Grain: View {
    private static let tile: Image = {
        let n = 128
        var seed: UInt64 = 0x9E37_79B9_7F4A_7C15
        var bytes = [UInt8](repeating: 0, count: n * n)
        for i in bytes.indices {
            seed ^= seed << 13; seed ^= seed >> 7; seed ^= seed << 17
            bytes[i] = UInt8(truncatingIfNeeded: seed >> 24)
        }
        guard let provider = CGDataProvider(data: Data(bytes) as CFData),
              let cg = CGImage(width: n, height: n, bitsPerComponent: 8, bitsPerPixel: 8, bytesPerRow: n, space: CGColorSpaceCreateDeviceGray(),
                               bitmapInfo: CGBitmapInfo(rawValue: 0), provider: provider, decode: nil, shouldInterpolate: false, intent: .defaultIntent)
        else { return Image(systemName: "circle") }
        return Image(decorative: cg, scale: 3)
    }()
    var body: some View { Self.tile.resizable(resizingMode: .tile) }
}
