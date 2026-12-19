import Foundation
import Testing
@testable import MirrorMode

@MainActor
@Suite("Sessions, one phone and several people", .serialized)
struct SessionTests {
    private let servers = ["a": FakeServer(), "b": FakeServer()]
    private let vault = SessionVault(service: "test.\(UUID().uuidString)")
    private let defaults = UserDefaults(suiteName: "test.\(UUID().uuidString)")!
    private let ids = ["a": "a\(UUID().uuidString)", "b": "b\(UUID().uuidString)"]

    private func make() async -> AppModel {
        for (name, server) in servers {
            var me = DemoData.me(onboarded: true)
            me.name = name
            me.userId = ids[name]!
            await server.set(profile: me)
        }
        return AppModel(options: LaunchOptions([]), vault: vault, defaults: defaults) { [servers] token in servers[token ?? ""]! }
    }
    private func session(_ name: String) -> Session { Session(token: name, userId: ids[name]!, isNew: false) }
    private func settle(_ done: () async -> Bool) async { for _ in 0..<1000 { if await done() { return }; try? await Task.sleep(for: .milliseconds(5)) } }

    @Test func expiredSessionLeavesNothingForTheNextPerson() async throws {
        let app = await make()
        await app.begin(session("a"))
        #expect(app.me?.name == "a" && app.phase == .main)
        defaults.set(true, forKey: "health.enabled.\(ids["a"]!)")
        await servers["a"]!.set(down: true)
        let a = try #require(app.person)
        #expect(await a.chat.enqueue(text: "unsent", drafts: [], about: nil))
        app.draftText = "secret"
        app.drafts = [Draft(kind: .photo, mime: "image/jpeg", data: Data([1]))]
        app.about = AskContext(title: "Sleep", about: About(topic: .sleep))
        a.folder.write(DemoData.me(onboarded: true), "me")

        a.chat.onAPIError(APIError(code: .unauthorized, message: "", retryAt: nil))
        #expect(app.phase == .welcome && app.draftText.isEmpty && app.drafts.isEmpty && app.about == nil && app.me == nil)
        #expect(vault.load() == nil)
        // A late answer must not bring the cache back.
        a.folder.write(DemoData.me(onboarded: true), "me")
        #expect(a.folder.read(Me.self, "me") == nil)

        await app.begin(session("b"))
        #expect(app.me?.name == "b" && !app.healthEnabled)
        #expect(app.person?.chat.items.isEmpty == true)

        #expect(await app.signOut())
        await app.begin(session("a"))
        #expect(app.healthEnabled, "the permission belongs to the account")
        await settle { app.person?.chat.pending.count == 1 }
        #expect(app.person?.chat.pending.map(\.text) == ["unsent"])
        #expect(await app.deleteAccount())
    }

    @Test func lateAnswersOfAnOldSessionAreIgnored() async throws {
        let app = await make()
        await app.begin(session("a"))
        let a = try #require(app.person)
        await servers["a"]!.set(held: true)
        let consent = Task { await app.setConsent(accepted: true, healthToAi: true) }
        await settle { await servers["a"]!.waiting == 1 }
        #expect(await app.signOut())
        await app.begin(session("b"))
        await servers["a"]!.set(held: false)
        _ = await consent.value
        #expect(app.me?.name == "b")
        #expect(app.person?.folder.read(Me.self, "me")?.name == "b")
        a.chat.onAPIError(APIError(code: .unauthorized, message: "", retryAt: nil))
        a.dashboard.onAPIError(APIError(code: .consentRequired, message: "", retryAt: nil))
        #expect(app.phase == .main && app.me?.name == "b" && vault.load()?.token == "b")
        #expect(await app.deleteAccount())
    }

    @Test func someoneNewStartsInTheConversation() async {
        let app = await make()
        var fresh = DemoData.me(onboarded: false)
        let agreed = fresh
        fresh.consent = .init(version: nil, acceptedAt: nil, healthToAi: false)
        await servers["a"]!.set(profile: fresh)
        await app.begin(session("a"))
        #expect(app.phase == .consent)
        await servers["a"]!.set(profile: agreed)
        #expect(await app.setConsent(accepted: true, healthToAi: false))
        #expect(app.phase == .main && app.tab == .coach)
        #expect(await app.deleteAccount())
    }

    @Test func failedGlobalSignOutKeepsTheSession() async {
        let app = await make()
        await app.begin(session("a"))
        await servers["a"]!.set(down: true)
        #expect(await app.signOut(everywhere: true) == false)
        #expect(app.phase == .main && vault.load() != nil)
        #expect(await app.signOut(), "signing out here works offline")
        #expect(app.phase == .welcome)
    }

    @Test func draftSurvivesAFullDisk() async throws {
        let app = await make()
        await app.begin(session("a"))
        let p = try #require(app.person)
        try FileManager.default.removeItem(at: p.folder.outbox)
        try Data().write(to: p.folder.outbox) // a file in place of the folder: every write fails
        app.draftText = "do not lose me"
        app.drafts = [Draft(kind: .photo, mime: "image/jpeg", data: Data([1]))]
        app.send()
        await settle { !app.sending }
        #expect(app.draftText == "do not lose me" && app.drafts.count == 1 && p.chat.sendProblem)
        try FileManager.default.removeItem(at: p.folder.outbox)
        try FileManager.default.createDirectory(at: p.folder.outbox, withIntermediateDirectories: true)
        app.send()
        app.draftText += " and this came later"
        await settle { !app.sending }
        #expect(app.draftText == " and this came later" && app.drafts.isEmpty)
        #expect(await app.deleteAccount())
    }

    @Test func nothingIsSentWhileAPhotoIsComing() async {
        let app = await make()
        await app.begin(session("a"))
        app.draftText = "lunch"
        app.importPhotos([{ try? await Task.sleep(for: .seconds(30)); return nil }])
        #expect(app.preparing == 1 && !app.canSend)
        app.send()
        #expect(!app.sending && app.draftText == "lunch")
        #expect(await app.signOut())
        #expect(app.preparing == 0)
        await app.begin(session("b"))
        #expect(app.drafts.isEmpty && !app.photoFailed)
        #expect(await app.deleteAccount())
    }

    @Test func keychainReplacesInPlaceAndClears() {
        #expect(vault.load() == nil)
        #expect(vault.save(session("a")) && vault.save(session("b")))
        #expect(vault.load()?.token == "b")
        #expect(vault.clear() && vault.load() == nil)
        #expect(vault.clear(), "nothing to delete is fine")
    }

    @Test func interruptedRecordingWaitsForTheUser() async {
        let app = await make()
        await app.begin(session("a"))
        let r = VoiceRecorder(simulated: true)
        await r.start()
        r.interrupt()
        guard case .review(let note) = r.state else { Issue.record("not kept"); return }
        #expect(note.kind == .audio && (note.durationSec ?? 0) > 0)
        await r.start()
        #expect(r.state == .review(note), "a kept note is not recorded over")
        r.cancel()
        #expect(r.state == .idle)
        #expect(await app.deleteAccount())
    }
}

@Suite("Health ledger and plan changes")
struct LedgerTests {
    private let d19 = Day("2026-12-19")!, d18 = Day("2026-12-18")!

    @Test func sleepThatMovesOverMidnightRecountsBothDays() {
        var l = HealthLedger(since: Day("2026-11-20")!)
        #expect(l.add("s1", from: d18, to: d18, sleep: true).contains(d18))
        // The night goes on after midnight: yesterday has to be sent again, now empty.
        #expect(l.add("s2", from: d19, to: d19, sleep: true).isSuperset(of: [d18, d19]))
    }

    @Test func oldDeletionsFindTheirDay() {
        var l = HealthLedger(since: Day("2026-06-01")!)
        let old = Day("2026-07-04")!
        _ = l.add("w", from: old, to: old, sleep: false)
        #expect(l.remove("w", sleep: false) == [old])
        #expect(l.remove("w", sleep: false) == nil)
    }

    @Test func totalsAreComparedWithWhatWasSent() {
        var l = HealthLedger(since: d18)
        var a = HealthDay(date: d18), b = HealthDay(date: d19)
        a.steps = 5000; b.steps = 900
        l.sent([a, b])
        #expect(l.changedTotals([a, b]).isEmpty)
        a.steps = nil // everything on that day was deleted
        #expect(l.changedTotals([a, b]) == [d18])
        l.prune(today: Day("2028-12-19")!)
        #expect(l.since == Day("2028-12-19")!.adding(-400))
    }

    @Test func onlyARealChangeOfPlanCounts() {
        let old = DemoData.todayScreen(.normal)
        var done = old
        done.items[0].status = .done
        #expect(!Dashboard.isDifferentPlan(old, done) && !Dashboard.isDifferentPlan(nil, old))
        var changed = old
        changed.items[0].title = "Easy swim"
        #expect(Dashboard.isDifferentPlan(old, changed))
        changed.date = old.date.adding(1)
        #expect(!Dashboard.isDifferentPlan(old, changed), "a new day is not a change")
    }

    @Test func theReasonIsTheUsersOwnWords() {
        let now = Date()
        func m(_ id: String, _ role: Message.Role, _ text: String, _ kind: String? = nil, undone: Bool = false, replyTo: String? = nil) -> Message {
            Message(seq: 1, rev: 1, id: id, role: role, text: text, transcript: nil, attachments: [], status: .done, activity: nil,
                    receipts: kind.map { [Receipt(id: id, area: .training, kind: $0, title: "", detail: nil, undoable: true, undone: undone, at: now)] } ?? [], replyTo: replyTo, createdAt: now)
        }
        let said = m("u", .user, "My knee  hurts,\nwhat about today?")
        #expect(ChatStore.reason(forChangeAt: now, in: [said, m("r", .mirror, "ok", "plan", replyTo: "u")]) == "My knee hurts, what about today?")
        #expect(ChatStore.reason(forChangeAt: now, in: [said, m("r", .mirror, "ok", "plan", undone: true, replyTo: "u")]) == nil)
        #expect(ChatStore.reason(forChangeAt: now, in: [said, m("r", .mirror, "ok", "meal", replyTo: "u")]) == nil)
    }
}
