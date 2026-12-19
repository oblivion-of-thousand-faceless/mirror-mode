import Foundation

/// A calendar day without a time, `YYYY-MM-DD` on the wire.
struct Day: Hashable, Comparable, Sendable, CustomStringConvertible {
    let year: Int
    let month: Int
    let day: Int

    private static let utc: Calendar = {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = .gmt
        return c
    }()

    /// The user's calendar: always Gregorian, with the first weekday of their region.
    static var local: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = .autoupdatingCurrent
        c.locale = .autoupdatingCurrent
        c.firstWeekday = Calendar.autoupdatingCurrent.firstWeekday
        return c
    }

    init?(_ string: String) {
        let parts = string.split(separator: "-", omittingEmptySubsequences: false)
        guard parts.count == 3, parts[0].count == 4, parts[1].count == 2, parts[2].count == 2,
              let y = Int(parts[0]), let m = Int(parts[1]), let d = Int(parts[2]) else { return nil }
        let comps = DateComponents(year: y, month: m, day: d)
        guard comps.isValidDate(in: Self.utc) else { return nil }
        (year, month, day) = (y, m, d)
    }

    init(_ date: Date, calendar: Calendar = Day.local) {
        let c = calendar.dateComponents([.year, .month, .day], from: date)
        (year, month, day) = (c.year ?? 1970, c.month ?? 1, c.day ?? 1)
    }

    /// The app's day ends at 04:00, as on the server: a late evening still belongs to the day that is ending.
    static var today: Day { current(Date()) }
    static func current(_ now: Date, calendar: Calendar = Day.local) -> Day {
        let day = Day(now, calendar: calendar)
        return calendar.component(.hour, from: now) < 4 ? day.adding(-1) : day
    }

    var description: String { String(format: "%04d-%02d-%02d", year, month, day) }

    /// Noon UTC: a stable instant for day arithmetic, formatting and chart axes.
    var noonUTC: Date {
        Self.utc.date(from: DateComponents(year: year, month: month, day: day, hour: 12)) ?? .distantPast
    }

    func start(in calendar: Calendar = Day.local) -> Date {
        calendar.startOfDay(for: calendar.date(from: DateComponents(year: year, month: month, day: day, hour: 12)) ?? .distantPast)
    }

    func adding(_ days: Int) -> Day {
        Day(Self.utc.date(byAdding: .day, value: days, to: noonUTC) ?? noonUTC, calendar: Self.utc)
    }

    func days(to other: Day) -> Int {
        Self.utc.dateComponents([.day], from: noonUTC, to: other.noonUTC).day ?? 0
    }

    /// 0 for the first day of the week in the user's region.
    var weekdayIndex: Int {
        (Self.utc.component(.weekday, from: noonUTC) - Self.local.firstWeekday + 7) % 7
    }

    var firstOfMonth: Day { adding(1 - day) }
    var daysInMonth: Int { Self.utc.range(of: .day, in: .month, for: noonUTC)?.count ?? 30 }
    func addingMonths(_ n: Int) -> Day {
        Day(Self.utc.date(byAdding: .month, value: n, to: firstOfMonth.noonUTC) ?? noonUTC, calendar: Self.utc)
    }

    func formatted(_ style: Date.FormatStyle) -> String {
        var s = style
        s.timeZone = .gmt
        return noonUTC.formatted(s)
    }

    static func < (a: Day, b: Day) -> Bool { (a.year, a.month, a.day) < (b.year, b.month, b.day) }
}

extension Day: Codable {
    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        let s = try c.decode(String.self)
        guard let d = Day(s) else { throw DecodingError.dataCorruptedError(in: c, debugDescription: "Not a day: \(s)") }
        self = d
    }
    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(description)
    }
}

/// `HH:MM` in the user's time zone.
enum ClockTime {
    static func minutes(_ s: String?) -> Int? {
        guard let p = s?.split(separator: ":"), p.count == 2, let h = Int(p[0]), let m = Int(p[1]), (0..<24).contains(h), (0..<60).contains(m) else { return nil }
        return h * 60 + m
    }

    static func string(_ minutes: Int) -> String {
        let m = ((minutes % 1440) + 1440) % 1440
        return String(format: "%02d:%02d", m / 60, m % 60)
    }

    static func string(_ date: Date, calendar: Calendar = Day.local) -> String {
        let c = calendar.dateComponents([.hour, .minute], from: date)
        return String(format: "%02d:%02d", c.hour ?? 0, c.minute ?? 0)
    }

    /// In the user's own format (24 h or AM/PM). Free text such as "after lunch" passes through.
    static func display(_ s: String) -> String {
        guard let m = minutes(s) else { return s }
        let date = Day(year2000: ()).noonUTC.addingTimeInterval(Double(m - 720) * 60)
        var style = Date.FormatStyle(date: .omitted, time: .shortened)
        style.timeZone = .gmt
        return date.formatted(style)
    }
}

private extension Day {
    init(year2000: Void) { (year, month, day) = (2000, 1, 1) }
}
