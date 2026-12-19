import SwiftUI

/// The sign of the app: a sun on the horizon and its reflection. The reflection moves with a voice.
struct MirrorMark: View {
    @Environment(\.theme) private var theme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var level: Double = 0
    var active = false
    var plain: Color?

    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 30, paused: !active || reduceMotion)) { context in
            let t = active && !reduceMotion ? context.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 1000) : 0
            Canvas { ctx, size in Self.draw(ctx, size, t: t, level: active ? max(level, 0.22) : 0, top: plain ?? theme.accentBright, bottom: plain ?? theme.accent) }
        }
        .aspectRatio(1, contentMode: .fit)
        .accessibilityHidden(true)
    }

    static func draw(_ ctx: GraphicsContext, _ size: CGSize, t: Double, level: Double, top: Color, bottom: Color) {
        let r = min(size.width, size.height) * 0.46
        let c = CGPoint(x: size.width / 2, y: size.height / 2)
        let shading = GraphicsContext.Shading.linearGradient(Gradient(colors: [top, bottom]), startPoint: CGPoint(x: c.x, y: c.y - r), endPoint: CGPoint(x: c.x, y: c.y + r))
        var sun = Path()
        sun.addArc(center: c, radius: r, startAngle: .degrees(180), endAngle: .degrees(0), clockwise: false)
        sun.closeSubpath()
        ctx.fill(sun, with: shading)

        let bars = 4
        let pitch = r / Double(bars)
        for i in 0..<bars {
            let y = c.y + pitch * (Double(i) + 0.64)
            let height = pitch * (0.56 - 0.07 * Double(i))
            let dy = y - c.y
            let half = (r * r - dy * dy).squareRoot()
            let wave = sin(t * 3.1 + Double(i) * 1.7) * cos(t * 1.3 + Double(i))
            let width = half * 2 * (1 + wave * level * 0.28)
            let shift = sin(t * 2.2 + Double(i) * 2.1) * level * r * 0.10
            var layer = ctx
            layer.opacity = 0.92 - 0.2 * Double(i)
            layer.fill(Path(roundedRect: CGRect(x: c.x - width / 2 + shift, y: y - height / 2, width: width, height: height), cornerRadius: height / 2), with: shading)
        }
    }
}
