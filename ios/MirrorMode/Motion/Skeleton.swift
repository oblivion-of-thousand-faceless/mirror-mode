import Foundation
import simd

/// Centimetres. x is forward, y is up, z is to the figure's left. The floor is y = 0.
typealias P3 = SIMD3<Double>
typealias P2 = SIMD2<Double>

/// Fixed proportions of the figure (178 cm).
enum Build {
    static let thigh = 43.0, shin = 42.0, upperArm = 31.0, forearm = 26.0
    static let lumbar = 13.0 // hip centre to the waist
    static let chest = 45.0 // waist to the base of the neck
    static let shoulderDrop = 7.0 // below the base of the neck, along the spine
    static let hipHalf = 9.0, shoulderHalf = 18.5, ankle = 8.0, hand = 8.0
}

/// What a move defines for one moment. Everything else follows from it.
struct Pose: Sendable, Equatable {
    var hip: P3
    /// Degrees forward from vertical.
    var pelvis = 0.0, spine = 0.0, neck = 0.0
    /// Shoulder blades: forward (+) or pulled back (-), and up (+), in centimetres.
    var scapula = P2(0, 0)
    /// Left side; the right side mirrors z.
    var ankle: P3
    var foot = 0.0 // degrees, toes up is positive
    var wrist: P3
    /// Directions the knee and the elbow point to.
    var knee = P3(1, 0, 0), elbow = P3(0, -1, 0)
    /// Direction of the hand from the wrist.
    var hand = P3(0, 1, 0)

    /// Weighted sum of poses, for smooth curves through the keys.
    static func blend(_ parts: [(Pose, Double)]) -> Pose {
        func v(_ k: KeyPath<Pose, P3>) -> P3 { parts.reduce(P3.zero) { $0 + $1.0[keyPath: k] * $1.1 } }
        func d(_ k: KeyPath<Pose, Double>) -> Double { parts.reduce(0) { $0 + $1.0[keyPath: k] * $1.1 } }
        return Pose(hip: v(\.hip), pelvis: d(\.pelvis), spine: d(\.spine), neck: d(\.neck), scapula: parts.reduce(P2.zero) { $0 + $1.0.scapula * $1.1 },
                    ankle: v(\.ankle), foot: d(\.foot), wrist: v(\.wrist), knee: v(\.knee), elbow: v(\.elbow), hand: v(\.hand))
    }
}

/// All joints of one moment, solved from a pose. Limb lengths are constant by construction.
struct Joints: Sendable {
    struct Limb: Sendable { var root, mid, end, tip: P3 }
    var hip, waist, neck, crown: P3
    var armL, armR, legL, legR: Limb
    /// True when a hand or foot target was out of reach and had to be pulled in.
    var clamped = false

    init(_ p: Pose) {
        func up(_ deg: Double) -> P3 { P3(sin(deg * .pi / 180), cos(deg * .pi / 180), 0) }
        hip = p.hip
        let pelvis = p.hip
        waist = hip + up(p.pelvis) * Build.lumbar
        let spine = up(p.spine)
        neck = waist + spine * Build.chest
        crown = neck + up(p.neck) * 27
        let front = P3(spine.y, -spine.x, 0)
        let girdle = neck - spine * Build.shoulderDrop + front * p.scapula.x + spine * p.scapula.y
        var out = false
        func limb(_ root: P3, _ target: P3, _ a: Double, _ b: Double, _ pole: P3, _ tip: P3) -> Limb {
            var d = target - root
            var l = simd_length(d)
            let reach = a + b - 0.05
            if l > reach { out = out || l > reach + 0.2; d *= reach / l; l = reach }
            let dir = d / l
            let along = (a * a - b * b + l * l) / (2 * l)
            let high = max(0, a * a - along * along).squareRoot()
            var side = pole - dir * simd_dot(pole, dir)
            side = simd_length(side) < 1e-6 ? P3(0, 0, 1) : simd_normalize(side)
            return Limb(root: root, mid: root + dir * along + side * high, end: root + d, tip: root + d + tip)
        }
        func flip(_ v: P3, _ s: Double) -> P3 { P3(v.x, v.y, v.z * s) }
        func arm(_ s: Double) -> Limb {
            limb(girdle + P3(0, 0, Build.shoulderHalf * s), flip(p.wrist, s), Build.upperArm, Build.forearm, flip(p.elbow, s), simd_normalize(flip(p.hand, s)) * Build.hand)
        }
        func leg(_ s: Double) -> Limb {
            let r = p.foot * .pi / 180
            return limb(pelvis + P3(0, 0, Build.hipHalf * s), flip(p.ankle, s), Build.thigh, Build.shin, flip(p.knee, s), P3(cos(r), sin(r), 0) * 14)
        }
        armL = arm(1); armR = arm(-1); legL = leg(1); legR = leg(-1)
        clamped = out
    }

    /// The smaller angle between two bones at the middle joint, 180 when straight.
    static func angle(_ l: Limb) -> Double {
        let a = simd_normalize(l.root - l.mid), b = simd_normalize(l.end - l.mid)
        return acos(max(-1, min(1, simd_dot(a, b)))) * 180 / .pi
    }
}

/// A line of bones in the drawing. Points near a joint turn around it, so the outline bends like flesh and does not break.
struct BoneChain: Sendable {
    /// Joints in the standing reference drawing, top to bottom or bottom to top, and the same joints now, on paper.
    var rest: [P2], now: [P2]
    /// Half height of the bending zone at each inner joint.
    var soft: [Double]

    private func frame(_ i: Int) -> (turn: Double, stretch: Double, axis: P2) {
        let r = rest[i + 1] - rest[i], n = now[i + 1] - now[i]
        let turn = atan2(n.y, n.x) - atan2(r.y, r.x)
        return (atan2(sin(turn), cos(turn)), simd_length(n) / max(simd_length(r), 0.001), simd_normalize(r))
    }

    func turn(_ i: Int) -> Double { frame(i).turn }

    func callAsFunction(_ p: P2) -> P2 {
        let down = rest[0].y > rest[rest.count - 1].y
        var bone = 0
        for i in 1..<(rest.count - 1) where (down ? p.y < rest[i].y : p.y > rest[i].y) { bone = i }
        // A joint close enough to bend around?
        for i in 1..<(rest.count - 1) {
            let d = (down ? rest[i].y - p.y : p.y - rest[i].y) / soft[i - 1]
            guard abs(d) < 1 else { continue }
            let t = (d + 1) / 2, w = t * t * (3 - 2 * t)
            let a = frame(i - 1), b = frame(i)
            var delta = b.turn - a.turn
            delta = atan2(sin(delta), cos(delta))
            return place(p, pivot: i, turn: a.turn + delta * w, stretch: a.stretch + (b.stretch - a.stretch) * w, axis: d < 0 ? a.axis : b.axis)
        }
        let f = frame(bone)
        return place(p, pivot: bone, turn: f.turn, stretch: f.stretch, axis: f.axis)
    }

    private func place(_ p: P2, pivot: Int, turn: Double, stretch: Double, axis: P2) -> P2 {
        var d = p - rest[pivot]
        d += axis * simd_dot(d, axis) * (stretch - 1)
        return now[pivot] + P2(d.x * cos(turn) - d.y * sin(turn), d.x * sin(turn) + d.y * cos(turn))
    }
}
