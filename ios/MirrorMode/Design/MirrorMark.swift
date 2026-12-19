import SwiftUI

/// The sign of the app: a sun on the horizon and its reflection. The reflection moves with a voice.
struct MirrorMark: View {
    @Environment(\.theme) private var theme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var level: Double = 0
    var active = false
    var plain: Color?
    /// Follows a real voice: silence is still.
    var listening = false

    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 30, paused: !active || reduceMotion)) { context in
            let t = active && !reduceMotion ? context.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 1000) : 0
            Canvas { ctx, size in Self.draw(ctx, size, t: t, level: !active || reduceMotion ? 0 : listening ? level * 1.6 : max(level, 0.22), top: plain ?? theme.accentBright, bottom: plain ?? theme.accent) }
        }
        .aspectRatio(1, contentMode: .fit)
        .accessibilityHidden(true)
    }

    /// `rise` 0...1 lifts the sun over the horizon and lets its reflection spread.
    static func draw(_ ctx: GraphicsContext, _ size: CGSize, t: Double, level: Double, top: Color, bottom: Color, rise: Double = 1) {
        let r = min(size.width, size.height) * 0.46
        let c = CGPoint(x: size.width / 2, y: size.height / 2)
        let shading = GraphicsContext.Shading.linearGradient(Gradient(colors: [top, bottom]), startPoint: CGPoint(x: c.x, y: c.y - r), endPoint: CGPoint(x: c.x, y: c.y + r))
        var sun = Path()
        sun.addArc(center: c, radius: r, startAngle: .degrees(180), endAngle: .degrees(0), clockwise: false)
        sun.closeSubpath()
        // Louder is a little taller, like a breath.
        let lift = 1 + (rise == 1 ? level * 0.06 : 0)
        var sky = ctx
        sky.clip(to: Path(CGRect(x: 0, y: -r, width: size.width, height: c.y + r)))
        sky.translateBy(x: c.x, y: c.y + r * (1 - rise))
        sky.scaleBy(x: 1, y: lift)
        sky.translateBy(x: -c.x, y: -c.y)
        sky.fill(sun, with: shading)

        let bars = 4
        let pitch = r / Double(bars)
        for i in 0..<bars {
            let y = c.y + pitch * (Double(i) + 0.64)
            let height = pitch * (0.56 - 0.07 * Double(i))
            let dy = y - c.y
            let half = (r * r - dy * dy).squareRoot()
            let wave = sin(t * 3.1 + Double(i) * 1.7) * cos(t * 1.3 + Double(i))
            // Each line of light appears a moment after the one above it.
            let spread = min(1, max(0, (rise - 0.18 * Double(i)) / (1 - 0.18 * Double(bars))))
            let width = max(height, half * 2 * (1 + wave * level * 0.28) * spread)
            let shift = sin(t * 2.2 + Double(i) * 2.1) * level * r * 0.10
            var layer = ctx
            layer.opacity = (0.92 - 0.2 * Double(i)) * min(1, spread * 2)
            layer.fill(Path(roundedRect: CGRect(x: c.x - width / 2 + shift, y: y - height / 2, width: width, height: height), cornerRadius: height / 2), with: shading)
        }
    }
}

/// The first thing anyone sees: the sun comes up once and stays.
struct RisingMark: View {
    @Environment(\.theme) private var theme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var rise = 0.0
    var body: some View {
        Risen(rise: rise, top: theme.accentBright, bottom: theme.accent)
            .aspectRatio(1, contentMode: .fit)
            .background { Circle().fill(theme.accent.opacity((theme.isDark ? 0.35 : 0.16) * rise)).blur(radius: 70) }
            .onAppear { if reduceMotion { rise = 1 } else { withAnimation(.timingCurve(0.16, 0.84, 0.3, 1, duration: 2.2).delay(0.25)) { rise = 1 } } }
            .accessibilityHidden(true)
    }

    private struct Risen: View, Animatable {
        var rise: Double
        let top, bottom: Color
        nonisolated var animatableData: Double { get { rise } set { rise = newValue } }
        var body: some View { Canvas { ctx, size in MirrorMark.draw(ctx, size, t: 0, level: 0, top: top, bottom: bottom, rise: rise) } }
    }
}
