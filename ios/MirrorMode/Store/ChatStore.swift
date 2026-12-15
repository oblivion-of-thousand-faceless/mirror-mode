import Foundation
import Observation
import SwiftUI

@MainActor
@Observable
final class ChatStore {
    enum Link: Equatable { case connecting, online, offline }

    var messages: [ChatMessage] = []
    var profile: Profile?
    var coaches: [Coach] = []
    var link: Link = .connecting
    var lastError: String?
    /// True once history has loaded at least once, so the empty state never flashes during a reconnect.
    var loaded = false

    /// Media the phone sent itself, keyed by message id, so the chat never waits for the network to show it.
    var local: [String: [LocalAttachment]] = [:]

    var serverURL: String {
        didSet { UserDefaults.standard.set(serverURL, forKey: "serverURL"); restart() }
    }
    var token: String {
        didSet { UserDefaults.standard.set(token, forKey: "token"); restart() }
    }

    private var loop: Task<Void, Never>?

    init() {
        serverURL = UserDefaults.standard.string(forKey: "serverURL") ?? "http://127.0.0.1:8787"
        token = UserDefaults.standard.string(forKey: "token") ?? ""
    }

    var api: Communicator? {
        guard let url = URL(string: serverURL), !token.isEmpty else { return nil }
        return Communicator(baseURL: url, token: token)
    }

    func start() {
        guard loop == nil else { return }
        loop = Task { await run() }
    }

    func restart() {
        loop?.cancel()
        loop = nil
        start()
    }

    private func run() async {
        var backoff: UInt64 = 1
        while !Task.isCancelled {
            guard let api else {
                link = .offline
                try? await Task.sleep(nanoseconds: 2_000_000_000)
                continue
            }
            do {
                let history = try await api.messages()
                merge(history, replaceAll: true)
                loaded = true
                coaches = (try? await api.coaches()) ?? coaches
                await refreshProfile()
                link = .online
                lastError = nil
                backoff = 1
                for try await m in api.events() {
                    merge([m])
                    if m.status == "done" || m.status == "error" { Task { await refreshProfile() } }
                    if m.coach != nil, !coaches.contains(where: { $0.slug == m.coach }), m.status == "done" {
                        coaches = (try? await api.coaches()) ?? coaches
                    }
                }
            } catch {
                if Task.isCancelled { return }
                lastError = error.localizedDescription
            }
            link = .offline
            try? await Task.sleep(nanoseconds: backoff * 1_000_000_000)
            backoff = min(backoff * 2, 15)
        }
    }

    private func merge(_ incoming: [ChatMessage], replaceAll: Bool = false) {
        var byId = Dictionary(uniqueKeysWithValues: (replaceAll ? messages.filter { $0.status == "sending" } : messages).map { ($0.id, $0) })
        for m in incoming {
            if let cur = byId[m.id], cur.updated > m.updated, cur.status != "sending" { continue }
            byId[m.id] = m
        }
        let sorted = byId.values.sorted { a, b in
            if a.seq == b.seq { return a.created < b.created }
            if a.seq == Int.max { return false }
            if b.seq == Int.max { return true }
            return a.seq < b.seq
        }
        withAnimation(.spring(duration: 0.35)) { messages = sorted }
    }

    func send(text: String, attachments: [LocalAttachment]) {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty || !attachments.isEmpty else { return }
        let id = UUID().uuidString.lowercased()
        let now = ISO8601DateFormatter.withFraction.string(from: .now)
        let pending = ChatMessage(
            seq: Int.max, id: id, thread: "main", role: "user", coach: nil, text: trimmed, transcript: nil,
            attachments: [], status: "sending", steps: [], replyTo: nil, createdAt: now, updatedAt: now
        )
        local[id] = attachments
        withAnimation(.spring(duration: 0.35)) { messages.append(pending) }

        let outgoing = Communicator.Outgoing(
            id: id, thread: "main", text: trimmed, coach: nil,
            attachments: attachments.map { .init(kind: $0.kind.rawValue, mime: $0.mime, data: $0.data.base64EncodedString()) }
        )
        Task {
            guard let api else { markFailed(id); return }
            do {
                let saved = try await api.send(outgoing)
                merge([saved])
            } catch {
                lastError = error.localizedDescription
                markFailed(id)
            }
        }
    }

    func retry(_ id: String) {
        guard let m = messages.first(where: { $0.id == id }) else { return }
        let atts = local[id] ?? []
        messages.removeAll { $0.id == id }
        send(text: m.text, attachments: atts)
    }

    private func markFailed(_ id: String) {
        if let i = messages.firstIndex(where: { $0.id == id }) { messages[i].status = "failed" }
    }

    func refreshProfile() async {
        guard let api, let p = try? await api.profile() else { return }
        if p != profile { withAnimation(.spring(duration: 0.6)) { profile = p } }
    }

    func reply(to id: String) -> ChatMessage? {
        messages.first { $0.replyTo == id }
    }

    func coach(_ slug: String?) -> Coach? {
        coaches.first { $0.slug == (slug ?? "orchestrator") }
    }
}
