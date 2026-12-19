import Foundation
import simd

extension Move {
    static let push: [Move] = [benchPress, dumbbellBenchPress, pushUp, overheadPress, lateralRaise, tricepsPushdown, plank]

    /// Lying on a bench. Elbows travel about 45 degrees from the body.
    private static func bench(_ id: String, _ tools: [Tool], low: P3, mid: P3, high: P3, marks: [Mark]) -> Move {
        func pose(_ wrist: P3, _ blades: Double) -> Pose {
            Pose(hip: P3(0, 54, 0), pelvis: -92, spine: -86, neck: -88, scapula: P2(blades, -1),
                 left: Reach(ankle: P3(37, 8, 22), knee: P3(0.4, 1, 0.1), wrist: wrist, elbow: P3(0.75, -0.75, 0.75), hand: P3(0, 1, 0)))
        }
        return Move(id: id, view: .side, tools: tools, keys: [Key(0, pose(high, -2)), Key(0.5, pose(mid, -3)), Key(1, pose(low, -4))],
                    tempo: Tempo(out: 2.1, hold: 0.35, back: 1.3, rest: 0.6), muscles: ["chest": 1, "triceps": 0.8, "shoulders": 0.6], work: .back, marks: marks,
                    frame: Crop(-130, -8, 218, 186), card: Crop(-94, -6, 146, 136))
    }

    private static let benchPress = bench("bench_press", [.floor, .safety(from: -84, to: -8), .bench(from: -92, to: 12, top: 43), .barHands], low: P3(-31, 64, 40), mid: P3(-35, 87, 40), high: P3(-48, 108, 34), marks: [
        Mark("Wrists above the elbows", .wrist, .right, 103), Mark("Shoulder blades together", .shoulder, .left, 143), Mark("Feet flat", .toes, .right, 73),
    ])
    private static let dumbbellBenchPress = bench("dumbbell_bench_press", [.floor, .bench(from: -92, to: 12, top: 43), .dumbbells(end: true)], low: P3(-31, 64, 40), mid: P3(-35, 87, 40), high: P3(-49, 110, 22), marks: [
        Mark("Wrists above the elbows", .wrist, .left, 108), Mark("Shoulder blades together", .shoulder, .left, 78), Mark("Feet flat", .toes, .right, 73),
    ])

    /// A straight body that turns around the toes.
    private static func line(_ p: inout Pose, toes: P3, sag: Double = 0) {
        let a = p.turn * .pi / 180, d = P3(cos(a), sin(a), 0)
        p.left.ankle = toes
        p.hip = P3(toes.x, toes.y, 0) + d * (Build.thigh + Build.shin - 0.15) + P3(0, sag, 0)
        p.pelvis = 90 - p.turn
        p.spine = 90 - p.turn
        p.left.knee = P3(0, -1, 0)
    }

    private static let pushUp: Move = {
        let reach = Reach(foot: -72, wrist: P3(-12, 4.5, 29), elbow: P3(-1, 0.3, 0.75), hand: P3(1, -0.12, 0))
        func at(_ deg: Double) -> Pose { Pose(hip: .zero, neck: 78, turn: deg, left: reach) }
        return Move(id: "push_up", view: .side, tools: [.floor], keys: [Key(0, at(18.4)), Key(0.5, at(11.5)), Key(1, at(4.6))],
                    tempo: Tempo(out: 2, hold: 0.3, back: 1.2, rest: 0.5), muscles: ["chest": 1, "triceps": 0.85, "shoulders": 0.6, "abs": 0.5], work: .back,
                    marks: [Mark("One line from head to heels", .hip, .left, 42), Mark("Belly and glutes tight", .waist, .left, 72), Mark("Elbows angled back", .elbow, .right, 87)],
                    frame: Crop(-166, -10, 224, 158), card: Crop(-156, -8, 196, 100), grip: .open,
                    settle: { line(&$0, toes: P3(-132, 16, 6)) })
    }()

    private static let plank: Move = {
        let reach = Reach(foot: -72, wrist: P3(26, 4.6, 14), elbow: P3(-0.4, -1, 0), hand: P3(1, -0.08, 0))
        func at(_ deg: Double) -> Pose { Pose(hip: .zero, neck: 82, turn: deg, left: reach) }
        return Move(id: "plank", view: .side, tools: [.floor], keys: [Key(0, at(8.6)), Key(1, at(9.1))],
                    tempo: Tempo(out: 2, hold: 0.2, back: 2, rest: 0.2), muscles: ["abs": 1, "obliques": 0.75, "glutes": 0.55, "shoulders": 0.45], work: .hold,
                    marks: [Mark("One line from head to heels", .waist, .right, 92), Mark("Squeeze the glutes", .hip, .left, 37), Mark("Elbows under the shoulders", .elbow, .right, 62)],
                    frame: Crop(-166, -10, 224, 150), card: Crop(-156, -10, 204, 84), grip: .open,
                    settle: { line(&$0, toes: P3(-132, 16, 6)) })
    }()

    /// Front view: the path of the arms and the level body are visible here.
    private static let overheadPress: Move = {
        func pose(_ wrist: P3, _ elbow: P3, _ lift: Double) -> Pose {
            Pose(hip: P3(0, 92.6, 0), neck: 2, scapula: P2(0, lift), left: Reach(ankle: P3(0, 8, 13), knee: P3(1, 0, 0.1), wrist: wrist, elbow: elbow, hand: P3(0, 1, 0)))
        }
        return Move(id: "overhead_press", view: .front, tools: [.floor, .dumbbells(end: false)], keys: [
            Key(0, pose(P3(10, 147, 38), P3(0.35, -1, 0.45), 0)), Key(0.4, pose(P3(8, 169, 44), P3(0.2, -0.8, 0.8), 1)),
            Key(0.75, pose(P3(4, 190, 36), P3(0.1, -0.35, 1), 3)), Key(1, pose(P3(0, 204.6, 22), P3(0, -0.2, 1), 4.5)),
        ], tempo: Tempo(out: 1.3, hold: 0.5, back: 2.2, rest: 0.5), muscles: ["shoulders": 1, "triceps": 0.75, "traps": 0.5], work: .out, marks: [
            Mark("Wrists over elbows", .wrist, .left, 175), Mark("Ribs down, belly tight", .waist, .left, 110), Mark("Feet hip width", .toes, .left, 15),
        ], frame: Crop(-142, -6, 284, 232), card: Crop(-62, -4, 124, 222))
    }()

    private static let lateralRaise: Move = {
        let reach = Reach(ankle: P3(0, 8, 11), knee: P3(1, 0, 0.1), elbow: P3(-0.7, 0.55, 0.1))
        func at(_ deg: Double, _ lift: Double) -> Pose { Pose(hip: P3(0, 92.6, 0), neck: 2, scapula: P2(0, lift), turn: deg, left: reach) }
        return Move(id: "lateral_raise", view: .front, tools: [.floor, .dumbbells(end: true)], keys: [Key(0, at(9, 0)), Key(0.5, at(48, 0.4)), Key(1, at(86, 1))],
                    tempo: Tempo(out: 1.2, hold: 0.5, back: 2.2, rest: 0.4), muscles: ["shoulders": 1, "traps": 0.45], work: .out,
                    marks: [Mark("Elbows lead", .elbow, .left, 164), Mark("Away from the ears", .shoulder, .right, 164), Mark("The body stays still", .waist, .left, 49)],
                    frame: Crop(-132, -6, 264, 230), card: Crop(-84, -4, 168, 188),
                    settle: { p in
                        let s = p.trunk.shoulder, a = p.turn * .pi / 180, d = simd_normalize(P3(0.2, -cos(a), sin(a)))
                        // The elbow turns outwards on the way up, so hand and elbow arrive level at the shoulder.
                        p.left.elbow.y = 0.55 * max(0, cos(a))
                        p.left.wrist = s + d * 54.5
                        p.left.hand = d
                    })
    }()

    /// The upper arm stays at the ribs, only the forearm turns.
    static func forearm(_ p: inout Pose, forward: Double, out: Double) {
        let t = p.trunk, elbow = t.shoulder - t.up * (Build.upperArm * 0.985) + t.front * forward + P3(0, 0, 1.5)
        let reach = simd_normalize(elbow - t.shoulder) * Build.upperArm + t.shoulder, a = p.turn * .pi / 180
        let d = simd_normalize(P3(sin(a), -cos(a), out))
        p.left.wrist = reach + d * Build.forearm
        p.left.elbow = reach - (t.shoulder + p.left.wrist) / 2
        p.left.hand = d
    }

    private static let tricepsPushdown: Move = {
        let reach = Reach(ankle: P3(0, 8, 10), knee: P3(1, 0, 0.1))
        func at(_ deg: Double) -> Pose { Pose(hip: P3(-5, 91.6, 0), pelvis: 8, spine: 9, neck: 4, turn: deg, left: reach) }
        return Move(id: "triceps_pushdown", view: .side, tools: [.floor, .pushdown], keys: [Key(0, at(108)), Key(0.5, at(62)), Key(1, at(16))],
                    tempo: Tempo(out: 1.1, hold: 0.6, back: 2, rest: 0.4), muscles: ["triceps": 1, "forearms": 0.35], work: .out,
                    marks: [Mark("Elbows stay at the ribs", .elbow, .left, 112), Mark("Shoulders down", .shoulder, .left, 142), Mark("Feet hip width", .toes, .left, 7)],
                    frame: Crop(-84, -8, 172, 220), card: Crop(-44, 4, 104, 204),
                    settle: { forearm(&$0, forward: 2, out: -0.06) })
    }()
}
