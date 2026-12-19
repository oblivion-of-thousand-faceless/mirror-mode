import Foundation
import Observation

/// Read models for Today and You. The last good answer is kept on disk and shown at once.
@MainActor
@Observable
final class Dashboard {
    private(set) var today: Today?
    private(set) var body: BodyState?
    private(set) var trends: Trends?
    private(set) var year: CalendarRange?
    private(set) var days: [Day: DayDetail] = [:]
    private(set) var failed = false

    @ObservationIgnored var onAPIError: (APIError) -> Void = { _ in }
    @ObservationIgnored private let api: any MirrorAPI
    @ObservationIgnored private let folder: UserFolder

    init(api: any MirrorAPI, folder: UserFolder) {
        self.api = api
        self.folder = folder
        today = folder.read(Today.self, "today")
        body = folder.read(BodyState.self, "body")
        trends = folder.read(Trends.self, "trends")
        year = folder.read(CalendarRange.self, "year")
    }

    /// The plan on screen belongs to an earlier day.
    var isStale: Bool { today.map { $0.date != Day.today } ?? false }

    func refresh() async {
        async let t: Void = loadToday()
        async let b: Void = loadBody()
        async let r: Void = loadTrends()
        async let y: Void = loadYear()
        _ = await (t, b, r, y)
        for d in days.keys { await loadDay(d) }
    }

    private func loadToday() async { await load("today", { try await $0.today() }) { self.today = $0 } }
    private func loadBody() async { await load("body", { try await $0.body() }) { self.body = $0 } }
    private func loadTrends() async { await load("trends", { try await $0.trends(days: 30) }) { self.trends = $0 } }

    func loadYear() async {
        let today = Day.today
        // Through the coming week, so planned days are visible.
        await load("year", { try await $0.calendar(from: today.adding(-370), to: today.adding(7)) }) { self.year = $0 }
    }

    func loadDay(_ day: Day) async {
        await load(nil, { try await $0.day(day) }) { self.days[day] = $0 }
    }

    private func load<T: Codable & Sendable>(_ name: String?, _ fetch: @Sendable (any MirrorAPI) async throws -> T, _ assign: @MainActor (T) -> Void) async {
        do {
            let value = try await fetch(api)
            assign(value)
            failed = false
            if let name { folder.write(value, name) }
        } catch let e as APIError {
            onAPIError(e)
            failed = true
        } catch {
            if !error.isCancellation { failed = true }
        }
    }
}
