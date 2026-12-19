import Foundation
import HealthKit
import Synchronization

/// Read-only bridge from Apple Health to the server.
/// First run: the last 30 days. After that: anchored changes, on every open and when iOS wakes the app.
/// Anchors move forward only after the server has confirmed the upload, so nothing is lost offline.
actor HealthSync {
    static let window = 30
    static var isAvailable: Bool { HKHealthStore.isHealthDataAvailable() }

    private static let store = HKHealthStore()
    private static let quantities: [HKQuantityTypeIdentifier] = [.heartRateVariabilitySDNN, .restingHeartRate, .stepCount, .activeEnergyBurned, .bodyMass]
    private static let types: [HKSampleType] = quantities.map { HKQuantityType($0) } + [HKCategoryType(.sleepAnalysis), HKWorkoutType.workoutType()]

    private let api: any MirrorAPI
    private let folder: UserFolder
    private var running = false
    private var again = false

    private struct Progress: Codable { var anchors: [String: Data] = [:]; var ledger: HealthLedger; var lastSync: Date?; var retryAt: Date? }
    private static let bulk: Set<HKSampleType> = [HKQuantityType(.stepCount), HKQuantityType(.activeEnergyBurned)]
    private static let observers = Mutex<[HKObserverQuery]>([])

    init(api: any MirrorAPI, folder: UserFolder) {
        self.api = api
        self.folder = folder
    }

    var lastSync: Date? { folder.read(Progress.self, "health-progress")?.lastSync }

    /// Shows the system sheet. iOS never tells an app whether reading was allowed, so neither do we.
    static func requestAccess() async throws {
        try await store.requestAuthorization(toShare: [], read: Set(types))
    }

    /// Registered at every launch; iOS relaunches the app in the background when new samples arrive.
    static func observe(_ onChange: @escaping @Sendable () async -> Void) {
        guard observers.withLock({ $0.isEmpty }) else { return }
        for type in types {
            let query = HKObserverQuery(sampleType: type, predicate: nil) { _, completion, error in
                let done = Completion(call: completion)
                guard error == nil else { return done.call() }
                Task { await onChange(); done.call() }
            }
            store.execute(query)
            observers.withLock { $0.append(query) }
            store.enableBackgroundDelivery(for: type, frequency: .hourly) { _, _ in }
        }
    }

    static func stopObserving() {
        for q in observers.withLock({ let all = $0; $0 = []; return all }) { store.stop(q) }
        store.disableAllBackgroundDelivery { _, _ in }
    }

    private struct Completion: @unchecked Sendable { let call: HKObserverQueryCompletionHandler }

    /// Sends what changed. Returns false when nothing could be read or sent.
    @discardableResult
    func sync() async -> Bool {
        guard Self.isAvailable else { return false }
        if running { again = true; return true }
        running = true
        defer { running = false }
        var ok = true
        repeat {
            again = false
            ok = (try? await syncOnce()) != nil
        } while again && ok
        return ok
    }

    private func syncOnce() async throws {
        let calendar = Day.local
        let today = Day(Date(), calendar: calendar) // sensors use calendar days, not the app's 04:00
        let confirmed = folder.read(Progress.self, "health-progress")
        if let at = confirmed?.retryAt, at > Date() { return } // the server asked to wait
        var progress = confirmed ?? Progress(ledger: HealthLedger(since: today.adding(1 - Self.window)))
        progress.retryAt = nil
        progress.ledger.prune(today: today)
        let since = progress.ledger.since
        let predicate = HKQuery.predicateForSamples(withStart: since.start(in: calendar), end: nil, options: [])

        var days: Set<Day> = []
        var deletedWorkouts: [String] = []
        var workouts: [HealthWorkout] = []
        var recount = false
        for type in Self.types {
            let sleep = type is HKCategoryType, bulk = Self.bulk.contains(type)
            let old = progress.anchors[type.identifier].flatMap { try? NSKeyedUnarchiver.unarchivedObject(ofClass: HKQueryAnchor.self, from: $0) }
            let result: HKAnchoredObjectQueryDescriptor<HKSample>.Result
            do {
                result = try await HKAnchoredObjectQueryDescriptor(predicates: [.sample(type: type, predicate: predicate)], anchor: old).result(for: Self.store)
            } catch let e as HKError where e.code == .errorAuthorizationNotDetermined || e.code == .errorAuthorizationDenied {
                continue // this type was never allowed; the others still work
            }
            for s in result.addedSamples {
                let first = Day(s.startDate, calendar: calendar), last = Day(s.endDate, calendar: calendar)
                days.formUnion(bulk ? HealthLedger.days(from: first, to: last, sleep: false) : progress.ledger.add(s.uuid.uuidString, from: first, to: last, sleep: sleep))
                if let w = s as? HKWorkout { workouts.append(Self.workout(w, calendar: calendar)) }
            }
            for d in result.deletedObjects where old != nil {
                if bulk { recount = true; continue }
                if let touched = progress.ledger.remove(d.uuid.uuidString, sleep: sleep) { days.formUnion(touched) }
                if type is HKWorkoutType { deletedWorkouts.append(d.uuid.uuidString.lowercased()) }
            }
            progress.anchors[type.identifier] = try NSKeyedArchiver.archivedData(withRootObject: result.newAnchor, requiringSecureCoding: true)
        }
        if confirmed == nil {
            // Nothing readable yet: start from scratch next time. Otherwise the whole window goes once, empty days included.
            if days.isEmpty && workouts.isEmpty { return }
            days.formUnion((0..<Self.window).map { since.adding($0) })
        }

        if !days.isEmpty || recount || !workouts.isEmpty || !deletedWorkouts.isEmpty {
            let first = max(since.adding(-1), recount ? since : (days.min() ?? today))
            let counted = try await summarize(from: first, to: today, calendar: calendar)
            if recount { days.formUnion(progress.ledger.changedTotals(counted)) }
            let summary = counted.filter { days.contains($0.date) }
            do {
                for part in HealthUpload(days: summary, workouts: workouts, deletedIds: deletedWorkouts).split() { _ = try await api.upload(part) }
            } catch let e as APIError where e.code == .limit {
                // The old anchors stay, so the same changes are read and sent again later.
                var waiting = confirmed ?? Progress(ledger: HealthLedger(since: since))
                waiting.retryAt = e.retryAt ?? Date().addingTimeInterval(3600)
                folder.write(waiting, "health-progress")
                throw e
            }
            progress.ledger.sent(summary)
        }
        progress.lastSync = Date()
        folder.write(progress, "health-progress") // only now do the anchors move
    }

    private static func workout(_ w: HKWorkout, calendar: Calendar) -> HealthWorkout {
        let kcal = w.statistics(for: HKQuantityType(.activeEnergyBurned))?.sumQuantity()?.doubleValue(for: .kilocalorie())
        return HealthWorkout(id: w.uuid.uuidString.lowercased(), date: Day(w.startDate, calendar: calendar), start: w.startDate,
                             type: w.workoutActivityType.wireName, minutes: max(1, Int((w.duration / 60).rounded())), kcal: kcal?.rounded())
    }

    private func summarize(from first: Day, to last: Day, calendar: Calendar) async throws -> [HealthDay] {
        async let steps = statistics(.stepCount, .cumulativeSum, .count(), first, last, calendar)
        async let energy = statistics(.activeEnergyBurned, .cumulativeSum, .kilocalorie(), first, last, calendar)
        async let resting = statistics(.restingHeartRate, .discreteAverage, HKUnit.count().unitDivided(by: .minute()), first, last, calendar)
        async let hrv = statistics(.heartRateVariabilitySDNN, .discreteAverage, .secondUnit(with: .milli), first, last, calendar)
        async let weight = statistics(.bodyMass, .mostRecent, .gramUnit(with: .kilo), first, last, calendar)
        async let sleep = sleepNights(from: first, calendar: calendar)
        let (st, en, rh, hv, we, sl) = try await (steps, energy, resting, hrv, weight, sleep)
        return (0...max(0, first.days(to: last))).map { offset in
            let day = first.adding(offset)
            var d = HealthDay(date: day)
            d.steps = st[day].map { Int($0.rounded()) }
            d.activeKcal = en[day]?.rounded()
            d.restingHr = rh[day]?.rounded()
            d.hrvSdnnMs = hv[day].map { ($0 * 10).rounded() / 10 }
            d.weightKg = we[day].map { ($0 * 100).rounded() / 100 }
            if let night = sl[day] {
                d.sleepMinutes = night.minutes
                d.bedtime = ClockTime.string(night.bedtime, calendar: calendar)
                d.wake = ClockTime.string(night.wake, calendar: calendar)
            }
            return d
        }
    }

    /// One value per local day. HealthKit itself removes steps counted twice by phone and watch.
    private func statistics(_ id: HKQuantityTypeIdentifier, _ options: HKStatisticsOptions, _ unit: HKUnit,
                            _ first: Day, _ last: Day, _ calendar: Calendar) async throws -> [Day: Double] {
        let start = first.start(in: calendar)
        let end = last.adding(1).start(in: calendar)
        let descriptor = HKStatisticsCollectionQueryDescriptor(
            predicate: .quantitySample(type: HKQuantityType(id), predicate: HKQuery.predicateForSamples(withStart: start, end: end, options: .strictStartDate)),
            options: options, anchorDate: start, intervalComponents: DateComponents(day: 1))
        let collection: HKStatisticsCollection
        do { collection = try await descriptor.result(for: Self.store) } catch let e as HKError where [.errorAuthorizationNotDetermined, .errorAuthorizationDenied, .errorNoData].contains(e.code) { return [:] }
        var out: [Day: Double] = [:]
        collection.enumerateStatistics(from: start, to: end.addingTimeInterval(-1)) { s, _ in
            let q = s.sumQuantity() ?? s.averageQuantity() ?? s.mostRecentQuantity()
            if let q { out[Day(s.startDate, calendar: calendar)] = q.doubleValue(for: unit) }
        }
        return out
    }

    private func sleepNights(from first: Day, calendar: Calendar) async throws -> [Day: SleepNight] {
        let start = first.adding(-2).start(in: calendar) // whole nights, also for the first day
        let descriptor = HKSampleQueryDescriptor(
            predicates: [.categorySample(type: HKCategoryType(.sleepAnalysis), predicate: HKQuery.predicateForSamples(withStart: start, end: nil, options: []))],
            sortDescriptors: [SortDescriptor(\.startDate)])
        let samples: [HKCategorySample]
        do { samples = try await descriptor.result(for: Self.store) } catch let e as HKError where [.errorAuthorizationNotDetermined, .errorAuthorizationDenied, .errorNoData].contains(e.code) { return [:] }
        let mapped = samples.compactMap { s -> SleepSample? in
            let stage: SleepSample.Stage
            switch HKCategoryValueSleepAnalysis(rawValue: s.value) {
            case .awake: stage = .awake
            case .asleepCore, .asleepDeep, .asleepREM: stage = .staged
            case .asleepUnspecified: stage = .asleep
            default: return nil // time in bed is not sleep
            }
            return SleepSample(start: s.startDate, end: s.endDate, stage: stage, source: s.sourceRevision.source.bundleIdentifier)
        }
        return SleepMerger.nights(mapped, calendar: calendar)
    }
}

extension HKWorkoutActivityType {
    var wireName: String {
        switch self {
        case .traditionalStrengthTraining, .functionalStrengthTraining: "strength"
        case .running: "running"
        case .walking: "walking"
        case .cycling: "cycling"
        case .swimming: "swimming"
        case .hiking: "hiking"
        case .yoga: "yoga"
        case .pilates: "pilates"
        case .rowing: "rowing"
        case .highIntensityIntervalTraining: "hiit"
        case .coreTraining: "core"
        case .elliptical: "elliptical"
        case .boxing, .kickboxing, .martialArts: "combat"
        case .soccer, .basketball, .tennis, .volleyball, .badminton, .tableTennis: "sport"
        case .cardioDance, .socialDance: "dance"
        case .climbing: "climbing"
        default: "other"
        }
    }
}
