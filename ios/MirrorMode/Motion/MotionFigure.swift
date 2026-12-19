import SwiftUI
import simd

/// An exercise in motion. With Reduce Motion it shows the start and the turning point next to each other.
struct MotionFigure: View {
    enum Style { case card, large }
    @Environment(\.theme) private var theme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let move: Move
    var style = Style.large
    @State private var start = Date()

    var body: some View {
        Group {
            if reduceMotion {
                let layout = style == .card ? AnyLayout(VStackLayout(spacing: 4)) : AnyLayout(HStackLayout(spacing: 8))
                layout {
                    still(0, "Start")
                    still(1, "End")
                }
            } else {
                TimelineView(.animation(minimumInterval: 1 / 30)) { context in
                    let p = move.phase(max(0, context.date.timeIntervalSince(start)))
                    picture(p.position, p.effort, marks: style == .large)
                }
            }
        }
        .accessibilityHidden(true)
    }

    private func still(_ position: Double, _ label: LocalizedStringKey) -> some View {
        VStack(spacing: 4) {
            picture(position, 0.85, marks: false, close: true)
            if style == .large { Text(label).font(.footnote.weight(.semibold)).foregroundStyle(theme.inkSoft) }
        }
    }

    private func picture(_ position: Double, _ effort: Double, marks: Bool, close: Bool = false) -> some View {
        let scene = FigureScene(move: move, position: position, effort: effort)
        let ink = FigureInk(theme.palette, dark: theme.isDark), tight = close || style == .card
        return Canvas { ctx, size in scene.draw(ctx, size: size, ink: ink, fine: style == .large || size.height > 180, close: tight) }
            .mask { Fade(bottom: move.view == .front || (tight && move.tool == .cableRow), trailing: tight && move.tool == .cableRow) }
            .overlay { if marks { MarkLayer(move: move, scene: scene) } }
    }
}

/// Where the crop cuts through the body or a machine, the drawing fades out instead of ending in a line.
private struct Fade: View {
    let bottom: Bool, trailing: Bool
    var body: some View {
        LinearGradient(stops: [.init(color: .black, location: 0.84), .init(color: bottom ? .clear : .black, location: 1)], startPoint: .top, endPoint: .bottom)
            .mask { LinearGradient(stops: [.init(color: .black, location: 0.82), .init(color: trailing ? .clear : .black, location: 1)], startPoint: .leading, endPoint: .trailing) }
    }
}

/// Short technique notes at the edges of the picture, each tied to its joint by a thin line that follows the movement.
private struct MarkLayer: View {
    @Environment(\.theme) private var theme
    let move: Move
    let scene: FigureScene
    private let width = 92.0

    var body: some View {
        GeometryReader { g in
            let fit = FigureScene.fit(move.frame, g.size)
            let place = { (p: P2) in CGPoint(x: fit.origin.x + p.x * fit.scale, y: fit.origin.y - p.y * fit.scale) }
            ForEach(move.marks) { m in
                let joint = place(scene.anchor(m.anchor, m.side)), y = place(P2(0, m.height)).y
                let edge = m.side == .left ? 0.0 : g.size.width
                let near = CGPoint(x: edge + (m.side == .left ? 1 : -1) * (width - 6), y: y)
                Path { p in p.move(to: near); p.addLine(to: joint) }.stroke(theme.ink.opacity(0.45), style: StrokeStyle(lineWidth: 1, lineCap: .round))
                Circle().fill(theme.accentBright).frame(width: 7, height: 7).overlay { Circle().strokeBorder(theme.base, lineWidth: 1) }.position(joint)
                Text(m.text).font(.caption.weight(.semibold)).foregroundStyle(theme.ink).multilineTextAlignment(m.side == .left ? .trailing : .leading) // towards its line
                    .dynamicTypeSize(...DynamicTypeSize.xLarge)
                    .frame(width: width - 12, alignment: m.side == .left ? .trailing : .leading)
                    .position(x: m.side == .left ? width / 2 - 6 : g.size.width - width / 2 + 6, y: y)
            }
        }
    }
}
