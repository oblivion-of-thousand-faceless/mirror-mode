import Foundation

// Wire models of API v1 (docs/API.md). Unknown fields are ignored, unknown enum values fall back.

protocol LenientEnum: RawRepresentable, Codable, Sendable, Hashable where RawValue == String {
    static var fallback: Self { get }
}

extension LenientEnum {
    init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self = Self(rawValue: raw) ?? Self.fallback
    }
}

enum Area: String, LenientEnum, CaseIterable {
    case training, food, sleep, focus, habits, mind, body, other
    static let fallback = Area.other
}

enum Source: String, LenientEnum {
    case chat, appleHealth = "apple_health", whoop, other
    static let fallback = Source.other
}

// MARK: Auth and account

struct Session: Codable, Sendable, Equatable {
    let token: String
    let userId: String
    let isNew: Bool
}

struct Challenge: Codable, Sendable, Equatable {
    let nonce: String
    let expiresAt: Date
}

struct Me: Codable, Sendable, Equatable {
    struct Consent: Codable, Sendable, Equatable {
        var version: Int?
        var acceptedAt: Date?
        var healthToAi: Bool
    }
    struct Limits: Codable, Sendable, Equatable {
        var messagesLeft: Int
        var resetsAt: Date
    }
    struct Features: Codable, Sendable, Equatable { var whoop: Bool }

    var userId: String
    var name: String?
    var onboarded: Bool
    var timezone: String
    var language: String?
    var theme: String?
    var consent: Consent
    var limits: Limits
    var aiProvider: String
    /// Everyone who receives data. Named before consent.
    var processors: [Processor]
    var features: Features
}

struct Processor: Codable, Sendable, Hashable {
    enum Purpose: String, LenientEnum { case replies, voice, other; static let fallback = Purpose.other }
    var name: String
    var purpose: Purpose
}

/// What a question is about: a topic and an id, never values. The server looks the values up under the current consent.
struct About: Codable, Sendable, Hashable {
    enum Topic: String, Codable, Sendable { case energy, sleep, food, movement, habits, item, muscle, weight, trend, day, known, course }
    var topic: Topic
    var ref: String?
}

struct MePatch: Encodable, Sendable {
    var timezone: String?
    var language: String?
    var theme: String?
}

struct ConsentUpdate: Encodable, Sendable {
    var version: Int
    var accepted: Bool
    var healthToAi: Bool
}

// MARK: Chat

enum AttachmentKind: String, LenientEnum {
    case photo, audio, other
    static let fallback = AttachmentKind.other
}

struct Attachment: Codable, Sendable, Hashable {
    var kind: AttachmentKind
    var key: String
    var mime: String
    var durationSec: Double?
}

struct Receipt: Codable, Sendable, Hashable, Identifiable {
    var id: String
    var area: Area
    var kind: String
    var title: String
    var detail: String?
    var undoable: Bool
    var undone: Bool
    var at: Date
}

struct Message: Codable, Sendable, Hashable, Identifiable {
    enum Role: String, LenientEnum { case user, mirror; static let fallback = Role.mirror }
    enum Status: String, LenientEnum { case queued, working, done, error; static let fallback = Status.done }

    var seq: Int
    var rev: Int
    var id: String
    var role: Role
    var text: String
    var transcript: String?
    var attachments: [Attachment]
    var status: Status
    var activity: String?
    var receipts: [Receipt]
    var replyTo: String?
    var createdAt: Date
}

struct MessagePage: Codable, Sendable { var messages: [Message]; var hasOlder: Bool }
struct MessageAck: Codable, Sendable { var message: Message }
struct ReceiptAck: Codable, Sendable { var receipt: Receipt }
struct Changes: Codable, Sendable { var cursor: String; var messages: [Message]; var dataChanged: Bool }

struct OutgoingMessage: Encodable, Sendable {
    struct Media: Encodable, Sendable {
        var kind: AttachmentKind
        var mime: String
        var data: Data
        var durationSec: Double?
    }
    var id: String
    var text: String?
    var attachments: [Media]?
    var about: About?
}

// MARK: Screens

struct PlanItem: Codable, Sendable, Hashable, Identifiable {
    enum Status: String, LenientEnum { case open, done, skipped; static let fallback = Status.open }
    var id: String
    var date: Day
    var area: Area
    var title: String
    var target: String?
    var why: String?
    var when: String?
    var isMain: Bool
    var status: Status
    var note: String?
    /// Only for training, and only in plans made since the planner knows exercises.
    var workout: Workout?
}

struct Workout: Codable, Sendable, Hashable {
    var minutes: Int?
    var warmup: String?
    var exercises: [PlannedExercise]
}

struct PlannedExercise: Codable, Sendable, Hashable {
    enum WeightPer: String, LenientEnum { case total, hand; static let fallback = WeightPer.total }
    /// Id of the server's catalogue. An id this app has no figure for is shown as text.
    var move: String
    var name: String
    var equipment: String
    var muscle: String
    var secondary: [String]
    var sets: Int
    var repsLow: Int?
    var repsHigh: Int?
    var seconds: Int?
    var perSide: Bool
    var restSec: Int
    var weightKg: Double?
    var weightPer: WeightPer?
    var effort: String?
    var last: String?
    var setup: String
    var steps: [String]
    var watch: [String]
}

struct Habit: Codable, Sendable, Hashable, Identifiable {
    var id: String
    var title: String
    var icon: String
    var last7: [Bool?]
    var doneToday: Bool
    var perWeek: Int?
}

struct Today: Codable, Sendable, Equatable {
    enum PlanState: String, LenientEnum { case onboarding, waiting, planning, ready; static let fallback = PlanState.waiting }
    struct Next: Codable, Sendable, Equatable { var date: Day; var headline: String?; var items: [PlanItem] }
    struct Energy: Codable, Sendable, Equatable {
        enum Confidence: String, LenientEnum { case low, medium, high; static let fallback = Confidence.low }
        struct Part: Codable, Sendable, Equatable, Identifiable { var id: String; var label: String; var value: Double; var text: String }
        var score: Double
        var label: String
        var confidence: Confidence
        var parts: [Part]
    }
    struct Sleep: Codable, Sendable, Equatable {
        var minutes: Int
        var usualMinutes: Int?
        var bedtime: String?
        var wake: String?
        var source: Source
    }
    struct Food: Codable, Sendable, Equatable {
        var kcal: Double
        var kcalTarget: Double?
        var proteinG: Double
        var proteinTarget: Double?
        var meals: Int
    }
    struct Movement: Codable, Sendable, Equatable { var steps: Int?; var usualSteps: Int?; var workoutMinutes: Int? }
    struct Cause: Codable, Sendable, Equatable {
        enum Tone: String, LenientEnum { case good, bad, neutral; static let fallback = Tone.neutral }
        var tone: Tone
        var text: String
    }
    struct Health: Codable, Sendable, Equatable { var connected: Bool; var lastSync: Date? }
    /// Where the weight is heading. The server does the counting and the wording.
    struct Course: Codable, Sendable, Equatable {
        enum State: String, LenientEnum { case needs, learning, stale, unsure, on, slow, fast, there, other; static let fallback = State.other }
        struct Point: Codable, Sendable, Equatable { var date: Day; var kg: Double }
        struct Line: Codable, Sendable, Equatable { var from: Day; var to: Day; var fromKg: Double; var toKg: Double }
        struct Corridor: Codable, Sendable, Equatable { var from: Day; var to: Day; var startKg: Double; var lowKg: Double; var highKg: Double }
        var state: State
        var title: String
        var text: String
        var points: [Point]
        var line: Line?
        var corridor: Corridor?
    }

    var date: Day
    var weekday: String
    var planState: PlanState
    var headline: String?
    var reason: String?
    var items: [PlanItem]
    var next: Next?
    var energy: Energy?
    var sleep: Sleep?
    var food: Food
    var movement: Movement?
    var habits: [Habit]
    var causes: [Cause]
    /// Missing on older servers.
    var course: Course?
    var health: Health
}

struct CalendarRange: Codable, Sendable, Equatable {
    struct Entry: Codable, Sendable, Equatable {
        enum State: String, LenientEnum { case none, open, full, partial; static let fallback = State.none }
        var date: Day
        var done: Int
        var total: Int
        var state: State
    }
    var firstDate: Day?
    var days: [Entry]
}

struct DayDetail: Codable, Sendable, Equatable {
    struct Entry: Codable, Sendable, Equatable, Identifiable {
        var id: String
        var area: Area
        var kind: String
        var time: String?
        var title: String
        var detail: String?
        var photoKey: String?
        var source: Source
    }
    var date: Day
    var headline: String?
    var items: [PlanItem]
    var entries: [Entry]
}

struct Muscle: Codable, Sendable, Hashable, Identifiable {
    enum Trend: String, LenientEnum { case up, flat, down, none; static let fallback = Trend.none }
    var id: String
    var load: Double
    var sets7d: Double
    var lastTrained: String?
    var hoursSince: Double?
    var trend: Trend
    var trendPct: Double?
    var note: String
}

struct BodyState: Codable, Sendable, Equatable {
    struct Point: Codable, Sendable, Equatable { var date: Day; var kg: Double; var trend: Double }
    struct Weight: Codable, Sendable, Equatable { var points: [Point]; var latestKg: Double?; var trendKg: Double?; var goalKg: Double? }
    struct Goal: Codable, Sendable, Equatable { var text: String?; var targetKg: Double?; var photoKey: String? }
    var weight: Weight
    var muscles: [Muscle]
    var goal: Goal?
}

struct Trends: Codable, Sendable, Equatable {
    struct Point: Codable, Sendable, Equatable { var date: Day; var value: Double }
    struct Series: Codable, Sendable, Equatable, Identifiable {
        var id: String
        var title: String
        var unit: String
        var area: Area
        var points: [Point]
        var usualLow: Double?
        var usualHigh: Double?
        var summary: String
    }
    var series: [Series]
}

/// What the agents go by. A `ref` goes back to the server unchanged.
struct Known: Codable, Sendable, Equatable {
    enum DayPart: String, LenientEnum {
        case morning, afternoon, evening, other
        static let fallback = DayPart.other
        /// The same borders as on the server: after midnight is still the evening.
        init?(time: String?) {
            guard let m = ClockTime.minutes(time) else { return nil }
            self = m < 240 || m >= 1020 ? .evening : m < 720 ? .morning : .afternoon
        }
    }
    /// `part` is nil for the whole count.
    struct Part: Codable, Sendable, Equatable { var part: DayPart?; var label: String; var done: Int; var of: Int }
    struct Noticed: Codable, Sendable, Equatable, Identifiable {
        var ref: String
        var area: Area
        var text: String
        var parts: [Part]
        var notes: [String]
        var id: String { ref }
    }
    struct Fact: Codable, Sendable, Equatable, Identifiable {
        var ref: String
        var area: Area
        var label: String?
        var text: String
        var detail: String?
        var droppable: Bool
        var id: String { ref }
    }
    var noticed: [Noticed]
    var limits: [Fact]
    var said: [Fact]
    var remembered: [Fact]
    var paused: Bool

    var factCount: Int { limits.count + said.count + remembered.count }
    var isEmpty: Bool { noticed.isEmpty && factCount == 0 }

    /// What speaks for the time of an open item: things of its kind at that time of day mostly got done.
    func support(for item: PlanItem) -> Part? {
        guard item.status == .open, let when = DayPart(time: item.when) else { return nil }
        return noticed.first { $0.area == item.area }?.parts.first { $0.part == when && $0.of >= 3 && Double($0.done) >= 0.6 * Double($0.of) }
    }
}

// MARK: Health

struct HealthDay: Codable, Sendable, Equatable {
    var date: Day
    var sleepMinutes: Int?
    var bedtime: String?
    var wake: String?
    var hrvSdnnMs: Double?
    var restingHr: Double?
    var steps: Int?
    var activeKcal: Double?
    var weightKg: Double?

    enum CodingKeys: String, CodingKey { case date, sleepMinutes, bedtime, wake, hrvSdnnMs, restingHr, steps, activeKcal, weightKg }

    init(date: Day) { self.date = date }

    /// Nulls are sent on purpose: a value deleted in Apple Health has to disappear on the server too.
    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(date, forKey: .date)
        try c.encode(sleepMinutes, forKey: .sleepMinutes)
        try c.encode(bedtime, forKey: .bedtime)
        try c.encode(wake, forKey: .wake)
        try c.encode(hrvSdnnMs, forKey: .hrvSdnnMs)
        try c.encode(restingHr, forKey: .restingHr)
        try c.encode(steps, forKey: .steps)
        try c.encode(activeKcal, forKey: .activeKcal)
        try c.encode(weightKg, forKey: .weightKg)
    }

    var isEmpty: Bool {
        sleepMinutes == nil && hrvSdnnMs == nil && restingHr == nil && steps == nil && activeKcal == nil && weightKg == nil
    }
}

struct HealthWorkout: Codable, Sendable, Equatable {
    var id: String
    var date: Day
    var start: Date
    var type: String
    var minutes: Int
    var kcal: Double?
}

struct HealthUpload: Encodable, Sendable {
    var days: [HealthDay]
    var workouts: [HealthWorkout]
    var deletedIds: [String]

    /// Long histories go in several requests, well under the server's body limit. Uploads are upserts, so a repeat is harmless.
    func split(days perDays: Int = 31, workouts perWorkouts: Int = 100, deleted perDeleted: Int = 500) -> [HealthUpload] {
        func slice<T>(_ list: [T], _ size: Int, _ i: Int) -> [T] { Array(list.dropFirst(i * size).prefix(size)) }
        func parts(_ count: Int, _ size: Int) -> Int { (count + size - 1) / size }
        let n = max(parts(days.count, perDays), parts(workouts.count, perWorkouts), parts(deletedIds.count, perDeleted))
        return (0..<n).map { HealthUpload(days: slice(days, perDays, $0), workouts: slice(workouts, perWorkouts, $0), deletedIds: slice(deletedIds, perDeleted, $0)) }
    }
}

struct Accepted: Codable, Sendable { var accepted: Int }

// MARK: Connections

struct Connections: Codable, Sendable {
    struct Item: Codable, Sendable, Identifiable { var id: String; var connected: Bool; var lastSync: Date? }
    var connections: [Item]
}

struct StartURL: Codable, Sendable { var url: URL }

// MARK: JSON

enum Wire {
    static let decoder: JSONDecoder = {
        let d = JSONDecoder()
        d.dateDecodingStrategy = .custom { decoder in
            let c = try decoder.singleValueContainer()
            let s = try c.decode(String.self)
            guard let date = parse(s) else { throw DecodingError.dataCorruptedError(in: c, debugDescription: "Not an instant: \(s)") }
            return date
        }
        return d
    }()

    static let encoder: JSONEncoder = {
        let e = JSONEncoder()
        e.dateEncodingStrategy = .custom { date, encoder in
            var c = encoder.singleValueContainer()
            try c.encode(string(date))
        }
        return e
    }()

    static func parse(_ s: String) -> Date? {
        (try? Date(s, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true)))
            ?? (try? Date(s, strategy: .iso8601))
    }

    static func string(_ d: Date) -> String {
        // The formatter cuts instead of rounding, so .204 could turn into .203.
        Date(timeIntervalSince1970: (d.timeIntervalSince1970 * 1000).rounded() / 1000 + 0.0002).formatted(Date.ISO8601FormatStyle(includingFractionalSeconds: true))
    }
}
