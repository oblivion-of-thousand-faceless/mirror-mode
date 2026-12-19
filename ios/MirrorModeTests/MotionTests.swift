import Foundation
import simd
import Testing
@testable import MirrorMode

/// Checks every move between its key poses too, not only on them.
@Suite("Moving figure")
struct MotionTests {
    static let ids = Move.all.keys.sorted()
    private static let steps = (0...240).map { Double($0) / 240 }
    private func limbs(_ j: Joints) -> [(Joints.Limb, Double, Double)] {
        [(j.armL, Build.upperArm, Build.forearm), (j.armR, Build.upperArm, Build.forearm), (j.legL, Build.thigh, Build.shin), (j.legR, Build.thigh, Build.shin)]
    }

    @Test(arguments: ids) func limbsKeepTheirLengthAndReachTheirTargets(_ id: String) throws {
        let move = try #require(Move.all[id])
        for p in Self.steps {
            let j = Joints(move.pose(p))
            #expect(!j.clamped, "\(id) reaches too far at \(p)")
            for (l, a, b) in limbs(j) {
                #expect(abs(simd_distance(l.root, l.mid) - a) < 0.01 && abs(simd_distance(l.mid, l.end) - b) < 0.01)
            }
        }
    }

    /// What touches the floor, a bench, a bar or a pivot does not slide.
    @Test(arguments: ids) func contactsDoNotMove(_ id: String) throws {
        let move = try #require(Move.all[id])
        func points(_ p: Double) -> [P3] {
            let j = Joints(move.pose(p)), feet = [j.legL.end, j.legL.tip, j.legR.end, j.legR.tip]
            switch id {
            case "leg_press": return []
            case "leg_curl": return [j.legL.mid, j.hip] // the knee at the pivot, the hips on the seat
            case "pull_up": return [j.armL.end, j.armR.end]
            case "push_up", "plank": return feet + [j.armL.end, j.armR.end]
            case "dumbbell_row": return feet + [j.armR.end]
            case "calf_raise":
                // The ball of the foot: 13 in front of the ankle and 8 below it, turned with the foot.
                let a = move.pose(p).left.foot * .pi / 180
                return [j.legL.end + P3(13 * cos(a) + 8 * sin(a), 13 * sin(a) - 8 * cos(a), 0), j.armR.end]
            default: return feet
            }
        }
        let first = points(0)
        for p in Self.steps { for (a, b) in zip(points(p), first) { #expect(simd_distance(a, b) < 0.05, "\(id) slides at \(p)") } }
    }

    @Test(arguments: ids) func jointsStayHuman(_ id: String) throws {
        let move = try #require(Move.all[id])
        for p in Self.steps {
            let pose = move.pose(p), j = Joints(pose)
            for (l, name) in [(j.armL, "elbow"), (j.legL, "knee"), (j.armR, "far elbow"), (j.legR, "far knee")] {
                let a = Joints.angle(l)
                #expect(a > 30 && a < 179.5, "\(id) \(name) \(a) at \(p)")
            }
            #expect(abs(pose.spine - pose.pelvis) < 20, "\(id) the back folds at \(p)")
            // Knees bend to the front of the thigh, seen from the pelvis.
            for l in [j.legL, j.legR] {
                let line = simd_normalize(l.end - l.root), bend = l.mid - l.root - line * simd_dot(l.mid - l.root, line)
                let front = simd_cross(P3(0, 0, 1), line) // forward when standing
                #expect(simd_dot(bend, front) > -0.6, "\(id) knee bends backwards at \(p)")
            }
        }
    }

    /// Labels and lines stay off the head, the arms, the equipment and each other, on narrow and wide phones.
    @Test(arguments: ids) func marksAreReadable(_ id: String) throws {
        let move = try #require(Move.all[id])
        #expect((1...3).contains(move.marks.count) && Set(move.marks.map(\.id)).count == move.marks.count)
        for width in [350.0, 362, 400] {
            for i in 0...40 {
                let scene = FigureScene(move: move, position: Double(i) / 40, effort: 1)
                #expect(MarkLayout(scene: scene, size: CGSize(width: width, height: move.height(for: width))).faults() == [], "\(id) at \(i), width \(width)")
            }
        }
    }

    @Test(arguments: ids) func theLoopClosesAndNeverJumps(_ id: String) throws {
        let move = try #require(Move.all[id]), frame = 1.0 / 60
        var last = Joints(move.pose(move.phase(0).position)), effort = move.phase(0).effort
        let n = Int((move.tempo.total * 2 / frame).rounded())
        for i in 1...n {
            let now = move.phase(Double(i) * frame), j = Joints(move.pose(now.position))
            for (a, b) in [(j.armL.end, last.armL.end), (j.armL.mid, last.armL.mid), (j.legL.mid, last.legL.mid), (j.crown, last.crown)] {
                #expect(simd_distance(a, b) < 3.2, "\(id) jumps at \(Double(i) * frame)")
            }
            #expect(abs(now.effort - effort) < 0.08, "\(id) glow jumps at \(Double(i) * frame)")
            (last, effort) = (j, now.effort)
        }
    }

    @Test func gobletStaysOnTheChestAndTheSquatIsDeep() throws {
        let move = try #require(Move.all["goblet_squat"])
        func gap(_ p: Double) -> Double { let j = Joints(move.pose(p)), up = simd_normalize(j.neck - j.waist); return simd_dot((j.armL.end + j.armR.end) / 2 - j.neck, P3(up.y, -up.x, 0)) }
        for p in Self.steps { #expect(abs(gap(p) - 18.5) < 0.01) }
        let low = Joints(move.pose(1))
        #expect(low.hip.y < low.legL.mid.y, "hips below the knees")
        for p in Self.steps {
            // The weight of body and dumbbell stays over the foot.
            let j = Joints(move.pose(p)), centre = j.hip.x * 0.42 + j.neck.x * 0.43 + j.legL.mid.x * 0.15
            #expect(centre > -6 && centre < 15, "falls over at \(p): \(centre)")
        }
    }

    @Test func pressGoesStraightUpWithElbowsUnderTheWeights() throws {
        let move = try #require(Move.all["overhead_press"])
        var y = -Double.infinity
        for p in Self.steps {
            let a = Joints(move.pose(p)).armL, f = simd_normalize(a.end - a.mid)
            #expect(a.end.y >= y - 0.01, "the weight goes down at \(p)")
            #expect(acos(f.y) * 180 / .pi < 27, "forearm leans \(acos(f.y) * 180 / .pi) at \(p)")
            y = a.end.y
        }
        #expect(Joints.angle(Joints(move.pose(1)).armL) > 150, "arms are long at the top")
    }

    @Test func barsTakeARealPath() throws {
        let squat = try #require(Move.all["back_squat"]), lift = try #require(Move.all["romanian_deadlift"]), press = try #require(Move.all["bench_press"])
        for p in Self.steps {
            let bar = Equipment.backBar(squat.pose(p))
            #expect(bar.x > 1 && bar.x < 11, "the bar leaves the middle of the foot at \(p): \(bar.x)")

            let pose = lift.pose(p), j = Joints(pose), hand = Equipment.handBar(pose)
            let (a, b) = hand.y > j.legL.mid.y ? (j.legL.root, j.legL.mid) : (j.legL.mid, j.legL.end)
            let leg = a.x + (b.x - a.x) * (a.y - hand.y) / (a.y - b.y)
            #expect(hand.x > 1 && hand.x < 14, "the bar leaves the middle of the foot at \(p): \(hand.x)")
            #expect(hand.x - leg > 6 && hand.x - leg < 14, "the bar is \(hand.x - leg) from the leg at \(p)")
        }
        // Bench: over the lower chest at the bottom, over the shoulders at the top, elbows about 45 degrees from the body.
        let low = Joints(press.pose(1)), high = Joints(press.pose(0)), up = low.armL.mid - low.armL.root
        #expect(Equipment.handBar(press.pose(1)).x > Equipment.handBar(press.pose(0)).x + 8)
        #expect(abs(high.armL.end.x - high.armL.root.x) < 6)
        let flare = atan2(up.z, up.x) * 180 / .pi
        #expect(flare > 30 && flare < 62, "elbows at \(flare) degrees")
    }

    private func lean(_ l: Joints.Limb) -> Double { acos(max(-1, min(1, abs(simd_normalize(l.end - l.mid).y)))) * 180 / .pi }

    /// With a leaning forearm the weight pulls on the wrist and the elbow.
    @Test(arguments: ["bench_press", "dumbbell_bench_press", "push_up", "overhead_press"]) func forearmsCarryTheWeightUpright(_ id: String) throws {
        let move = try #require(Move.all[id]), deepest = id == "overhead_press" ? 0.0 : 1.0
        let angle = lean(Joints(move.pose(deepest)).armL)
        #expect(angle < (id == "push_up" ? 32 : 8), "\(id) forearm leans \(angle) at the bottom")
    }

    @Test func theBarTouchesTheChest() throws {
        let scene = FigureScene(move: try #require(Move.all["bench_press"]), position: 1, effort: 1), chain = scene.trunkChain(), bar = Equipment.handBar(scene.pose)
        // Height of the drawn chest right under the bar, between the two nearest points of its outline.
        let chest = try #require(SideArt.trunk.first { $0.kind == .base && $0.name == "trunk" })
        let heights = [chest.a, chest.b].flatMap { edge in
            zip(edge, edge.dropFirst()).compactMap { p, q -> Double? in
                let (p, q) = (chain(p), chain(q)), t = (bar.x - p.x) / (q.x - p.x)
                return t >= 0 && t <= 1 ? p.y + (q.y - p.y) * t : nil
            }
        }
        let gap = bar.y - (try #require(heights.max()))
        #expect(gap > 0 && gap < 2.5, "the middle of the bar is \(gap) above the chest")
    }

    @Test func pushUpEndsWithStraightArms() throws {
        let elbow = Joints.angle(Joints(try #require(Move.all["push_up"]).pose(0)).armL)
        #expect(elbow > 170, "elbow at \(elbow) at the top")
    }

    /// The knees bend a little on the way down and do not straighten again under the load.
    @Test func deadliftKneesDoNotPump() throws {
        let move = try #require(Move.all["romanian_deadlift"])
        let knees = Self.steps.map { Joints.angle(Joints(move.pose($0)).legL) }
        let deepest = try #require(knees.min()), end = try #require(knees.last)
        #expect(end - deepest < 2.5, "the knee goes from \(deepest) back to \(end)")
    }

    @Test func legPressStopsBeforeTheHipsRoll() throws {
        let move = try #require(Move.all["leg_press"])
        let angles = Self.steps.map { Joints.angle(Joints(move.pose($0)).legL) }
        #expect(abs((angles.min() ?? 0) - 90) < 3, "deepest knee \(angles.min() ?? 0)")
        #expect((angles.max() ?? 180) < 170, "the knees do not lock")
    }

    @Test func theChinPassesTheBar() throws {
        let scene = FigureScene(move: try #require(Move.all["pull_up"]), position: 1, effort: 1), chain = scene.trunkChain()
        // The lowest point in front of the neck is the chin. Seen from the side, also when the picture is from behind.
        let side = BoneChain(rest: chain.rest, now: [scene.joints.hip, scene.joints.waist, scene.joints.neck, scene.joints.crown].map { P2($0.x, $0.y) }, soft: chain.soft)
        let chin = try #require(SideArt.head.map { side($0) }.filter { $0.x > scene.joints.neck.x + 4 }.map(\.y).min())
        #expect(chin > Equipment.pullUpBar + 1.6, "chin at \(chin)")
    }

    /// Every label must be true for the picture it stands on. A label without a rule here fails.
    @Test(arguments: ids) func marksTellTheTruth(_ id: String) throws {
        let move = try #require(Move.all[id]), start = Joints(move.pose(0))
        for mark in move.marks {
            for p in Self.steps {
                let pose = move.pose(p), j = Joints(pose), t = pose.trunk, arm = j.armL, leg = j.legL, top = p == 1
                let straight = abs(pose.spine - pose.pelvis) < 15
                let ok: Bool? = switch mark.id {
                case "Steady back", "Long, steady back", "Ribs down, belly tight", "Belly tight, no swing", "Belly and glutes tight", "Chest tall", "Back against the pad": straight
                case "One line from head to heels": abs(pose.spine - pose.pelvis) < 1 && Joints.angle(leg) > 170
                case "No arch in the lower back": !top || abs(pose.spine - pose.pelvis) < 3
                case "Squeeze the glutes": mark.anchor == .hip && (move.muscles["glutes"] ?? 0) > 0.4
                case "Stand tall": abs(pose.spine) < 5
                case "Shoulders over the hips": abs(t.shoulder.x - j.hip.x) < 8
                case "The trunk stays still", "The body stays still": abs(pose.spine - move.pose(0).spine) < 8 && simd_distance(j.hip, start.hip) < 0.1
                case "Hips stay on the pad", "Hips stay on the seat": simd_distance(j.hip, start.hip) < 0.1
                case "Chin slightly tucked": !top || pose.neck > pose.spine + 8
                case "Wrists above the elbows", "Wrists over elbows": arm.end.y > arm.mid.y && lean(arm) < 20
                case "Straight wrists": simd_dot(simd_normalize(arm.tip - arm.end), simd_normalize(arm.end - arm.mid)) > 0.99
                case "Shoulder blades together": pose.scapula.x < 0
                case "Shoulders down": pose.scapula.y <= 0
                case "Away from the ears": !top || pose.scapula.y <= 1
                case "Elbows point down": arm.mid.y < arm.end.y - 10
                case "Elbows under the shoulders": abs(arm.mid.x - arm.root.x) < 5
                case "Elbows angled back": p < 0.5 || arm.mid.x < arm.root.x - 5
                case "Elbows stay at the ribs", "Elbows beside the ribs": simd_distance(arm.mid, start.armL.mid) < 0.2 && abs(arm.mid.z - arm.root.z) < 6
                case "Elbows close to the sides": arm.mid.z < Build.shoulderHalf + 9
                case "Elbows lead": arm.mid.y > arm.end.y - 0.5
                case "Elbows towards the ribs", "Elbows pull, not the hands": !top || arm.mid.y < arm.root.y - 8
                case "Elbow towards the hip": !top || simd_distance(arm.mid, j.hip) < simd_distance(start.armL.mid, j.hip) - 10
                case "Knees follow the toes", "Knee follows the toes": abs(leg.mid.z - leg.end.z) < 10
                case "Knees barely bend": Joints.angle(leg) > 140
                case "Knees almost straight": (155...175).contains(Joints.angle(leg))
                case "Knees soft": (115...170).contains(Joints.angle(leg))
                case "Knee level with the pivot": simd_distance(leg.mid, start.legL.mid) < 0.1
                case "Bar close to the legs": abs(Equipment.handBar(pose).x - leg.mid.x) < 24 // measured exactly in barsTakeARealPath
                case "Whole foot on the floor", "Feet flat", "Press through the whole foot", "Weight on the front foot": leg.tip.y == leg.end.y && abs(leg.end.y - Build.ankle) < 0.01
                case "Press with the whole foot": simd_distance(simd_normalize(leg.tip - leg.end), simd_normalize(start.legL.tip - start.legL.end)) < 0.01
                case "Press near the big toe": abs(leg.end.y - start.legL.end.y) < 14 && simd_length(leg.tip - leg.end) > 13
                case "Feet hip width": abs(leg.end.z - Build.hipHalf) < 5
                default: nil
                }
                guard let ok else { Issue.record("no rule for \(mark.id)"); break }
                #expect(ok, "\(id): \(mark.id) is not true at \(p)")
                if !ok { break }
            }
        }
    }

    @Test func curlsMoveOnlyTheForearm() throws {
        for id in ["biceps_curl", "triceps_pushdown"] {
            let move = try #require(Move.all[id]), first = Joints(move.pose(0)).armL.mid
            for p in Self.steps { #expect(simd_distance(Joints(move.pose(p)).armL.mid, first) < 0.2, "\(id) elbow drifts at \(p)") }
        }
    }

    @Test func pushUpIsOneLine() throws {
        for id in ["push_up", "plank"] {
            let move = try #require(Move.all[id])
            for p in Self.steps {
                let j = Joints(move.pose(p)), a = P3(j.legL.end.x, j.legL.end.y, 0), d = simd_normalize(j.neck - a), h = j.hip - a
                #expect(simd_length(h - d * simd_dot(h, d)) < 3, "\(id) hips leave the line at \(p)")
            }
        }
    }

    @Test func breathingFollowsTheEffort() throws {
        let press = try #require(Move.all["overhead_press"]), squat = try #require(Move.all["goblet_squat"]), plank = try #require(Move.all["plank"])
        #expect(press.breath(0.2).key == "Breathe out" && press.breath(press.tempo.total - 0.6).key == "Breathe in")
        #expect(squat.breath(0.2).key == "Breathe in" && squat.breath(squat.tempo.out + squat.tempo.hold + 0.1).key == "Breathe out")
        #expect(plank.breath(1).key == "Keep breathing")
    }

    @Test func theWholeCatalogueHasAFigure() {
        #expect(Move.all.count == 20)
    }

    @Test func rowKeepsBothHandsOnOneHandleAndFollowsTheCable() throws {
        let move = try #require(Move.all["seated_row"])
        var distance = -Double.infinity
        for p in Self.steps {
            let j = Joints(move.pose(p))
            #expect(abs(simd_distance(j.armL.end, j.armR.end) - 9) < 0.01)
            let d = simd_distance((j.armL.end + j.armR.end) / 2, Equipment.rowPulley)
            #expect(d >= distance - 0.01, "the cable goes slack at \(p)")
            distance = d
        }
        let end = Joints(move.pose(1))
        #expect(end.armL.mid.x < end.armL.root.x - 5, "the elbow passes the ribs")
    }
}

@Suite("Workout contract")
struct WorkoutTests {
    @Test func decodesAndOldPlansStillWork() throws {
        let json = #"{"id":"p","date":"2026-12-19","area":"training","title":"Upper body","target":null,"why":null,"when":null,"isMain":true,"status":"open","note":null,"workout":{"minutes":40,"warmup":null,"exercises":[{"move":"new_move","name":"New","equipment":"Bar","muscle":"chest","secondary":[],"sets":3,"repsLow":6,"repsHigh":8,"seconds":null,"perSide":false,"restSec":90,"weightKg":12.5,"weightPer":"hand","effort":null,"last":null,"setup":"","steps":[],"watch":[]}]}}"#
        let item = try Wire.decoder.decode(PlanItem.self, from: Data(json.utf8)), e = try #require(item.workout?.exercises.first)
        #expect(e.weightPer == .hand && e.repsHigh == 8 && Move.all[e.move] == nil)
        let old = json.replacingOccurrences(of: #","workout":\{.*\}"#, with: "}", options: .regularExpression)
        #expect(try Wire.decoder.decode(PlanItem.self, from: Data(old.utf8)).workout == nil)
    }

    /// The server's own example of a day with a workout.
    @Test func serverWorkoutExample() throws {
        final class Token {}
        let url = try #require(Bundle(for: Token.self).url(forResource: "today-workout", withExtension: "json", subdirectory: "Fixtures"))
        let today = try Wire.decoder.decode(Today.self, from: Data(contentsOf: url))
        let exercises = today.items.compactMap(\.workout).flatMap(\.exercises)
        #expect(exercises.count >= 3)
        for e in exercises {
            #expect(Move.all[e.move] != nil, "no figure for \(e.move)")
            #expect(!e.name.isEmpty && !e.setup.isEmpty && !e.steps.isEmpty && (e.repsLow != nil) != (e.seconds != nil))
        }
        #expect("One. Two is here! Three?".sentences.count == 3)
    }

    @Test func doseAndRest() {
        var e = DemoData.exercise("overhead_press", sets: 3, reps: 6...8, rest: 90)
        #expect(e.dose.hasPrefix("3 × 6") && e.dose.hasSuffix("8") && e.rest.hasPrefix("1:30"))
        e.repsHigh = 6
        #expect(e.dose == "3 × 6")
        (e.repsLow, e.repsHigh, e.seconds, e.restSec) = (nil, nil, 40, 45)
        #expect(e.dose.contains("40") && e.rest.hasPrefix("45"))
        #expect(e.load == e.effort, "no invented weight")
    }
}
