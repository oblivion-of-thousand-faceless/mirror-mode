import Foundation
import Testing
@testable import MirrorMode

private final class BundleToken {}

private func fixture(_ name: String) throws -> Data {
    let url = try #require(Bundle(for: BundleToken.self).url(forResource: name, withExtension: "json", subdirectory: "Fixtures"), "missing \(name)")
    return try Data(contentsOf: url)
}

private func decode<T: Decodable>(_ type: T.Type, _ name: String) throws -> T { try Wire.decoder.decode(type, from: fixture(name)) }

@Suite("Contract decoding")
struct ContractTests {
    @Test func me() throws {
        let m = try decode(Me.self, "me")
        #expect(m.name == nil && m.consent.acceptedAt == nil && m.consent.healthToAi == false)
        #expect(m.theme == "tide" && m.limits.messagesLeft == 60 && m.features.whoop == false)
        #expect(m.processors.map(\.purpose) == [.replies, .voice, .other])
    }

    @Test func session() throws { #expect(try decode(Session.self, "session").isNew) }

    @Test func messages() throws {
        let page = try decode(MessagePage.self, "messages")
        #expect(page.hasOlder && page.messages.count == 2)
        let mine = page.messages[0], reply = page.messages[1]
        #expect(mine.attachments.map(\.kind) == [.audio, .photo] && mine.transcript == "Had a bowl")
        #expect(reply.status == .working && reply.replyTo == mine.id && reply.receipts.first?.area == .food)
        #expect(abs(mine.createdAt.timeIntervalSince1970 - 1_797_672_391.204) < 0.002)
        #expect(try decode(MessageAck.self, "message-ack").message.id == mine.id)
        #expect(try decode(Changes.self, "changes").dataChanged)
        #expect(try decode(ReceiptAck.self, "receipt-undo").receipt.undone)
    }

    @Test func todayWithUnknownValues() throws {
        let t = try decode(Today.self, "today-ready")
        #expect(t.items[1].area == .other && t.items[1].status == .open)
        #expect(t.habits[0].last7 == [true, nil, false, true, true, nil, true])
        #expect(t.sleep?.source == .appleHealth && t.energy?.confidence == .medium && t.movement?.workoutMinutes == nil)
        #expect(t.course?.state == .other && t.course?.points.first?.kg == 83.2 && t.course?.line == nil && t.course?.leads == false)
        #expect(t.course?.ask.about == About(topic: .course))
    }

    @Test func emptyToday() throws {
        let t = try decode(Today.self, "today-empty")
        #expect(t.planState == .onboarding && t.course == nil && t.energy == nil && t.food.kcalTarget == nil)
        #expect(t.next?.date == Day("2026-12-20") && t.next?.items.count == 1)
    }

    @Test func screens() throws {
        #expect(try decode(CalendarRange.self, "calendar").days.map(\.state) == [.partial, .open])
        #expect(try decode(DayDetail.self, "day").entries[1].source == .other)
        let body = try decode(BodyState.self, "body")
        #expect(body.muscles[0].hoursSince == 38.5 && body.muscles[1].trend == Muscle.Trend.none && body.goal == nil)
        #expect(try decode(Trends.self, "trends").series[0].usualHigh == nil)
        #expect(try decode(Connections.self, "connections").connections[0].connected == false)
        #expect(try decode(Accepted.self, "health-accepted").accepted == 31)
    }

    @Test func errors() throws {
        let limit = LiveAPI.error(status: 429, data: try fixture("error-limit"))
        #expect(limit.code == .limit && limit.retryAt != nil && !limit.isTemporary)
        #expect(LiveAPI.error(status: 418, data: try fixture("error-unknown")).code == .unknown)
        #expect(LiveAPI.error(status: 502, data: Data("<html>".utf8)).code == .unavailable)
        #expect(LiveAPI.error(status: 401, data: Data()).code == .unauthorized)
    }

    @Test func healthUploadSendsNulls() throws {
        var d = HealthDay(date: Day("2026-12-19")!)
        d.steps = 5000
        let json = try JSONSerialization.jsonObject(with: Wire.encoder.encode(HealthUpload(days: [d], workouts: [], deletedIds: ["x"]))) as? [String: Any]
        let day = try #require((json?["days"] as? [[String: Any]])?.first)
        #expect(day["steps"] as? Int == 5000 && day["weightKg"] is NSNull && day["date"] as? String == "2026-12-19")
    }

    @Test func aboutCarriesNoValues() throws {
        let item = About(topic: .item, ref: "p1")
        #expect(try JSONSerialization.jsonObject(with: Wire.encoder.encode(item)) as? [String: String] == ["topic": "item", "ref": "p1"])
        #expect(try JSONSerialization.jsonObject(with: Wire.encoder.encode(About(topic: .sleep))) as? [String: String] == ["topic": "sleep"])
    }

    @Test func whatIsKnown() throws {
        let k = try decode(Known.self, "known")
        #expect(k.noticed[0].parts == [.init(part: .morning, label: "Morning", done: 0, of: 3), .init(part: .evening, label: "Evening", done: 3, of: 3)] && k.factCount == 4 && !k.isEmpty)
        // A limit and what somebody avoids are corrected by saying how it is; nothing offers to switch them off.
        let off = String(localized: "Don't use this any more")
        #expect((k.limits + k.said + k.remembered).map { $0.ask.prompts.contains(off) } == [false, true, false, true])
        #expect(k.limits[0].isLimit && k.said[0].ask.about == About(topic: .known, ref: "profile.trainingLikes~1x"))
        #expect(k.noticed[1].area == .other)
        // Only a time that mostly worked speaks for an item, and only while the item is open.
        func item(_ area: Area, _ when: String?, _ status: PlanItem.Status = .open) -> PlanItem { PlanItem(id: "p", date: Day("2026-12-19")!, area: area, title: "", when: when, isMain: false, status: status) }
        #expect(k.support(for: item(.training, "18:00"))?.done == 3 && k.support(for: item(.training, "00:30"))?.done == 3)
        for other in [item(.training, "07:00"), item(.training, "13:00"), item(.training, nil), item(.food, "18:00"), item(.training, "18:00", .done)] { #expect(k.support(for: other) == nil) }
        #expect(k.noticed[0].parts[1].marks == (3, 3) && Known.Part(part: nil, label: "", done: 40, of: 56).marks == (20, 28))
    }

    @Test func longHealthUploadsAreSplitWithoutLoss() {
        let w = (0..<250).map { HealthWorkout(id: "w\($0)", date: Day("2026-12-19")!, start: .distantPast, type: "running", minutes: 30, kcal: nil) }
        let d = (0..<40).map { HealthDay(date: Day("2026-11-01")!.adding($0)) }
        let parts = HealthUpload(days: d, workouts: w, deletedIds: ["a"]).split()
        #expect(parts.count == 3 && parts.flatMap(\.workouts) == w && parts.flatMap(\.days) == d && parts.flatMap(\.deletedIds) == ["a"])
        #expect(HealthUpload(days: [], workouts: [], deletedIds: []).split().isEmpty)
    }

    /// The server's own examples, when this checkout has them. File names decide the type.
    @Test func serverExamples() throws {
        let path = ProcessInfo.processInfo.environment["CONTRACT_DIR"] ?? ""
        let files = ((try? FileManager.default.contentsOfDirectory(atPath: path)) ?? []).filter { $0.hasSuffix(".json") }.sorted()
        var checked: [String] = [], skipped: [String] = []
        for f in files {
            let data = try Data(contentsOf: URL(filePath: path).appending(path: f))
            let name = f.lowercased()
            // First match wins, so longer names come before the shorter ones they contain.
            let map: [(String, any Decodable.Type)] = [
                ("challenge", Challenge.self), ("session", Session.self), ("auth", Session.self), ("consent", Me.self), ("changes", Changes.self), ("messages", MessagePage.self),
                ("message", MessageAck.self), ("receipt", ReceiptAck.self), ("undo", ReceiptAck.self), ("today", Today.self), ("calendar", CalendarRange.self),
                ("trends", Trends.self), ("known", Known.self), ("body", BodyState.self), ("connections", Connections.self), ("accepted", Accepted.self), ("health", Accepted.self),
                ("day", DayDetail.self), ("me", Me.self),
            ]
            let type = name.contains("error") || name.contains("health-check") ? nil : map.first { name.contains($0.0) }?.1
            guard let type else { skipped.append(f); continue }
            do { _ = try Wire.decoder.decode(type, from: data); checked.append(f) } catch { Issue.record("\(f) as \(type): \(error)") }
        }
        print("Server examples decoded: \(checked), not mapped: \(skipped)")
    }
}
