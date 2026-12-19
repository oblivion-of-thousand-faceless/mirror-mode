import SwiftUI
import simd

/// Simple tools in quiet metal. They are placed from the hands, so they can never drift away from them.
enum Equipment {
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

    static func dumbbell(_ r: FigureRenderer, at c: P2) {
        slab(r, c, P2(1, 0), P2(10, 1.5), radius: 1)
        for s in [-1.0, 1.0] {
            slab(r, c + P2(9.4 * s, 0), P2(1, 0), P2(2, 6.4), radius: 1.6)
            slab(r, c + P2(13 * s, 0), P2(1, 0), P2(2, 5.2), radius: 1.6, light: 0.8)
        }
    }

    /// One dumbbell held upright under its upper head, close to the breastbone.
    static func goblet(_ r: FigureRenderer, _ s: FigureScene) {
        let mid = (s.joints.armL.end + s.joints.armR.end) / 2
        let up = simd_normalize(s.paper(s.joints.neck) - s.paper(s.joints.waist)), front = P2(up.y, -up.x)
        let c = s.paper(mid) + front * 4 - up * 2.5
        slab(r, c, up, P2(9, 1.7), radius: 1)
        slab(r, c + up * 10.5, up, P2(3.6, 8), radius: 2)
        slab(r, c - up * 10.5, up, P2(3.6, 8), radius: 2)
    }

    static let pulley = P3(118, 80, 0)

    static func rowBack(_ r: FigureRenderer, _ s: FigureScene) {
        // Bench, foot plate and column.
        slab(r, P2(-2, 33.5), P2(1, 0), P2(25, 3.2), radius: 2.4)
        slab(r, P2(-2, 18), P2(0, 1), P2(13, 2.2), radius: 1, light: 0.5)
        slab(r, P2(-2, 5.4), P2(1, 0), P2(17, 1.6), radius: 1, light: 0.5)
        slab(r, P2(123, 56), P2(0, 1), P2(50, 3), radius: 1.4, light: 0.6)
        // The plate lies against the sole.
        let l = s.joints.legL, dir = simd_normalize(s.paper(l.tip) - s.paper(l.end)), sole = P2(dir.y, -dir.x)
        slab(r, s.paper(l.end) + dir * 7 + sole * 10, dir, P2(19, 1.7), radius: 1)
    }

    static func rowFront(_ r: FigureRenderer, _ s: FigureScene) {
        let grip = s.paper((s.joints.armL.end + s.joints.armR.end) / 2) + P2(6.5, 0)
        let end = s.paper(pulley)
        let dir = simd_normalize(end - grip)
        r.line([grip + dir * 9, end], { $0 }, r.ink.metalLight, 0.7)
        r.line([grip, grip + dir * 10], { $0 }, r.ink.metal, 1.8)
        r.line([grip + P2(0, 5), grip - P2(0, 5)], { $0 }, r.ink.metalLight, 2.2)
        var wheel = Path()
        let c = r.point(end), k = 5 * r.scale
        wheel.addEllipse(in: CGRect(x: c.x - k, y: c.y - k, width: 2 * k, height: 2 * k))
        r.ctx.stroke(wheel, with: .color(r.ink.metalLight.color), lineWidth: 1.5 * r.scale)
    }
}
