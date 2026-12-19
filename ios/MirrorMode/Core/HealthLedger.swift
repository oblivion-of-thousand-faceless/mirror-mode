import Foundation

/// Remembers what was read from Apple Health. A deletion only names a sample, so the day it was on has to be known here.
struct HealthLedger: Codable, Sendable, Equatable {
    struct Totals: Codable, Sendable, Equatable { var steps: Int?; var activeKcal: Double? }

    /// First day ever imported. It never moves, so changes to old days keep arriving.
    var since: Day
    /// Sleep, weight, heart and workout samples: first and last day they touch.
    private(set) var samples: [String: [Day]] = [:]
    /// Steps and energy come in thousands of samples, so they are compared by day instead.
    private(set) var totals: [String: Totals] = [:]

    init(since: Day) { self.since = since }

    /// A sleep sample can move a whole night to another day, so its neighbours are counted again too.
    static func days(from first: Day, to last: Day, sleep: Bool) -> Set<Day> {
        let a = sleep ? first.adding(-1) : first, b = sleep ? last.adding(1) : last
        return Set((0...max(0, a.days(to: b))).map { a.adding($0) })
    }

    mutating func add(_ id: String, from first: Day, to last: Day, sleep: Bool) -> Set<Day> {
        // The same id again is an edit: the old days changed as well.
        let before = remove(id, sleep: sleep) ?? []
        samples[id] = [first, last]
        return before.union(Self.days(from: first, to: last, sleep: sleep))
    }

    /// Nil when the sample was never seen.
    mutating func remove(_ id: String, sleep: Bool) -> Set<Day>? {
        guard let d = samples.removeValue(forKey: id), let first = d.first, let last = d.last else { return nil }
        return Self.days(from: first, to: last, sleep: sleep)
    }

    /// Days whose steps or energy differ from what the server got.
    func changedTotals(_ days: [HealthDay]) -> Set<Day> {
        Set(days.filter { (totals[$0.date.description] ?? Totals()) != Totals(steps: $0.steps, activeKcal: $0.activeKcal) }.map(\.date))
    }

    mutating func sent(_ days: [HealthDay]) {
        for d in days { totals[d.date.description] = Totals(steps: d.steps, activeKcal: d.activeKcal) }
    }

    /// The server ignores anything older than 400 days.
    mutating func prune(today: Day) {
        let oldest = today.adding(-400)
        if since < oldest { since = oldest }
        samples = samples.filter { ($0.value.last ?? oldest) >= oldest }
        totals = totals.filter { (Day($0.key) ?? oldest) >= oldest }
    }
}
