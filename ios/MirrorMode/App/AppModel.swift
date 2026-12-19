import Foundation
import Observation
import SwiftUI

/// What a question is about. Only `about`, a topic and an id, travels to the server; `title` stays on the phone.
struct AskContext: Hashable, Sendable {
    var title: String
    var about: About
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
    /// The Keychain refused to store the session.
    var sessionNotStored = false

    // Composer: one draft for the whole app, so it is never lost by changing tabs.
    var draftText = ""
    var drafts: [Draft] = []
    var about: AskContext?
    var focusComposer = 0
    /// The training item whose exercises are open.
    var openSession: PlanItem?
    /// The page with what Mirror goes by is asked for from another tab.
    var showKnown = false
    /// The training that is being done set by set. Kept on disk, so a closed app loses nothing.
    var guide: GuidedSession? {
        didSet { if guide != oldValue { person?.folder.write(guide, "guide") } }
    }
    /// Photos that are still being read and resized. Nothing is sent before they are in.
    private(set) var preparing = 0
    var photoFailed = false
    private(set) var sending = false
    var canSend: Bool { preparing == 0 && !sending && (!drafts.isEmpty || !draftText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty) }

    var themeID: ThemeID { didSet { defaults.set(themeID.rawValue, forKey: "theme") } }
    var theme: Theme { Theme.all[themeID] ?? .ember }

    /// Belongs to the account, not to the phone: the next person starts without it.
    private(set) var healthEnabled = false
    private static func healthKey(_ userId: String) -> String { "health.enabled.\(userId)" }
    private func setHealth(_ on: Bool, for p: Person) {
        healthEnabled = on
        defaults.set(on, forKey: Self.healthKey(p.session.userId))
    }
    var lastHealthSync: Date?

    let recorder: VoiceRecorder
    let player = VoicePlayer()
    let options: LaunchOptions

    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private var refreshTask: Task<Void, Never>?
    @ObservationIgnored private var importTask: Task<Void, Never>?
    @ObservationIgnored private let vault: SessionVault
    @ObservationIgnored private let connect: @Sendable (String?) -> any MirrorAPI

    init(options: LaunchOptions = .current, vault: SessionVault = .shared, defaults given: UserDefaults? = nil,
         connect: @escaping @Sendable (String?) -> any MirrorAPI = { LiveAPI(baseURL: AppModel.serverURL, token: $0) }) {
        self.options = options
        self.vault = vault
        self.connect = connect
        defaults = given ?? (options.demo ? (UserDefaults(suiteName: "demo") ?? .standard) : .standard)
        if options.demo { defaults.removePersistentDomain(forName: "demo") }
        #if DEBUG
        if options.reset { vault.clear(); defaults.removeObject(forKey: "theme") }
        #endif
        themeID = options.theme ?? defaults.string(forKey: "theme").flatMap(ThemeID.init) ?? .ember
        recorder = VoiceRecorder(simulated: options.demo)
    }

    nonisolated static var serverURL: URL {
        (Bundle.main.object(forInfoDictionaryKey: "MirrorServerURL") as? String).flatMap(URL.init(string:)) ?? URL(string: "https://server.mirrormode.invalid")!
    }

    // MARK: Launch

    func launch() async {
        guard phase == .launching || phase == .unreachable else { return }
        if options.demo { return launchDemo() }
        guard let session = vault.load() else {
            phase = .welcome
            #if DEBUG
            if options.devSignIn { await signInForDevelopment() }
            #endif
            return
        }
        attach(session)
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
        case let s where s == "session" || s.hasPrefix("guide"): tab = .today; openSession = DemoData.plan(DemoData.today)[0]
        case let s where s.hasPrefix("exercise:"): tab = .today; openSession = DemoData.plan(DemoData.today)[0]
        case let s where s.hasPrefix("coach") || s.hasPrefix("photo"): tab = .coach
        case "ask": tab = .coach; ask(DemoData.plan(DemoData.today)[0].ask)
        case "recording": tab = .coach; Task { await recorder.start() }
        case "review": tab = .coach; Task { await recorder.start(); recorder.interrupt() }
        #if DEBUG
        case "denied": tab = .coach; recorder.showDenied()
        #endif
        default: tab = .you
        }
    }

    /// The current person, or nil when `p` is no longer the one using the app. Checked after every wait.
    private func isCurrent(_ p: Person) -> Bool { person === p }

    private func attach(_ session: Session) {
        attach(Person(session: session, api: connect(session.token), folder: UserFolder(userId: session.userId)))
    }

    private func attach(_ p: Person) {
        person?.chat.stop()
        person = p
        healthEnabled = defaults.bool(forKey: Self.healthKey(p.session.userId))
        guide = p.folder.read(GuidedSession.self, "guide").flatMap { $0.day == Day.today ? $0 : nil }
        p.chat.onDataChanged = { [weak self, weak p] in if let self, let p, self.isCurrent(p) { self.refreshSoon() } }
        p.chat.onAPIError = { [weak self, weak p] in if let p { self?.handle($0, from: p) } }
        p.dashboard.onAPIError = { [weak self, weak p] in if let p { self?.handle($0, from: p) } }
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
            // Someone new starts in the conversation, also when consent came in between.
            if first || phase == .consent { tab = new.onboarded ? .today : .coach }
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
            guard isCurrent(person) else { return }
            apply(fresh)
        } catch let e as APIError { handle(e, from: person) } catch {}
    }

    private func handle(_ e: APIError, from p: Person) {
        guard isCurrent(p) else { return } // an old session's error says nothing about this one
        switch e.code {
        case .unauthorized: if !options.demo { endSession(keepOutbox: true) }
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
            guard self.isCurrent(person) else { return }
            await self.rescheduleReminders()
        }
    }

    func becameActive() {
        guard phase == .main else { return }
        observeHealth()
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
        guard !signingIn else { return }
        signingIn = true
        defer { signingIn = false }
        do { await begin(try await run(LiveAPI(baseURL: Self.serverURL, token: nil))) } catch let e as APIError where e.code == .conflict {
            accountClosing = true
        } catch { signInFailed = true }
    }

    func begin(_ session: Session) async {
        guard vault.save(session) else { sessionNotStored = true; return }
        me = nil
        attach(session)
        // The language goes first: the server writes its greeting in it.
        await refreshMe(afterSignIn: true)
        if me == nil, person?.session == session { phase = .unreachable }
    }

    func setConsent(accepted: Bool, healthToAi: Bool) async -> Bool {
        guard let p = person else { return false }
        do {
            let new = try await p.api.setConsent(ConsentUpdate(version: Self.consentVersion, accepted: accepted, healthToAi: healthToAi))
            guard isCurrent(p) else { return true }
            apply(new)
            return true
        } catch { return !isCurrent(p) }
    }

    /// Signing out of this phone always works. "On all devices" needs the server's word: false means nothing was revoked.
    func signOut(everywhere: Bool = false) async -> Bool {
        guard let p = person else { return true }
        do { try await p.api.signOut(everywhere: everywhere) } catch {
            let alreadyRevoked = (error as? APIError)?.code == .unauthorized
            if everywhere, !alreadyRevoked, isCurrent(p) { return false }
        }
        if isCurrent(p) { endSession(keepOutbox: true) }
        return true
    }

    func deleteAccount() async -> Bool {
        guard let p = person else { return true }
        do { try await p.api.deleteAccount() } catch { return !isCurrent(p) }
        if isCurrent(p) {
            defaults.removeObject(forKey: Self.healthKey(p.session.userId))
            endSession(keepOutbox: false)
        }
        return true
    }

    /// The next person on this phone must find nothing. Only messages that were never sent stay, in their owner's folder.
    private func endSession(keepOutbox: Bool) {
        refreshTask?.cancel()
        person?.chat.stop()
        person?.folder.close(keepOutbox: keepOutbox)
        if !options.demo {
            vault.clear()
            HealthSync.stopObserving()
            Reminders.cancelAll()
        }
        recorder.cancel()
        player.stop()
        cancelImports()
        healthEnabled = false
        lastHealthSync = nil
        defaults.removeObject(forKey: "theme.server")
        draftText = ""
        drafts = []
        about = nil
        sending = false
        person = nil
        me = nil
        guide = nil
        Reminders.cancelRest()
        tab = .today
        openSession = nil
        showKnown = false
        phase = .welcome
    }

    // MARK: Composer

    /// Training with exercises opens them; everything else is a question, as before.
    func open(_ item: PlanItem) {
        if let w = item.workout, !w.exercises.isEmpty { openSession = item } else { ask(item.ask) }
    }

    /// The item as the plan has it now. Nil when it is no longer in it or its day is over.
    func live(_ item: PlanItem) -> PlanItem? {
        guard let t = person?.dashboard.today, t.date >= item.date else { return item }
        return t.items.first { $0.id == item.id }
    }

    /// Opens the conversation about a training with words to finish and send. A message that was already begun stays, with its own topic.
    func tell(_ words: String, about context: AskContext) {
        let begun = !draftText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !drafts.isEmpty
        let kept = begun ? about : context
        draftText = begun ? [draftText, context.title, words].filter { !$0.isEmpty }.joined(separator: "\n") : words
        ask(context)
        about = kept
    }

    func ask(_ context: AskContext) {
        openSession = nil
        about = context
        tab = .coach
        focusComposer += 1
    }

    /// Sends the draft, or `prompt` instead of the typed text. The composer is emptied only when the message is on disk.
    func send(_ prompt: String? = nil, note: Draft? = nil) {
        guard let p = person, !sending, preparing == 0 else { return }
        let typed = prompt == nil ? draftText : ""
        let body = (prompt ?? typed).trimmingCharacters(in: .whitespacesAndNewlines)
        let files = drafts + [note].compactMap { $0 }
        let topic = about
        guard !body.isEmpty || !files.isEmpty else { return }
        sending = true
        tab = .coach
        Task {
            let stored = await p.chat.enqueue(text: body, drafts: files, about: topic?.about)
            guard isCurrent(p) else { return }
            sending = false
            guard stored else {
                if let note { recorder.keep(note) }
                return
            }
            // Words typed in the meantime stay.
            if draftText.hasPrefix(typed) { draftText.removeFirst(typed.count) }
            drafts.removeAll { d in files.contains { $0.id == d.id } }
            if about == topic { about = nil }
            await p.chat.flush()
        }
    }

    func importPhotos(_ loads: [@MainActor @Sendable () async -> Data?]) {
        guard let p = person, preparing == 0 else { return }
        let batch = loads.prefix(4 - drafts.count)
        guard !batch.isEmpty else { return }
        preparing = batch.count
        importTask = Task {
            for load in batch {
                let data = await load()
                var draft: Draft?
                if let data { draft = await ImageTools.prepare(data) }
                guard !Task.isCancelled, isCurrent(p) else { return }
                if let draft { drafts.append(draft) } else { photoFailed = true }
                preparing -= 1
            }
        }
    }

    func cancelImports() {
        importTask?.cancel()
        importTask = nil
        preparing = 0
    }

    func record() {
        guard preparing == 0, !sending else { return }
        tab = .coach
        player.stop()
        Task { await recorder.start() }
    }

    func sendRecording() {
        let note: Draft? = if case .review(let kept) = recorder.state { kept } else { recorder.stop() }
        guard let note else { return }
        recorder.cancel()
        send("", note: note)
    }

    // MARK: Appearance, health, reminders

    func choose(_ id: ThemeID) {
        themeID = id
        defaults.set(id.rawValue, forKey: "theme.server")
        guard let p = person else { return }
        Task { if let new = try? await p.api.patchMe(MePatch(theme: id.rawValue)), isCurrent(p) { me = new } }
    }

    func connectHealth() async {
        guard let p = person else { return }
        guard !options.demo else { setHealth(true, for: p); lastHealthSync = Date(); return }
        do { try await HealthSync.requestAccess() } catch { return }
        guard isCurrent(p) else { return }
        setHealth(true, for: p)
        observeHealth()
        await syncHealth()
    }

    /// Runs on every launch, also in the background, where no person is attached yet.
    func observeHealth() {
        guard !options.demo, HealthSync.isAvailable, let id = person?.session.userId ?? vault.load()?.userId,
              defaults.bool(forKey: Self.healthKey(id)) else { return }
        HealthSync.observe { [weak self] in await self?.syncHealth() }
    }

    func syncHealth() async {
        guard !options.demo else { return }
        if person == nil, let session = vault.load() { attach(session) }
        guard let p = person, healthEnabled else { return }
        await p.health.sync()
        let last = await p.health.lastSync
        if isCurrent(p) { lastHealthSync = last }
    }

    func reminderOn(_ key: String) -> Bool { UserDefaults.standard.bool(forKey: key) }

    func rescheduleReminders() async {
        guard !options.demo else { return }
        let sleep = person?.dashboard.today?.sleep
        await Reminders.schedule(wake: sleep?.wake, bedtime: sleep?.bedtime)
    }
}
