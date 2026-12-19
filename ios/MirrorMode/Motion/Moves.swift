import Foundation
import simd

/// One exercise as data: key poses along the way from the start (0) to the turning point (1), tempo, tools and marks.
struct Move: Sendable, Identifiable {
    enum View: Sendable { case side, front }
    enum Tool: Sendable { case dumbbellUpright, dumbbells, cableRow }
    struct Key: Sendable { var at: Double; var pose: Pose }
    /// Seconds: to the turning point, hold there, back, hold at the start.
    struct Tempo: Sendable { var out, hold, back, rest: Double; var total: Double { out + hold + back + rest } }
    enum Anchor: Sendable { case shoulder, elbow, wrist, hip, knee, toes, waist, chest, head }
    struct Mark: Sendable, Identifiable { var id: String; var text: LocalizedStringResource; var anchor: Anchor; var side: Side; var height: Double }
    /// Edge of the picture where a label stands.
    enum Side: Sendable { case left, right }

    var id: String
    var view: View
    var tool: Tool
    var keys: [Key]
    var tempo: Tempo
    /// Strength of the glow per muscle group.
    var muscles: [String: Double]
    /// True when the muscles work hardest on the way back to the start, as in a squat.
    var hardOnReturn: Bool
    var marks: [Mark]
    /// Part of the world to show, in centimetres: left, bottom, width, height.
    var frame: (x: Double, y: Double, w: Double, h: Double)
    /// Tighter crop for a small picture: the person, not the machine.
    var card: (x: Double, y: Double, w: Double, h: Double)

    /// A smooth curve through all keys, so the speed does not jump where one key ends and the next begins.
    func pose(_ p: Double) -> Pose {
        let i = max(1, keys.firstIndex { $0.at >= p } ?? keys.count - 1)
        let a = keys[i - 1], b = keys[i], h = b.at - a.at, t = max(0, min(1, (p - a.at) / h))
        let before = i > 1 ? keys[i - 2] : a, after = i + 1 < keys.count ? keys[i + 1] : b
        let ka = (t * t * t - 2 * t * t + t) * h / (b.at - before.at), kb = (t * t * t - t * t) * h / (after.at - a.at)
        let w = 2 * t * t * t - 3 * t * t + 1
        var out = Pose.blend([(a.pose, w - kb), (b.pose, 1 - w + ka), (before.pose, -ka), (after.pose, kb)])
        if tool == .dumbbellUpright { out.wrist = Self.onBreastbone(out) }
        return out
    }

    /// Hands that hold a weight against the chest move with the chest and with nothing else.
    static func onBreastbone(_ p: Pose) -> P3 {
        let j = Joints(p), up = simd_normalize(j.neck - j.waist)
        var w = j.neck - up * 13.5 + P3(up.y, -up.x, 0) * 18.5
        w.z = 4.5
        return w
    }

    /// Position 0...1 and effort 0...1 at a moment of the loop.
    func phase(_ time: Double) -> (position: Double, effort: Double) {
        let t = time.truncatingRemainder(dividingBy: tempo.total)
        func ease(_ x: Double) -> Double { x * x * x * (x * (x * 6 - 15) + 10) }
        func bell(_ x: Double) -> Double { sin(.pi * min(1, max(0, x))) }
        if t < tempo.out { let x = t / tempo.out; return (ease(x), hardOnReturn ? 0.45 + 0.2 * x : 0.45 + 0.55 * bell(x * 0.75)) }
        if t < tempo.out + tempo.hold { return (1, hardOnReturn ? 0.65 + 0.35 * (t - tempo.out) / tempo.hold : 0.84) }
        if t < tempo.out + tempo.hold + tempo.back { let x = (t - tempo.out - tempo.hold) / tempo.back; return (1 - ease(x), hardOnReturn ? 1 - 0.55 * x * x : 0.84 - 0.39 * x) }
        return (0, 0.45)
    }

    static let all: [String: Move] = Dictionary(uniqueKeysWithValues: [gobletSquat, overheadPress, seatedRow].map { ($0.id, $0) })

    // MARK: Data

    /// Side view: depth, back angle and knees over the toes are visible here.
    static let gobletSquat: Move = {
        let foot = P3(0, Build.ankle, 14), knee = P3(1, 0, 0.35), elbow = P3(0.1, -1, 0.35)
        func pose(_ hip: P3, _ pelvis: Double, _ spine: Double, _ neck: Double) -> Pose {
            Pose(hip: hip, pelvis: pelvis, spine: spine, neck: neck, ankle: foot, wrist: hip + P3(20, 50, 4.5), knee: knee, elbow: elbow, hand: P3(0.55, 0.8, -0.1))
        }
        return Move(id: "goblet_squat", view: .side, tool: .dumbbellUpright, keys: [
            Key(at: 0, pose: pose(P3(-1, 92.3, 0), 2, 3, 2)),
            Key(at: 0.35, pose: pose(P3(-12, 78, 0), 19, 15, 6)),
            Key(at: 0.7, pose: pose(P3(-19.5, 58, 0), 28, 24, 9)),
            Key(at: 1, pose: pose(P3(-20.5, 43, 0), 27, 26, 11)),
        ], tempo: Tempo(out: 2.4, hold: 0.5, back: 1.3, rest: 0.6),
        muscles: ["quads": 1, "glutes": 0.85, "hamstrings": 0.25, "abs": 0.2], hardOnReturn: true, marks: [
            Mark(id: "chest", text: "Chest up", anchor: .chest, side: .right, height: 166),
            Mark(id: "knee", text: "Knees follow the toes", anchor: .knee, side: .right, height: 78),
            Mark(id: "foot", text: "Whole foot on the floor", anchor: .toes, side: .right, height: 22),
        ], frame: (-75, -6, 150, 192), card: (-56, -4, 108, 186))
    }()

    /// Front view: the path of the arms and the level shoulders are visible here.
    static let overheadPress: Move = {
        let foot = P3(0, Build.ankle, 13)
        func pose(_ wrist: P3, _ elbow: P3, _ lift: Double) -> Pose {
            Pose(hip: P3(0, 92.6, 0), pelvis: 0, spine: 0, neck: 2, scapula: P2(0, lift), ankle: foot, wrist: wrist, knee: P3(1, 0, 0.1), elbow: elbow, hand: P3(0, 1, 0))
        }
        return Move(id: "overhead_press", view: .front, tool: .dumbbells, keys: [
            Key(at: 0, pose: pose(P3(10, 147, 38), P3(0.35, -1, 0.45), 0)),
            Key(at: 0.4, pose: pose(P3(8, 169, 44), P3(0.2, -0.8, 0.8), 1)),
            Key(at: 0.75, pose: pose(P3(4, 190, 36), P3(0.1, -0.35, 1), 3)),
            Key(at: 1, pose: pose(P3(0, 203.6, 23), P3(0, -0.2, 1), 4.5)),
        ], tempo: Tempo(out: 1.3, hold: 0.5, back: 2.2, rest: 0.5),
        muscles: ["shoulders": 1, "triceps": 0.75, "traps": 0.45, "upper_back": 0.35], hardOnReturn: false, marks: [
            Mark(id: "shoulder", text: "Shoulders down", anchor: .shoulder, side: .left, height: 212),
            Mark(id: "elbow", text: "Elbows under the weights", anchor: .elbow, side: .right, height: 100),
            Mark(id: "waist", text: "Ribs down, belly tight", anchor: .waist, side: .left, height: 92),
        ], frame: (-75, 62, 150, 162), card: (-60, 72, 120, 150))
    }()

    /// Side view: the upright back and the elbows passing the ribs are visible here.
    static let seatedRow: Move = {
        func pose(_ spine: Double, _ blades: Double, _ wrist: P3) -> Pose {
            Pose(hip: P3(0, 52, 0), pelvis: spine * 0.5, spine: spine, neck: 2, scapula: P2(blades, 0), ankle: P3(79, 41, 9), foot: 66, wrist: wrist,
                 knee: P3(0.3, 1, 0.15), elbow: P3(-0.25, -1, 0.25), hand: P3(1, 0.05, -0.1))
        }
        return Move(id: "seated_row", view: .side, tool: .cableRow, keys: [
            Key(at: 0, pose: pose(9, 5, P3(65, 92, 4.5))),
            Key(at: 0.4, pose: pose(4, 1, P3(45, 87, 4.5))),
            Key(at: 1, pose: pose(-4, -4, P3(-0.5, 83, 4.5))),
        ], tempo: Tempo(out: 1.2, hold: 0.6, back: 2.2, rest: 0.4),
        muscles: ["lats": 1, "upper_back": 0.95, "biceps": 0.5, "shoulders": 0.2], hardOnReturn: false, marks: [
            Mark(id: "shoulder", text: "Shoulders down and back", anchor: .shoulder, side: .right, height: 142),
            Mark(id: "waist", text: "Back tall", anchor: .waist, side: .left, height: 112),
            Mark(id: "elbow", text: "Elbows close to the ribs", anchor: .elbow, side: .right, height: 118),
        ], frame: (-58, 0, 190, 150), card: (-40, 26, 116, 122))
    }()
}
