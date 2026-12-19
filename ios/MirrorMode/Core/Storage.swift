import Foundation
import Security
import Synchronization

/// The session token. Keychain only, this device only.
struct SessionVault: Sendable {
    static let shared = SessionVault(service: "app.mirrormode.session")
    let service: String

    private var query: [CFString: Any] {
        [kSecClass: kSecClassGenericPassword, kSecAttrService: service, kSecAttrAccount: "current"]
    }
    /// Set before a deletion, so a token the Keychain refused to delete is never used again.
    private var endedKey: String { service + ".ended" }

    func load() -> Session? {
        guard !UserDefaults.standard.bool(forKey: endedKey) else { clear(); return nil }
        var q = query
        q[kSecReturnData] = true
        var out: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return try? JSONDecoder().decode(Session.self, from: data)
    }

    /// Replaces in place, so a failure never costs the token that was there.
    func save(_ session: Session) -> Bool {
        guard let data = try? JSONEncoder().encode(session) else { return false }
        let values: [CFString: Any] = [kSecValueData: data, kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly] // background health sync needs it
        var status = SecItemUpdate(query as CFDictionary, values as CFDictionary)
        if status == errSecItemNotFound { status = SecItemAdd(query.merging(values) { $1 } as CFDictionary, nil) }
        guard status == errSecSuccess else { return false }
        UserDefaults.standard.removeObject(forKey: endedKey)
        return true
    }

    @discardableResult
    func clear() -> Bool {
        UserDefaults.standard.set(true, forKey: endedKey)
        let status = SecItemDelete(query as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { return false }
        UserDefaults.standard.removeObject(forKey: endedKey)
        return true
    }
}

/// Per-user folder on disk. Never backed up, encrypted until the first unlock.
struct UserFolder: Sendable {
    let root: URL
    private let lease = Lease()

    /// Late answers of an ended session must not write caches back.
    private final class Lease: Sendable { let open = Mutex(true) }
    var isOpen: Bool { lease.open.withLock { $0 } }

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
        guard isOpen, let data = try? Wire.encoder.encode(value) else { return }
        try? data.write(to: root.appending(path: "cache/\(name).json"), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    /// Ends this session's use of the folder. Only messages that were never sent may stay, for the same person's next sign-in.
    func close(keepOutbox: Bool) {
        lease.open.withLock { $0 = false }
        let fm = FileManager.default
        if keepOutbox {
            for name in ["media", "cache"] { try? fm.removeItem(at: root.appending(path: name)) }
        } else { try? fm.removeItem(at: root) }
    }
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
        guard folder.isOpen else { return }
        try? data.write(to: file(key), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }
}
