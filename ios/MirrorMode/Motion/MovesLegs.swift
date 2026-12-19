import Foundation
import simd

/// Standing heights used by many moves.
enum Stand { static let hip = 92.4 }

extension Move {
    static let legs: [Move] = [gobletSquat, backSquat, romanianDeadlift, splitSquat, legPress, hipThrust, legCurl, calfRaise]

    /// Hands that hold a weight against the chest move with the chest and with nothing else.
    private static let gobletSquat: Move = {
        let reach = Reach(ankle: P3(0, 8, 14), knee: P3(1, 0, 0.35), elbow: P3(0.1, -1, 0.35), hand: P3(0.55, 0.8, -0.1))
        func pose(_ x: Double, _ y: Double, _ pelvis: Double, _ spine: Double, _ neck: Double) -> Pose { Pose(hip: P3(x, y, 0), pelvis: pelvis, spine: spine, neck: neck, left: reach) }
        return Move(id: "goblet_squat", view: .side, tools: [.floor, .goblet],
                    keys: [Key(0, pose(-1, 92.3, 2, 3, 2)), Key(0.35, pose(-12, 78, 19, 15, 6)), Key(0.7, pose(-19.5, 58, 28, 24, 9)), Key(1, pose(-20.5, 43, 27, 26, 11))],
                    tempo: Tempo(out: 2.4, hold: 0.5, back: 1.3, rest: 0.6), muscles: ["quads": 1, "glutes": 0.85], work: .back,
                    marks: [Mark("Elbows point down", .elbow, .right, 90), Mark("Knees follow the toes", .knee, .right, 45), Mark("Whole foot on the floor", .toes, .right, 5)],
                    frame: Crop(-80, -8, 160, 194), card: Crop(-54, -6, 104, 188),
                    settle: { p in
                        let t = p.trunk
                        var w = t.neck - t.up * 13.5 + t.front * 18.5
                        w.z = 4.5
                        p.left.wrist = w
                    })
    }()

    private static let backSquat: Move = {
        let reach = Reach(ankle: P3(0, 8, 15), knee: P3(1, 0, 0.35), elbow: P3(-0.55, -1, 0.1), hand: P3(-0.5, 0.85, 0))
        func pose(_ x: Double, _ y: Double, _ pelvis: Double, _ spine: Double, _ neck: Double) -> Pose { Pose(hip: P3(x, y, 0), pelvis: pelvis, spine: spine, neck: neck, scapula: P2(-2, 0), left: reach) }
        return Move(id: "back_squat", view: .side, tools: [.floor, .safety(from: -34, to: 40), .barBack],
                    keys: [Key(0, pose(4, 92.2, 7, 12, 2)), Key(0.35, pose(-6, 79, 26, 30, 8)), Key(0.7, pose(-15, 60, 36, 41, 14)), Key(1, pose(-18, 45, 38, 45, 16))],
                    tempo: Tempo(out: 2.4, hold: 0.4, back: 1.5, rest: 0.7), muscles: ["quads": 1, "glutes": 0.9, "lower_back": 0.5], work: .back,
                    marks: [Mark("Steady back", .waist, .left, 86), Mark("Knees follow the toes", .knee, .right, 46), Mark("Whole foot on the floor", .toes, .right, 13)],
                    frame: Crop(-96, -8, 192, 194), card: Crop(-58, -6, 112, 188),
                    settle: { p in
                        // Thumbs around the bar, the bar on the muscle below the neck.
                        let bar = Equipment.backBar(p)
                        p.left.wrist = P3(bar.x, bar.y, 0) - simd_normalize(p.left.hand) * 5 + P3(0, 0, 34)
                    })
    }()

    private static let romanianDeadlift: Move = {
        let reach = Reach(ankle: P3(0, 8, 10), knee: P3(1, 0, 0), elbow: P3(-1, 0, 0.3), hand: P3(0, -1, 0))
        func pose(_ x: Double, _ y: Double, _ pelvis: Double, _ spine: Double, _ neck: Double) -> Pose { Pose(hip: P3(x, y, 0), pelvis: pelvis, spine: spine, neck: neck, scapula: P2(-1, 0), left: reach) }
        return Move(id: "romanian_deadlift", view: .side, tools: [.floor, .barHands],
                    keys: [Key(0, pose(-3, 92, 3, 4, 2)), Key(0.35, pose(-10, 90.5, 26, 27, 22)), Key(0.7, pose(-18, 88.5, 50, 53, 46)), Key(1, pose(-22, 87, 64, 69, 60))],
                    tempo: Tempo(out: 2.5, hold: 0.4, back: 1.7, rest: 0.6), muscles: ["hamstrings": 1, "glutes": 0.85, "lower_back": 0.6, "forearms": 0.35], work: .back,
                    marks: [Mark("Long, steady back", .waist, .left, 105), Mark("Knees barely bend", .knee, .right, 50), Mark("Bar close to the legs", .wrist, .right, 75)],
                    frame: Crop(-84, -8, 168, 194), card: Crop(-56, -6, 112, 188),
                    settle: { p in
                        // Arms hang, and the bar slides along the front of the legs.
                        let s = p.trunk.shoulder, j = Joints(p)
                        let (h, k, a) = (j.legL.root, j.legL.mid, j.legL.end)
                        var y = s.y - 61
                        for _ in 0..<12 {
                            let t = y > k.y ? (h, k, (h.y - y) / (h.y - k.y)) : (k, a, (k.y - y) / (k.y - a.y))
                            let over = max(0, min(1, (y - k.y + 8) / 16)) // thicker above the knee than below it
                            let x = t.0.x + (t.1.x - t.0.x) * max(0, min(1, t.2)) + 8.5 + 3.5 * over
                            let reach = 61.0 * 61 - (s.x - x) * (s.x - x) - 9 // a little outwards
                            y = s.y - reach.squareRoot()
                            p.left.wrist = P3(x, y, 0)
                        }
                        let bar = p.left.wrist, down = simd_normalize(P3(bar.x, bar.y, 21.5) - s)
                        p.left.wrist = P3(bar.x, bar.y, 21.5) - down * 5
                        p.left.hand = down
                    })
    }()

    private static let splitSquat: Move = {
        let front = Reach(ankle: P3(27, 8, 9), knee: P3(1, 0.3, 0), elbow: P3(-1, 0, 0.2), hand: P3(0.1, -1, 0))
        var back = front
        back.ankle = P3(-40, 15.6, 9)
        back.foot = -58
        back.knee = P3(0.6, -1, 0)
        func pose(_ x: Double, _ y: Double) -> Pose { Pose(hip: P3(x, y, 0), pelvis: 3, spine: 4, neck: 2, left: front, right: back) }
        return Move(id: "split_squat", view: .side, tools: [.floor], keys: [Key(0, pose(-5, 83)), Key(0.5, pose(-6, 68)), Key(1, pose(-7, 53))],
                    tempo: Tempo(out: 2, hold: 0.4, back: 1.3, rest: 0.5), muscles: ["quads": 1, "glutes": 0.85], work: .back,
                    marks: [Mark("Shoulders over the hips", .shoulder, .left, 117), Mark("Knee follows the toes", .knee, .right, 57), Mark("Weight on the front foot", .toes, .right, 27)],
                    frame: Crop(-102, -8, 198, 192), card: Crop(-58, -6, 108, 178),
                    settle: { p in
                        let s = p.trunk.shoulder
                        p.left.wrist = s + P3(3, -56, 4)
                        p.right?.wrist = s + P3(3, -56, 4)
                    })
    }()

    private static let legPress: Move = {
        let sled = simd_normalize(P3(0.74, 0.67, 0)) // the rails
        func pose(_ d: Double) -> Pose {
            let hip = P3(0, 40, 0), foot = hip + sled * d + P3(1, 2, 10)
            return Pose(hip: hip, pelvis: -50, spine: -45, neck: -32, left: Reach(ankle: foot, foot: 132, knee: P3(-0.6, 1, 0.12), wrist: P3(4, 38, 26), elbow: P3(-0.4, -1, 0.3), hand: P3(0.9, -0.2, 0)))
        }
        return Move(id: "leg_press", view: .side, tools: [.legPress], keys: [Key(0, pose(82)), Key(0.5, pose(70)), Key(1, pose(58))],
                    tempo: Tempo(out: 2.2, hold: 0.4, back: 1.3, rest: 0.5), muscles: ["quads": 1, "glutes": 0.75], work: .back,
                    marks: [Mark("Hips stay on the pad", .hip, .left, 34), Mark("Knees follow the toes", .knee, .left, 124), Mark("Press with the whole foot", .toes, .right, 124)],
                    frame: Crop(-92, -6, 208, 186), card: Crop(-66, 4, 150, 140))
    }()

    private static let hipThrust: Move = {
        func pose(_ x: Double, _ y: Double, _ pelvis: Double, _ spine: Double, _ neck: Double) -> Pose {
            Pose(hip: P3(x, y, 0), pelvis: pelvis, spine: spine, neck: neck, left: Reach(ankle: P3(38, 8, 12), knee: P3(0.2, 1, 0.1), elbow: P3(-0.3, -0.2, 1), hand: P3(1, -0.1, -0.2)))
        }
        return Move(id: "hip_thrust", view: .side, tools: [.floor, .bench(from: -84, to: -42, top: 41), .barHips],
                    keys: [Key(0, pose(-13, 29, -58, -62, -50)), Key(0.5, pose(-9.5, 41, -73, -75, -60)), Key(1, pose(-5, 52, -88, -88, -68))],
                    tempo: Tempo(out: 1.2, hold: 1, back: 1.9, rest: 0.4), muscles: ["glutes": 1, "hamstrings": 0.6, "quads": 0.4], work: .out,
                    marks: [Mark("Chin slightly tucked", .head, .left, 97), Mark("No arch in the lower back", .waist, .right, 67), Mark("Press through the whole foot", .toes, .right, 97)],
                    frame: Crop(-112, -8, 196, 158), card: Crop(-92, -6, 150, 112),
                    settle: { p in
                        let bar = Equipment.hipBar(p)
                        p.left.wrist = P3(bar.x - 6, bar.y + 0.5, 25)
                    })
    }()

    private static let legCurl: Move = {
        var p = Pose(hip: P3(0, 62, 0), pelvis: -12, spine: -16, neck: -6)
        p.left = Reach(ankle: .zero, foot: 60, knee: P3(0, 1, 0), wrist: P3(11, 66, 25), elbow: P3(-1, -0.3, 0.3), hand: P3(0.8, -0.5, 0))
        func at(_ deg: Double) -> Pose { var q = p; q.turn = deg; q.left.foot = 86 + deg; return q }
        return Move(id: "leg_curl", view: .side, tools: [.legCurl], keys: [Key(0, at(-13)), Key(0.5, at(-56)), Key(1, at(-100))],
                    tempo: Tempo(out: 1.2, hold: 0.6, back: 2.3, rest: 0.4), muscles: ["hamstrings": 1, "calves": 0.4], work: .out,
                    marks: [Mark("Back against the pad", .waist, .left, 82), Mark("Hips stay on the seat", .hip, .left, 52), Mark("Knee level with the pivot", .knee, .right, 92)],
                    frame: Crop(-96, -4, 222, 184), card: Crop(-52, 2, 144, 152),
                    settle: { p in
                        // The knee stays at the pivot of the machine, the heel travels on a circle around it.
                        let knee = p.hip + P3(Build.thigh, 0.5, Build.hipHalf), a = p.turn * .pi / 180
                        p.left.ankle = knee + P3(cos(a), sin(a), 0) * Build.shin
                        p.left.knee = P3(sin(-a), cos(a), 0)
                    })
    }()

    private static let calfRaise: Move = {
        // The ball of the foot is fixed on the edge; the foot turns around it.
        let top = 14.0, ball = P3(13, top, 0)
        var near = Reach(knee: P3(1, 0, 0), elbow: P3(-1, 0, 0.2), hand: P3(0.1, -1, 0))
        near.ankle.z = 9
        var wall = near
        wall.hand = P3(0.25, 1, 0)
        func at(_ deg: Double) -> Pose { Pose(hip: .zero, pelvis: 1, spine: 2, neck: 1, turn: deg, left: near, right: wall) }
        return Move(id: "calf_raise", view: .side, tools: [.floor, .step(x: 9, top: top), .wall(x: 50)], keys: [Key(0, at(17)), Key(0.5, at(-10)), Key(1, at(-38))],
                    tempo: Tempo(out: 1.1, hold: 0.9, back: 2.2, rest: 0.5), muscles: ["calves": 1], work: .out,
                    marks: [Mark("Stand tall", .waist, .left, 122), Mark("Knees almost straight", .knee, .left, 67), Mark("Press near the big toe", .toes, .left, 17)],
                    frame: Crop(-84, -8, 168, 222), card: Crop(-46, -6, 104, 212),
                    settle: { p in
                        let a = p.turn * .pi / 180, d = P2(-13, 8)
                        let ankle = ball + P3(d.x * cos(a) - d.y * sin(a), d.x * sin(a) + d.y * cos(a), 9)
                        p.left.foot = p.turn
                        p.left.ankle = ankle
                        p.right?.foot = p.turn
                        p.right?.ankle = ankle
                        p.hip = P3(8 - 1.5 + p.turn * 0.03, ankle.y + 84, 0)
                        let s = p.trunk.shoulder
                        p.left.wrist = s + P3(2, -56, 4)
                        p.right?.wrist = P3(41, 121, 20)
                    })
    }()
}
