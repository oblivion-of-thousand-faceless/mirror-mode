import Foundation

/// What the Me tab shows. Mirrors communicator/src/profile.ts.
struct Profile: Codable, Equatable {
    struct Plan: Codable, Equatable { let kcal: Int; let proteinG: Int }
    struct Food: Codable, Equatable { let kcal: Int; let proteinG: Int; let plan: Plan; let meals: Int }
    struct WeekDay: Codable, Equatable, Identifiable { let date: String; let kcal: Int; let vsPlan: Int; var id: String { date } }
    struct Week: Codable, Equatable { let days: [WeekDay]; let balance: Int }
    struct WeightPoint: Codable, Equatable, Identifiable { let date: String; let kg: Double; let trend: Double; var id: String { date } }
    struct Weight: Codable, Equatable { let series: [WeightPoint]; let current: Double?; let latest: Double?; let start: Double?; let target: Double? }
    struct Muscle: Codable, Equatable, Identifiable {
        let id: String
        let load: Double
        let recovery: Int
        let weeklySets: Int
        let lastTrained: String?
        let hoursSince: Int?
        let state: String // fresh | recovering | ready
        let focus: Bool
        let trend: String? // up | flat | down
        let trendPct: Double?
        let trendNote: String?
    }
    struct Moment: Codable, Equatable, Identifiable {
        let time: String
        let kind: String // meal | workout | weight | mind
        let title: String
        let detail: String
        let source: String?
        let photo: String?
        var id: String { "\(time)-\(kind)-\(title)" }
    }
    struct Goal: Codable, Equatable { let targetKg: Double?; let look: String?; let focus: [String]; let photo: String?; let setOn: String? }
    struct Next: Codable, Equatable { let gym: [String]; let food: [String] }
    struct EnergyPart: Codable, Equatable, Identifiable { let key: String; let label: String; let value: Int; let weight: Double; let detail: String; var id: String { key } }
    struct Verdict: Codable, Equatable { let level: String; let text: String }
    struct Eat: Codable, Equatable { let delta: Int; let text: String }
    struct Energy: Codable, Equatable { let score: Int; let parts: [EnergyPart]; let train: Verdict; let eat: Eat; let why: String }
    struct BodyNow: Codable, Equatable { let weightKg: Double; let heightCm: Double; let bodyFatPct: Double; let muscleLevel: Double }
    struct Body: Codable, Equatable { let now: BodyNow; let fromPhoto: Bool; let estimatedOn: String? }
    struct Point: Codable, Equatable, Identifiable {
        let days: Int; let label: String; let weightKg: Double; let bodyFatPct: Double; let fatKg: Double; let leanKg: Double; let muscleLevel: Double; let rangeKg: Double
        var id: Int { days }
    }
    struct Projection: Codable, Equatable {
        let unlocked: Bool; let daysOfData: Int; let unlockAt: Int; let dailyDeficitKcal: Int; let sessionsPerWeek: Double; let proteinPerKg: Double; let points: [Point]
    }

    struct TodayFood: Codable, Equatable { let eaten: Int; let target: Int; let left: Int; let proteinG: Int; let proteinTarget: Int }
    struct TodaySleep: Codable, Equatable { let minutes: Double?; let needMin: Double?; let performance: Double?; let bedtime: String?; let wake: String?; let usualBedtime: String? }
    struct TodayBody: Codable, Equatable { let recovery: Double?; let usualRecovery: Double?; let hrv: Double?; let usualHrv: Double?; let rhr: Double?; let usualRhr: Double?; let strainYesterday: Double? }
    struct Cause: Codable, Equatable, Identifiable { let key: String; let icon: String; let tone: String; let text: String; var id: String { key + text } }
    struct Today: Codable, Equatable {
        let food: TodayFood; let train: Verdict; let sleep: TodaySleep?; let body: TodayBody?
        let headline: String; let causes: [Cause]; let pattern: String?
    }

    let date: String
    let weekday: String
    let generatedAt: String
    let summary: String?
    let food: Food
    let week: Week
    let weight: Weight
    let muscles: [Muscle]
    let timeline: [Moment]
    let mood: String?
    let goal: Goal?
    let next: Next
    let energy: Energy
    let today: Today
    let body: Body
    let projection: Projection

    func muscle(_ id: String) -> Muscle? { muscles.first { $0.id == id } }
}
