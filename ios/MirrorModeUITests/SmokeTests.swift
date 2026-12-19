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

    /// Where the weight is heading stands above the plan, and a tap asks about it. Without a line it waits below.
    @MainActor
    func testCourse() {
        var app = launch("today-course:slow")
        let card = app.buttons["today.course"]
        XCTAssertTrue(card.waitForExistence(timeout: 10))
        XCTAssertTrue(card.label.contains("Slower than planned"))
        XCTAssertLessThan(card.frame.minY, app.buttons["today.main"].frame.minY)
        card.tap()
        XCTAssertTrue(app.buttons["Evenings are the hard part"].waitForExistence(timeout: 5))
        app.terminate()
        app = launch("today-course:learning")
        XCTAssertTrue(app.buttons["today.main"].waitForExistence(timeout: 10))
        for _ in 0..<6 where !app.buttons["today.course"].isHittable { app.swipeUp() }
        XCTAssertTrue(app.buttons["today.course"].isHittable)
        app.swipeUp()
        keep("course-learning", app)
    }

    /// An answer longer than the screen: the own message and what was saved stay where the eye is, the text goes on below.
    @MainActor
    func testLongAnswerStaysInPlace() {
        let app = launch("coach-long")
        let field = app.textFields["composer"]
        XCTAssertTrue(field.waitForExistence(timeout: 10))
        app.swipeDown(); app.swipeDown() // reading further up when the next thing comes to mind
        for (i, words) in ["Trained, then worked late", "And I slept badly"].enumerated() {
            field.tap()
            field.typeText(words)
            app.buttons["send"].tap()
            XCTAssertTrue(app.staticTexts[words].firstMatch.waitForExistence(timeout: 5))
            let busy = app.descendants(matching: .any)["activity"].firstMatch
            _ = busy.waitForExistence(timeout: 5)
            XCTAssertTrue(busy.waitForNonExistence(timeout: 15))
            RunLoop.current.run(until: Date().addingTimeInterval(0.8)) // the scrolling has come to rest
            keep("long-answer-\(i + 1)", app)
            let own = app.staticTexts[words].firstMatch
            XCTAssertTrue(own.exists && own.isHittable, "the own message is on screen")
            XCTAssertLessThan(own.frame.minY, app.frame.height * 0.35, "and near the top")
            let undo = app.buttons.matching(identifier: "undo").allElementsBoundByIndex.filter { $0.isHittable && $0.frame.minY > own.frame.maxY }
            XCTAssertEqual(undo.count, 2, "both saved things can be undone without scrolling")
        }
        // Somebody who reads on is left alone.
        app.swipeUp()
        let last = app.staticTexts.containing(NSPredicate(format: "label BEGINSWITH 'That was a full day'")).allElementsBoundByIndex.last
        let place = last?.frame.minY
        RunLoop.current.run(until: Date().addingTimeInterval(1.2))
        XCTAssertNotNil(place)
        XCTAssertEqual(last?.frame.minY ?? 0, place ?? 0, accuracy: 2)
    }

    /// Opened, written, answered, without ever scrolling: the way most people use it.
    @MainActor
    func testLongAnswerWithoutScrollingFirst() {
        let app = launch("coach-long")
        let field = app.textFields["composer"]
        XCTAssertTrue(field.waitForExistence(timeout: 10))
        let more = app.buttons["Latest messages"]
        XCTAssertTrue(app.staticTexts["second breakfast"].firstMatch.waitForExistence(timeout: 5))
        XCTAssertFalse(more.exists, "a finished conversation opens at its end")
        field.tap()
        field.typeText("Trained, then worked late")
        app.buttons["send"].tap()
        XCTAssertTrue(more.waitForExistence(timeout: 10), "the answer goes on below and is not followed")
        RunLoop.current.run(until: Date().addingTimeInterval(1))
        keep("long-answer-no-scrolling", app)
        let own = app.staticTexts["Trained, then worked late"].firstMatch
        XCTAssertTrue(own.isHittable)
        XCTAssertLessThan(own.frame.minY, app.frame.height * 0.35)
    }

    /// Something more comes to mind while Mirror answers: both messages and the first saved things stay on screen.
    @MainActor
    func testSecondMessageDuringAnAnswer() {
        let app = launch("coach-long")
        let field = app.textFields["composer"]
        XCTAssertTrue(field.waitForExistence(timeout: 10))
        for words in ["Trained", "Ate late"] {
            field.tap()
            field.typeText(words)
            app.buttons["send"].tap()
        }
        XCTAssertTrue(app.buttons["undo"].firstMatch.waitForExistence(timeout: 10))
        RunLoop.current.run(until: Date().addingTimeInterval(5))
        keep("two-messages", app)
        let first = app.staticTexts["Trained"].firstMatch
        XCTAssertTrue(first.isHittable)
        XCTAssertLessThan(first.frame.minY, app.frame.height * 0.35)
        // The round button leads to the newest.
        app.buttons["Latest messages"].tap()
        XCTAssertTrue(app.buttons["Latest messages"].waitForNonExistence(timeout: 5))
        keep("two-messages-end", app)
    }

    /// The app is opened while Mirror is still answering: the question stands at the top, the answer has room below.
    @MainActor
    func testOpenedDuringAnAnswer() {
        let app = launch("coach")
        let own = app.staticTexts["Dinner with friends tomorrow, make it lighter"].firstMatch
        XCTAssertTrue(own.waitForExistence(timeout: 10))
        RunLoop.current.run(until: Date().addingTimeInterval(1.5))
        keep("opened-during-answer", app)
        XCTAssertLessThan(own.frame.minY, app.frame.height * 0.35)
        XCTAssertFalse(app.buttons["Latest messages"].exists, "there is nothing further down")
    }

    /// Older messages are put on top, and what was being read stays on screen.
    @MainActor
    func testEarlierMessages() {
        let app = launch("coach-long")
        XCTAssertTrue(app.textFields["composer"].waitForExistence(timeout: 10))
        let earlier = app.buttons["coach.older"]
        for _ in 0..<6 where !(earlier.exists && earlier.isHittable) { app.swipeDown() }
        earlier.tap()
        XCTAssertTrue(earlier.waitForNonExistence(timeout: 5))
        RunLoop.current.run(until: Date().addingTimeInterval(0.8))
        keep("earlier", app)
        XCTAssertTrue(app.staticTexts["My knee feels a bit off after the run"].firstMatch.isHittable)
    }

    /// Pictures of a long answer in other themes, sizes and languages. Only on request: TEST_RUNNER_LOOKS=1.
    @MainActor
    func testLongAnswerLooks() throws {
        guard ProcessInfo.processInfo.environment["LOOKS"] == "1" else { throw XCTSkip("only on request") }
        let large = ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityL"]
        for (name, screen, more) in [("paper", "coach-long", ["-theme", "paper", "-AppleLanguages", "(en)"]), ("moss-uk", "coach-long", ["-theme", "moss", "-AppleLanguages", "(uk)"]),
                                     ("tide-large", "coach-long", ["-theme", "tide", "-AppleLanguages", "(en)"] + large), ("paper-short", "coach", ["-theme", "paper", "-AppleLanguages", "(en)"])] {
            let app = XCUIApplication()
            app.launchArguments = ["-demo", "-screen", screen] + more
            app.launch()
            let field = app.textFields["composer"]
            XCTAssertTrue(field.waitForExistence(timeout: 10))
            keep("look-\(name)-opened", app)
            field.tap()
            field.typeText("Trained, then worked late")
            app.buttons["send"].tap()
            RunLoop.current.run(until: Date().addingTimeInterval(5))
            keep("look-\(name)-answered", app)
            if screen == "coach-long" {
                let own = app.staticTexts["Trained, then worked late"].firstMatch
                XCTAssertTrue(own.isHittable, name)
                XCTAssertLessThan(own.frame.minY, app.frame.height * 0.35, name)
            }
            app.terminate()
        }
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

    /// Today says why a time was chosen, and leads to everything the plan is built on.
    @MainActor
    func testTodayShowsWhatWasNoticed() {
        for (name, more) in [("ember", []), ("paper", ["-theme", "paper"]), ("moss-uk", ["-theme", "moss", "-AppleLanguages", "(uk)"]), ("tide-large", ["-theme", "tide", "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityL"])] {
            let app = XCUIApplication()
            app.launchArguments = ["-demo", "-AppleLanguages", "(en)"] + more
            app.launch()
            let main = app.buttons["today.main"], row = app.buttons["today.noticed"]
            XCTAssertTrue(main.waitForExistence(timeout: 10) && row.waitForExistence(timeout: 5))
            XCTAssertTrue(main.label.contains(name == "moss-uk" ? "8\u{00A0}\u{0437}\u{00A0}9" : "8\u{00A0}of\u{00A0}9"), main.label)
            keep("today-\(name)-1", app)
            for _ in 0..<6 where !row.isHittable || row.frame.maxY > app.frame.height * 0.82 { app.swipeUp(velocity: .slow) }
            keep("today-\(name)-2", app)
            row.tap()
            XCTAssertTrue(app.buttons["noticed.training"].waitForExistence(timeout: 5))
            app.terminate()
        }
    }

    /// From a finding on You to the conversation about exactly that line.
    @MainActor
    func testWhatIsKnownCanBeQuestioned() {
        let app = launch("you")
        let tile = app.buttons["you.known"]
        XCTAssertTrue(tile.waitForExistence(timeout: 10))
        for _ in 0..<5 where !tile.isHittable { app.swipeUp(velocity: .slow) }
        keep("known-tile", app)
        tile.tap()
        let finding = app.buttons["noticed.training"]
        XCTAssertTrue(finding.waitForExistence(timeout: 5))
        keep("known-top", app)
        let avoid = app.buttons["fact.profile.foodDislikes"]
        for _ in 0..<6 where !(avoid.exists && avoid.isHittable) { app.swipeUp(velocity: .slow) }
        keep("known-lower", app)
        avoid.tap()
        XCTAssertTrue(app.buttons["That's not right"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["Don't use this any more"].exists, "what somebody avoids is never switched off")
        app.terminate()

        let next = launch("known")
        let training = next.buttons["noticed.training"]
        XCTAssertTrue(training.waitForExistence(timeout: 10))
        training.tap()
        let again = next.buttons["Count this from scratch"]
        XCTAssertTrue(again.waitForExistence(timeout: 5))
        keep("known-asked", next)
        again.tap()
        XCTAssertTrue(next.staticTexts["Count this from scratch"].firstMatch.waitForExistence(timeout: 5))
    }

    /// Pictures of what is known in other themes, sizes and languages, and with the server's own words. Only on request: TEST_RUNNER_LOOKS=1.
    @MainActor
    func testKnownLooks() throws {
        guard ProcessInfo.processInfo.environment["LOOKS"] == "1" else { throw XCTSkip("only on request") }
        let large = ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityL"]
        for (name, more) in [("paper", ["-demo", "-theme", "paper", "-AppleLanguages", "(en)"]), ("tide-large", ["-demo", "-theme", "tide", "-AppleLanguages", "(en)"] + large),
                             ("moss-uk-server", ["-reset", "-dev-signin", "-dev-name", "demo", "-theme", "moss", "-AppleLanguages", "(uk)"])] {
            let app = XCUIApplication()
            app.launchArguments = more
            app.launch()
            let you = app.buttons["tab.you"]
            XCTAssertTrue(you.waitForExistence(timeout: 20))
            you.tap()
            let tile = app.buttons["you.known"]
            XCTAssertTrue(tile.waitForExistence(timeout: 10))
            for _ in 0..<8 where !tile.isHittable || tile.frame.maxY > app.frame.height * 0.85 { app.swipeUp(velocity: .slow) }
            keep("look-\(name)-tile", app)
            tile.tap()
            XCTAssertTrue(app.buttons.matching(NSPredicate(format: "identifier BEGINSWITH 'noticed.'")).firstMatch.waitForExistence(timeout: 5))
            keep("look-\(name)-1", app)
            app.swipeUp(); keep("look-\(name)-2", app)
            app.swipeUp(); keep("look-\(name)-3", app)
            app.terminate()
        }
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
