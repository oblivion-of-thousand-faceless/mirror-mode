import Foundation

/// Talks to the communicator on the laptop: REST for history and sending, SSE for live updates.
struct Communicator: Sendable {
    let baseURL: URL
    let token: String

    struct OutgoingAttachment: Encodable {
        let kind: String
        let mime: String
        let data: String
    }

    struct Outgoing: Encodable {
        let id: String
        let thread: String
        let text: String
        let coach: String?
        let attachments: [OutgoingAttachment]
    }

    private func request(_ path: String, method: String = "GET", query: [URLQueryItem] = [], timeout: TimeInterval = 20) -> URLRequest {
        var comps = URLComponents(url: baseURL.appendingPathComponent(path), resolvingAgainstBaseURL: false)!
        if !query.isEmpty { comps.queryItems = query }
        var req = URLRequest(url: comps.url!, timeoutInterval: timeout)
        req.httpMethod = method
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        return req
    }

    private static let decoder = JSONDecoder()

    func health() async -> Bool {
        var req = URLRequest(url: baseURL.appendingPathComponent("health"), timeoutInterval: 4)
        req.httpMethod = "GET"
        guard let (_, resp) = try? await URLSession.shared.data(for: req) else { return false }
        return (resp as? HTTPURLResponse)?.statusCode == 200
    }

    func messages(limit: Int = 200) async throws -> [ChatMessage] {
        let (data, resp) = try await URLSession.shared.data(for: request("v1/messages", query: [.init(name: "limit", value: String(limit))]))
        try check(resp, data)
        return try Self.decoder.decode([ChatMessage].self, from: data)
    }

    func profile() async throws -> Profile {
        let (data, resp) = try await URLSession.shared.data(for: request("v1/profile"))
        try check(resp, data)
        return try Self.decoder.decode(Profile.self, from: data)
    }

    func coaches() async throws -> [Coach] {
        let (data, resp) = try await URLSession.shared.data(for: request("v1/coaches"))
        try check(resp, data)
        return try Self.decoder.decode([Coach].self, from: data)
    }

    func send(_ msg: Outgoing) async throws -> ChatMessage {
        var req = request("v1/messages", method: "POST", timeout: 60)
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONEncoder().encode(msg)
        let (data, resp) = try await URLSession.shared.data(for: req)
        try check(resp, data)
        return try Self.decoder.decode(ChatMessage.self, from: data)
    }

    func mediaURL(_ relative: String) -> URL {
        var comps = URLComponents(url: baseURL.appendingPathComponent(String(relative.drop(while: { $0 == "/" }))), resolvingAgainstBaseURL: false)!
        comps.queryItems = [.init(name: "token", value: token)]
        return comps.url!
    }

    /// Live message updates. Ends when the connection drops; the caller reconnects.
    func events() -> AsyncThrowingStream<ChatMessage, Error> {
        let req = request("v1/events", timeout: 3600)
        return AsyncThrowingStream { continuation in
            let task = Task {
                do {
                    let (bytes, resp) = try await URLSession.shared.bytes(for: req)
                    guard (resp as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
                    var event = ""
                    var data = ""
                    for try await line in bytes.lines {
                        if line.hasPrefix("event:") { event = line.dropFirst(6).trimmingCharacters(in: .whitespaces) }
                        else if line.hasPrefix("data:") { data += line.dropFirst(5).trimmingCharacters(in: .whitespaces) }
                        if event == "message", !data.isEmpty, let d = data.data(using: .utf8) {
                            if let m = try? Self.decoder.decode(ChatMessage.self, from: d) { continuation.yield(m) }
                            event = ""; data = ""
                        }
                    }
                    continuation.finish()
                } catch {
                    continuation.finish(throwing: error)
                }
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }

    private func check(_ resp: URLResponse, _ data: Data) throws {
        guard let http = resp as? HTTPURLResponse else { throw URLError(.badServerResponse) }
        guard (200..<300).contains(http.statusCode) else {
            let msg = String(data: data, encoding: .utf8) ?? "HTTP \(http.statusCode)"
            throw NSError(domain: "Communicator", code: http.statusCode, userInfo: [NSLocalizedDescriptionKey: msg])
        }
    }
}
