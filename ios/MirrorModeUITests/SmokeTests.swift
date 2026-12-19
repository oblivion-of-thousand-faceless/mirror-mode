import XCTest

/// Walks through the app on the bundled demo data: no server, no account.
final class SmokeTests: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    @MainActor
    private func launch(_ screen: String? = nil) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = ["-demo", "-theme", "ember", "-AppleLanguages", "(en)", "-AppleLocale", "en_US"] + (screen.map { ["-screen", $0] } ?? [])
        app.launch()
        return app
    }

    @MainActor
    func testTalkFromTodayAndUndo() {
        let app = launch()
        XCTAssertTrue(app.staticTexts["today.headline"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.buttons["today.main"].exists)

        app.textFields["composer"].tap()
        app.textFields["composer"].typeText("Walked for 40 minutes")
        XCTAssertTrue(app.buttons["send"].isHittable)
        let typing = XCTAttachment(screenshot: app.screenshot())
        typing.name = "typing"
        typing.lifetime = .keepAlways
        add(typing)
        app.buttons["send"].tap()
        XCTAssertTrue(app.staticTexts["Walked for 40 minutes"].firstMatch.waitForExistence(timeout: 5))
        let undo = app.buttons["Undo Note"]
        XCTAssertTrue(undo.waitForExistence(timeout: 10))
        XCTAssertTrue(app.buttons["tab.today"].exists, "the way back is visible after sending")
        undo.tap()
        XCTAssertTrue(app.staticTexts["Removed"].firstMatch.waitForExistence(timeout: 5) || app.staticTexts["Note, Removed"].waitForExistence(timeout: 2))
    }

    @MainActor
    func testAskAboutATile() {
        let app = launch()
        // An item without exercises asks at once, as it always did.
        let row = app.buttons.containing(NSPredicate(format: "label CONTAINS 'Finish the proposal draft'")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 10))
        row.tap()
        let question = app.buttons["I can't do this today"]
        XCTAssertTrue(question.waitForExistence(timeout: 5))
        question.tap()
        XCTAssertTrue(app.staticTexts["I can't do this today"].firstMatch.waitForExistence(timeout: 5))
    }

    @MainActor
    func testTrainingOpensItsExercises() {
        let app = launch()
        XCTAssertTrue(app.buttons["today.main"].waitForExistence(timeout: 10))
        app.buttons["today.main"].tap()
        let press = app.buttons["exercise.overhead_press"]
        XCTAssertTrue(press.waitForExistence(timeout: 5))
        for _ in 0..<3 where !app.buttons["exercise.plank"].exists { app.swipeUp() }
        XCTAssertTrue(app.buttons["exercise.plank"].exists)
        for _ in 0..<3 where !press.isHittable { app.swipeDown() }
        press.tap()
        XCTAssertTrue(app.staticTexts["Common mistakes"].waitForExistence(timeout: 5))
        let ask = app.buttons["Ask about this"]
        for _ in 0..<5 where !(ask.exists && ask.isHittable) { app.swipeUp() }
        ask.tap()
        XCTAssertTrue(app.buttons["This one hurts"].waitForExistence(timeout: 5), "the question is in the conversation")
    }

    /// Set by set: warm-up, a set, the rest, pain takes the exercise out, and the result waits in the message field.
    @MainActor
    func testGuidedTraining() {
        let app = launch("session")
        XCTAssertTrue(app.buttons["session.start"].waitForExistence(timeout: 10))
        app.buttons["session.start"].tap()
        let main = app.buttons["guide.main"]
        XCTAssertTrue(main.waitForExistence(timeout: 5))
        main.tap()
        XCTAssertTrue(app.staticTexts["Set 1 of 3"].waitForExistence(timeout: 5))
        main.tap()
        XCTAssertTrue(app.buttons["guide.more"].waitForExistence(timeout: 5), "the rest starts by itself")
        app.buttons["guide.more"].tap()
        // Closing keeps the place.
        app.buttons["guide.close"].tap()
        XCTAssertTrue(app.buttons["Continue"].waitForExistence(timeout: 5))
        app.buttons["Continue"].tap()
        XCTAssertTrue(app.buttons["guide.more"].waitForExistence(timeout: 5))
        main.tap()
        XCTAssertTrue(app.staticTexts["Set 2 of 3"].waitForExistence(timeout: 5))
        app.buttons["guide.wrong"].tap()
        let hurts = app.buttons["Dumbbell overhead press hurts"]
        XCTAssertTrue(hurts.waitForExistence(timeout: 5))
        hurts.tap()
        XCTAssertTrue(app.alerts["Stop this exercise"].waitForExistence(timeout: 5))
        keep("guide-pain", app)
        app.alerts.buttons["Go on without it"].tap()
        XCTAssertTrue(app.staticTexts["Seated cable row"].waitForExistence(timeout: 5), "the painful exercise is gone")
        app.buttons["guide.wrong"].tap()
        XCTAssertTrue(app.buttons["End the training"].waitForExistence(timeout: 5))
        app.buttons["End the training"].tap()
        XCTAssertTrue(app.staticTexts["That was the training"].waitForExistence(timeout: 5))
        main.tap()
        let field = app.textFields["composer"]
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        XCTAssertTrue((field.value as? String)?.contains("Dumbbell overhead press: 1 of 3 sets, it hurt") == true, String(describing: field.value))
        keep("guide-told", app)
    }

    @MainActor
    func testVoiceNoteCanBeCancelled() {
        let app = launch()
        XCTAssertTrue(app.buttons["mic"].waitForExistence(timeout: 10))
        app.buttons["mic"].tap()
        XCTAssertTrue(app.buttons["record.send"].waitForExistence(timeout: 5))
        app.buttons["record.cancel"].tap()
        XCTAssertTrue(app.buttons["mic"].waitForExistence(timeout: 5))
    }

    @MainActor
    func testYouCalendarAndThemes() {
        let app = launch()
        XCTAssertTrue(app.buttons["tab.you"].waitForExistence(timeout: 10))
        app.buttons["tab.you"].tap()
        let appearance = app.buttons.containing(NSPredicate(format: "label BEGINSWITH 'Appearance'")).firstMatch
        for _ in 0..<8 where !(appearance.exists && appearance.isHittable) { app.swipeUp() }
        appearance.tap()
        XCTAssertTrue(app.buttons["theme.paper"].waitForExistence(timeout: 5))
        app.buttons["theme.paper"].tap()
        XCTAssertTrue(app.buttons["theme.paper"].isSelected)
    }

    @MainActor
    func testFirstRun() {
        let app = launch("welcome")
        XCTAssertTrue(app.buttons["dev.signin"].waitForExistence(timeout: 10))
        app.buttons["dev.signin"].tap()
        XCTAssertTrue(app.buttons["consent.agree"].waitForExistence(timeout: 5))
    }

    /// The real path: sign in, consent, send, restart. Needs `npm run dev` in server/, otherwise it is skipped.
    @MainActor
    func testAgainstLocalServer() async throws {
        var ping = URLRequest(url: URL(string: "http://localhost:8788/v1/health-check")!)
        ping.timeoutInterval = 3
        guard let (_, r) = try? await URLSession.shared.data(for: ping), (r as? HTTPURLResponse)?.statusCode == 200 else { throw XCTSkip("no local server") }

        let app = XCUIApplication()
        let name = "uitest\(Int(Date().timeIntervalSince1970))"
        app.launchArguments = ["-reset", "-dev-name", name, "-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        XCTAssertTrue(app.buttons["dev.signin"].waitForExistence(timeout: 15))
        app.buttons["dev.signin"].tap()
        XCTAssertTrue(app.buttons["consent.agree"].waitForExistence(timeout: 15))
        app.buttons["consent.agree"].tap()

        // A new person lands in the conversation.
        let composer = app.textFields["composer"]
        XCTAssertTrue(composer.waitForExistence(timeout: 15))
        composer.tap()
        composer.typeText("Two eggs and toast for breakfast")
        app.buttons["send"].tap()
        XCTAssertTrue(app.staticTexts["Two eggs and toast for breakfast"].firstMatch.waitForExistence(timeout: 10))
        // The server has answered with its own reply message, in whatever state the model is.
        let reply = app.descendants(matching: .any).matching(NSPredicate(format: "identifier == 'activity' OR label == 'Try again' OR identifier == 'undo'")).firstMatch
        XCTAssertTrue(reply.waitForExistence(timeout: 20))

        // Signed in after a restart, and the message is still there.
        app.terminate()
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        XCTAssertTrue(app.buttons["tab.today"].waitForExistence(timeout: 15))
        XCTAssertTrue(app.staticTexts["Two eggs and toast for breakfast"].firstMatch.waitForExistence(timeout: 15))
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.lifetime = .keepAlways
        add(shot)
    }

    /// Apple Health refused: the system sheet opens, "Don't Allow" is taken, and the app carries on.
    @MainActor
    func testHealthDeniedAgainstLocalServer() async throws {
        var ping = URLRequest(url: URL(string: "http://localhost:8788/v1/health-check")!)
        ping.timeoutInterval = 3
        guard let (_, r) = try? await URLSession.shared.data(for: ping), (r as? HTTPURLResponse)?.statusCode == 200 else { throw XCTSkip("no local server") }
        let app = XCUIApplication()
        app.launchArguments = ["-reset", "-dev-signin", "-dev-name", "health\(Int(Date().timeIntervalSince1970))", "-screen", "health", "-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        XCTAssertTrue(app.buttons["consent.agree"].waitForExistence(timeout: 15))
        app.buttons["consent.agree"].tap()
        XCTAssertTrue(app.buttons["tab.you"].waitForExistence(timeout: 15))
        XCTAssertTrue(app.buttons["Add a photo"].exists, "a new person starts in the conversation")
        app.buttons["tab.you"].tap()
        let connect = app.buttons["Connect Apple Health"]
        XCTAssertTrue(connect.waitForExistence(timeout: 10))
        connect.tap()
        let refuse = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'Don' AND label ENDSWITH 'Allow'")).firstMatch
        if refuse.waitForExistence(timeout: 20) { refuse.tap()
            // iOS confirms the refusal with one more alert.
            let ok = app.buttons["OK"].firstMatch
            if ok.waitForExistence(timeout: 5) { ok.tap() }
        }
        let after = app.staticTexts["Apple Health is connected"].waitForExistence(timeout: 15)
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = "health"
        shot.lifetime = .keepAlways
        add(shot)
        XCTAssertTrue(after)
        XCTAssertTrue(app.staticTexts["No data has arrived yet."].exists)
    }

    /// Every muscle of both sides can be reached one by one, with its value.
    @MainActor
    func testEveryMuscleIsReachable() {
        let app = launch("you")
        for (side, ids) in [("Front", ["chest", "shoulders", "biceps", "forearms", "traps", "abs", "obliques", "quads", "adductors", "calves"]),
                            ("Back", ["shoulders", "triceps", "upper_back", "lats", "lower_back", "glutes", "hamstrings", "calves"])] {
            let tab = app.buttons[side].firstMatch
            XCTAssertTrue(tab.waitForExistence(timeout: 10))
            tab.tap()
            for id in ids {
                let muscle = app.buttons["muscle.\(id)"]
                XCTAssertTrue(muscle.waitForExistence(timeout: 5), "\(side) \(id)")
                XCTAssertTrue((muscle.value as? String)?.contains("load left") == true, "\(id) says \(String(describing: muscle.value))")
            }
        }
    }

    /// The seeded person of the local server has a gym session today: its exercises open with their figures. No model is used.
    @MainActor
    func testSeededWorkoutAgainstLocalServer() async throws {
        var ping = URLRequest(url: URL(string: "http://localhost:8788/v1/health-check")!)
        ping.timeoutInterval = 3
        guard let (_, r) = try? await URLSession.shared.data(for: ping), (r as? HTTPURLResponse)?.statusCode == 200 else { throw XCTSkip("no local server") }
        let app = XCUIApplication()
        app.launchArguments = ["-reset", "-dev-signin", "-dev-name", "demo", "-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        XCTAssertTrue(app.staticTexts["today.headline"].waitForExistence(timeout: 20))
        let training = app.buttons.containing(NSPredicate(format: "label CONTAINS[c] 'gym session'")).firstMatch
        guard training.waitForExistence(timeout: 10) else { throw XCTSkip("the seeded user has no workout today") }
        for _ in 0..<4 where !training.isHittable { app.swipeUp() }
        training.tap()
        let first = app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'exercise.'")).firstMatch
        XCTAssertTrue(first.waitForExistence(timeout: 5))
        keep("live-session", app)
        first.tap()
        XCTAssertTrue(app.staticTexts["Common mistakes"].waitForExistence(timeout: 5))
        keep("live-exercise", app)
    }

    @MainActor
    private func keep(_ name: String, _ app: XCUIApplication) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    /// Walks past the moving figures and prints when each place was on screen; the app logs how many pictures it makes per second.
    /// Only on request: TEST_RUNNER_COUNT_FRAMES=1. Hidden, covered and background figures have to rest.
    @MainActor
    func testHiddenFiguresRest() throws {
        guard ProcessInfo.processInfo.environment["COUNT_FRAMES"] == "1" else { throw XCTSkip("only on request") }
        let app = XCUIApplication()
        app.launchArguments = ["-demo", "-count-frames", "-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        func stay(_ name: String) {
            RunLoop.current.run(until: Date().addingTimeInterval(1.2)) // the transition is over
            let a = Date().timeIntervalSince1970
            RunLoop.current.run(until: Date().addingTimeInterval(3))
            print("STAY \(name) \(a) \(Date().timeIntervalSince1970)")
        }
        XCTAssertTrue(app.buttons["today.main"].waitForExistence(timeout: 10))
        stay("today")
        app.buttons["tab.you"].tap(); stay("you")
        app.buttons["tab.today"].tap()
        app.buttons["today.main"].tap(); stay("session")
        app.buttons["exercise.overhead_press"].tap(); stay("exercise")
        app.swipeUp(); app.swipeUp(); stay("exercise-scrolled-away")
        XCUIDevice.shared.press(.home); stay("background")
    }
}
