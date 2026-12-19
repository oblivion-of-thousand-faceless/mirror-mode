import Foundation
import Testing
@testable import MirrorMode

@Suite("Guided session")
struct GuideTests {
    private let t0 = Date(timeIntervalSince1970: 1_800_000_000)
    private func at(_ s: Double) -> Date { t0.addingTimeInterval(s) }

    private func item(_ exercises: [PlannedExercise], warmup: String? = nil) -> PlanItem {
        PlanItem(id: "p", date: Day("2026-12-19")!, area: .training, title: "Gym", target: nil, why: nil, when: nil, isMain: true, status: .open, note: nil,
                 workout: Workout(minutes: 30, warmup: warmup, exercises: exercises))
    }
    private let press = DemoData.exercise("overhead_press", sets: 2, rest: 90), row = DemoData.exercise("seated_row", sets: 1, rest: 75), plank = DemoData.exercise("plank", sets: 2, rest: 60)

    @Test func goesThroughEverySetWithTheRightRest() throws {
        var s = try #require(GuidedSession(item([press, row], warmup: "Easy rowing")))
        #expect(s.phase == .warmup)
        s.setDone(t0)
        #expect(s.confirmed == 0, "a warm-up is not a set")
        s.begin()
        #expect(s.phase == .work && s.setNumber == 1)
        s.setDone(at(30))
        #expect(s.phase == .rest(from: at(30), until: at(120)) && s.setNumber == 2)
        s.setDone(at(31))
        #expect(s.confirmed == 1, "a second tap during the rest is not a set")
        s.tick(at(119), watching: true)
        #expect(s.isResting)
        s.tick(at(120), watching: true)
        #expect(s.phase == .work)
        s.setDone(at(150))
        #expect(s.current.exercise.move == "seated_row" && s.phase == .rest(from: at(150), until: at(240)), "the rest belongs to the exercise just done")
        s.addRest(30)
        #expect(s.phase == .rest(from: at(150), until: at(270)))
        s.skipRest(at(160))
        s.setDone(at(190))
        #expect(s.phase == .finished && s.confirmed == 3)
    }

    @Test func holdsRunOnlyWhileWatched() throws {
        var s = try #require(GuidedSession(item([plank])))
        #expect(s.phase == .ready)
        s.startHold(t0)
        #expect(s.phase == .hold(from: at(5), until: at(45)))
        s.setDone(at(2))
        #expect(s.phase == .ready && s.confirmed == 0, "stopped before it began")
        s.startHold(at(10))
        s.leave()
        s.tick(at(500), watching: true)
        #expect(s.phase == .ready && s.confirmed == 0, "a hold nobody watched does not count")
        s.startHold(at(500))
        s.tick(at(545), watching: true)
        #expect(s.confirmed == 1 && s.isResting)
        s.tick(at(605), watching: true)
        #expect(s.phase == .ready, "it never starts by itself")
        s.startHold(at(605))
        s.tick(at(700), watching: true)
        #expect(s.phase == .ready && s.confirmed == 1, "the app slept through the end")
    }

    @Test func aRestThatEndedAwayWaits() throws {
        var s = try #require(GuidedSession(item([plank])))
        s.startHold(t0)
        s.tick(at(45), watching: true)
        s.tick(at(105), watching: false)
        #expect(s.phase == .ready)
        s.startHold(at(200))
        s.tick(at(245), watching: true)
        #expect(s.phase == .finished)
    }

    @Test func skipAndUndo() throws {
        var s = try #require(GuidedSession(item([press, row])))
        s.setDone(t0)
        s.skipExercise()
        #expect(s.isResting && s.current.exercise.move == "seated_row", "the rest goes on")
        s.undoSet()
        #expect(s.confirmed == 0 && s.current.exercise.move == "overhead_press" && s.phase == .work && !s.current.skipped)
        s.hurts("seated_row")
        s.setDone(at(1)); s.skipRest(at(2)); s.setDone(at(3))
        #expect(s.phase == .finished && s.confirmed == 2)
        s.undoSet()
        #expect(s.phase == .work && s.setNumber == 2, "the last tap can be taken back at the end too")
        s.skipExercise()
        #expect(s.phase == .finished)
    }

    @Test func painCannotBeUndone() throws {
        var s = try #require(GuidedSession(item([press, row])))
        s.setDone(t0)
        s.hurts("overhead_press")
        #expect(s.isResting && s.current.exercise.move == "seated_row")
        s.undoSet()
        #expect(s.confirmed == 0 && s.current.exercise.move == "seated_row" && s.phase == .work)
        var lighter = press
        lighter.weightKg = 8
        _ = s.follow([lighter, row])
        #expect(s.current.exercise.move == "seated_row", "a new dose of the same move does not reopen it")
        _ = s.follow([row])
        _ = s.follow([press, row])
        #expect(s.current.exercise.move == "seated_row" && s.entries[0].hurts, "gone and back again: still out")
        s.hurts("seated_row")
        #expect(s.phase == .finished)
    }

    @Test func aRemovedExerciseNeverComesBack() throws {
        var s = try #require(GuidedSession(item([press, row, plank])))
        s.setDone(t0)
        let same = s.follow([press, row, plank])
        #expect(!same && s.isResting)
        let removed = s.follow([row, plank])
        #expect(removed)
        #expect(s.current.exercise.move == "seated_row" && s.isResting && s.confirmed == 1, "the rest runs on")
        #expect(!s.canUndo, "undo must not lead to it either")
        #expect(s.earlier.map(\.exercise.move) == ["overhead_press"])
        var heavier = row
        heavier.sets = 3
        s.skipRest(at(1)); s.setDone(at(2))
        #expect(s.canUndo, "an unchanged exercise can be taken back")
        let changed = s.follow([heavier])
        #expect(changed)
        #expect(s.entries.map(\.done) == [0], "sets of another dose are not counted for the new one")
        #expect(s.confirmed == 2)
        let gone = s.follow([])
        #expect(gone && s.phase == .finished && !s.canUndo && s.confirmed == 2)
        let again = s.follow([])
        #expect(!again)
        #expect(s.summary.contains(s.earlier[0].exercise.name))
    }

    @Test func survivesTheDisk() throws {
        var s = try #require(GuidedSession(item([press, plank])))
        s.setDone(t0)
        #expect(try Wire.decoder.decode(GuidedSession.self, from: Wire.encoder.encode(s)) == s)
    }

    @Test func summaryNamesWhatWasLeftOut() throws {
        var s = try #require(GuidedSession(item([press, row, plank])))
        s.setDone(t0)
        s.finish()
        let lines = s.summary.split(separator: "\n").map(String.init)
        #expect(lines.count == 3)
        #expect(lines[0].contains("1") && lines[0].contains("2") && lines[0].contains(press.name))
        #expect(lines[1].contains(row.name) && lines[2].contains(plank.name))
        #expect(!s.summary.contains("14"), "weights and reps are the person's to say")
    }
}
