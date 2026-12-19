import Foundation

/// One training, set by set. A plain value: every change gets the current time, so it can be tested and survives a closed app.
/// It knows which sets the person confirmed and nothing about how they went.
struct GuidedSession: Codable, Equatable, Sendable {
    struct Entry: Codable, Equatable, Sendable {
        var exercise: PlannedExercise
        var done = 0
        var skipped = false
        /// Pain ends the exercise for this training. Nothing brings it back, undo included.
        var hurts = false
        var isOpen: Bool { !skipped && !hurts && done < exercise.sets }
    }
    enum Phase: Codable, Equatable, Sendable {
        case warmup
        /// A timed hold waits for a tap: it never starts by itself.
        case ready
        case work
        /// Before `from` the person gets into position.
        case hold(from: Date, until: Date)
        case rest(from: Date, until: Date)
        case finished
    }

    static let leadIn: TimeInterval = 5
    /// Later than this, a countdown ended while nobody was looking.
    static let grace: TimeInterval = 2

    let itemId: String
    let day: Day
    private(set) var entries: [Entry]
    /// Confirmed sets of exercises that have left the plan since.
    private(set) var earlier: [Entry] = []
    private(set) var index = 0
    private(set) var phase: Phase
    /// Which exercise each confirmed set belonged to, for taking the last one back.
    private var history: [Int] = []
    /// Moves that hurt. They stay out until the end, also when the plan drops one and brings it back.
    private var painful: Set<String> = []

    init?(_ item: PlanItem) {
        guard let w = item.workout, w.exercises.contains(where: { $0.sets > 0 }) else { return nil }
        itemId = item.id
        day = item.date
        entries = w.exercises.filter { $0.sets > 0 }.map { Entry(exercise: $0) }
        phase = w.warmup == nil ? (entries[0].exercise.seconds == nil ? .work : .ready) : .warmup
    }

    var current: Entry { entries[index] }
    var setNumber: Int { min(current.done + 1, current.exercise.sets) }
    var confirmed: Int { (entries + earlier).reduce(0) { $0 + $1.done } }
    var canUndo: Bool { !history.isEmpty }
    /// The exercise of the last confirmed set: what hurts during a rest is usually this one.
    var lastWorked: PlannedExercise? { history.last.map { entries[$0].exercise } }
    var isUntouched: Bool { confirmed == 0 && !entries.contains { $0.skipped || $0.hurts } }
    var isResting: Bool { if case .rest = phase { true } else { false } }

    // MARK: What the person does

    mutating func begin() { if phase == .warmup { startSet() } }

    mutating func startHold(_ now: Date) {
        guard phase == .ready, let s = current.exercise.seconds else { return }
        let from = now.addingTimeInterval(Self.leadIn)
        phase = .hold(from: from, until: from.addingTimeInterval(Double(s)))
    }

    mutating func setDone(_ now: Date) {
        switch phase {
        case .work: break
        case .hold(let from, _): guard now >= from else { phase = .ready; return } // nothing was held yet
        default: return
        }
        let rest = Double(current.exercise.restSec)
        entries[index].done += 1
        history.append(index)
        if moveToOpen() { phase = .rest(from: now, until: now.addingTimeInterval(rest)) }
    }

    mutating func addRest(_ seconds: TimeInterval) {
        guard case .rest(let from, let until) = phase else { return }
        phase = .rest(from: from, until: until.addingTimeInterval(seconds))
    }

    mutating func skipRest(_ now: Date) {
        guard isResting else { return }
        startSet()
        startHold(now)
    }

    /// Leaves the rest of this exercise out. Sets already done stay.
    mutating func skipExercise() {
        guard phase != .finished else { return }
        entries[index].skipped = true
        if moveToOpen(), !isResting, phase != .warmup { startSet() }
    }

    /// Pain: out at once, also when the exercise is not on screen any more.
    mutating func hurts(_ move: String) {
        painful.insert(move)
        for i in entries.indices where entries[i].exercise.move == move { entries[i].hurts = true }
        if phase != .finished, !current.isOpen, moveToOpen(), !isResting, phase != .warmup { startSet() }
    }

    mutating func undoSet() {
        guard let last = history.popLast() else { return }
        entries[last].done -= 1
        entries[last].skipped = false
        index = last
        if moveToOpen() { startSet() }
    }

    mutating func finish() { phase = .finished }

    // MARK: What time does

    /// One step at most, however long the app was away. `watching`: the session is on screen and the app is in front; only then a hold counts.
    mutating func tick(_ now: Date, watching: Bool) {
        switch phase {
        case .rest(_, let until) where now >= until:
            startSet()
        case .hold(_, let until) where now >= until:
            if watching, now.timeIntervalSince(until) < Self.grace { setDone(now) } else { phase = .ready }
        default: break
        }
    }

    /// The person went away. Rest runs on; a hold nobody watched does not count.
    mutating func leave() { if case .hold = phase { phase = .ready } }

    /// The plan is the truth: an exercise that was removed or changed never comes back, its confirmed sets are kept as facts.
    /// Returns true when something changed.
    mutating func follow(_ exercises: [PlannedExercise]) -> Bool {
        let new = exercises.filter { $0.sets > 0 }
        guard new != entries.map(\.exercise) else { return false }
        guard !new.isEmpty else {
            guard phase != .finished || canUndo else { return false }
            for i in entries.indices where entries[i].isOpen { entries[i].skipped = true }
            history = []
            phase = .finished
            return true
        }
        let old = entries, now = old[index].exercise
        entries = new.map { e in old.first { $0.exercise == e } ?? Entry(exercise: e, hurts: painful.contains(e.move)) }
        earlier += old.filter { o in o.done > 0 && !new.contains(o.exercise) }
        // Sets of unchanged exercises can still be taken back, and a running rest runs on.
        history = history.compactMap { i in entries.firstIndex { $0.exercise == old[i].exercise } }
        index = entries.firstIndex { $0.exercise == now } ?? 0
        let same = entries[index].exercise == now && entries[index].isOpen
        if phase != .finished, moveToOpen(), !same, !isResting, phase != .warmup { startSet() }
        return true
    }

    // MARK: In words

    /// What was confirmed, for the message to Mirror. Reps and weights are not in it: only the person knows them.
    var summary: String {
        (earlier + entries).map { e in
            let sets = e.done > 0 ? String(localized: "\(e.exercise.name): \(e.done) of \(e.exercise.sets) sets") : String(localized: "\(e.exercise.name): left out")
            return painful.contains(e.exercise.move) ? sets + ", " + String(localized: "it hurt") : sets
        }.joined(separator: "\n")
    }

    // MARK: Inside

    /// Stays on an open exercise, goes to the next one, or back to one that was left. False: the session is over.
    private mutating func moveToOpen() -> Bool {
        guard let next = entries.indices.first(where: { $0 >= index && entries[$0].isOpen }) ?? entries.firstIndex(where: \.isOpen) else {
            phase = .finished
            return false
        }
        index = next
        return true
    }

    private mutating func startSet() { phase = current.exercise.seconds == nil ? .work : .ready }
}

#if DEBUG
extension GuidedSession {
    /// For looking at one state: `-screen guide`, `guide-work`, `guide-rest`, `guide-next`, `guide-hold`, `guide-end`.
    static func demo(_ item: PlanItem, _ screen: String) -> GuidedSession? {
        var s = GuidedSession(item)
        let now = Date(), sets = ["guide-work": 1, "guide-rest": 1, "guide-next": 3, "guide-hold": 6, "guide-end": 7][screen] ?? 0
        guard screen != "guide" else { return s }
        s?.begin()
        for _ in 0..<sets {
            s?.skipRest(now); s?.startHold(now.addingTimeInterval(-60))
            s?.setDone(now)
        }
        if screen == "guide-work" || screen == "guide-hold" { s?.skipRest(now) }
        if screen == "guide-end" { s?.finish() }
        return s
    }
}
#endif
