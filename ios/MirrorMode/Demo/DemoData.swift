import Foundation

/// Fictional person "Alex". Everything is relative to the current day, so the demo never looks old.
enum DemoData {
    static let kneeLine = "My knee feels a bit off after the run"
    static var today: Day { Day.today }

    /// Repeatable noise in -1...1.
    static func noise(_ i: Int, _ salt: Int) -> Double {
        var x = UInt64(bitPattern: Int64(i &* 7919 &+ salt &* 104_729 &+ 17))
        x ^= x << 13; x ^= x >> 7; x ^= x << 17
        x = x &* 0x2545_F491_4F6C_DD1D
        return Double(x >> 12) / Double(UInt64(1) << 52) * 2 - 1
    }

    static func at(_ dayOffset: Int, _ time: String) -> Date {
        today.adding(dayOffset).start().addingTimeInterval(Double(ClockTime.minutes(time) ?? 0) * 60)
    }

    static func me(onboarded: Bool) -> Me {
        Me(userId: "demo", name: "Alex", onboarded: onboarded, timezone: TimeZone.current.identifier, language: "en", theme: nil,
           consent: .init(version: 1, acceptedAt: at(-40, "09:00"), healthToAi: true),
           limits: .init(messagesLeft: 52, resetsAt: at(1, "00:00")), aiProvider: "Anthropic (Claude)",
           processors: [.init(name: "Anthropic (Claude)", purpose: .replies), .init(name: "Cloudflare Workers AI (Whisper)", purpose: .voice)], features: .init(whoop: false))
    }

    // MARK: Plan

    static let workout = Workout(minutes: 45, warmup: "5 minutes of easy rowing, then one light set of each exercise.", exercises: [
        exercise("overhead_press", sets: 3, reps: 6...8, rest: 90, kg: 14, per: .hand, last: "3 x 7 with 14 kg"),
        exercise("seated_row", sets: 3, reps: 8...10, rest: 75, kg: 45, per: .total, last: "3 x 10 with 45 kg"),
        exercise("plank", sets: 3, rest: 60),
    ])

    static func exercise(_ id: String, sets: Int = 3, reps: ClosedRange<Int> = 8...10, rest: Int = 90, kg: Double? = nil, per: PlannedExercise.WeightPer? = nil, last: String? = nil) -> PlannedExercise {
        func make(_ name: String, _ equipment: String, _ muscle: String, _ secondary: [String], _ setup: String, _ steps: [String], _ watch: [String], seconds: Int? = nil) -> PlannedExercise {
            PlannedExercise(move: id, name: name, equipment: equipment, muscle: muscle, secondary: secondary, sets: sets, repsLow: seconds == nil ? reps.lowerBound : nil, repsHigh: seconds == nil ? reps.upperBound : nil, seconds: seconds, perSide: false,
                            restSec: rest, weightKg: seconds == nil ? kg : nil, weightPer: per, effort: seconds == nil ? "Stop with two good reps left" : "Stop when the line breaks", last: last, setup: setup, steps: steps, watch: watch)
        }
        switch id {
        case "goblet_squat":
            return make("Goblet squat", "One dumbbell", "quads", ["glutes", "adductors", "abs"], "Feet about shoulder width, toes turned out a little. Hold one dumbbell upright against your chest, elbows pointing down, shoulders relaxed.",
                        ["Breathe in, tighten your belly and sit down between your hips.", "Let the knees travel forward in line with your toes, heels on the floor.", "Go as low as you can with a steady back, then push the floor away and stand up.", "Breathe out as you stand up."],
                        ["Knees falling inwards", "Heels lifting off the floor", "The dumbbell drifting away and rounding the back"])
        case "seated_row":
            return make("Seated cable row", "Cable row station", "upper_back", ["lats", "biceps"], "Sit tall, feet on the plates, knees soft. Hold the handle with long arms, shoulders down, back upright.",
                        ["Pull the elbows back close to your sides. Breathe out as you pull.", "Bring the handle to the belly and squeeze the shoulder blades together.", "Let the arms lengthen slowly, keeping the trunk still."],
                        ["Rocking back and forth with the trunk", "Shoulders creeping up to the ears", "Back rounding when the arms go out"])
        case "plank":
            return make("Forearm plank", "Bodyweight", "abs", ["obliques", "glutes", "shoulders"], "Forearms on the floor, elbows under the shoulders. Legs straight, feet hip width, toes tucked under.",
                        ["Lift up into one line from head to heels.", "Squeeze the glutes, pull the belly in and press the floor away with your forearms.", "Keep breathing calmly until the time is up."],
                        ["Lower back sagging", "Hips up in the air", "Holding your breath"], seconds: 40)
        case "bench_press":
            return make("Bench press", "Barbell and bench", "chest", ["triceps", "shoulders"], "Lie with your eyes under the bar, feet flat. Pull the shoulder blades together and down. Hands a little wider than the shoulders, wrists straight above the elbows. Wrap your thumbs around the bar. Set the safety bars just below chest height, or have someone spot you.",
                        ["Lower the bar to the lower chest, elbows about 45 degrees from your body.", "Touch lightly, without bouncing.", "Press up and slightly back until the bar is above the shoulders. Breathe out as you press."],
                        ["Elbows flared straight out to the sides", "Shoulders rolling forward at the top", "Hips lifting off the bench"])
        case "overhead_press":
            return make("Dumbbell overhead press", "Two dumbbells, standing", "shoulders", ["triceps", "traps", "abs"], "Stand with feet hip width, glutes and belly tight. Dumbbells at shoulder height, palms forward or slightly in, wrists above elbows.",
                        ["Press both dumbbells up in a slight arc. Breathe out as you press.", "Finish with them above your shoulders, arms straight, shoulders reaching up.", "Lower with control back to shoulder height."],
                        ["Leaning back and arching the lower back", "Ribs popping up", "Pressing forward instead of up"])
        default:
            // Only for looking at the other figures with `-screen exercise:<id>`.
            return make(id.replacingOccurrences(of: "_", with: " ").capitalized, "", Move.all[id]?.muscles.max { $0.value < $1.value }?.key ?? "", [], "", [], [])
        }
    }

    static func plan(_ day: Day, done: Bool = false) -> [PlanItem] {
        [
            PlanItem(id: "p1-\(day)", date: day, area: .training, title: "Upper body, unhurried", target: "45 min",
                     why: "Chest and back are fresh. The knee gets one more day off.", when: "11:00", isMain: true, status: done ? .done : .open, note: nil, workout: workout),
            PlanItem(id: "p2-\(day)", date: day, area: .food, title: "Breakfast with protein", target: "30 g", why: nil, when: "08:30", isMain: false, status: .done, note: "Eggs and toast, 31 g"),
            PlanItem(id: "p3-\(day)", date: day, area: .focus, title: "Finish the proposal draft", target: "60 min, phone away", why: "Your focus is best right after lunch.", when: "14:00", isMain: false, status: done ? .done : .open, note: nil),
            PlanItem(id: "p4-\(day)", date: day, area: .sleep, title: "Lights out", target: nil, why: "Good sleep is why the morning feels easy.", when: "23:00", isMain: false, status: done ? .skipped : .open, note: nil),
        ]
    }

    /// One picture for each thing the card can say, with the words of the server.
    static func course(_ state: Today.Course.State) -> Today.Course {
        let uk = Locale.preferredLanguages.first?.hasPrefix("uk") == true
        let (title, text): (String, String) = switch state {
        case .slow: ("Slower than planned", "That happens. Tell me what gets in the way, and we find something easier.")
        case .fast: ("Quicker than is good for you", "Eat a bit more. If you are not doing this on purpose, see a doctor.")
        case .unsure: ("Too early to say", "Weight goes up and down by itself. A week or two more will show.")
        case .learning: ("Getting to know your weight", "5 of 8 weigh-ins so far. Nothing else to count.")
        case .needs: ("How is the pace?", "Tell me your age and height, and I can say whether the pace is good for you.")
        default: uk ? ("\u{0423}\u{0441}\u{0435} \u{0437}\u{0430} \u{043F}\u{043B}\u{0430}\u{043D}\u{043E}\u{043C}", "\u{0412}\u{0430}\u{0433}\u{0430} \u{0440}\u{0443}\u{0445}\u{0430}\u{0454}\u{0442}\u{044C}\u{0441}\u{044F} \u{0442}\u{0443}\u{0434}\u{0438}, \u{043A}\u{0443}\u{0434}\u{0438} \u{0442}\u{0438} \u{0445}\u{043E}\u{0447}\u{0435}\u{0448}. \u{0420}\u{0430}\u{0445}\u{0443}\u{0432}\u{0430}\u{0442}\u{0438} \u{043D}\u{0456}\u{0447}\u{043E}\u{0433}\u{043E} \u{043D}\u{0435} \u{0442}\u{0440}\u{0435}\u{0431}\u{0430}.")
            : ("On course", "Your weight is going where you want it. Nothing to count.")
        }
        let perWeek = state == .slow ? 0.0 : state == .fast ? -1.1 : state == .unsure ? -0.15 : -0.42, start = 82.6, from = today.adding(-27)
        let points = stride(from: 0, through: state == .learning ? 8 : 27, by: 2).map { Today.Course.Point(date: from.adding($0), kg: start + perWeek * Double($0) / 7 + noise($0, 7) * 0.45) }
        if state == .needs || state == .learning { return .init(state: state, title: title, text: text, points: state == .needs ? [] : points, line: nil, corridor: nil) }
        return .init(state: state, title: title, text: text, points: points, line: .init(from: from, to: today.adding(-1), fromKg: start, toKg: start + perWeek * 26 / 7),
                     corridor: .init(from: from, to: today.adding(14), startKg: start, lowKg: start * (1 - 0.0085 * 41 / 7), highKg: start * (1 - 0.0025 * 41 / 7)))
    }

    static func todayScreen(_ variant: DemoAPI.Variant) -> Today {
        let weekday = today.formatted(.dateTime.weekday(.wide).locale(Locale(identifier: "en")))
        var t = Today(
            date: today, weekday: weekday, planState: .ready,
            headline: "Train before noon, then one hour for the draft.",
            reason: "You slept well and your upper body is fresh. The afternoon is full, so the morning is yours.",
            items: plan(today), next: nil,
            energy: .init(score: 78, label: "Good", confidence: .high, parts: [
                .init(id: "sleep", label: "Sleep", value: 84, text: "7 h 24 min, close to your usual"),
                .init(id: "heart", label: "Recovery", value: 76, text: "Heart rhythm is a little above normal"),
                .init(id: "load", label: "Load", value: 68, text: "Legs still carry yesterday's run"),
            ]),
            sleep: .init(minutes: 444, usualMinutes: 432, bedtime: "23:21", wake: "06:58", source: .appleHealth),
            food: .init(kcal: 1160, kcalTarget: 2350, proteinG: 75, proteinTarget: 150, meals: 2),
            movement: .init(steps: 6240, usualSteps: 8100, workoutMinutes: 0),
            habits: [
                Habit(id: "h1", title: "Walk outside", icon: "figure.walk", last7: [true, true, false, true, true, true, true], doneToday: true, perWeek: nil),
                Habit(id: "h2", title: "Read before bed", icon: "book.fill", last7: [true, false, true, true, nil, true, false], doneToday: false, perWeek: nil),
                Habit(id: "h3", title: "Strength", icon: "dumbbell.fill", last7: [nil, true, nil, nil, true, nil, false], doneToday: false, perWeek: 3),
            ],
            causes: [.init(tone: .good, text: "Asleep before midnight four nights in a row"), .init(tone: .bad, text: "Coffee at 17:00 yesterday")],
            course: course(.on),
            health: .init(connected: true, lastSync: Date().addingTimeInterval(-600)))
        switch variant {
        case .normal, .offline, .long: break
        case .course(let state): t.course = course(state)
        case .sparse: (t.energy, t.sleep, t.movement, t.habits, t.causes) = (nil, nil, nil, [], [])
        case .detailed:
            t.energy?.confidence = .medium
            t.energy?.parts = [
                .init(id: "sleep", label: "Sleep", value: 99, text: "Your usual"), .init(id: "hrv", label: "Heart rate variability", value: 87, text: "63 ms"),
                .init(id: "restingHr", label: "Resting heart rate", value: 85, text: "53 bpm"), .init(id: "self", label: "How you feel", value: 75, text: "4 out of 5"),
                .init(id: "load", label: "Muscles", value: 66, text: "Partly recovered"), .init(id: "fuel", label: "Food yesterday", value: 100, text: "Enough"),
            ]
        case .onboarding:
            t.planState = .onboarding
            (t.headline, t.reason, t.items, t.energy, t.sleep, t.movement, t.habits, t.causes) = (nil, nil, [], nil, nil, nil, [], [])
            t.food = .init(kcal: 0, kcalTarget: nil, proteinG: 0, proteinTarget: nil, meals: 0)
            t.health = .init(connected: false, lastSync: nil)
        case .next:
            t.planState = .onboarding
            (t.headline, t.reason, t.items, t.energy, t.sleep, t.movement, t.habits, t.causes) = (nil, nil, [], nil, nil, nil, [], [])
            t.food = .init(kcal: 0, kcalTarget: nil, proteinG: 0, proteinTarget: nil, meals: 0)
            let tomorrow = today.adding(1)
            t.next = .init(date: tomorrow, headline: "Start small: one session, one real breakfast.", items: plan(tomorrow).map { var i = $0; i.status = .open; i.note = nil; return i })
        case .waiting:
            t.planState = .waiting
            (t.headline, t.reason, t.items, t.energy, t.sleep, t.causes) = (nil, nil, [], nil, nil, [])
            t.food = .init(kcal: 0, kcalTarget: 2350, proteinG: 0, proteinTarget: 150, meals: 0)
            t.movement = .init(steps: 310, usualSteps: 8100, workoutMinutes: nil)
        case .planning:
            t.planState = .planning
            (t.headline, t.reason, t.items) = (nil, nil, [])
        }
        return t
    }

    // MARK: Chat

    static func conversation() -> [Message] {
        var seq = 0
        func m(_ role: Message.Role, _ id: String, _ at: Date, _ text: String, transcript: String? = nil, attachments: [Attachment] = [], receipts: [Receipt] = [],
               replyTo: String? = nil, status: Message.Status = .done, activity: String? = nil) -> Message {
            seq += 1
            return Message(seq: seq, rev: seq, id: id, role: role, text: text, transcript: transcript, attachments: attachments, status: status, activity: activity, receipts: receipts, replyTo: replyTo, createdAt: at)
        }
        return [
            m(.user, "d1", at(-1, "20:48"), "My knee feels a bit off after the run"),
            m(.mirror, "d2", at(-1, "20:49"), "Then the knee decides. No jumping or deep squats for three days, and tomorrow is upper body instead. Is the pain sharp, or more of a dull ache?",
              receipts: [.init(id: "r1", area: .training, kind: "constraint", title: "Knee: easy for three days", detail: "Tomorrow changed to upper body", undoable: true, undone: false, at: at(-1, "20:49"))], replyTo: "d1"),
            m(.user, "d3", at(-1, "20:50"), "Dull, only on stairs"),
            m(.mirror, "d4", at(-1, "20:50"), "Good to know. If it turns sharp or swells, see a doctor before the next run.", replyTo: "d3"),
            m(.user, "d5", at(0, "08:41"), "", transcript: "Slept well, woke up once. Three eggs, two slices of toast and a coffee.",
              attachments: [.init(kind: .audio, key: "demo/voice.wav", mime: "audio/wav", durationSec: 9)]),
            m(.mirror, "d6", at(0, "08:41"), "Strong start. That breakfast already covers a fifth of today's protein.",
              receipts: [
                .init(id: "r2", area: .food, kind: "meal", title: "Breakfast", detail: "520 kcal, 31 g protein", undoable: true, undone: false, at: at(0, "08:41")),
                .init(id: "r3", area: .sleep, kind: "sleep", title: "Slept well", detail: "Woke up once", undoable: true, undone: false, at: at(0, "08:41")),
              ], replyTo: "d5"),
            m(.user, "d7", at(0, "09:26"), "second breakfast", attachments: [.init(kind: .photo, key: "demo/bowl.jpg", mime: "image/jpeg", durationSec: nil)]),
            m(.mirror, "d8", at(0, "09:27"), "Salmon, rice, avocado and egg, so about 640 kcal. You are halfway to your protein before training.",
              receipts: [.init(id: "r4", area: .food, kind: "meal", title: "Salmon bowl", detail: "About 640 kcal, 44 g protein", undoable: true, undone: false, at: at(0, "09:27"))], replyTo: "d7"),
            m(.user, "d9", at(0, "09:38"), "Dinner with friends tomorrow, make it lighter"),
            m(.mirror, "d10", at(0, "09:38"), "", replyTo: "d9", status: .working, activity: "Making room for dinner tomorrow"),
        ]
    }

    /// An answer longer than the screen, with two things saved. Used with `-screen coach-long`.
    static let longAnswer = """
    That was a full day, and you still trained. Here is how I would use the next two.

    Tonight, eat something warm with protein within the next two hours. Fish with potatoes does it, or eggs if you want it simple. You are about 60 g short, and that is easier to fix tonight than tomorrow.

    Go to bed around 23:00. Your last three short nights all came after late screens, so put the phone in another room at 22:15. Nothing else has to change.

    Tomorrow stays light on the legs. A walk of 30 to 40 minutes before lunch is enough, flat ground, easy pace. If the knee feels fine on the stairs in the evening, squats come back on Monday with half the weight.

    For work, take the draft first, before you open your mail. One hour with the door closed moved it further last week than two afternoons with interruptions.

    The dinner with friends stays as it is. Eat what you like there, and have a lighter lunch with vegetables and chicken before it.

    One question: is the knee worse going down the stairs, or going up?
    """

    static func longReceipts(_ id: String) -> [Receipt] {
        [Receipt(id: "rw-\(id)", area: .training, kind: "workout", title: "Upper body", detail: "48 min", undoable: true, undone: false, at: Date()),
         Receipt(id: "rp-\(id)", area: .training, kind: "plan", title: "Tomorrow's plan changed", detail: "A walk instead of the run", undoable: true, undone: false, at: Date())]
    }

    static func older() -> [Message] {
        let lines: [(Message.Role, String)] = [
            (.user, "Ran 5 km, 28 minutes, felt easy"), (.mirror, "Your easy pace is 20 seconds faster than a month ago. Eat something in the next hour."),
            (.user, "Had pasta with chicken"), (.mirror, "Logged. That is enough for the evening."),
        ]
        return lines.enumerated().map { i, l in
            Message(seq: i - 10, rev: i - 10, id: "old\(i)", role: l.0, text: l.1, transcript: nil, attachments: [], status: .done, activity: nil, receipts: [], replyTo: nil, createdAt: at(-2, "18:\(10 + i * 4)"))
        }
    }

    // MARK: You

    static func series(_ days: Int, _ salt: Int, _ base: Double, _ spread: Double, slope: Double = 0, keep: Double = 1, round digits: Double = 1, now: Double? = nil, today includesToday: Bool = true) -> [Trends.Point] {
        (0..<(includesToday ? days : days - 1)).compactMap { i in
            if i == days - 1, let now { return .init(date: today, value: now) }
            guard noise(i, salt + 50) < keep * 2 - 1 || i == days - 1 else { return nil }
            let weekly = sin(Double(i) / 7 * 2 * .pi + Double(salt)) * 0.35
            let v = base + slope * Double(i) + (noise(i, salt) * 0.65 + weekly) * spread
            return .init(date: today.adding(i - days + 1), value: (v * digits).rounded() / digits)
        }
    }

    static func trends() -> Trends {
        Trends(series: [
            .init(id: "sleep", title: "Sleep", unit: "min", area: .sleep, points: series(30, 1, 428, 38, slope: 0.6, now: 444), usualLow: 405, usualHigh: 465, summary: "Steady. You sleep 18 minutes longer than a month ago."),
            .init(id: "energy", title: "Energy", unit: "", area: .mind, points: series(30, 2, 67, 10, slope: 0.25, now: 78), usualLow: 62, usualHigh: 80, summary: "Higher on days after you are asleep before midnight."),
            .init(id: "weight", title: "Weight", unit: "kg", area: .body, points: series(30, 3, 81.9, 0.5, slope: -0.045, keep: 0.8, round: 10), usualLow: nil, usualHigh: nil, summary: "Down 1.2 kg in 30 days, slow enough to keep muscle."),
            .init(id: "protein", title: "Protein", unit: "g", area: .food, points: series(30, 4, 132, 24, slope: 0.4, keep: 0.85, today: false), usualLow: 115, usualHigh: 155, summary: "Weekends fall short by about 25 g."),
            .init(id: "steps", title: "Steps", unit: "", area: .training, points: series(30, 5, 8100, 2300, today: false), usualLow: 6500, usualHigh: 9800, summary: "Close to your usual week."),
            .init(id: "restingHr", title: "Resting heart rate", unit: "bpm", area: .body, points: series(30, 6, 57.6, 2.2, slope: -0.07), usualLow: 54, usualHigh: 59, summary: "Two beats lower than last month."),
        ])
    }

    static func body() -> BodyState {
        let raw = series(90, 3, 84.2, 0.55, slope: -0.041, keep: 0.7, round: 10)
        var trend = raw.first?.value ?? 0
        let points = raw.map { p in
            trend += (p.value - trend) * 0.18
            return BodyState.Point(date: p.date, kg: p.value, trend: (trend * 10).rounded() / 10)
        }
        func muscle(_ id: String, _ load: Double, _ sets: Double, _ hours: Double?, _ trend: Muscle.Trend, _ pct: Double?, _ note: String) -> Muscle {
            Muscle(id: id, load: load, sets7d: sets, lastTrained: nil, hoursSince: hours, trend: trend, trendPct: pct, note: note)
        }
        return BodyState(
            weight: .init(points: points, latestKg: points.last?.kg, trendKg: points.last?.trend, goalKg: 78),
            muscles: [
                muscle("chest", 0.18, 10, 72, .up, 6.2, "Bench press is up 5 kg since last month."),
                muscle("shoulders", 0.22, 9, 72, .up, 3.1, "Growing steadily along with your presses."),
                muscle("biceps", 0.12, 6, 96, .flat, 0.4, "Holding. Two more sets a week would help."),
                muscle("triceps", 0.2, 8, 72, .up, 4.0, "Getting stronger from pressing."),
                muscle("forearms", 0.08, 3, 96, .flat, nil, "Works along with your pulls."),
                muscle("traps", 0.1, 4, 96, .flat, 0.8, "Holding."),
                muscle("upper_back", 0.14, 10, 96, .up, 5.4, "Rows are moving up every week."),
                muscle("lats", 0.16, 9, 96, .up, 4.6, "Eight pull-ups in a row, two more than last month."),
                muscle("lower_back", 0.35, 4, 16, .flat, 0.2, "A little tired after the run."),
                muscle("abs", 0.1, 5, 72, .flat, 1.0, "Holding."),
                muscle("obliques", 0.05, 2, 120, .none, nil, "Not trained directly yet."),
                muscle("glutes", 0.62, 6, 16, .flat, 0.9, "Still carrying yesterday's run."),
                muscle("quads", 0.86, 8, 16, .up, 2.8, "Most tired right now. Easy for three days because of the knee."),
                muscle("hamstrings", 0.7, 6, 16, .down, -3.2, "Fewer sets than last month."),
                muscle("adductors", 0.4, 2, 16, .none, nil, "Only works along with your runs."),
                muscle("calves", 0.74, 3, 16, .flat, 0.6, "Busy from running."),
            ],
            goal: .init(text: "Lean and strong by summer, without counting", targetKg: 78, photoKey: nil))
    }

    static func known() -> Known {
        func fact(_ ref: String, _ area: Area, _ label: String?, _ text: String, _ detail: String? = nil, droppable: Bool = true) -> Known.Fact {
            Known.Fact(ref: ref, area: area, label: label, text: text, detail: detail, droppable: droppable)
        }
        return Known(
            noticed: [
                .init(ref: "noticed.training", area: .training, text: "Works best in the morning", parts: [.init(part: .morning, label: "Morning", done: 8, of: 9), .init(part: .evening, label: "Evening", done: 1, of: 5)],
                      notes: ["You trained in the morning on 9 of 11 days."]),
                .init(ref: "noticed.focus", area: .focus, text: "Works well in the afternoon", parts: [.init(part: .afternoon, label: "Afternoon", done: 11, of: 13)], notes: []),
                .init(ref: "noticed.sleep", area: .sleep, text: "Not working out yet", parts: [.init(part: nil, label: "Planned", done: 2, of: 7)],
                      notes: ["It didn't happen the last 3 times, so I look for something smaller or different."]),
            ],
            limits: [fact("c_knee", .training, nil, "Knee: no jumps and no deep squats", "until Monday", droppable: false)],
            said: [
                fact("goal", .focus, "Goal", "Lean and strong by summer, without counting, 78 kg", droppable: false),
                fact("profile.mainFocus~1", .focus, "Main thing now", "Finish the proposal"),
                fact("profile.trainingLikes~1", .training, "You like", "Dumbbells, short sessions, running outside"),
                fact("profile.trainingDislikes~1", .training, "Not for you", "Crowded gyms, burpees"),
                fact("profile.foodStyle~1", .food, "How you eat", "Simple home cooking, three meals"),
                fact("profile.foodDislikes~1", .food, "You avoid", "Mushrooms", droppable: false),
                fact("profile.bedTime~1", .sleep, "In bed at", "23:15"),
            ],
            remembered: [fact("m_1", .mind, nil, "Dinner with friends tends to be on Saturdays"), fact("m_2", .mind, nil, "Music helps on the last sets")],
            paused: false)
    }

    static func calendar(from: Day, to: Day) -> CalendarRange {
        let first = today.adding(-212)
        let start = max(from, first)
        guard start <= to else { return CalendarRange(firstDate: first, days: []) }
        return CalendarRange(firstDate: first, days: (0...start.days(to: to)).map { i in
            let day = start.adding(i)
            let age = day.days(to: today)
            if age < 0 { return .init(date: day, done: 0, total: age == -1 ? 4 : 0, state: age == -1 ? .open : .none) }
            if age == 0 { return .init(date: day, done: 1, total: 4, state: .open) }
            let mood = noise(age, 9) * 0.55 + sin(Double(age) / 23) * 0.3 + 0.45 - Double(age) / 900
            if mood < -0.1 { return .init(date: day, done: 0, total: 0, state: .none) }
            let done = min(4, max(0, Int((mood * 4.6).rounded())))
            return .init(date: day, done: done, total: 4, state: done == 4 ? .full : done == 0 ? .none : .partial)
        })
    }

    static func day(_ date: Day) -> DayDetail {
        let past = date < today
        let known = calendar(from: date, to: date).days.first
        guard date <= today.adding(1), let known, known.total > 0 else { return DayDetail(date: date, headline: nil, items: [], entries: []) }
        var items = plan(date, done: past)
        if past { for i in items.indices { items[i].status = i < known.done ? .done : .skipped } }
        if date > today { for i in items.indices { items[i].status = .open; items[i].note = nil } }
        let entries: [DayDetail.Entry] = date > today ? [] : [
            .init(id: "e1", area: .sleep, kind: "sleep", time: "06:58", title: "Slept 7 h 24 min", detail: "Woke up once", photoKey: nil, source: .appleHealth),
            .init(id: "e2", area: .food, kind: "meal", time: "08:41", title: "Breakfast", detail: "520 kcal, 31 g protein", photoKey: nil, source: .chat),
            .init(id: "e3", area: .food, kind: "meal", time: "09:27", title: "Salmon bowl", detail: "About 640 kcal, 44 g protein", photoKey: "demo/bowl.jpg", source: .chat),
        ] + (past ? [.init(id: "e4", area: .training, kind: "workout", time: "11:05", title: "Upper body", detail: "46 min, 14 sets", photoKey: nil, source: .chat)] : [])
        return DayDetail(date: date, headline: past ? "A steady day, with training before lunch." : date == today ? "Train before noon, then one hour for the draft." : "Lighter day, dinner with friends at seven.", items: items, entries: entries)
    }
}
