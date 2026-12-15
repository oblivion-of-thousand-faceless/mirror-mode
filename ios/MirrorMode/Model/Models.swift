import Foundation

struct Step: Codable, Hashable, Identifiable {
    let id: String
    let label: String
    let state: String // running | done | error
    let detail: String?
}

struct RemoteAttachment: Codable, Hashable {
    let kind: String // photo | audio
    let mime: String
    let url: String
    let durationSec: Double?
}

struct ChatMessage: Codable, Identifiable, Hashable {
    let seq: Int
    let id: String
    let thread: String
    let role: String // user | coach | system
    let coach: String?
    var text: String
    var transcript: String?
    var attachments: [RemoteAttachment]
    var status: String // sending | queued | processing | done | error
    var steps: [Step]
    let replyTo: String?
    let createdAt: String
    let updatedAt: String

    var isUser: Bool { role == "user" }
    var isWorking: Bool { status == "processing" || status == "queued" || status == "sending" }
    var created: Date { ISO8601DateFormatter.withFraction.date(from: createdAt) ?? .now }
    var updated: Date { ISO8601DateFormatter.withFraction.date(from: updatedAt) ?? .now }
}

struct Coach: Codable, Identifiable, Hashable {
    let slug: String
    let title: String
    let color: String
    let builtIn: Bool
    var id: String { slug }
}

/// What the phone keeps locally for a message it sent, so thumbnails and audio work offline.
struct LocalAttachment: Hashable {
    enum Kind: String { case photo, audio }
    let kind: Kind
    let data: Data
    let mime: String
    var duration: TimeInterval = 0
}

extension ISO8601DateFormatter {
    nonisolated(unsafe) static let withFraction: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()
}
