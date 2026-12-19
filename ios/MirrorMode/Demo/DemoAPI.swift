import Foundation

/// The whole server, in memory. Used with `-demo`: no network, no account.
actor DemoAPI: MirrorAPI {
    enum Variant: Sendable, Equatable {
        case normal, onboarding, next, waiting, planning, offline, sparse, detailed, long
        case course(Today.Course.State)
        init(screen: String?) {
            switch screen {
            case "today-onboarding", "coach-onboarding": self = .onboarding
            case "today-next": self = .next
            case "today-waiting": self = .waiting
            case "today-sparse": self = .sparse
            case "today-detailed": self = .detailed
            case "today-planning": self = .planning
            case "coach-offline": self = .offline
            case "coach-long": self = .long
            case let s? where s.hasPrefix("today-course:"): self = .course(.init(rawValue: String(s.dropFirst(13))) ?? .other)
            default: self = .normal
            }
        }
    }

    nonisolated let variant: Variant
    private var chat: [Message]
    private var rev = 1000
    private var seen = 1000
    private var dataChanged = false
    private var profile: Me

    init(variant: Variant) {
        self.variant = variant
        profile = DemoData.me(onboarded: variant != .onboarding)
        chat = variant == .onboarding ? [] : DemoData.conversation()
        if variant == .long { chat.removeLast(2) } // nothing in work yet
    }

    private func guardOnline() throws { if variant == .offline { throw URLError(.notConnectedToInternet) } }

    func me() async throws -> Me { profile }
    func patchMe(_ patch: MePatch) async throws -> Me { if let t = patch.theme { profile.theme = t }; return profile }
    func setConsent(_ update: ConsentUpdate) async throws -> Me {
        profile.consent = .init(version: update.version, acceptedAt: Date(), healthToAi: update.healthToAi)
        return profile
    }

    func messages(before: Int?, limit: Int) async throws -> MessagePage {
        try guardOnline()
        if before != nil { return MessagePage(messages: DemoData.older(), hasOlder: false) }
        return MessagePage(messages: chat, hasOlder: !chat.isEmpty)
    }

    func send(_ m: OutgoingMessage) async throws -> Message {
        try guardOnline()
        if let old = chat.first(where: { $0.id == m.id }) { return old }
        let seq = (chat.last?.seq ?? 0) + 1
        let files = (m.attachments ?? []).map { Attachment(kind: $0.kind, key: "demo/\($0.kind == .audio ? "voice.wav" : "bowl.jpg")", mime: $0.mime, durationSec: $0.durationSec) }
        rev += 1
        let mine = Message(seq: seq, rev: rev, id: m.id, role: .user, text: m.text ?? "", transcript: nil, attachments: files, status: .done, activity: nil, receipts: [], replyTo: nil, createdAt: Date())
        chat.append(mine)
        seen = rev
        Task { await reply(to: mine) }
        return mine
    }

    private func reply(to m: Message) async {
        let id = "re-\(m.id)"
        rev += 1
        chat.append(Message(seq: m.seq + 1, rev: rev, id: id, role: .mirror, text: "", transcript: nil, attachments: [], status: .working, activity: "Listening", receipts: [], replyTo: m.id, createdAt: Date()))
        try? await Task.sleep(for: .seconds(0.9))
        update(id) { $0.activity = "Writing it down" }
        try? await Task.sleep(for: .seconds(0.9))
        if variant == .long {
            // As the server does it: what was saved shows up while the answer is still being written.
            update(id) { $0.activity = "Thinking about tomorrow"; $0.receipts = DemoData.longReceipts(m.id) }
            dataChanged = true
            try? await Task.sleep(for: .seconds(1.2))
            update(id) { $0.status = .done; $0.activity = nil; $0.text = DemoData.longAnswer }
            return
        }
        let food = !m.attachments.isEmpty
        update(id) {
            $0.status = .done
            $0.activity = nil
            $0.text = "Got it. This is the demo, so the answer is prepared in advance, but this is what saving looks like."
            $0.receipts = [Receipt(id: "rr-\(m.id)", area: food ? .food : .mind, kind: "note", title: food ? "Meal" : "Note", detail: m.text.isEmpty ? "From your message" : m.text, undoable: true, undone: false, at: Date())]
        }
        dataChanged = true
    }

    private func update(_ id: String, _ change: (inout Message) -> Void) {
        guard let i = chat.firstIndex(where: { $0.id == id }) else { return }
        change(&chat[i])
        rev += 1
        chat[i].rev = rev
    }

    func changes(cursor: String?, wait: Int) async throws -> Changes {
        try guardOnline()
        guard cursor != nil else { return Changes(cursor: "0", messages: [], dataChanged: false) }
        for _ in 0..<(wait * 5) {
            if rev > seen || dataChanged { break }
            try await Task.sleep(for: .milliseconds(200))
        }
        let new = chat.filter { $0.rev > seen }
        let changed = dataChanged
        seen = rev
        dataChanged = false
        return Changes(cursor: String(rev), messages: new, dataChanged: changed)
    }

    func undo(receipt id: String) async throws -> Receipt {
        for i in chat.indices {
            if let j = chat[i].receipts.firstIndex(where: { $0.id == id }) {
                chat[i].receipts[j].undone = true
                return chat[i].receipts[j]
            }
        }
        throw APIError(code: .notFound, message: "", retryAt: nil)
    }

    func media(key: String) async throws -> Data { key.hasSuffix(".wav") ? DemoMedia.voice(seconds: 9) : DemoMedia.bowl() }
    func today() async throws -> Today { DemoData.todayScreen(variant) }
    func calendar(from: Day, to: Day) async throws -> CalendarRange { variant == .onboarding ? CalendarRange(firstDate: nil, days: []) : DemoData.calendar(from: from, to: to) }
    func day(_ date: Day) async throws -> DayDetail { DemoData.day(date) }
    func body() async throws -> BodyState { variant == .onboarding ? BodyState(weight: .init(points: [], latestKg: nil, trendKg: nil, goalKg: nil), muscles: [], goal: nil) : DemoData.body() }
    func trends(days: Int) async throws -> Trends { variant == .onboarding ? Trends(series: []) : DemoData.trends() }
    func known() async throws -> Known { variant == .onboarding ? Known(noticed: [], limits: [], said: [], remembered: [], paused: false) : DemoData.known() }
    func upload(_ health: HealthUpload) async throws -> Int { health.days.count }
    func startWhoop() async throws -> URL { throw APIError(code: .notFound, message: "", retryAt: nil) }
    func disconnectWhoop() async throws {}
    func connections() async throws -> Connections { Connections(connections: []) }
    func export() async throws -> Data { try Wire.encoder.encode(DemoData.trends()) }
    func deleteAccount() async throws {}
    func signOut(everywhere: Bool) async throws {}
}
