import Foundation
import simd

/// Left, bottom, width, height of the part of the world to show, in centimetres.
struct Crop: Sendable { var x, y, w, h: Double; init(_ x: Double, _ y: Double, _ w: Double, _ h: Double) { (self.x, self.y, self.w, self.h) = (x, y, w, h) } }

/// One exercise as data: key poses from the start (0) to the turning point (1), tempo, tools and marks.
struct Move: Sendable, Identifiable {
    enum View: Sendable { case side, front, back }
    enum Grip: Sendable { case closed, open }
    enum Tool: Sendable {
        case floor
        case goblet
        /// `end`: the handle points at the viewer, so only its round head is seen.
        case dumbbells(end: Bool), dumbbellNear
        case barBack, barHands, barHips
        /// Safety bars of a rack, just under the lowest position of the bar.
        case safety(from: Double, to: Double)
        case bench(from: Double, to: Double, top: Double)
        case row, legPress, legCurl, pulldown, pullUpBar, pushdown
        case step(x: Double, top: Double), wall(x: Double)
    }
    struct Key: Sendable { var at: Double; var pose: Pose; init(_ at: Double, _ pose: Pose) { (self.at, self.pose) = (at, pose) } }
    /// Seconds: to the turning point, hold there, back, hold at the start.
    struct Tempo: Sendable { var out, hold, back, rest: Double; var total: Double { out + hold + back + rest } }
    enum Anchor: Sendable { case shoulder, elbow, wrist, hip, knee, toes, waist, chest, head }
    /// Edge of the picture where a label stands.
    enum Side: Sendable { case left, right }
    struct Mark: Sendable, Identifiable {
        var text: LocalizedStringResource; var anchor: Anchor; var side: Side; var height: Double
        var id: String { text.key }
        init(_ text: LocalizedStringResource, _ anchor: Anchor, _ side: Side, _ height: Double) { (self.text, self.anchor, self.side, self.height) = (text, anchor, side, height) }
    }
    /// When the body works hardest: pushing or pulling away from the start, coming back to it, or all the time.
    enum Work: Sendable { case out, back, hold }

    var id: String
    var view: View
    var tools: [Tool]
    var keys: [Key]
    var tempo: Tempo
    /// Strength of the glow per muscle group.
    var muscles: [String: Double]
    var work: Work
    var marks: [Mark]
    /// Whole picture with room for marks, and a closer one for small sizes.
    var frame: Crop, card: Crop
    var grip = Grip.closed
    /// Last word on a pose: hands that hold something, or joints that travel on a circle.
    var settle: (@Sendable (inout Pose) -> Void)?

    /// Lying moves are wider than high and get their own line instead of a place beside the text.
    var lies: Bool { card.w > card.h * 1.15 }

    /// Height of the large picture for a width.
    func height(for width: Double) -> Double { min(390, width * frame.h / frame.w) }

    /// A smooth curve through all keys, so the speed does not jump where one key ends and the next begins.
    func pose(_ p: Double) -> Pose {
        let i = max(1, keys.firstIndex { $0.at >= p } ?? keys.count - 1)
        let a = keys[i - 1], b = keys[i], h = b.at - a.at, t = max(0, min(1, (p - a.at) / h))
        let before = i > 1 ? keys[i - 2] : a, after = i + 1 < keys.count ? keys[i + 1] : b
        let ka = (t * t * t - 2 * t * t + t) * h / (b.at - before.at), kb = (t * t * t - t * t) * h / (after.at - a.at)
        let w = 2 * t * t * t - 3 * t * t + 1
        var out = Pose.blend([(a.pose, w - kb), (b.pose, 1 - w + ka), (before.pose, -ka), (after.pose, kb)])
        settle?(&out)
        return out
    }

    /// Position 0...1 and effort 0...1 at a moment of the loop.
    func phase(_ time: Double) -> (position: Double, effort: Double) {
        let t = time.truncatingRemainder(dividingBy: tempo.total)
        func ease(_ x: Double) -> Double { x * x * x * (x * (x * 6 - 15) + 10) }
        func bell(_ x: Double) -> Double { sin(.pi * min(1, max(0, x))) }
        if work == .hold {
            let x = t / tempo.total
            return (0.5 - 0.5 * cos(2 * .pi * x), 0.86 - 0.12 * cos(2 * .pi * x))
        }
        let back = work == .back
        if t < tempo.out { let x = t / tempo.out; return (ease(x), back ? 0.45 + 0.2 * x : 0.45 + 0.55 * bell(x * 0.75)) }
        if t < tempo.out + tempo.hold { return (1, back ? 0.65 + 0.35 * (t - tempo.out) / tempo.hold : 0.84) }
        if t < tempo.out + tempo.hold + tempo.back { let x = (t - tempo.out - tempo.hold) / tempo.back; return (1 - ease(x), back ? 1 - 0.55 * x * x : 0.84 - 0.39 * x) }
        return (0, 0.45)
    }

    /// Out on the effort, in on the way back. Holding still means breathing on.
    func breath(_ time: Double) -> LocalizedStringResource {
        if work == .hold { return "Keep breathing" }
        let t = time.truncatingRemainder(dividingBy: tempo.total), goingOut = t < tempo.out + tempo.hold
        return goingOut == (work == .out) ? "Breathe out" : "Breathe in"
    }

    static let all: [String: Move] = Dictionary(uniqueKeysWithValues: (legs + push + pull).map { ($0.id, $0) })
}

/// Where marks stand and how their lines run. Shared by the view and the test that keeps the lines off the head and the arms.
struct MarkLayout {
    static let label = 95.0
    let scene: FigureScene
    let size: CGSize

    /// Lines and their half thickness that a label must not cover: the body and the equipment.
    private var solid: [(P2, P2, Double)] {
        let j = scene.joints, p = scene.paper
        var out: [(P2, P2, Double)] = [(p(j.hip), p(j.neck), 12), (p(j.neck), p(j.crown), 10)]
        for l in [j.armL, j.armR] { out += [(p(l.root), p(l.mid), 5), (p(l.mid), p(l.end), 4), (p(l.end), p(l.tip), 5)] }
        for l in [j.legL, j.legR] { out += [(p(l.root), p(l.mid), 8), (p(l.mid), p(l.end), 5), (p(l.end), p(l.tip) + (p(l.tip) - p(l.end)) * 0.4, 7)] }
        return out + Equipment.solid(scene)
    }

    private func covers(_ m: Move.Mark) -> Bool {
        let fit = FigureScene.fit(scene.move.frame, size), h = 15 / fit.scale, w = (MarkLayout.label - 14) / fit.scale, x = line(m).from.x
        let c = P2(m.side == .left ? x - w / 2 - 5 / fit.scale : x + w / 2 + 5 / fit.scale, m.height)
        return solid.contains { a, b, k in
            (0...12).contains { i in let q = a + (b - a) * (Double(i) / 12) - c; return abs(q.x) < w / 2 + k && abs(q.y) < h + k }
        }
    }

    func line(_ m: Move.Mark) -> (from: P2, to: P2) {
        let fit = FigureScene.fit(scene.move.frame, size)
        let edge = m.side == .left ? MarkLayout.label : size.width - MarkLayout.label
        return (P2((edge - fit.origin.x) / fit.scale, m.height), scene.anchor(m.anchor, m.side))
    }

    /// What a line runs through, in words for the test.
    func faults() -> [String] {
        func hit(_ a: P2, _ b: P2, _ c: P2, _ d: P2) -> Bool {
            func side(_ p: P2, _ q: P2, _ r: P2) -> Double { (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x) }
            return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0
        }
        func distance(_ p: P2, _ a: P2, _ b: P2) -> Double {
            let t = max(0, min(1, simd_dot(p - a, b - a) / max(simd_length_squared(b - a), 0.001)))
            return simd_distance(p, a + (b - a) * t)
        }
        var out: [String] = []
        let lines = scene.move.marks.map { ($0.id, $0.anchor, line($0)) }
        let j = scene.joints, skull = scene.paper(j.neck + (j.crown - j.neck) * 0.6)
        for m in scene.move.marks where covers(m) { out.append("\(m.id): covers something") }
        for (i, l) in lines.enumerated() {
            let end = l.2.to + simd_normalize(l.2.from - l.2.to) * 7 // the last bit lies on the body part it names
            if l.1 != .head, distance(skull, l.2.from, end) < 10 { out.append("\(l.0): head") }
            for (arm, name) in [(j.armL, "near arm"), (j.armR, "far arm")] where scene.move.view != .side || name == "near arm" {
                let (r, m, e) = (scene.paper(arm.root), scene.paper(arm.mid), scene.paper(arm.end))
                if hit(l.2.from, end, r, m) || hit(l.2.from, end, m, e) { out.append("\(l.0): \(name)") }
            }
            for k in lines[(i + 1)...] where hit(l.2.from, l.2.to, k.2.from, k.2.to) { out.append("\(l.0): crosses \(k.0)") }
        }
        return out
    }
}
