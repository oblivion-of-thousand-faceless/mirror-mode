import SwiftUI
import simd

/// Simple tools in quiet metal. They are placed from the hands and feet, so they can never drift away from them.
/// What would hide the body on the near side, such as a weight plate, is only an outline.
enum Equipment {
    enum Layer { case behind, between, front }
    static let pullUpBar = 212.0
    /// Plates are drawn a little closer to the body than in a gym. The turned paper would otherwise show the near one over the heel.
    static let plateOut = 42.0
    static let rowPulley = P3(118, 80, 0), pushPulley = P2(33, 198)

    // MARK: Points

    static func backBar(_ p: Pose) -> P2 {
        let t = p.trunk, q = t.neck - t.up * 6 - t.front * 12
        return P2(q.x, q.y)
    }
    static func hipBar(_ p: Pose) -> P2 {
        let t = p.trunk, a = p.pelvis * .pi / 180, q = t.waist - P3(sin(a), cos(a), 0) * 13 + P3(cos(a), -sin(a), 0) * 13.5
        return P2(q.x, q.y)
    }
    private static func grip(_ s: FigureScene) -> P3 { (s.joints.armL.end + s.joints.armR.end) / 2 + simd_normalize(s.joints.armL.tip - s.joints.armL.end) * 5.6 }
    /// The bar in the hands, in the middle of the body.
    static func handBar(_ p: Pose) -> P2 {
        let j = Joints(p), d = simd_normalize(j.armL.tip - j.armL.end), q = j.armL.end + d * 5.6
        return P2(q.x, q.y)
    }

    /// Where the tools are, for keeping labels off them.
    static func solid(_ s: FigureScene) -> [(P2, P2, Double)] {
        var out: [(P2, P2, Double)] = []
        func plates(_ c: P2) { out.append((s.paper(P3(c.x, c.y, plateOut)), s.paper(P3(c.x, c.y, -plateOut)), 19)) }
        for t in s.move.tools {
            switch t {
            case .barBack: plates(backBar(s.pose))
            case .barHands: plates(handBar(s.pose))
            case .barHips: plates(hipBar(s.pose))
            case .safety(let a, let b): out += [(P2(a + 2, 0), P2(a + 2, 128), 2), (P2(b + 2, 0), P2(b + 2, 128), 2)]
            case .bench(let a, let b, let top): out += [(P2(a, top - 3), P2(b, top - 3), 3), (P2(a + 12, 0), P2(a + 12, top), 2), (P2(b - 12, 0), P2(b - 12, top), 2)]
            case .row: out += [(P2(123, 0), P2(123, 106), 3), (s.paper(s.joints.legL.end), s.paper(rowPulley), 3)]
            case .legPress: out += [(P2(12, 27), P2(103, 110), 3), (P2(-60, 2), P2(84, 2), 2), (P2(72, 2), P2(72, 66), 3), (P2(-12, 24), P2(-62, 74), 4)]
            case .legCurl: out += [(P2(-14, 47), P2(31, 47), 3), (P2(-34, 2), P2(52, 2), 2), (P2(-22, 64), P2(-38, 130), 4)]
            case .pulldown: out += [(P2(-56, s.joints.armL.end.y + 5), P2(56, s.joints.armL.end.y + 5), 3), (P2(-22, 42), P2(22, 42), 4)]
            case .pullUpBar: out += [(P2(-62, 0), P2(-62, 212), 2), (P2(62, 0), P2(62, 212), 2)]
            case .pushdown: out.append((P2(55, 0), P2(55, 206), 3))
            case .step(let x, let top): out.append((P2(x, top / 2), P2(x + 30, top / 2), top / 2))
            case .wall(let x): out.append((P2(x + 2, 0), P2(x + 2, 208), 3))
            case .dumbbells: for l in [s.joints.armL, s.joints.armR] { let c = s.paper(l.end); out.append((c - P2(s.move.view == .front ? 12 : 0, 0), c + P2(s.move.view == .front ? 12 : 0, 0), 7)) }
            case .dumbbellNear, .goblet: let c = s.paper(s.joints.armL.end); out.append((c - P2(8, 8), c + P2(12, 6), 8))
            case .floor: break
            }
        }
        return out
    }

    // MARK: Shapes

    private static func slab(_ r: FigureRenderer, _ c: P2, _ axis: P2, _ half: P2, radius: Double, light: Double = 1) {
        let across = P2(-axis.y, axis.x)
        func at(_ x: Double, _ y: Double) -> P2 { c + axis * x + across * y }
        let k = min(radius, half.x, half.y)
        var pts: [P2] = []
        for (sx, sy, start) in [(1.0, 1.0, 0.0), (-1.0, 1.0, 90.0), (-1.0, -1.0, 180.0), (1.0, -1.0, 270.0)] {
            for i in 0...4 { let a = (start + Double(i) * 22.5) * .pi / 180; pts.append(at(sx * (half.x - k) + k * cos(a), sy * (half.y - k) + k * sin(a))) }
        }
        var path = Path()
        path.addLines(pts.map(r.point))
        path.closeSubpath()
        r.ctx.stroke(path, with: .color(r.ink.crease.color), lineWidth: 1.2 * r.scale)
        let a = r.point(at(0, half.y)), b = r.point(at(0, -half.y))
        r.ctx.fill(path, with: .linearGradient(Gradient(colors: [FigureInk.mix(r.ink.metal, r.ink.metalLight, light).color, r.ink.metal.color]), startPoint: a, endPoint: b))
    }

    private static func box(_ r: FigureRenderer, _ x0: Double, _ x1: Double, _ y0: Double, _ y1: Double, radius: Double = 1.6, light: Double = 0.7) {
        slab(r, P2((x0 + x1) / 2, (y0 + y1) / 2), P2(1, 0), P2((x1 - x0) / 2, (y1 - y0) / 2), radius: radius, light: light)
    }

    private static func circle(_ r: FigureRenderer, _ c: P2, _ k: Double) -> Path {
        let p = r.point(c), s = k * r.scale
        return Path(ellipseIn: CGRect(x: p.x - s, y: p.y - s, width: 2 * s, height: 2 * s))
    }
    private static func disc(_ r: FigureRenderer, _ c: P2, _ k: Double, light: Double = 0.6) {
        r.ctx.stroke(circle(r, c, k), with: .color(r.ink.crease.color), lineWidth: 1.3 * r.scale)
        r.ctx.fill(circle(r, c, k), with: .radialGradient(Gradient(colors: [FigureInk.mix(r.ink.metal, r.ink.metalLight, light).color, r.ink.metal.color]), center: r.point(c + P2(-k * 0.3, k * 0.35)), startRadius: 0, endRadius: k * 1.3 * r.scale))
        if k > 8 { r.ctx.stroke(circle(r, c, k * 0.72), with: .color(r.ink.crease.color.opacity(0.5)), lineWidth: 0.5 * r.scale) }
    }
    private static func ring(_ r: FigureRenderer, _ c: P2, _ k: Double, width: Double = 1.3) {
        r.ctx.fill(circle(r, c, k), with: .color(r.ink.metalLight.color.opacity(0.07)))
        r.ctx.stroke(circle(r, c, k), with: .color(r.ink.crease.color.opacity(0.7)), lineWidth: (width + 0.9) * r.scale)
        r.ctx.stroke(circle(r, c, k), with: .color(r.ink.metalLight.color), lineWidth: width * r.scale)
    }
    /// A weight plate on the near side: clearly a plate, and the body still shows through it.
    private static func glass(_ r: FigureRenderer, _ c: P2, _ k: Double) {
        let light = r.ink.metalLight.color
        r.ctx.fill(circle(r, c, k), with: .linearGradient(Gradient(colors: [light.opacity(0.42), r.ink.metal.color.opacity(0.42)]), startPoint: r.point(c + P2(-k, k)), endPoint: r.point(c + P2(k, -k))))
        ring(r, c, k, width: 1.8)
        r.ctx.stroke(circle(r, c, k * 0.78), with: .color(light.opacity(0.5)), lineWidth: 0.7 * r.scale)
        r.ctx.stroke(circle(r, c, k * 0.34), with: .color(light.opacity(0.6)), lineWidth: 0.8 * r.scale)
    }
    private static func cord(_ r: FigureRenderer, _ a: P2, _ b: P2, _ width: Double = 0.7) { r.line([a, b], { $0 }, r.ink.metalLight, width) }

    /// A barbell seen from its end: the far plate is solid, the near one an outline, the bar runs between them.
    private static func barbell(_ layer: Layer, _ r: FigureRenderer, _ s: FigureScene, _ c: P2, plate: Double = 19, pad: Bool = false) {
        let far = s.paper(P3(c.x, c.y, -plateOut)), near = s.paper(P3(c.x, c.y, plateOut))
        switch layer {
        case .behind: disc(r, far, plate, light: 0.35)
        case .between:
            r.line([far, near], { $0 }, r.ink.crease, 3.4)
            r.line([far, near], { $0 }, r.ink.metalLight, 2)
            if pad { slab(r, s.paper(P3(c.x, c.y, 0)), P2(1, 0.0), P2(6, 4.4), radius: 4.4, light: 0.6) }
        case .front:
            glass(r, near, plate)
            disc(r, near, 2.6, light: 1)
        }
    }

    // MARK: Tools

    static func draw(_ tool: Move.Tool, _ layer: Layer, _ r: FigureRenderer, _ s: FigureScene) {
        let j = s.joints
        switch tool {
        case .floor:
            guard layer == .behind else { return }
            r.line([P2(-400, -0.6), P2(400, -0.6)], { $0 }, r.ink.metalLight, 0.6, opacity: 0.28)
        case .goblet:
            guard layer == .between else { return }
            let mid = s.paper((j.armL.end + j.armR.end) / 2), up3 = s.pose.trunk.up, up = P2(up3.x, up3.y), front = P2(up.y, -up.x)
            let c = mid + front * 4 - up * 2.5
            slab(r, c, up, P2(9, 1.7), radius: 1)
            slab(r, c + up * 10.5, up, P2(3.6, 8), radius: 2)
            slab(r, c - up * 10.5, up, P2(3.6, 8), radius: 2)
        case .dumbbells(end: true) where s.move.view == .side:
            let a = j.armL, b = j.armR
            let near = s.paper(a.end + simd_normalize(a.tip - a.end) * 5.6), far = s.paper(b.end + simd_normalize(b.tip - b.end) * 5.6)
            switch layer {
            case .behind: disc(r, far, 6, light: 0.3)
            case .between: disc(r, near + P2(1.1, -0.2), 6.2, light: 0.6)
            case .front: ring(r, near + P2(-1.2, 0.2), 6.2, width: 1)
            }
        case .dumbbells: return // drawn with each hand, see `held`
        case .dumbbellNear:
            guard layer == .between else { return }
            dumbbell(r, at: s.paper(j.armL.end + simd_normalize(j.armL.tip - j.armL.end) * 5.6))
        case .barBack: barbell(layer, r, s, backBar(s.pose))
        case .barHands: barbell(layer, r, s, handBar(s.pose))
        case .barHips: barbell(layer, r, s, hipBar(s.pose), pad: true)
        case .safety(let from, let to):
            guard layer == .behind else { return }
            let low = s.move.pose(1), back = s.move.tools.contains { if case .barBack = $0 { true } else { false } }
            let y = (back ? backBar(low) : handBar(low)).y - 5
            box(r, to, to + 5, 0, back ? 176 : 128, light: 0.35)
            box(r, from, from + 5, 0, back ? 176 : 128, light: 0.35)
            box(r, from, to + 5, y - 2.2, y, light: 0.8)
        case .bench(let from, let to, let top):
            guard layer == .behind else { return }
            for x in [from + 12, to - 12] { box(r, x - 2, x + 2, 0, top - 4, light: 0.4) }
            box(r, from, to, top - 6, top, radius: 2.8)
        case .row: row(layer, r, s)
        case .legPress: legPress(layer, r, s)
        case .legCurl: legCurl(layer, r, s)
        case .pulldown: pulldown(layer, r, s)
        case .pullUpBar:
            guard layer == .behind else { return }
            for x in [-64.0, 60] { box(r, x, x + 4, 0, pullUpBar + 2, light: 0.4) }
            box(r, -64, 64, pullUpBar - 1.6, pullUpBar + 1.6, light: 1)
        case .pushdown:
            let hands = s.paper(grip(s))
            switch layer {
            case .behind:
                box(r, 52, 58, 0, 206, light: 0.5)
                box(r, pushPulley.x - 4, 58, 202, 206, light: 0.5)
                cord(r, pushPulley, hands)
                ring(r, pushPulley, 4)
            case .between: disc(r, hands, 2.6, light: 1)
            case .front: break
            }
        case .step(let x, let top):
            guard layer == .behind else { return }
            box(r, x, x + 30, 0, top, radius: 1.2)
        case .wall(let x):
            guard layer == .behind else { return }
            box(r, x, x + 5, 0, 208, light: 0.3)
        }
    }

    /// Weights that belong to one hand, seen from the front.
    static func held(_ move: Move, _ r: FigureRenderer, at c: P2, side: Double) {
        guard case .dumbbells(let end)? = move.tools.last else { return }
        if end { disc(r, c, 6.2, light: 0.7); ring(r, c + P2(0, -0.6), 6.2, width: 1) } else { dumbbell(r, at: c) }
    }

    private static func dumbbell(_ r: FigureRenderer, at c: P2) {
        slab(r, c, P2(1, 0), P2(10, 1.5), radius: 1)
        for s in [-1.0, 1.0] {
            slab(r, c + P2(9.4 * s, 0), P2(1, 0), P2(2, 6.4), radius: 1.6)
            slab(r, c + P2(13 * s, 0), P2(1, 0), P2(2, 5.2), radius: 1.6, light: 0.8)
        }
    }

    private static func row(_ layer: Layer, _ r: FigureRenderer, _ s: FigureScene) {
        if layer == .behind {
            box(r, -27, 23, 31, 38, radius: 2.6)
            box(r, -4, 0, 2, 31, light: 0.4)
            box(r, -20, 16, 0, 3.4, light: 0.4)
            box(r, 120, 126, 0, 106, light: 0.5)
            soles(r, s, half: 19)
        }
        guard layer == .between else { return }
        let hold = s.paper(grip(s)) + P2(0.9, 0), end = s.paper(rowPulley), dir = simd_normalize(end - hold)
        cord(r, hold + dir * 9, end)
        r.line([hold, hold + dir * 10], { $0 }, r.ink.metal, 1.8)
        r.line([hold + P2(0, 6), hold - P2(0, 6)], { $0 }, r.ink.metalLight, 2.2)
        ring(r, end, 5)
    }

    /// A plate that lies against both soles.
    private static func soles(_ r: FigureRenderer, _ s: FigureScene, half: Double) {
        let l = s.joints.legL, dir = simd_normalize(s.paper(l.tip) - s.paper(l.end)), sole = P2(dir.y, -dir.x)
        slab(r, s.paper(l.end) + dir * 6 + sole * 10.4, dir, P2(half, 1.9), radius: 1)
    }

    private static func legPress(_ layer: Layer, _ r: FigureRenderer, _ s: FigureScene) {
        guard layer == .behind else { return }
        let t = s.pose.trunk, up = P2(t.up.x, t.up.y), back = -P2(t.front.x, t.front.y), hip = P2(s.joints.hip.x, s.joints.hip.y)
        let rail = simd_normalize(P2(0.74, 0.67))
        box(r, -60, 84, 0, 4, light: 0.4)
        slab(r, hip + rail * 62 + P2(11.5, -13), rail, P2(62, 1.8), radius: 1, light: 0.5)
        box(r, 70, 75, 2, 66, light: 0.4)
        box(r, -40, -35, 2, 52, light: 0.4)
        slab(r, hip + up * 30 + back * 16, up, P2(38, 3.2), radius: 3)
        slab(r, hip + P2(5, -15), P2(0.97, 0.24), P2(17, 3.2), radius: 3)
        box(r, 13, 16, 18, 38, light: 0.8)
        soles(r, s, half: 24)
    }

    private static func legCurl(_ layer: Layer, _ r: FigureRenderer, _ s: FigureScene) {
        let l = s.joints.legL, knee = s.paper(l.mid), ankle = s.paper(l.end), shin = simd_normalize(knee - ankle)
        // Under the heel side of the shin, just above the heel.
        let calf = P2(-shin.y, shin.x), pad = ankle + shin * 7 + calf * 8.6
        switch layer {
        case .behind:
            let t = s.pose.trunk, up = P2(t.up.x, t.up.y), back = -P2(t.front.x, t.front.y), hip = P2(s.joints.hip.x, s.joints.hip.y)
            box(r, -34, 52, 0, 3.4, light: 0.4)
            box(r, 10, 15, 2, 46, light: 0.4)
            box(r, -14, 31, 44, 50.5, radius: 2.8)
            slab(r, hip + up * 33 + back * 15.5, up, P2(35, 3.2), radius: 3)
            box(r, 22, 25, 50, 64, light: 0.8)
            cord(r, knee, pad + shin * 2, 3)
        case .between: disc(r, pad, 4.6, light: 0.7)
        case .front:
            disc(r, P2(30, 75.5), 4.8, light: 0.7)
            ring(r, knee, 3.4, width: 1)
        }
    }

    private static func pulldown(_ layer: Layer, _ r: FigureRenderer, _ s: FigureScene) {
        let y = s.joints.armL.end.y + 5.6
        switch layer {
        case .behind:
            box(r, -3, 3, 0, 196, light: 0.3)
            // The thighs point away from the viewer, a roller above them holds the body down.
            let thigh = s.joints.hip.y + 1
            box(r, -30, 30, thigh + 9, thigh + 17, radius: 4, light: 0.9)
            for side in [-1.0, 1.0] { r.blob((0..<10).map { let a = Double($0) * .pi / 5; return P2(14.5 * side + 9.5 * cos(a), thigh + 9 * sin(a)) }, light: P2(16 * side, thigh + 4), map: { $0 }, kind: 0.7) }
            box(r, -20, 20, 194, 198, light: 0.4)
            cord(r, P2(0, y + 7), P2(0, 194), 0.8)
            r.line([P2(0, y + 7), P2(-7, y), P2(7, y), P2(0, y + 7)], { $0 }, r.ink.metalLight, 0.8)
            for side in [-1.0, 1.0] {
                r.line([P2(0, y), P2(44 * side, y), P2(56 * side, y - 5)], { $0 }, r.ink.crease, 3.6)
                r.line([P2(0, y), P2(44 * side, y), P2(56 * side, y - 5)], { $0 }, r.ink.metalLight, 2.2)
            }
        case .between: break
        case .front:
            box(r, -22, 22, 38.5, 46, radius: 3)
            box(r, -2.4, 2.4, 2, 38.5, light: 0.4)
        }
    }
}
