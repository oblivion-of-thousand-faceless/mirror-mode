import Foundation
import HealthKit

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

    private struct Anchors: Codable { var data: [String: Data] = [:]; var lastSync: Date?; var retryAt: Date? }

    init(api: any MirrorAPI, folder: UserFolder) {
        self.api = api
        self.folder = folder
    }

    var lastSync: Date? { folder.read(Anchors.self, "health-anchors")?.lastSync }

    /// Shows the system sheet. iOS never tells an app whether reading was allowed, so neither do we.
    static func requestAccess() async throws {
        try await store.requestAuthorization(toShare: [], read: Set(types))
    }

    /// Registered at every launch; iOS relaunches the app in the background when new samples arrive.
    static func observe(_ onChange: @escaping @Sendable () async -> Void) {
        for type in types {
            let query = HKObserverQuery(sampleType: type, predicate: nil) { _, completion, error in
                let done = Completion(call: completion)
                guard error == nil else { return done.call() }
                Task { await onChange(); done.call() }
            }
            store.execute(query)
            store.enableBackgroundDelivery(for: type, frequency: .hourly) { _, _ in }
        }
    }

    static func stopObserving() { store.disableAllBackgroundDelivery { _, _ in } }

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
        let first = today.adding(1 - Self.window)
        var anchors = folder.read(Anchors.self, "health-anchors") ?? Anchors()
        if let at = anchors.retryAt, at > Date() { return } // the server asked to wait
        anchors.retryAt = nil
        let confirmed = anchors
        let firstRun = anchors.data.isEmpty
        let recent = HKQuery.predicateForSamples(withStart: first.start(in: calendar), end: nil, options: [])

        var days: Set<Day> = []
        var deleted: [String] = []
        var workouts: [HealthWorkout] = []
        for type in Self.types {
            let old = anchors.data[type.identifier].flatMap { try? NSKeyedUnarchiver.unarchivedObject(ofClass: HKQueryAnchor.self, from: $0) }
            let result: HKAnchoredObjectQueryDescriptor<HKSample>.Result
            do {
                result = try await HKAnchoredObjectQueryDescriptor(predicates: [.sample(type: type, predicate: recent)], anchor: old).result(for: Self.store)
            } catch let e as HKError where e.code == .errorAuthorizationNotDetermined || e.code == .errorAuthorizationDenied {
                continue // this type was never allowed; the others still work
            }
            for s in result.addedSamples {
                // Sleep counts for the day it ends on; touching both days covers edits around midnight.
                days.insert(Day(s.startDate, calendar: calendar))
                days.insert(Day(s.endDate, calendar: calendar))
                if let w = s as? HKWorkout { workouts.append(Self.workout(w, calendar: calendar)) }
            }
            if !result.deletedObjects.isEmpty, !firstRun {
                if type is HKWorkoutType { deleted += result.deletedObjects.map { $0.uuid.uuidString.lowercased() } }
                // A deleted sample does not say which day it was on, so the whole window is counted again.
                days.formUnion((0..<Self.window).map { first.adding($0) })
            }
            anchors.data[type.identifier] = try NSKeyedArchiver.archivedData(withRootObject: result.newAnchor, requiringSecureCoding: true)
        }
        days = days.filter { $0 >= first && $0 <= today }

        if !days.isEmpty || !workouts.isEmpty || !deleted.isEmpty {
            var summary = try await summarize(from: first, to: today, calendar: calendar).filter { days.contains($0.date) }
            if firstRun { summary.removeAll(where: \.isEmpty) }
            if !summary.isEmpty || !workouts.isEmpty || !deleted.isEmpty {
                do {
                    for part in HealthUpload(days: summary, workouts: workouts, deletedIds: deleted).split() { _ = try await api.upload(part) }
                } catch let e as APIError where e.code == .limit {
                    // Old anchors stay, so the same changes are read and sent again later.
                    var waiting = confirmed
                    waiting.retryAt = e.retryAt ?? Date().addingTimeInterval(3600)
                    folder.write(waiting, "health-anchors")
                    throw e
                }
            }
        }
        if !firstRun || !days.isEmpty { anchors.lastSync = Date() }
        // An empty first run means "nothing allowed yet": keep starting from scratch until something is there.
        if firstRun && days.isEmpty && workouts.isEmpty { return }
        folder.write(anchors, "health-anchors")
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
        let start = first.adding(-1).start(in: calendar)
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
