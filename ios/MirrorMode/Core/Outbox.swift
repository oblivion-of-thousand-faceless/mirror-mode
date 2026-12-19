import Foundation

/// A photo or voice note that is ready to be sent.
struct Draft: Sendable, Equatable, Identifiable {
    let id = UUID()
    var kind: AttachmentKind
    var mime: String
    var data: Data
    var durationSec: Double?
}

struct OutboxEntry: Codable, Sendable, Equatable, Identifiable {
    struct File: Codable, Sendable, Equatable { var name: String; var kind: AttachmentKind; var mime: String; var durationSec: Double? }
    enum Failure: Codable, Sendable, Equatable { case limit(Date?), tooLarge, rejected(String) }

    var id: String
    var text: String
    var about: About?
    var createdAt: Date
    var files: [File]
    var failure: Failure?
}

extension OutboxEntry {
    /// Messages queued by an older version carried free text in `about`. The text is dropped, the message stays.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        text = try c.decode(String.self, forKey: .text)
        about = try? c.decodeIfPresent(About.self, forKey: .about)
        createdAt = try c.decode(Date.self, forKey: .createdAt)
        files = try c.decode([File].self, forKey: .files)
        failure = try c.decodeIfPresent(Failure.self, forKey: .failure)
    }
}

/// Messages that the server has not confirmed yet. Each one lives on disk from the moment of sending,
/// so it survives a restart, and it is always retried with the same id.
actor Outbox {
    private let directory: URL

    init(directory: URL) {
        self.directory = directory
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    }

    private func record(_ id: String) -> URL { directory.appending(path: "\(id).json") }

    func entries() -> [OutboxEntry] {
        let files = (try? FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)) ?? []
        return files.filter { $0.pathExtension == "json" }
            .compactMap { try? Wire.decoder.decode(OutboxEntry.self, from: Data(contentsOf: $0)) }
            .sorted { ($0.createdAt, $0.id) < ($1.createdAt, $1.id) }
    }

    @discardableResult
    func add(id: String = UUID().uuidString.lowercased(), text: String, drafts: [Draft], about: About?, createdAt: Date = Date()) throws -> OutboxEntry {
        var files: [OutboxEntry.File] = []
        for (i, d) in drafts.enumerated() {
            let name = "\(id)-\(i).\(d.kind == .audio ? "m4a" : "jpg")"
            try d.data.write(to: directory.appending(path: name), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            files.append(.init(name: name, kind: d.kind, mime: d.mime, durationSec: d.durationSec))
        }
        // The record is written last: a crash before this leaves no half message behind.
        let entry = OutboxEntry(id: id, text: text, about: about, createdAt: createdAt, files: files, failure: nil)
        try save(entry)
        return entry
    }

    private func save(_ entry: OutboxEntry) throws {
        try Wire.encoder.encode(entry).write(to: record(entry.id), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    func payload(for entry: OutboxEntry) throws -> OutgoingMessage {
        let media = try entry.files.map {
            OutgoingMessage.Media(kind: $0.kind, mime: $0.mime, data: try Data(contentsOf: directory.appending(path: $0.name)), durationSec: $0.durationSec)
        }
        return OutgoingMessage(id: entry.id, text: entry.text.isEmpty ? nil : entry.text, attachments: media.isEmpty ? nil : media, about: entry.about)
    }

    func setFailure(_ failure: OutboxEntry.Failure?, id: String) throws {
        guard var entry = entries().first(where: { $0.id == id }) else { return }
        entry.failure = failure
        try save(entry)
    }

    func remove(_ id: String) {
        guard let entry = entries().first(where: { $0.id == id }) else { return }
        try? FileManager.default.removeItem(at: record(id))
        for f in entry.files { try? FileManager.default.removeItem(at: directory.appending(path: f.name)) }
    }
}
