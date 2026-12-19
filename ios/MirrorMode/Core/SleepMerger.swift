import Foundation

struct SleepSample: Sendable, Equatable {
    enum Stage: Sendable { case awake, asleep, staged } // staged: core, deep or REM
    var start: Date
    var end: Date
    var stage: Stage
    var source: String
}

struct SleepNight: Sendable, Equatable {
    var minutes: Int
    var bedtime: Date
    var wake: Date
}

/// Turns overlapping samples from several devices into one honest night per day.
///
/// - Samples are grouped into sessions (a gap of two hours or more starts a new one).
/// - Inside a session the source with the most staged sleep wins; others only fill time it did not cover,
///   so a phone that says "asleep" never overrides a watch that saw you awake.
/// - A session belongs to the day it ends on, which keeps nights that cross midnight in one piece.
enum SleepMerger {
    static let sessionGap: TimeInterval = 2 * 3600

    static func nights(_ samples: [SleepSample], calendar: Calendar) -> [Day: SleepNight] {
        let valid = samples.filter { $0.end > $0.start }.sorted { $0.start < $1.start }
        var sessions: [[SleepSample]] = []
        var sessionEnd = Date.distantPast
        for s in valid {
            if sessions.isEmpty || s.start.timeIntervalSince(sessionEnd) >= sessionGap {
                sessions.append([s])
                sessionEnd = s.end
            } else {
                sessions[sessions.count - 1].append(s)
                sessionEnd = max(sessionEnd, s.end)
            }
        }
        var result: [Day: (seconds: TimeInterval, main: DateInterval)] = [:]
        for session in sessions {
            let asleep = merge(session)
            guard let first = asleep.first, let last = asleep.last else { continue }
            let seconds = asleep.reduce(0) { $0 + $1.duration }
            let span = DateInterval(start: first.start, end: last.end)
            let day = Day(last.end, calendar: calendar)
            if let old = result[day] {
                result[day] = (old.seconds + seconds, span.duration > old.main.duration ? span : old.main)
            } else {
                result[day] = (seconds, span)
            }
        }
        return result.mapValues { SleepNight(minutes: Int(($0.seconds / 60).rounded()), bedtime: $0.main.start, wake: $0.main.end) }
    }

    /// Asleep intervals of one session, without overlaps, in order.
    static func merge(_ session: [SleepSample]) -> [DateInterval] {
        let bySource = Dictionary(grouping: session, by: \.source)
        func seconds(_ list: [SleepSample], _ stage: SleepSample.Stage) -> TimeInterval {
            union(list.filter { $0.stage == stage }.map { DateInterval(start: $0.start, end: $0.end) }).reduce(0) { $0 + $1.duration }
        }
        let order = bySource.sorted { a, b in
            let (sa, sb) = (seconds(a.value, .staged), seconds(b.value, .staged))
            if sa != sb { return sa > sb }
            let (ua, ub) = (seconds(a.value, .asleep), seconds(b.value, .asleep))
            return ua != ub ? ua > ub : a.key < b.key
        }
        var covered: [DateInterval] = []
        var asleep: [DateInterval] = []
        for (_, list) in order {
            let awake = union(list.filter { $0.stage == .awake }.map { DateInterval(start: $0.start, end: $0.end) })
            let sleeping = union(list.filter { $0.stage != .awake }.map { DateInterval(start: $0.start, end: $0.end) })
            asleep += subtract(subtract(sleeping, awake), covered)
            covered = union(covered + awake + sleeping)
        }
        return union(asleep)
    }

    static func union(_ list: [DateInterval]) -> [DateInterval] {
        var out: [DateInterval] = []
        for i in list.sorted(by: { $0.start < $1.start }) {
            if let last = out.last, i.start <= last.end {
                out[out.count - 1] = DateInterval(start: last.start, end: max(last.end, i.end))
            } else { out.append(i) }
        }
        return out
    }

    static func subtract(_ list: [DateInterval], _ holes: [DateInterval]) -> [DateInterval] {
        holes.reduce(list) { current, hole in
            current.flatMap { i -> [DateInterval] in
                guard let cut = i.intersection(with: hole), cut.duration > 0 else { return [i] }
                var parts: [DateInterval] = []
                if cut.start > i.start { parts.append(DateInterval(start: i.start, end: cut.start)) }
                if cut.end < i.end { parts.append(DateInterval(start: cut.end, end: i.end)) }
                return parts
            }
        }
    }
}
