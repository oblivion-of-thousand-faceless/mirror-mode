import Foundation
import Testing
@testable import MirrorMode

private let kyiv: Calendar = {
    var c = Calendar(identifier: .gregorian)
    c.timeZone = TimeZone(identifier: "Europe/Kyiv")!
    return c
}()

private func t(_ s: String) -> Date { // local Kyiv time, "2026-12-18 23:30"
    let f = DateFormatter()
    f.calendar = kyiv
    f.timeZone = kyiv.timeZone
    f.locale = Locale(identifier: "en_US_POSIX")
    f.dateFormat = "yyyy-MM-dd HH:mm"
    return f.date(from: s)!
}

@Suite("Days and times")
struct DayTests {
    @Test func parsing() {
        #expect(Day("2026-02-28")?.adding(1) == Day("2026-03-01"))
        #expect(Day("2028-02-28")?.adding(1) == Day("2028-02-29"))
        for bad in ["2026-02-30", "2026-2-3", "", "2026-12-19T00:00", "abcd-ef-gh"] { #expect(Day(bad) == nil, "\(bad)") }
    }

    @Test func localDayDependsOnTheTimeZone() {
        let instant = Wire.parse("2026-12-18T22:30:00.000Z")!
        #expect(Day(instant, calendar: kyiv) == Day("2026-12-19"))
        var utc = kyiv
        utc.timeZone = .gmt
        #expect(Day(instant, calendar: utc) == Day("2026-12-18"))
    }

    @Test func arithmeticSurvivesClockChanges() {
        // Clocks go back in Kyiv on 2026-10-25: that day has 25 hours.
        let d = Day("2026-10-25")!
        #expect(d.adding(1) == Day("2026-10-26") && d.days(to: Day("2026-11-01")!) == 7)
        #expect(d.adding(1).start(in: kyiv).timeIntervalSince(d.start(in: kyiv)) == 25 * 3600)
        #expect(Day("2026-01-31")!.addingMonths(1) == Day("2026-02-01"))
        #expect(Day("2026-02-10")!.daysInMonth == 28)
    }

    @Test func theAppsDayEndsAtFour() {
        #expect(Day.current(t("2026-12-20 03:59"), calendar: kyiv) == Day("2026-12-19"))
        #expect(Day.current(t("2026-12-20 04:00"), calendar: kyiv) == Day("2026-12-20"))
    }

    @Test func instantsKeepMilliseconds() {
        #expect(Wire.string(Wire.parse("2026-12-19T09:26:31.204Z")!) == "2026-12-19T09:26:31.204Z")
        #expect(Wire.parse("2026-12-19T09:26:31Z") != nil)
    }

    @Test func clock() {
        #expect(ClockTime.minutes("07:05") == 425 && ClockTime.minutes("24:00") == nil && ClockTime.minutes("after lunch") == nil)
        #expect(ClockTime.display("after lunch") == "after lunch")
        #expect(ClockTime.string(-30) == "23:30")
    }

    @MainActor @Test func reminderTimesFollowSleep() {
        #expect(Reminders.times(wake: nil, bedtime: nil) == (510, 1260))
        #expect(Reminders.times(wake: "06:40", bedtime: "23:30") == (430, 1320))
        #expect(Reminders.times(wake: "14:00", bedtime: "00:30") == (660, 1350)) // never at noon, never past 22:30
    }
}

@Suite("Sleep merging")
struct SleepTests {
    private func s(_ a: String, _ b: String, _ stage: SleepSample.Stage, _ source: String = "watch") -> SleepSample { SleepSample(start: t(a), end: t(b), stage: stage, source: source) }

    @Test func nightAcrossMidnightBelongsToTheMorning() throws {
        let n = SleepMerger.nights([s("2026-12-18 23:20", "2026-12-19 03:00", .staged), s("2026-12-19 03:00", "2026-12-19 07:00", .staged)], calendar: kyiv)
        #expect(n.count == 1)
        let night = try #require(n[Day("2026-12-19")!])
        #expect(night.minutes == 460 && night.bedtime == t("2026-12-18 23:20") && night.wake == t("2026-12-19 07:00"))
    }

    @Test func overlappingSourcesAreNotCountedTwice() {
        let n = SleepMerger.nights([
            s("2026-12-18 23:30", "2026-12-19 02:00", .staged), s("2026-12-19 02:00", "2026-12-19 02:20", .awake), s("2026-12-19 02:20", "2026-12-19 07:00", .staged),
            s("2026-12-18 23:00", "2026-12-19 07:15", .asleep, "phone"),
        ], calendar: kyiv)
        // The watch: 430 min. The phone adds only 30 before and 15 after, and does not hide the time awake.
        #expect(n[Day("2026-12-19")!]?.minutes == 475)
    }

    @Test func duplicateSamplesOfOneSource() {
        let one = s("2026-12-18 23:00", "2026-12-19 06:00", .asleep)
        #expect(SleepMerger.nights([one, one, s("2026-12-19 01:00", "2026-12-19 03:00", .staged)], calendar: kyiv)[Day("2026-12-19")!]?.minutes == 420)
    }

    @Test func napAddsMinutesButKeepsTheNight() throws {
        let night = try #require(SleepMerger.nights([s("2026-12-19 00:30", "2026-12-19 07:00", .staged), s("2026-12-19 14:00", "2026-12-19 14:40", .staged)], calendar: kyiv)[Day("2026-12-19")!])
        #expect(night.minutes == 430 && night.wake == t("2026-12-19 07:00"))
    }

    @Test func clockChangeNight() {
        // 01:00 to 07:00 on the long night is seven real hours.
        #expect(SleepMerger.nights([s("2026-10-25 01:00", "2026-10-25 07:00", .staged)], calendar: kyiv)[Day("2026-10-25")!]?.minutes == 420)
    }

    @Test func onlyAwakeIsNoNight() {
        #expect(SleepMerger.nights([s("2026-12-19 01:00", "2026-12-19 02:00", .awake)], calendar: kyiv).isEmpty)
        #expect(SleepMerger.nights([], calendar: kyiv).isEmpty)
    }
}

@Suite("Theme contrast")
struct ThemeTests {
    @Test(arguments: ThemeID.allCases)
    func textIsReadable(_ id: ThemeID) throws {
        let p = try #require(Theme.all[id]).palette
        let glows = ["base": p.base, "glowA": p.glowA, "glowB": p.glowB, "glowC": p.glowC]
        func check(_ text: RGBA, _ back: RGBA, _ name: String) {
            let c = RGBA.contrast(text, back)
            #expect(c >= 4.5, "\(id) \(name): \(String(format: "%.2f", c))")
        }
        for (g, glow) in glows {
            let surfaces = [("page", glow), ("surface", p.surface.over(glow)), ("raised", p.surfaceRaised.over(glow))]
            for (s, back) in surfaces {
                check(p.ink, back, "ink on \(s) over \(g)")
                check(p.inkSoft, back, "inkSoft on \(s) over \(g)")
            }
            for (s, back) in surfaces.dropFirst() { check(p.accent, back, "accent on \(s) over \(g)") }
            let tile = p.surface.over(glow)
            check(p.good, tile, "good over \(g)")
            check(p.caution, tile, "caution over \(g)")
            check(p.risk, tile, "risk over \(g)")
        }
        // Text placed straight on the page only sits over the dark or plain part of it.
        check(p.accent, p.base, "accent on base")
        check(p.risk, p.base, "risk on base")
        check(p.caution, p.base, "caution on base")
        check(p.accentInk, p.accent, "ink on accent")
        check(p.accentInk, p.accentBright, "ink on bright accent")
    }

    @Test func contrastFormula() {
        #expect(abs(RGBA.contrast(RGBA(0xFFFFFF), RGBA(0x000000)) - 21) < 0.001)
        #expect(abs(RGBA.contrast(RGBA(0x767676), RGBA(0xFFFFFF)) - 4.54) < 0.01)
    }
}
