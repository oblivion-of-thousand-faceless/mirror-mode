import Foundation
import UserNotifications

/// At most two quiet local notifications a day, both off until the user turns them on.
@MainActor
enum Reminders {
    static let morningKey = "remind.morning"
    static let eveningKey = "remind.evening"

    /// Times follow the user's own rhythm, so there is nothing to set.
    static func times(wake: String?, bedtime: String?) -> (morning: Int, evening: Int) {
        let morning = ClockTime.minutes(wake).map { min(max($0 + 30, 5 * 60), 11 * 60) } ?? 8 * 60 + 30
        let evening = ClockTime.minutes(bedtime).map { b in
            let late = b < 12 * 60 ? b + 1440 : b // after midnight
            return min(max(late - 90, 18 * 60), 22 * 60 + 30)
        } ?? 21 * 60
        return (morning / 5 * 5, evening / 5 * 5)
    }

    static func requestPermission() async -> Bool {
        (try? await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])) ?? false
    }

    static func isDenied() async -> Bool {
        await UNUserNotificationCenter.current().notificationSettings().authorizationStatus == .denied
    }

    static func schedule(wake: String?, bedtime: String?) async {
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: [morningKey, eveningKey])
        let t = times(wake: wake, bedtime: bedtime)
        let defaults = UserDefaults.standard
        // Neutral text on purpose: it can be read on a locked screen.
        if defaults.bool(forKey: morningKey) {
            await add(morningKey, t.morning, String(localized: "Your day is ready"), String(localized: "One look is enough. Say it if something should change."))
        }
        if defaults.bool(forKey: eveningKey) {
            await add(eveningKey, t.evening, String(localized: "How did today go?"), String(localized: "One sentence or a voice note, and tomorrow is planned."))
        }
    }

    private static let restKey = "rest"
    private static var restTurn = 0

    /// For a locked phone during a rest. Only with a permission that was given before: a training is no moment to ask.
    static func restEnds(at date: Date) async {
        cancelRest()
        let mine = restTurn, center = UNUserNotificationCenter.current()
        guard await center.notificationSettings().authorizationStatus == .authorized, mine == restTurn else { return }
        let left = date.timeIntervalSinceNow
        guard left > 1 else { return }
        let content = UNMutableNotificationContent()
        content.title = String(localized: "Rest is over")
        content.sound = .default
        try? await center.add(UNNotificationRequest(identifier: restKey, content: content, trigger: UNTimeIntervalNotificationTrigger(timeInterval: left, repeats: false)))
        if mine != restTurn { center.removePendingNotificationRequests(withIdentifiers: [restKey]) } // cancelled while it was being added
    }

    static func cancelRest() {
        restTurn += 1
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: [restKey])
        center.removeDeliveredNotifications(withIdentifiers: [restKey])
    }

    static func cancelAll() {
        UNUserNotificationCenter.current().removeAllPendingNotificationRequests()
        UserDefaults.standard.removeObject(forKey: morningKey)
        UserDefaults.standard.removeObject(forKey: eveningKey)
    }

    private static func add(_ id: String, _ minutes: Int, _ title: String, _ body: String) async {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = .default
        let trigger = UNCalendarNotificationTrigger(dateMatching: DateComponents(hour: minutes / 60, minute: minutes % 60), repeats: true)
        try? await UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: id, content: content, trigger: trigger))
    }
}
