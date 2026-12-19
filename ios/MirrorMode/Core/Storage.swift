import Foundation
import Security

/// The session token. Keychain only, this device only.
enum SessionVault {
    private static var query: [CFString: Any] {
        [kSecClass: kSecClassGenericPassword, kSecAttrService: "app.mirrormode.session", kSecAttrAccount: "current"]
    }

    static func load() -> Session? {
        var q = query
        q[kSecReturnData] = true
        var out: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return try? JSONDecoder().decode(Session.self, from: data)
    }

    @discardableResult
    static func save(_ session: Session) -> Bool {
        guard let data = try? JSONEncoder().encode(session) else { return false }
        clear()
        var q = query
        q[kSecValueData] = data
        q[kSecAttrAccessible] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly // background health sync needs it
        return SecItemAdd(q as CFDictionary, nil) == errSecSuccess
    }

    static func clear() { SecItemDelete(query as CFDictionary) }
}

/// Per-user folder on disk. Never backed up, encrypted until the first unlock.
struct UserFolder: Sendable {
    let root: URL

    init(userId: String) {
        let safe = userId.filter { $0.isLetter || $0.isNumber || $0 == "_" || $0 == "-" }
        self.init(root: URL.applicationSupportDirectory.appending(path: "Mirror/\(safe)", directoryHint: .isDirectory))
    }

    init(root: URL) {
        self.root = root
        let fm = FileManager.default
        for name in ["", "outbox", "media", "cache"] {
            try? fm.createDirectory(at: root.appending(path: name), withIntermediateDirectories: true,
                                    attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
        }
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        var url = root
        try? url.setResourceValues(values)
    }

    var outbox: URL { root.appending(path: "outbox") }
    var media: URL { root.appending(path: "media") }

    func read<T: Decodable>(_ type: T.Type, _ name: String) -> T? {
        guard let data = try? Data(contentsOf: root.appending(path: "cache/\(name).json")) else { return nil }
        return try? Wire.decoder.decode(type, from: data)
    }

    func write(_ value: some Encodable, _ name: String) {
        guard let data = try? Wire.encoder.encode(value) else { return }
        try? data.write(to: root.appending(path: "cache/\(name).json"), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    func erase() { try? FileManager.default.removeItem(at: root) }
}

/// Photos and voice notes, fetched with the session and kept on disk.
actor MediaStore {
    private let folder: UserFolder
    private let api: any MirrorAPI
    private var running: [String: Task<Data, Error>] = [:]

    init(folder: UserFolder, api: any MirrorAPI) {
        self.folder = folder
        self.api = api
    }

    static let localPrefix = "local:"

    private func file(_ key: String) -> URL {
        if key.hasPrefix(Self.localPrefix) { return folder.outbox.appending(path: String(key.dropFirst(Self.localPrefix.count))) }
        return folder.media.appending(path: key.replacingOccurrences(of: "/", with: "_"))
    }

    func data(for key: String) async throws -> Data {
        if let cached = try? Data(contentsOf: file(key)) { return cached }
        if let task = running[key] { return try await task.value }
        let task = Task { [api] in try await api.media(key: key) }
        running[key] = task
        defer { running[key] = nil }
        let data = try await task.value
        store(data, for: key)
        return data
    }

    func store(_ data: Data, for key: String) {
        try? data.write(to: file(key), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }
}
