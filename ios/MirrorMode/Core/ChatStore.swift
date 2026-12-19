import Foundation
import Network
import Observation

/// One row of the conversation: a server message, or a local one that is still on its way.
struct ChatItem: Identifiable, Equatable {
    enum Delivery: Equatable { case delivered, sending, waiting, failed(OutboxEntry.Failure) }
    var message: Message
    var delivery: Delivery
    var id: String { message.id }
}

@MainActor
@Observable
final class ChatStore {
    private(set) var messages: [Message] = []
    private(set) var pending: [OutboxEntry] = []
    private(set) var hasOlder = false
    private(set) var loadingOlder = false
    private(set) var loaded = false
    private(set) var online = true
    private(set) var sendingId: String?
    /// Raised once when an undo is refused because the entry changed later.
    var undoConflict = false
    var sendProblem = false
    var retryProblem = false
    private(set) var undoing: Set<String> = []
    /// Counts replies that saved something, for the success haptic.
    private(set) var savedCount = 0
    /// The own message that started the current exchange. The screen keeps it at the top while the answer grows below.
    private(set) var turn: String?
    /// Counts messages sent or sent again by the person: each one brings the current exchange on screen.
    private(set) var sentCount = 0

    @ObservationIgnored var onDataChanged: () -> Void = {}
    @ObservationIgnored var onAPIError: (APIError) -> Void = { _ in }

    @ObservationIgnored let media: MediaStore
    @ObservationIgnored private let api: any MirrorAPI
    @ObservationIgnored private let outbox: Outbox
    @ObservationIgnored private let folder: UserFolder
    @ObservationIgnored private var cursor: String?
    @ObservationIgnored private var syncTask: Task<Void, Never>?
    @ObservationIgnored private var flushing = false
    @ObservationIgnored private var flushAgain = false
    @ObservationIgnored private var monitor: NWPathMonitor?

    init(api: any MirrorAPI, folder: UserFolder) {
        self.api = api
        self.folder = folder
        outbox = Outbox(directory: folder.outbox)
        media = MediaStore(folder: folder, api: api)
        if let cached = folder.read([Message].self, "messages") {
            messages = cached
            hasOlder = !cached.isEmpty
            loaded = true
            joinRunningTurn()
        }
    }

    // MARK: What the screen shows

    var items: [ChatItem] {
        let known = Set(messages.map(\.id))
        let sent = messages.map { ChatItem(message: $0, delivery: .delivered) }
        let local = pending.filter { !known.contains($0.id) }.map { entry in
            let delivery: ChatItem.Delivery = if let f = entry.failure { .failed(f) } else if sendingId == entry.id { .sending } else if online { .sending } else { .waiting }
            return ChatItem(message: Self.message(from: entry), delivery: delivery)
        }
        return sent + local
    }

    /// What the person said before the plan changed at `moment`, in their own words.
    nonisolated static func reason(forChangeAt moment: Date, in messages: [Message]) -> String? {
        // The receipt arrives together with the new plan; a minute covers clocks that disagree.
        let change = messages.last { m in
            m.receipts.contains { $0.kind == "plan" && !$0.undone && $0.at <= moment.addingTimeInterval(60) && $0.at > moment.addingTimeInterval(-12 * 3600) }
        }
        guard let change, let said = messages.first(where: { $0.id == change.replyTo }) else { return nil }
        let words = (said.text.isEmpty ? said.transcript ?? "" : said.text).split(whereSeparator: \.isWhitespace).joined(separator: " ")
        guard words.count > 60 else { return words.isEmpty ? nil : words }
        let cut = words.prefix(60)
        return cut[..<(cut.lastIndex(of: " ") ?? cut.endIndex)] + "…"
    }

    /// Mirror is busy with something right now.
    var working: Message? { messages.last { $0.role == .mirror && ($0.status == .working || $0.status == .queued) } }

    /// While an answer is on its way, further messages belong to the same exchange: a new one would push that answer off the screen.
    private func beginTurn(_ id: String) {
        // Between the server's yes and the first sign of an answer only the own message says that something is under way.
        let underWay = working != nil || pending.contains { $0.id == turn && $0.failure == nil }
            || messages.contains { $0.id == turn && ($0.status == .queued || $0.status == .working) }
        if !underWay || !items.contains(where: { $0.id == turn }) { turn = id }
    }

    /// The app was opened while the last message was being answered. An older message that is answered again is left where it is.
    private func joinRunningTurn() {
        guard turn == nil, let asked = working?.replyTo, asked == messages.last(where: { $0.role == .user })?.id else { return }
        turn = asked
    }

    static func message(from e: OutboxEntry) -> Message {
        Message(seq: .max, rev: 0, id: e.id, role: .user, text: e.text, transcript: nil,
                attachments: e.files.map { Attachment(kind: $0.kind, key: MediaStore.localPrefix + $0.name, mime: $0.mime, durationSec: $0.durationSec) },
                status: .queued, activity: nil, receipts: [], replyTo: nil, createdAt: e.createdAt)
    }

    /// Server messages win by revision; order is the server's sequence.
    nonisolated static func merge(_ old: [Message], with new: [Message]) -> [Message] {
        var byId = Dictionary(old.map { ($0.id, $0) }, uniquingKeysWith: { $1 })
        for m in new where m.rev >= (byId[m.id]?.rev ?? .min) { byId[m.id] = m }
        return byId.values.sorted { $0.seq < $1.seq }
    }

    // MARK: Sync

    func start() {
        guard syncTask == nil else { return }
        syncTask = Task { [weak self] in
            await self?.reloadPending()
            await self?.syncLoop()
        }
        let m = NWPathMonitor()
        m.pathUpdateHandler = { [weak self] path in
            let up = path.status == .satisfied
            Task { @MainActor in if up { await self?.flush() } else { self?.online = false } }
        }
        m.start(queue: .global(qos: .utility))
        monitor = m
    }

    func stop() {
        syncTask?.cancel()
        syncTask = nil
        monitor?.cancel()
        monitor = nil
    }

    private func syncLoop() async {
        var delay = 1.0
        while !Task.isCancelled {
            do {
                if let cursor {
                    let c = try await api.changes(cursor: cursor, wait: 20)
                    online = true
                    apply(c.messages)
                    self.cursor = c.cursor
                    if c.dataChanged { onDataChanged() }
                } else {
                    let c = try await api.changes(cursor: nil, wait: 0)
                    let page = try await api.messages(before: nil, limit: 50)
                    online = true
                    replaceTail(with: page)
                    cursor = c.cursor
                    loaded = true
                }
                delay = 1
                await flush()
            } catch where error.isCancellation {
                return
            } catch let e as APIError {
                if e.code == .invalid { cursor = nil } // the server no longer knows this cursor
                onAPIError(e)
                if e.code == .unauthorized || e.code == .consentRequired { return clearTask() }
                try? await Task.sleep(for: .seconds(delay))
                delay = min(delay * 2, 30)
            } catch {
                online = false
                try? await Task.sleep(for: .seconds(delay))
                delay = min(delay * 2, 15)
            }
        }
    }

    private func clearTask() { syncTask = nil }

    private func replaceTail(with page: MessagePage) {
        if let first = page.messages.first, let last = messages.last, first.seq > last.seq + 1, page.hasOlder {
            messages = [] // a long absence: the cached history no longer touches the latest page
        }
        let reachesCache = page.messages.first.map { f in messages.first.map { $0.seq < f.seq } ?? false } ?? false
        apply(page.messages)
        if !reachesCache { hasOlder = page.hasOlder }
    }

    private func apply(_ new: [Message]) {
        guard !new.isEmpty else { return }
        let before = Dictionary(messages.map { ($0.id, $0.receipts.count) }, uniquingKeysWith: { $1 })
        if loaded, new.contains(where: { $0.role == .mirror && $0.receipts.count > (before[$0.id] ?? 0) }) { savedCount += 1 }
        messages = Self.merge(messages, with: new)
        joinRunningTurn()
        let ids = Set(new.map(\.id))
        for e in pending where ids.contains(e.id) { Task { await confirm(e, as: new.first { $0.id == e.id }) } }
        cacheMessages()
    }

    private func cacheMessages() { folder.write(Array(messages.suffix(80)), "messages") }

    func loadOlder() async {
        guard hasOlder, !loadingOlder, let first = messages.first else { return }
        loadingOlder = true
        defer { loadingOlder = false }
        do {
            let page = try await api.messages(before: first.seq, limit: 50)
            messages = Self.merge(messages, with: page.messages)
            hasOlder = page.hasOlder && !page.messages.isEmpty
        } catch {}
    }

    // MARK: Sending

    /// True once the message is safely on disk. Until then the composer keeps it.
    func enqueue(text: String, drafts: [Draft], about: About?) async -> Bool {
        guard folder.isOpen else { return false }
        let entry: OutboxEntry
        do { entry = try await outbox.add(text: text, drafts: drafts, about: about) } catch {
            sendProblem = true
            return false
        }
        beginTurn(entry.id)
        await reloadPending()
        sentCount += 1
        return true
    }

    func send(text: String, drafts: [Draft], about: About?) async {
        if await enqueue(text: text, drafts: drafts, about: about) { await flush() }
    }

    func retry(_ item: ChatItem) async {
        switch item.delivery {
        case .failed:
            try? await outbox.setFailure(nil, id: item.id)
            beginTurn(item.id)
            await reloadPending()
            sentCount += 1
            await flush()
        case .delivered:
            // The server has it but could not answer: the same id puts it back in the queue.
            let target = item.message.role == .user ? item.message : messages.first { $0.id == item.message.replyTo }
            guard let target else { return }
            var sending: [OutgoingMessage.Media] = []
            for a in target.attachments {
                // A repeat has to carry the same files, so without one of them there is nothing to send.
                guard let data = try? await media.data(for: a.key) else { retryProblem = true; return }
                sending.append(.init(kind: a.kind, mime: a.mime, data: data, durationSec: a.durationSec))
            }
            do {
                apply([try await api.send(OutgoingMessage(id: target.id, text: target.text.isEmpty ? nil : target.text, attachments: sending.isEmpty ? nil : sending, about: nil))])
                if target.id == items.last(where: { $0.message.role == .user })?.id { turn = target.id; sentCount += 1 }
            } catch let e as APIError { retryProblem = true; onAPIError(e) } catch { online = false }
        default: break
        }
    }

    func discard(_ id: String) async {
        await outbox.remove(id)
        await reloadPending()
        if turn == id {
            turn = nil
            joinRunningTurn()
        }
    }

    private func reloadPending() async { pending = await outbox.entries() }

    private func keepFiles(of entry: OutboxEntry, as message: Message) async {
        for (file, remote) in zip(entry.files, message.attachments) {
            if let data = try? await media.data(for: MediaStore.localPrefix + file.name) { await media.store(data, for: remote.key) }
        }
    }

    private func confirm(_ entry: OutboxEntry, as message: Message?) async {
        if let message { await keepFiles(of: entry, as: message) }
        await outbox.remove(entry.id)
        await reloadPending()
    }

    /// Sends everything that waits, oldest first. Only one run at a time.
    func flush() async {
        guard folder.isOpen else { return }
        if flushing { flushAgain = true; return }
        flushing = true
        defer { flushing = false; sendingId = nil }
        repeat {
            flushAgain = false
            for entry in await outbox.entries() where entry.failure == nil {
                guard folder.isOpen else { return }
                sendingId = entry.id
                do {
                    let message = try await api.send(try await outbox.payload(for: entry))
                    online = true
                    // The server's message takes the place of the local one before that one goes, so the row never blinks.
                    await keepFiles(of: entry, as: message)
                    apply([message])
                    await confirm(entry, as: nil)
                } catch let e as APIError {
                    if e.isTemporary { return }
                    if e.code == .unauthorized || e.code == .consentRequired { onAPIError(e); return }
                    let failure: OutboxEntry.Failure = switch e.code {
                    case .limit: .limit(e.retryAt)
                    case .tooLarge: .tooLarge
                    default: .rejected(e.message)
                    }
                    try? await outbox.setFailure(failure, id: entry.id)
                    await reloadPending()
                } catch {
                    if error is CocoaError { try? await outbox.setFailure(.rejected(""), id: entry.id); await reloadPending(); continue }
                    if !error.isCancellation { online = false }
                    return
                }
            }
        } while flushAgain
    }

    // MARK: Undo

    func undo(_ receipt: Receipt) async {
        guard receipt.undoable, !receipt.undone, undoing.insert(receipt.id).inserted else { return }
        defer { undoing.remove(receipt.id) }
        do {
            let updated = try await api.undo(receipt: receipt.id)
            for i in messages.indices {
                if let j = messages[i].receipts.firstIndex(where: { $0.id == receipt.id }) { messages[i].receipts[j] = updated }
            }
            cacheMessages()
            onDataChanged()
        } catch let e as APIError where e.code == .conflict {
            undoConflict = true
        } catch let e as APIError {
            onAPIError(e)
        } catch {
            if !error.isCancellation { online = false }
        }
    }
}
