import SwiftUI
import simd

/// Colours of the drawing, from dark crease to lit surface, plus the accent of the working muscles.
struct FigureInk: Equatable, Sendable {
    var crease: RGBA, shade: RGBA, light: RGBA, seam: RGBA
    var deep: RGBA, glow: RGBA, glowLight: RGBA
    var metal: RGBA, metalLight: RGBA

    static func mix(_ a: RGBA, _ b: RGBA, _ t: Double) -> RGBA {
        var o = a
        o.r += (b.r - a.r) * t; o.g += (b.g - a.g) * t; o.b += (b.b - a.b) * t
        return o
    }
}

extension FigureInk {
    /// Warms up through the deep accent, so a half active muscle is a dark ember and not skin.
    func heated(_ cold: RGBA, _ heat: Double, lit: Bool) -> RGBA {
        let mid = lit ? FigureInk.mix(deep, glow, 0.45) : deep, hot = lit ? glowLight : glow
        return heat < 0.22 ? FigureInk.mix(cold, mid, heat / 0.22) : FigureInk.mix(mid, hot, (heat - 0.22) / 0.78)
    }
}

struct FigureRenderer {
    let ctx: GraphicsContext
    let ink: FigureInk
    /// Paper: centimetres to points.
    let scale: Double
    let origin: CGPoint
    /// Fewer steps and no fibres on small pictures.
    let fine: Bool
    var active: [String: Double] = [:]
    /// Limbs on the far side sit in shadow.
    var dim = 0.0

    func point(_ p: P2) -> CGPoint { CGPoint(x: origin.x + p.x * scale, y: origin.y - p.y * scale) }

    private func tone(_ c: RGBA) -> Color { FigureInk.mix(c, ink.crease, dim).color }

    /// Smooth curve through the given points, `n` samples.
    static func curve(_ q: [P2], _ n: Int) -> [P2] {
        guard q.count > 2 else { return (0..<n).map { q[0] + (q[q.count - 1] - q[0]) * (Double($0) / Double(n - 1)) } }
        return (0..<n).map { i in
            let x = Double(i) / Double(n - 1) * Double(q.count - 1)
            let k = min(Int(x), q.count - 2), t = x - Double(k)
            let p1 = q[k], p2 = q[k + 1]
            let p0 = k > 0 ? q[k - 1] : p1 * 2 - p2, p3 = k + 2 < q.count ? q[k + 2] : p2 * 2 - p1
            let a = p1 * 2, b = (p2 - p0) * t, c = (p0 * 2 - p1 * 5 + p2 * 4 - p3) * (t * t), d = (p1 * 3 - p0 - p2 * 3 + p3) * (t * t * t)
            return (a + b + c + d) * 0.5
        }
    }

    private func path(_ pts: [P2], closed: Bool = true) -> Path {
        var out = Path()
        out.addLines(pts.map(point))
        if closed { out.closeSubpath() }
        return out
    }

    /// Bodies made of several pieces draw all outlines first, so no line runs through the flesh between them.
    enum Pass { case all, outline, fill }

    /// A piece of flesh as a pillow: nested shapes that get lighter towards the place where the light falls.
    func draw(_ f: Flesh, _ map: (P2) -> P2, only: Pass = .all) {
        let n = fine ? 34 : 14
        var a = Self.curve(f.a.map(map), n), b = Self.curve(f.b.map(map), n)
        if f.kind != .base {
            // Muscles end round and narrow, where they turn into tendon.
            for i in 0..<n {
                let t = Double(i) / Double(n - 1), d = min(1, (f.broad ? 1 - t : min(t, 1 - t)) / 0.16), w = 0.30 + 0.70 * (1 - (1 - d) * (1 - d)).squareRoot()
                let m = (a[i] + b[i]) / 2
                a[i] = m + (a[i] - m) * w
                b[i] = m + (b[i] - m) * w
            }
        }
        let (left, right) = (a, b)
        func at(_ t: Double, _ u: Double) -> P2 {
            let x = t * Double(n - 1), k = min(Int(x), n - 2), r = x - Double(k)
            let l = left[k] + (left[k + 1] - left[k]) * r, m = right[k] + (right[k + 1] - right[k]) * r
            return l + (m - l) * ((u + 1) / 2)
        }
        func ring(_ s: Double, _ ends: Double) -> Path {
            let lo = f.light + (-1 - f.light) * s, hi = f.light + (1 - f.light) * s
            let t0 = 0.5 - 0.5 * ends, t1 = 0.5 + 0.5 * ends
            let ts = (0..<n).map { t0 + (t1 - t0) * Double($0) / Double(n - 1) }
            return path(ts.map { at($0, lo) } + ts.reversed().map { at($0, hi) })
        }
        let outline = path(a + b.reversed())
        // A faint helper muscle stays grey; a little colour would only look like skin.
        let heat = f.kind == .muscle ? max(0, ((active[f.group] ?? 0) - 0.2) / 0.8) : 0
        let shade = ink.heated(ink.shade, heat, lit: false), light = ink.heated(ink.light, heat, lit: true)

        switch f.kind {
        case .base:
            if only != .fill {
                // Only the two sides: the open ends run into the next part of the body.
                for side in [a, b] { ctx.stroke(path(side, closed: false), with: .color(tone(ink.crease)), style: StrokeStyle(lineWidth: 1.4 * scale, lineCap: .round, lineJoin: .round)) }
            }
            if only == .outline { return }
            let steps = fine ? 10 : 3
            for k in 0..<steps {
                let q = Double(k) / Double(steps)
                ctx.fill(ring(1 - q * 0.9, 1), with: .color(tone(FigureInk.mix(ink.crease, ink.shade, 0.5 + 0.5 * q))))
            }
        case .muscle, .bone, .tendon:
            ctx.stroke(outline, with: .color(tone(ink.crease)), style: StrokeStyle(lineWidth: (fine ? 0.42 : 0.8) * scale, lineJoin: .round))
            let steps = fine ? 15 : 5
            let lo = f.kind == .muscle ? FigureInk.mix(ink.crease, shade, 0.5 + 0.2 * heat) : shade
            let hi = f.kind == .tendon ? FigureInk.mix(ink.light, ink.seam, 0.45) : light
            for k in 0..<steps {
                let q = Double(k) / Double(steps - 1)
                let e = 1 - (1 - q) * (1 - q)
                ctx.fill(ring(1 - q * 0.86, 1 - q * 0.62), with: .color(tone(FigureInk.mix(lo, hi, e))))
            }
        }
        guard fine, f.kind == .muscle else { return }
        // Fibres run from end to end, as the muscle pulls.
        for i in 0..<f.fibres {
            let u = -1 + 2 * (Double(i) + 0.5 + 0.12 * sin(Double(i) * 2.4)) / Double(f.fibres)
            let line = path((0..<n).map { at(0.06 + 0.88 * Double($0) / Double(n - 1), u) }, closed: false)
            ctx.stroke(line, with: .color(ink.crease.color.opacity(0.2)), style: StrokeStyle(lineWidth: 0.26 * scale, lineCap: .round))
        }
        for t in f.bands {
            ctx.stroke(path((0...6).map { at(t - 0.012 * sin(.pi * Double($0) / 6), -1 + Double($0) / 3) }, closed: false), with: .color(tone(ink.crease)), style: StrokeStyle(lineWidth: 0.6 * scale))
            ctx.stroke(path((0...6).map { at(t + 0.016 - 0.012 * sin(.pi * Double($0) / 6), -0.9 + Double($0) * 0.3) }, closed: false), with: .color(ink.seam.color.opacity(0.5)), style: StrokeStyle(lineWidth: 0.3 * scale))
        }
        // The light seam of connective tissue around every muscle.
        ctx.stroke(outline, with: .color(tone(FigureInk.mix(ink.seam, ink.glowLight, heat * 0.5)).opacity(0.42)), style: StrokeStyle(lineWidth: 0.22 * scale, lineJoin: .round))
    }

    /// A closed form with one light, for the head and hands.
    func blob(_ q: [P2], light: P2, map: (P2) -> P2, kind: Double = 1, edge: Double = 1.4) {
        let closed = Self.curve(([q[q.count - 1]] + q + [q[0], q[1]]).map(map), (q.count + 2) * 5)
        let ring = Array(closed[5..<(closed.count - 5)])
        let c = map(light)
        ctx.stroke(path(ring), with: .color(tone(ink.crease).opacity(edge < 1 ? 0.6 : 1)), style: StrokeStyle(lineWidth: edge * scale, lineJoin: .round))
        let steps = fine ? 22 : 7
        for k in 0..<steps {
            let t = Double(k) / Double(steps - 1)
            ctx.fill(path(ring.map { c + ($0 - c) * (1 - t * 0.88) }), with: .color(tone(FigureInk.mix(FigureInk.mix(ink.crease, ink.shade, 0.7), ink.light, (1 - (1 - t) * (1 - t)) * kind))))
        }
    }

    func line(_ q: [P2], _ map: (P2) -> P2, _ c: RGBA, _ width: Double, opacity: Double = 1) {
        ctx.stroke(path(Self.curve(q.map(map), 14), closed: false), with: .color(tone(c).opacity(opacity)), style: StrokeStyle(lineWidth: width * scale, lineCap: .round, lineJoin: .round))
    }
}
