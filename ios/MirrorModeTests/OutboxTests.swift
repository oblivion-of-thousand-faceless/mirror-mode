import Foundation
import Testing
@testable import MirrorMode

private func folder() -> UserFolder { UserFolder(root: URL.temporaryDirectory.appending(path: "t-\(UUID().uuidString)")) }

/// A server that can be switched off and remembers what it accepted.
actor FakeServer: MirrorAPI {
    var profile: Me?
    var held = false
    private(set) var waiting = 0
    func set(profile: Me) { self.profile = profile }
    func set(held: Bool) { self.held = held }
    private func hold() async { waiting += 1; while held { try? await Task.sleep(for: .milliseconds(2)) } }
    var down = false
    var failWith: APIError?
    var loseAnswer = false
    private(set) var attempts: [String] = []
    private(set) var stored: [Message] = []

    func set(down: Bool) { self.down = down }
    func set(failWith e: APIError?) { failWith = e }
    func set(loseAnswer v: Bool) { loseAnswer = v }

    func send(_ m: OutgoingMessage) async throws -> Message {
        attempts.append(m.id)
        if down { throw URLError(.notConnectedToInternet) }
        if let failWith { throw failWith }
        let message = stored.first { $0.id == m.id } ?? Message(
            seq: stored.count + 1, rev: stored.count + 1, id: m.id, role: .user, text: m.text ?? "", transcript: nil,
            attachments: (m.attachments ?? []).enumerated().map { Attachment(kind: $1.kind, key: "u/\(m.id)-\($0)", mime: $1.mime, durationSec: $1.durationSec) },
            status: .queued, activity: nil, receipts: [], replyTo: nil, createdAt: Date())
        if !stored.contains(where: { $0.id == m.id }) { stored.append(message) }
        if loseAnswer { loseAnswer = false; throw URLError(.networkConnectionLost) }
        return message
    }
    private func no<T>() throws -> T { throw APIError(code: .notFound, message: "", retryAt: nil) }
    private func current() throws -> Me { if let profile { return profile }; return try no() }
    func me() async throws -> Me { try current() }
    func patchMe(_: MePatch) async throws -> Me { try current() }
    func setConsent(_: ConsentUpdate) async throws -> Me { await hold(); return try current() }
    func messages(before: Int?, limit: Int) async throws -> MessagePage { MessagePage(messages: stored, hasOlder: false) }
    func changes(cursor: String?, wait: Int) async throws -> Changes { try no() }
    func undo(receipt id: String) async throws -> Receipt { try no() }
    func media(key: String) async throws -> Data { try no() }
    func today() async throws -> Today { try no() }
    func calendar(from: Day, to: Day) async throws -> CalendarRange { try no() }
    func day(_: Day) async throws -> DayDetail { try no() }
    func body() async throws -> BodyState { try no() }
    func trends(days: Int) async throws -> Trends { try no() }
    func known() async throws -> Known { Known(noticed: [], limits: [], said: [], remembered: [], paused: false) }
    func upload(_: HealthUpload) async throws -> Int { 0 }
    func startWhoop() async throws -> URL { try no() }
    func disconnectWhoop() async throws {}
    func connections() async throws -> Connections { try no() }
    func export() async throws -> Data { Data() }
    func deleteAccount() async throws {}
    func signOut(everywhere: Bool) async throws { if down { throw URLError(.notConnectedToInternet) } }
}

@MainActor
@Suite("Outbox and chat store")
struct OutboxTests {
    private let photo = Draft(kind: .photo, mime: "image/jpeg", data: Data([1, 2, 3]))

    @Test func keepsMessagesOnDiskInOrder() async throws {
        let f = folder()
        let box = Outbox(directory: f.outbox)
        try await box.add(id: "b", text: "second", drafts: [], about: nil, createdAt: Date(timeIntervalSince1970: 20))
        try await box.add(id: "a", text: "first", drafts: [photo], about: About(topic: .item, ref: "p1"), createdAt: Date(timeIntervalSince1970: 10))
        let again = Outbox(directory: f.outbox) // a new launch
        let entries = await again.entries()
        #expect(entries.map(\.id) == ["a", "b"])
        let payload = try await again.payload(for: entries[0])
        #expect(payload.attachments?.first?.data == Data([1, 2, 3]) && payload.about == About(topic: .item, ref: "p1") && payload.text == "first")
        await again.remove("a")
        let left = try FileManager.default.contentsOfDirectory(atPath: f.outbox.path())
        #expect(left == ["b.json"])
    }

    @Test func oldQueuedMessagesLoseOnlyTheirFreeTextContext() async throws {
        let f = folder()
        let old = #"{"id":"old","text":"why?","about":"today.sleep 444 min","createdAt":"2026-12-19T09:00:00.000Z","files":[]}"#
        try Data(old.utf8).write(to: f.outbox.appending(path: "old.json"))
        let box = Outbox(directory: f.outbox)
        let entry = try #require(await box.entries().first)
        #expect(entry.text == "why?" && entry.about == nil)
        let sent = try JSONSerialization.jsonObject(with: Wire.encoder.encode(await box.payload(for: entry))) as? [String: Any]
        #expect(sent?["about"] == nil)
    }

    @Test func offlineMessageIsSentLaterWithTheSameId() async throws {
        let f = folder(), server = FakeServer()
        await server.set(down: true)
        let first = ChatStore(api: server, folder: f)
        await first.send(text: "hello", drafts: [], about: nil)
        #expect(first.items.count == 1 && first.items[0].delivery == .waiting && !first.online)

        let relaunched = ChatStore(api: server, folder: f)
        await server.set(down: false)
        await relaunched.flush()
        #expect(relaunched.items.map(\.delivery) == [.delivered])
        #expect(relaunched.items[0].id == first.items[0].id)
        #expect(await server.stored.count == 1)
    }

    @Test func lostAnswerDoesNotDuplicate() async throws {
        let server = FakeServer()
        await server.set(loseAnswer: true)
        let chat = ChatStore(api: server, folder: folder())
        await chat.send(text: "once", drafts: [photo], about: nil)
        await chat.flush()
        #expect(await server.attempts.count == 2)
        #expect(Set(await server.attempts).count == 1)
        #expect(await server.stored.count == 1)
        #expect(chat.items.count == 1 && chat.items[0].delivery == .delivered)
        // The photo is shown from the phone, without downloading it again.
        #expect(try await chat.media.data(for: chat.items[0].message.attachments[0].key) == Data([1, 2, 3]))
    }

    @Test func limitIsShownAndCanBeRetried() async throws {
        let server = FakeServer()
        let at = Date(timeIntervalSince1970: 1_800_000_000)
        await server.set(failWith: APIError(code: .limit, message: "", retryAt: at))
        let chat = ChatStore(api: server, folder: folder())
        await chat.send(text: "one too many", drafts: [], about: nil)
        #expect(chat.items[0].delivery == .failed(.limit(at)))
        await chat.flush()
        #expect(await server.attempts.count == 1, "a refused message waits for the user")
        await server.set(failWith: nil)
        await chat.retry(chat.items[0])
        #expect(chat.items[0].delivery == .delivered)
    }

    @Test func mergeKeepsTheNewestRevision() {
        func m(_ id: String, _ seq: Int, _ rev: Int, _ text: String) -> Message {
            Message(seq: seq, rev: rev, id: id, role: .mirror, text: text, transcript: nil, attachments: [], status: .done, activity: nil, receipts: [], replyTo: nil, createdAt: .distantPast)
        }
        let out = ChatStore.merge([m("a", 1, 5, "new"), m("b", 2, 2, "b")], with: [m("a", 1, 3, "old"), m("c", 3, 6, "c"), m("b", 2, 4, "b2")])
        #expect(out.map(\.text) == ["new", "b2", "c"])
    }
}

/// Which own message stands at the top of the screen.
@MainActor
struct TurnTests {
    private func said(_ id: String, _ seq: Int) -> Message {
        Message(seq: seq, rev: seq, id: id, role: .user, text: id, transcript: nil, attachments: [], status: .done, activity: nil, receipts: [], replyTo: nil, createdAt: Date())
    }
    private func reply(to id: String, _ seq: Int, _ status: Message.Status) -> Message {
        Message(seq: seq, rev: seq, id: "re-\(id)", role: .mirror, text: "", transcript: nil, attachments: [], status: status, activity: nil, receipts: [], replyTo: id, createdAt: Date())
    }
    private func store(_ cached: [Message], server: FakeServer = FakeServer()) -> ChatStore {
        let f = folder()
        f.write(cached, "messages")
        return ChatStore(api: server, folder: f)
    }

    @Test func openingAFinishedConversationHasNoTurn() {
        #expect(store([said("a", 1), reply(to: "a", 2, .done)]).turn == nil)
    }

    @Test func openingDuringTheLastAnswerJoinsIt() {
        #expect(store([said("a", 1), reply(to: "a", 2, .done), said("b", 3), reply(to: "b", 4, .working)]).turn == "b")
    }

    @Test func anOldMessageAnsweredAgainMovesNothing() {
        #expect(store([said("a", 1), reply(to: "a", 2, .working), said("b", 3), reply(to: "b", 4, .done)]).turn == nil)
    }

    @Test func aMessageDuringAnAnswerJoinsTheExchange() async {
        let chat = store([said("a", 1), reply(to: "a", 2, .working)])
        _ = await chat.enqueue(text: "and one more", drafts: [], about: nil)
        #expect(chat.turn == "a")
        #expect(chat.sentCount == 1)
    }

    @Test func aMessageAfterTheAnswerStartsAnExchange() async {
        let chat = store([said("a", 1), reply(to: "a", 2, .done)])
        _ = await chat.enqueue(text: "next", drafts: [], about: nil)
        #expect(chat.turn == chat.pending.first?.id)
        #expect(chat.turn != nil)
    }

    @Test func messagesWrittenOfflineStayTogether() async {
        let server = FakeServer()
        await server.set(down: true)
        let chat = store([], server: server)
        await chat.send(text: "one", drafts: [], about: nil)
        let first = chat.turn
        await chat.send(text: "two", drafts: [], about: nil)
        #expect(chat.pending.count == 2)
        #expect(chat.turn == first)
    }

    @Test func aMessageRightAfterDeliveryJoinsTheExchange() async {
        let chat = store([])
        await chat.send(text: "one", drafts: [], about: nil) // accepted, no sign of an answer yet
        #expect(chat.pending.isEmpty)
        let first = chat.turn
        await chat.send(text: "two", drafts: [], about: nil)
        #expect(first != nil)
        #expect(chat.turn == first)
    }

    @Test func aRefusedMessageDoesNotHoldTheNextOne() async {
        let server = FakeServer()
        await server.set(failWith: APIError(code: .tooLarge, message: "", retryAt: nil))
        let chat = store([], server: server)
        await chat.send(text: "one", drafts: [], about: nil)
        let first = chat.turn
        await server.set(failWith: nil)
        await chat.send(text: "two", drafts: [], about: nil)
        let second = chat.turn
        #expect(second != first)
        // Sent again while the second one waits for its answer: it comes after that one and belongs to the same exchange.
        if let failed = chat.items.first(where: { $0.id == first }) { await chat.retry(failed) }
        #expect(chat.turn == second)
        #expect(chat.sentCount == 3)
        #expect(chat.pending.isEmpty)
    }

    @Test func removingTheRefusedMessageGivesTheExchangeBack() async {
        let server = FakeServer()
        await server.set(failWith: APIError(code: .tooLarge, message: "", retryAt: nil))
        let chat = store([said("a", 1), reply(to: "a", 2, .done)], server: server)
        await chat.send(text: "one", drafts: [], about: nil)
        #expect(chat.turn != nil)
        if let id = chat.turn { await chat.discard(id) }
        #expect(chat.turn == nil)
        #expect(chat.pending.isEmpty)
    }

    @Test func aRefusedMessageSentAgainIsTheExchange() async {
        let server = FakeServer()
        await server.set(failWith: APIError(code: .tooLarge, message: "", retryAt: nil))
        let chat = store([said("a", 1), reply(to: "a", 2, .done)], server: server)
        await chat.send(text: "one", drafts: [], about: nil)
        let id = chat.turn
        await server.set(failWith: nil)
        if let failed = chat.items.first(where: { $0.id == id }) { await chat.retry(failed) }
        #expect(id != nil)
        #expect(chat.turn == id)
        #expect(chat.sentCount == 2)
    }
}

struct TurnLayoutTests {
    typealias Place = EndHold.Place

    @Test func aShortMessageNeedsOneScreen() {
        #expect(TurnLayout.minHeight(visible: 600, own: 60) == 600)
        #expect(TurnLayout.minHeight(visible: 0, own: 60) == 0)
    }

    @Test func aTallMessageShowsOnlyItsEnd() {
        #expect(TurnLayout.minHeight(visible: 600, own: 500) == 860)
    }

    @Test func aGrowingAnswerIsNotFollowed() {
        var h = EndHold()
        let end = Place(distance: 0, visible: 600, content: 2000), grown = Place(distance: 400, visible: 600, content: 2400)
        let r553 = h.restores(from: end, to: grown, fits: false)
        #expect(!r553)
        #expect(!h.held)
    }

    @Test func somethingLongerAboveIsCorrected() {
        var h = EndHold()
        let r726 = h.restores(from: Place(distance: 0, visible: 600, content: 2000), to: Place(distance: 80, visible: 600, content: 2080), fits: true)
        #expect(r726)
    }

    @Test func theKeyboardDoesNotHideTheEnd() {
        var h = EndHold()
        let r956 = h.restores(from: Place(distance: 0, visible: 600, content: 2400), to: Place(distance: 300, visible: 300, content: 2400), fits: false)
        #expect(r956)
    }

    @Test func theWayToTheEndIsNotLeavingIt() {
        var h = EndHold()
        h.moved(from: Place(distance: 197, visible: 600, content: 2000), to: Place(distance: 146, visible: 600, content: 2000))
        #expect(h.held)
    }

    @Test func theListCorrectingItselfIsNotThePerson() {
        var h = EndHold()
        let near = Place(distance: 454, visible: 658, content: 2016), far = Place(distance: 671, visible: 658, content: 2016)
        h.moved(from: near, to: far, settling: true)
        #expect(h.held)
        h.moved(from: near, to: far)
        #expect(!h.held)
    }

    @Test func aFingerLetsGoUntilTheEndIsReachedAgain() {
        var h = EndHold()
        let end = Place(distance: 0, visible: 600, content: 2000), away = Place(distance: 90, visible: 600, content: 2040)
        h.touched()
        let pulled = h.restores(from: end, to: away, fits: true)
        #expect(!pulled)
        h.moved(from: away, to: end)
        #expect(h.held)
    }

    @Test func whoScrolledAwayIsLeftAlone() {
        var h = EndHold()
        let up = Place(distance: 500, visible: 600, content: 2000)
        h.moved(from: Place(distance: 0, visible: 600, content: 2000), to: up)
        let r1350 = h.restores(from: up, to: Place(distance: 580, visible: 600, content: 2080), fits: true)
        #expect(!r1350)
        h.sent()
        let r1473 = h.restores(from: up, to: Place(distance: 580, visible: 600, content: 2080), fits: true)
        #expect(r1473)
    }
}
