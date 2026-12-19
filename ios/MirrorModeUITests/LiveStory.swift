import XCTest

/// Plays the first minutes of a new person against the local server and its model, for the product video.
/// Costs several model runs, so it only runs when asked: TEST_RUNNER_LIVE_STORY=1 xcodebuild test ...
final class LiveStory: XCTestCase {
    override func setUp() { continueAfterFailure = false }

    private func mark(_ name: String) { print("MARK \(name) \(Date().timeIntervalSince1970)") }
    /// Time for a viewer to read, nothing is waited for here.
    private func look(_ seconds: TimeInterval) { RunLoop.current.run(until: Date().addingTimeInterval(seconds)) }

    @MainActor
    private func say(_ text: String, in app: XCUIApplication) {
        app.textFields["composer"].tap()
        app.textFields["composer"].typeText(text)
        look(0.6)
        app.buttons["send"].tap()
        mark("sent")
        _ = app.descendants(matching: .any)["activity"].waitForExistence(timeout: 15)
        XCTAssertTrue(app.descendants(matching: .any)["activity"].waitForNonExistence(timeout: 150), "no answer")
        mark("answered")
        look(3.5)
    }

    @MainActor
    func testFirstMinutes() throws {
        guard ProcessInfo.processInfo.environment["LIVE_STORY"] == "1" else { throw XCTSkip("only on request") }
        let app = XCUIApplication()
        app.launchArguments = ["-reset", "-dev-name", "story\(Int(Date().timeIntervalSince1970))", "-AppleLanguages", "(en)", "-AppleLocale", "en_GB"]
        app.launch()
        mark("start")
        XCTAssertTrue(app.buttons["dev.signin"].waitForExistence(timeout: 15))
        look(4)
        app.buttons["dev.signin"].tap()
        XCTAssertTrue(app.buttons["consent.agree"].waitForExistence(timeout: 15))
        look(3)
        app.buttons["consent.agree"].tap()
        XCTAssertTrue(app.textFields["composer"].waitForExistence(timeout: 15))
        look(3)
        say("Alex, 34. I want to get stronger and not crash at 3 pm. I like the gym and swimming, hate running. Up at 7, desk job, bed at 11. No injuries. Plan today too.", in: app)

        let main = app.buttons["today.main"]
        for attempt in 0..<3 {
            app.buttons["tab.today"].tap()
            mark("today")
            if main.waitForExistence(timeout: 75) { break }
            XCTAssertLessThan(attempt, 2, "no plan")
            app.buttons["tab.coach"].tap()
            say("That is all. Please plan today.", in: app)
        }
        mark("planned")
        look(4)
        say("My knee hurts, what about today?", in: app)
        app.buttons["tab.today"].tap()
        mark("today2")
        let changed = app.descendants(matching: .any)["today.changed"].waitForExistence(timeout: 60)
        mark("changed-\(changed)")
        look(5)

        app.buttons["tab.you"].tap()
        let appearance = app.buttons.containing(NSPredicate(format: "label BEGINSWITH 'Appearance'")).firstMatch
        for _ in 0..<8 where !(appearance.exists && appearance.isHittable) { app.swipeUp(velocity: .fast) }
        appearance.tap()
        XCTAssertTrue(app.buttons["theme.tide"].waitForExistence(timeout: 5))
        mark("themes")
        for id in ["tide", "moss", "paper"] { app.buttons["theme.\(id)"].tap(); look(1.4) }
        app.buttons["tab.today"].tap()
        look(3)
        mark("end")
    }
}
