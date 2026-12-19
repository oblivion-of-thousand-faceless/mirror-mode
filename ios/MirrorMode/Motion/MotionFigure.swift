import SwiftUI
import simd

/// An exercise in motion. With Reduce Motion it shows the start and the turning point next to each other.
/// It moves only while it can be seen: scrolled away, covered or in the background it rests.
struct MotionFigure: View {
    /// card: cropped to the person. hero: the same, larger. large: the whole picture with marks and the breathing word.
    enum Style { case card, hero, large }
    @Environment(\.theme) private var theme
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let move: Move
    var style = Style.large
    /// False while something covers the picture.
    var active = true
    @State private var start = Date()
    @State private var visible = true
    @State private var width = 362.0

    var body: some View {
        Group {
            if reduceMotion {
                if move.work == .hold { still(0.5, nil) } else {
                    let stacked = style != .large || move.lies
                    let layout = stacked ? AnyLayout(VStackLayout(spacing: 4)) : AnyLayout(HStackLayout(spacing: 8))
                    layout {
                        still(0, "Start")
                        still(1, "End")
                    }
                }
            } else {
                TimelineView(.animation(minimumInterval: 1 / 30, paused: !active || !visible || scenePhase != .active)) { context in
                    let time = max(0, context.date.timeIntervalSince(start)), p = move.phase(time)
                    VStack(spacing: 2) {
                        picture(p.position, p.effort, marks: style == .large)
                            .frame(height: style == .large ? move.height(for: width) : nil)
                        if style == .large {
                            Text(move.breath(time)).font(.subheadline.weight(.medium)).foregroundStyle(theme.inkSoft)
                                .contentTransition(.opacity).animation(.easeInOut(duration: 0.35), value: move.breath(time).key)
                        }
                    }
                }
            }
        }
        .onGeometryChange(for: Double.self) { $0.size.width } action: { width = $0 }
        .onScrollVisibilityChange(threshold: 0.02) { visible = $0 }
        .accessibilityHidden(true)
    }

    private func still(_ position: Double, _ label: LocalizedStringKey?) -> some View {
        VStack(spacing: 4) {
            picture(position, 0.85, marks: false, close: true).frame(height: style == .large ? (move.lies ? 180 : 320) : nil)
            if style == .large, let label { Text(label).font(.footnote.weight(.semibold)).foregroundStyle(theme.inkSoft) }
        }
    }

    private func picture(_ position: Double, _ effort: Double, marks: Bool, close: Bool = false) -> some View {
        let scene = FigureScene(move: move, position: position, effort: effort)
        let ink = FigureInk(theme.palette, dark: theme.isDark), tight = close || style != .large
        #if DEBUG
        FrameCount.add()
        #endif
        return Canvas { ctx, size in scene.draw(ctx, size: size, ink: ink, fine: style == .large || size.height > 180, close: tight) }
            // The floor, rails and cables run out softly instead of ending at an edge.
            .mask { LinearGradient(stops: [.init(color: .clear, location: 0), .init(color: .black, location: 0.07), .init(color: .black, location: 0.93), .init(color: .clear, location: 1)], startPoint: .leading, endPoint: .trailing) }
            .overlay { if marks { MarkLayer(scene: scene) } }
    }
}

#if DEBUG
import os

/// How many pictures were made in each second, for checking that hidden figures rest.
@MainActor enum FrameCount {
    static var on = ProcessInfo.processInfo.arguments.contains("-count-frames")
    private static var n = 0, since = Date()
    static func add() {
        guard on else { return }
        n += 1
        let now = Date()
        guard now.timeIntervalSince(since) >= 1 else { return }
        Logger(subsystem: "app.mirrormode.ios", category: "frames").notice("frames \(n, privacy: .public)")
        (n, since) = (0, now)
    }
}
#endif

/// Short technique notes at the edges of the picture, each tied to its joint by a thin line that follows the movement.
struct MarkLayer: View {
    @Environment(\.theme) private var theme
    let scene: FigureScene

    var body: some View {
        GeometryReader { g in
            let fit = FigureScene.fit(scene.move.frame, g.size), layout = MarkLayout(scene: scene, size: g.size), width = MarkLayout.label
            let place = { (p: P2) in CGPoint(x: fit.origin.x + p.x * fit.scale, y: fit.origin.y - p.y * fit.scale) }
            ForEach(scene.move.marks) { m in
                let l = layout.line(m), from = place(l.from), to = place(l.to)
                Path { p in p.move(to: from); p.addLine(to: to) }.stroke(theme.ink.opacity(0.45), style: StrokeStyle(lineWidth: 1, lineCap: .round))
                Circle().fill(theme.accentBright).frame(width: 7, height: 7).overlay { Circle().strokeBorder(theme.base, lineWidth: 1) }.position(to)
                Text(m.text).font(.caption.weight(.semibold)).foregroundStyle(theme.ink).multilineTextAlignment(m.side == .left ? .trailing : .leading) // towards its line
                    .dynamicTypeSize(...DynamicTypeSize.xLarge)
                    .frame(width: width - 6, alignment: m.side == .left ? .trailing : .leading)
                    .position(x: m.side == .left ? width / 2 - 5 : g.size.width - width / 2 + 5, y: from.y)
            }
        }
    }
}
