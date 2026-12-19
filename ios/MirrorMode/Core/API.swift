import Foundation

/// Everything the screens need from the server. `LiveAPI` talks to it, `DemoAPI` is the bundled data set.
protocol MirrorAPI: Sendable {
    func me() async throws -> Me
    func patchMe(_ patch: MePatch) async throws -> Me
    func setConsent(_ update: ConsentUpdate) async throws -> Me
    func messages(before: Int?, limit: Int) async throws -> MessagePage
    func send(_ message: OutgoingMessage) async throws -> Message
    func changes(cursor: String?, wait: Int) async throws -> Changes
    func undo(receipt id: String) async throws -> Receipt
    func media(key: String) async throws -> Data
    func today() async throws -> Today
    func calendar(from: Day, to: Day) async throws -> CalendarRange
    func day(_ date: Day) async throws -> DayDetail
    func body() async throws -> BodyState
    func trends(days: Int) async throws -> Trends
    func known() async throws -> Known
    func upload(_ health: HealthUpload) async throws -> Int
    func startWhoop() async throws -> URL
    func disconnectWhoop() async throws
    func connections() async throws -> Connections
    func export() async throws -> Data
    func deleteAccount() async throws
    func signOut(everywhere: Bool) async throws
}

struct APIError: Error, Sendable, Equatable {
    enum Code: String, LenientEnum {
        case unauthorized, forbidden, notFound = "not_found", invalid, tooLarge = "too_large", limit
        case consentRequired = "consent_required", conflict, unavailable, unknown
        static let fallback = Code.unknown
    }
    var code: Code
    var message: String
    var retryAt: Date?

    /// Waiting and sending the same thing again can help.
    var isTemporary: Bool { code == .unavailable || code == .unknown }
}

extension Error {
    var isCancellation: Bool { self is CancellationError || (self as? URLError)?.code == .cancelled }
    var isConnectivity: Bool { self is URLError && !isCancellation }
}

struct LiveAPI: MirrorAPI {
    let baseURL: URL
    let token: String?
    private let session: URLSession

    init(baseURL: URL, token: String?) {
        self.baseURL = baseURL
        self.token = token
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = 35 // longer than the 20 s long poll
        c.waitsForConnectivity = false
        session = URLSession(configuration: c)
    }

    // Auth
    /// One value for one sign-in. Any error means starting over with a new one.
    func challenge() async throws -> Challenge { try await call("GET", "/v1/auth/challenge") }
    func signInWithApple(identityToken: String, authorizationCode: String, nonce: String, name: String?) async throws -> Session {
        struct Body: Encodable { var identityToken, authorizationCode, nonce: String; var name: String? }
        return try await call("POST", "/v1/auth/apple", body: Body(identityToken: identityToken, authorizationCode: authorizationCode, nonce: nonce, name: name))
    }

    #if DEBUG
    func signInForDevelopment(name: String) async throws -> Session {
        try await call("POST", "/v1/auth/dev", body: ["name": name])
    }
    #endif

    func signOut(everywhere: Bool) async throws { try await raw("POST", "/v1/auth/signout", body: ["everywhere": everywhere]) }

    // Account
    func me() async throws -> Me { try await call("GET", "/v1/me") }
    func patchMe(_ patch: MePatch) async throws -> Me { try await call("PATCH", "/v1/me", body: patch) }
    func setConsent(_ update: ConsentUpdate) async throws -> Me { try await call("PUT", "/v1/consent", body: update) }

    // Chat
    func messages(before: Int?, limit: Int) async throws -> MessagePage {
        try await call("GET", "/v1/messages", query: ["before": before.map(String.init), "limit": String(limit)])
    }
    func send(_ message: OutgoingMessage) async throws -> Message {
        let ack: MessageAck = try await call("POST", "/v1/messages", body: message)
        return ack.message
    }
    func changes(cursor: String?, wait: Int) async throws -> Changes {
        try await call("GET", "/v1/changes", query: ["cursor": cursor, "wait": cursor == nil ? nil : String(wait)])
    }
    func undo(receipt id: String) async throws -> Receipt {
        let ack: ReceiptAck = try await call("POST", "/v1/receipts/\(Self.segment(id))/undo")
        return ack.receipt
    }
    func media(key: String) async throws -> Data {
        try await raw("GET", "/v1/media/" + key.split(separator: "/").map { Self.segment(String($0)) }.joined(separator: "/"))
    }

    // Screens
    func today() async throws -> Today { try await call("GET", "/v1/today") }
    func calendar(from: Day, to: Day) async throws -> CalendarRange {
        try await call("GET", "/v1/calendar", query: ["from": from.description, "to": to.description])
    }
    func day(_ date: Day) async throws -> DayDetail { try await call("GET", "/v1/day", query: ["date": date.description]) }
    func body() async throws -> BodyState { try await call("GET", "/v1/body") }
    func trends(days: Int) async throws -> Trends { try await call("GET", "/v1/trends", query: ["days": String(days)]) }

    func known() async throws -> Known { try await call("GET", "/v1/known") }

    // Health and connections
    func upload(_ health: HealthUpload) async throws -> Int {
        let r: Accepted = try await call("POST", "/v1/health", body: health)
        return r.accepted
    }
    func startWhoop() async throws -> URL {
        let r: StartURL = try await call("POST", "/v1/connections/whoop/start")
        return r.url
    }
    func disconnectWhoop() async throws { try await raw("DELETE", "/v1/connections/whoop") }
    func connections() async throws -> Connections { try await call("GET", "/v1/connections") }

    // Data
    func export() async throws -> Data { try await raw("GET", "/v1/export") }
    func deleteAccount() async throws { try await raw("DELETE", "/v1/account") }

    // MARK: Transport

    private static func segment(_ s: String) -> String {
        s.addingPercentEncoding(withAllowedCharacters: .alphanumerics.union(CharacterSet(charactersIn: "-_.~"))) ?? s
    }

    private func call<T: Decodable>(_ method: String, _ path: String, query: [String: String?] = [:], body: (any Encodable & Sendable)? = nil) async throws -> T {
        try Wire.decoder.decode(T.self, from: try await raw(method, path, query: query, body: body))
    }

    @discardableResult
    private func raw(_ method: String, _ path: String, query: [String: String?] = [:], body: (any Encodable & Sendable)? = nil) async throws -> Data {
        guard var parts = URLComponents(url: baseURL, resolvingAgainstBaseURL: false) else { throw URLError(.badURL) }
        parts.percentEncodedPath = path
        let items = query.compactMap { k, v in v.map { URLQueryItem(name: k, value: $0) } }
        if !items.isEmpty {
            parts.queryItems = items
            // "+" is legal in a query but servers read it as a space.
            parts.percentEncodedQuery = parts.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        }
        guard let url = parts.url else { throw URLError(.badURL) }
        var request = URLRequest(url: url)
        request.httpMethod = method
        if let token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try Wire.encoder.encode(body)
        }
        let (data, response) = try await session.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else { throw Self.error(status: status, data: data) }
        return data
    }

    static func error(status: Int, data: Data) -> APIError {
        struct Envelope: Decodable {
            struct Body: Decodable { var code: APIError.Code; var message: String?; var retryAt: Date? }
            var error: Body
            var retryAt: Date?
        }
        if let e = try? Wire.decoder.decode(Envelope.self, from: data) {
            return APIError(code: e.error.code, message: e.error.message ?? "", retryAt: e.error.retryAt ?? e.retryAt)
        }
        let code: APIError.Code = switch status {
        case 401: .unauthorized
        case 403: .forbidden
        case 404: .notFound
        case 409: .conflict
        case 413: .tooLarge
        case 429: .limit
        case 400..<500: .invalid
        default: .unavailable
        }
        return APIError(code: code, message: "HTTP \(status)", retryAt: nil)
    }
}
