import Foundation
import simd

extension Move {
    static let pull: [Move] = [latPulldown, pullUp, seatedRow, dumbbellRow, bicepsCurl]

    /// From behind: shoulder blades and the broad back muscle are visible here.
    private static let latPulldown: Move = {
        func pose(_ wrist: P3, _ lift: Double, _ elbow: P3) -> Pose {
            Pose(hip: P3(0, 57, 0), pelvis: -6, spine: -8, neck: -2, scapula: P2(-1, lift), left: Reach(ankle: P3(42, 14, 13), knee: P3(0.4, 1, 0.1), wrist: wrist, elbow: elbow, hand: P3(0, 1, 0)))
        }
        return Move(id: "lat_pulldown", view: .back, tools: [.floor, .pulldown], keys: [
            Key(0, pose(P3(10, 162, 35), 3.5, P3(0.2, -0.4, 1))), Key(0.5, pose(P3(13, 132, 37), 0, P3(0, -0.8, 1))), Key(1, pose(P3(16, 102, 37), -2, P3(-0.35, -1, 0.5))),
        ], tempo: Tempo(out: 1.3, hold: 0.5, back: 2.3, rest: 0.4), muscles: ["lats": 1, "upper_back": 0.75, "biceps": 0.6], work: .out, marks: [
            Mark("Elbows pull, not the hands", .elbow, .left, 107), Mark("Chest tall", .waist, .left, 72), Mark("Away from the ears", .shoulder, .right, 40),
        ], frame: Crop(-124, -6, 248, 218), card: Crop(-66, 6, 132, 178))
    }()

    private static let pullUp: Move = {
        // The bar does not move, the body does.
        func pose(_ hip: Double, _ x: Double, _ lift: Double, _ elbow: P3) -> Pose {
            Pose(hip: P3(x, hip, 0), pelvis: 4, spine: -3, neck: -3, scapula: P2(0, lift),
                 left: Reach(ankle: P3(x - 8, hip - 83.5, 5), foot: -50, knee: P3(1, 0, 0), wrist: P3(0, Equipment.pullUpBar - 5, 33), elbow: elbow, hand: P3(0, 1, 0)))
        }
        return Move(id: "pull_up", view: .back, tools: [.pullUpBar], keys: [
            Key(0, pose(97.6, -3, 4, P3(0.1, -0.4, 1))), Key(0.5, pose(120, -8, 0, P3(0, -0.7, 1))), Key(1, pose(152, -14, -2, P3(-0.2, -1, 0.55))),
        ], tempo: Tempo(out: 1.5, hold: 0.4, back: 2.5, rest: 0.5), muscles: ["lats": 1, "biceps": 0.7, "upper_back": 0.7, "forearms": 0.5], work: .out, marks: [
            Mark("Elbows towards the ribs", .elbow, .left, 186), Mark("Belly tight, no swing", .waist, .left, 136),
        ], frame: Crop(-132, -4, 264, 246), card: Crop(-64, 4, 128, 238))
    }()

    /// Side view: the upright back and the elbows passing the ribs are visible here.
    private static let seatedRow: Move = {
        func pose(_ spine: Double, _ blades: Double, _ wrist: P3) -> Pose {
            Pose(hip: P3(0, 52, 0), pelvis: spine * 0.5, spine: spine, neck: 2, scapula: P2(blades, 0),
                 left: Reach(ankle: P3(79, 41, 9), foot: 66, knee: P3(0.3, 1, 0.15), wrist: wrist, elbow: P3(-0.25, -1, 0.25), hand: P3(1, 0.05, -0.1)))
        }
        return Move(id: "seated_row", view: .side, tools: [.floor, .row], keys: [Key(0, pose(4, 5, P3(62, 91, 4.5))), Key(0.4, pose(2, 1, P3(44, 87, 4.5))), Key(1, pose(-2, -4, P3(1, 76, 4.5)))],
                    tempo: Tempo(out: 1.2, hold: 0.6, back: 2.2, rest: 0.4), muscles: ["upper_back": 1, "lats": 0.95, "biceps": 0.6], work: .out,
                    marks: [Mark("Shoulders down", .shoulder, .left, 111), Mark("The trunk stays still", .waist, .left, 51), Mark("Elbows close to the sides", .elbow, .left, 81)],
                    frame: Crop(-92, -6, 228, 178), card: Crop(-36, 18, 124, 128))
    }()

    private static let dumbbellRow: Move = {
        let hold = Reach(ankle: P3(6, 8, 12), knee: P3(1, 0, 0.1), wrist: P3(45, 50, 14), elbow: P3(-0.6, 0, 1), hand: P3(1, -0.2, 0))
        func pose(_ wrist: P3, _ elbow: P3, _ hand: P3) -> Pose {
            Pose(hip: P3(-14, 84, 0), pelvis: 66, spine: 73, neck: 70, left: Reach(ankle: P3(-6, 8, 14), knee: P3(1, 0, 0.1), wrist: wrist, elbow: elbow, hand: hand), right: hold)
        }
        return Move(id: "dumbbell_row", view: .side, tools: [.floor, .bench(from: 34, to: 96, top: 44), .dumbbellNear], keys: [
            Key(0, pose(P3(33, 44, 20), P3(-1, 0, 0.2), P3(0, -1, 0))), Key(0.5, pose(P3(23, 58, 21), P3(-1, 0.5, 0.1), P3(0, -1, 0))), Key(1, pose(P3(8, 74, 21), P3(-0.5, 1, 0), P3(0, -1, 0))),
        ], tempo: Tempo(out: 1.1, hold: 0.5, back: 2, rest: 0.4), muscles: ["upper_back": 1, "lats": 1, "biceps": 0.5], work: .out, marks: [
            Mark("Long, steady back", .waist, .left, 97), Mark("Elbow towards the hip", .elbow, .right, 82), Mark("Knees soft", .knee, .left, 47),
        ], frame: Crop(-92, -8, 204, 178), card: Crop(-58, -6, 148, 150))
    }()

    private static let bicepsCurl: Move = {
        let reach = Reach(ankle: P3(0, 8, 10), knee: P3(1, 0, 0.1))
        func at(_ deg: Double) -> Pose { Pose(hip: P3(-1, 92.3, 0), pelvis: 1, spine: 1, neck: 2, turn: deg, left: reach) }
        return Move(id: "biceps_curl", view: .side, tools: [.floor, .dumbbells(end: true)], keys: [Key(0, at(10)), Key(0.5, at(72)), Key(1, at(138))],
                    tempo: Tempo(out: 1.2, hold: 0.4, back: 2.2, rest: 0.4), muscles: ["biceps": 1, "forearms": 0.5], work: .out,
                    marks: [Mark("Shoulders down", .shoulder, .left, 146), Mark("Elbows beside the ribs", .elbow, .left, 111), Mark("Straight wrists", .wrist, .right, 106)],
                    frame: Crop(-92, -8, 184, 194), card: Crop(-48, -6, 96, 188),
                    settle: { forearm(&$0, forward: 2, out: 0.05) })
    }()
}
