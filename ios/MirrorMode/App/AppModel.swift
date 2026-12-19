import Foundation
import Observation
import SwiftUI

/// What a question is about. `context` travels to the server in `about`; the user sees only `title`.
struct AskContext: Hashable, Sendable {
    var title: String
    var context: String
    var prompts: [String] = []
}

/// Everything that belongs to one signed-in person.
@MainActor
final class Person {
    let session: Session
    let api: any MirrorAPI
    let folder: UserFolder
    let chat: ChatStore
    let dashboard: Dashboard
    let health: HealthSync

    init(session: Session, api: any MirrorAPI, folder: UserFolder) {
        self.session = session
        self.api = api
        self.folder = folder
        chat = ChatStore(api: api, folder: folder)
        dashboard = Dashboard(api: api, folder: folder)
        health = HealthSync(api: api, folder: folder)
    }
}

@MainActor
@Observable
final class AppModel {
    enum Phase: Equatable { case launching, unreachable, welcome, consent, main }
    enum Tab: String { case today, coach, you }

    static let consentVersion = 1

    private(set) var phase = Phase.launching
    var tab = Tab.today
    private(set) var person: Person?
    private(set) var me: Me?
    private(set) var signingIn = false
    var signInFailed = false
    /// An earlier account of the same person is still being deleted.
    var accountClosing = false

    // Composer: one draft for the whole app, so it is never lost by changing tabs.
    var draftText = ""
    var drafts: [Draft] = []
    var about: AskContext?
    var focusComposer = 0

    var themeID: ThemeID { didSet { defaults.set(themeID.rawValue, forKey: "theme") } }
    var theme: Theme { Theme.all[themeID] ?? .ember }

    var healthEnabled: Bool { didSet { defaults.set(healthEnabled, forKey: "health.enabled") } }
    var lastHealthSync: Date?

    let recorder: VoiceRecorder
    let player = VoicePlayer()
    let options: LaunchOptions

    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private var refreshTask: Task<Void, Never>?

    init(options: LaunchOptions = .current) {
        self.options = options
        defaults = options.demo ? (UserDefaults(suiteName: "demo") ?? .standard) : .standard
        if options.demo { defaults.removePersistentDomain(forName: "demo") }
        #if DEBUG
        if options.reset { SessionVault.clear(); defaults.removeObject(forKey: "theme"); defaults.removeObject(forKey: "health.enabled") }
        #endif
        themeID = options.theme ?? defaults.string(forKey: "theme").flatMap(ThemeID.init) ?? .ember
        healthEnabled = defaults.bool(forKey: "health.enabled")
        recorder = VoiceRecorder(simulated: options.demo)
    }

    static var serverURL: URL {
        (Bundle.main.object(forInfoDictionaryKey: "MirrorServerURL") as? String).flatMap(URL.init(string:)) ?? URL(string: "https://server.mirrormode.invalid")!
    }

    // MARK: Launch

    func launch() async {
        guard phase == .launching || phase == .unreachable else { return }
        if options.demo { return launchDemo() }
        guard let session = SessionVault.load() else {
            phase = .welcome
            #if DEBUG
            if options.devSignIn { await signInForDevelopment() }
            #endif
            return
        }
        attach(Person(session: session, api: LiveAPI(baseURL: Self.serverURL, token: session.token), folder: UserFolder(userId: session.userId)))
        if let cached = person?.folder.read(Me.self, "me") { apply(cached) }
        await refreshMe()
        if me == nil, phase == .launching || phase == .unreachable { phase = .unreachable }
    }

    private func launchDemo() {
        let folder = UserFolder(root: URL.temporaryDirectory.appending(path: "demo-\(UUID().uuidString)"))
        let api = DemoAPI(variant: DemoAPI.Variant(screen: options.screen))
        attach(Person(session: Session(token: "demo", userId: "demo", isNew: false), api: api, folder: folder))
        switch options.screen {
        case "welcome": me = DemoData.me(onboarded: false); phase = .welcome; return
        case "consent": me = DemoData.me(onboarded: false); phase = .consent; return
        default: break
        }
        apply(DemoData.me(onboarded: api.variant != .onboarding))
        switch options.screen ?? "today" {
        case let s where s.hasPrefix("today"): tab = .today
        case let s where s.hasPrefix("coach") || s.hasPrefix("photo"): tab = .coach
        case "ask": tab = .coach; ask(DemoData.plan(DemoData.today)[0].ask)
        case "recording": tab = .coach; Task { await recorder.start() }
        #if DEBUG
        case "denied": tab = .coach; recorder.showDenied()
        #endif
        default: tab = .you
        }
    }

    private func attach(_ p: Person) {
        person?.chat.stop()
        person = p
        p.chat.onDataChanged = { [weak self] in self?.refreshSoon() }
        p.chat.onAPIError = { [weak self] in self?.handle($0) }
        p.dashboard.onAPIError = { [weak self] in self?.handle($0) }
    }

    private func apply(_ new: Me) {
        let first = me == nil
        me = new
        person?.folder.write(new, "me")
        // The theme can be changed by talking, so a new value from the server wins once.
        if let t = new.theme.flatMap(ThemeID.init), t.rawValue != defaults.string(forKey: "theme.server") {
            if options.theme == nil { themeID = t }
            defaults.set(t.rawValue, forKey: "theme.server")
        }
        guard (new.consent.version ?? 0) >= Self.consentVersion, new.consent.acceptedAt != nil else {
            person?.chat.stop()
            phase = .consent
            return
        }
        if phase != .main {
            if first { tab = new.onboarded ? .today : .coach }
            phase = .main
            person?.chat.start()
            refreshSoon()
        }
    }

    func refreshMe(afterSignIn: Bool = false) async {
        guard let person else { return }
        do {
            var fresh = try await person.api.me()
            let zone = TimeZone.autoupdatingCurrent.identifier
            let language = Bundle.main.preferredLocalizations.first ?? "en"
            if afterSignIn || fresh.timezone != zone || fresh.language == nil {
                fresh = (try? await person.api.patchMe(MePatch(timezone: zone, language: afterSignIn || fresh.language == nil ? language : nil))) ?? fresh
            }
            guard self.person === person else { return }
            apply(fresh)
        } catch let e as APIError { handle(e) } catch {}
    }

    private func handle(_ e: APIError) {
        switch e.code {
        case .unauthorized: if !options.demo { endSession(erase: false) }
        case .consentRequired: person?.chat.stop(); phase = .consent
        default: break
        }
    }

    /// Several signals can arrive together (sync, undo, foreground); one refresh is enough.
    func refreshSoon() {
        refreshTask?.cancel()
        refreshTask = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(150))
            guard !Task.isCancelled, let self, let person = self.person else { return }
            async let m: Void = self.refreshMe()
            async let d: Void = person.dashboard.refresh()
            _ = await (m, d)
            await self.rescheduleReminders()
        }
    }

    func becameActive() {
        guard phase == .main else { return }
        person?.chat.start()
        refreshSoon()
        Task { await syncHealth() }
    }

    func wentToBackground() { person?.chat.stop() }

    // MARK: Session

    func challenge() async throws -> Challenge { try await LiveAPI(baseURL: Self.serverURL, token: nil).challenge() }

    func signInWithApple(identityToken: String, authorizationCode: String, nonce: String, name: String?) async {
        await signIn { try await $0.signInWithApple(identityToken: identityToken, authorizationCode: authorizationCode, nonce: nonce, name: name) }
    }

    #if DEBUG
    func signInForDevelopment() async {
        if options.demo { phase = .consent; return }
        await signIn { [name = options.devName] in try await $0.signInForDevelopment(name: name) }
    }
    #endif

    private func signIn(_ run: @Sendable (LiveAPI) async throws -> Session) async {
        signingIn = true
        defer { signingIn = false }
        do {
            let session = try await run(LiveAPI(baseURL: Self.serverURL, token: nil))
            SessionVault.save(session)
            me = nil
            attach(Person(session: session, api: LiveAPI(baseURL: Self.serverURL, token: session.token), folder: UserFolder(userId: session.userId)))
            // The language goes first: the server writes its greeting in it.
            await refreshMe(afterSignIn: true)
            if me == nil { phase = .unreachable }
        } catch let e as APIError where e.code == .conflict {
            accountClosing = true
        } catch { signInFailed = true }
    }

    func setConsent(accepted: Bool, healthToAi: Bool) async -> Bool {
        guard let person else { return false }
        do {
            apply(try await person.api.setConsent(ConsentUpdate(version: Self.consentVersion, accepted: accepted, healthToAi: healthToAi)))
            return true
        } catch { return false }
    }

    func signOut(everywhere: Bool = false) async {
        try? await person?.api.signOut(everywhere: everywhere)
        endSession(erase: true)
    }

    func deleteAccount() async -> Bool {
        do { try await person?.api.deleteAccount() } catch { return false }
        endSession(erase: true)
        return true
    }

    /// An expired session keeps unsent messages on disk; signing out or deleting the account removes everything.
    private func endSession(erase: Bool) {
        refreshTask?.cancel()
        person?.chat.stop()
        if !options.demo { SessionVault.clear(); HealthSync.stopObserving() }
        if erase {
            person?.folder.erase()
            Reminders.cancelAll()
            healthEnabled = false
            defaults.removeObject(forKey: "theme.server")
            draftText = ""
            drafts = []
            about = nil
        }
        person = nil
        me = nil
        phase = .welcome
    }

    // MARK: Composer

    func ask(_ context: AskContext) {
        about = context
        tab = .coach
        focusComposer += 1
    }

    func send(_ text: String? = nil) {
        guard let chat = person?.chat else { return }
        let body = (text ?? draftText).trimmingCharacters(in: .whitespacesAndNewlines)
        guard !body.isEmpty || !drafts.isEmpty else { return }
        let files = drafts
        let context = about?.context
        if text == nil { draftText = "" }
        drafts = []
        about = nil
        tab = .coach
        Task { await chat.send(text: body, drafts: files, about: context) }
    }

    func record() {
        tab = .coach
        player.stop()
        Task { await recorder.start() }
    }

    func sendRecording() {
        guard let note = recorder.stop() else { return }
        drafts.append(note)
        send()
    }

    // MARK: Appearance, health, reminders

    func choose(_ id: ThemeID) {
        themeID = id
        defaults.set(id.rawValue, forKey: "theme.server")
        Task { if let new = try? await person?.api.patchMe(MePatch(theme: id.rawValue)) { me = new } }
    }

    func connectHealth() async {
        guard !options.demo else { healthEnabled = true; lastHealthSync = Date(); return }
        do { try await HealthSync.requestAccess() } catch { return }
        healthEnabled = true
        observeHealth()
        await syncHealth()
    }

    func observeHealth() {
        guard healthEnabled, !options.demo, HealthSync.isAvailable else { return }
        HealthSync.observe { [weak self] in await self?.syncHealth() }
    }

    func syncHealth() async {
        guard healthEnabled, !options.demo else { return }
        // A background launch may arrive before the window exists.
        if person == nil, let session = SessionVault.load() {
            attach(Person(session: session, api: LiveAPI(baseURL: Self.serverURL, token: session.token), folder: UserFolder(userId: session.userId)))
        }
        guard let health = person?.health else { return }
        await health.sync()
        lastHealthSync = await health.lastSync
    }

    func reminderOn(_ key: String) -> Bool { UserDefaults.standard.bool(forKey: key) }

    func rescheduleReminders() async {
        guard !options.demo else { return }
        let sleep = person?.dashboard.today?.sleep
        await Reminders.schedule(wake: sleep?.wake, bedtime: sleep?.bedtime)
    }
}
