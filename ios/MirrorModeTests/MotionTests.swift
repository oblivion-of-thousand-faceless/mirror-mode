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

    @Test(arguments: ids) func feetStayPlanted(_ id: String) throws {
        let move = try #require(Move.all[id]), first = Joints(move.pose(0))
        for p in Self.steps {
            let j = Joints(move.pose(p))
            #expect(simd_distance(j.legL.end, first.legL.end) < 0.01 && simd_distance(j.legR.tip, first.legR.tip) < 0.01, "\(id) \(p)")
        }
    }

    @Test(arguments: ids) func jointsStayHuman(_ id: String) throws {
        let move = try #require(Move.all[id])
        for p in Self.steps {
            let pose = move.pose(p), j = Joints(pose)
            for (l, name) in [(j.armL, "elbow"), (j.legL, "knee")] {
                let a = Joints.angle(l)
                #expect(a > 30 && a < 179.5, "\(id) \(name) \(a) at \(p)")
            }
            // Knees bend forward, the back leans but does not fold, the shin stays within the reach of an ankle.
            let line = j.legL.end - j.legL.root, bend = j.legL.mid - (j.legL.root + line * 0.5)
            #expect(simd_dot(bend, P3(1, 0.4, 0)) > -0.5, "\(id) knee bends backwards at \(p)")
            #expect(abs(pose.spine) < 45 && abs(pose.spine - pose.pelvis) < 20)
            if move.view == .side, pose.foot == 0 {
                let shin = j.legL.mid - j.legL.end
                #expect(atan2(shin.x, shin.y) * 180 / .pi < 40, "\(id) ankle at \(p)")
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

    @Test func rowKeepsBothHandsOnOneHandleAndFollowsTheCable() throws {
        let move = try #require(Move.all["seated_row"])
        var distance = -Double.infinity
        for p in Self.steps {
            let j = Joints(move.pose(p))
            #expect(abs(simd_distance(j.armL.end, j.armR.end) - 9) < 0.01)
            let d = simd_distance((j.armL.end + j.armR.end) / 2, Equipment.pulley)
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
