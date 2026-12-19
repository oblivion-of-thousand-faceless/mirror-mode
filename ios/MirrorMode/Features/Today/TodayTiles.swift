import SwiftUI

/// The sentence shown where a value is missing: honest, and says what to say.
private struct Missing: View {
    @Environment(\.theme) private var theme
    let text: LocalizedStringKey
    var body: some View { Text(text).font(.subheadline).foregroundStyle(theme.inkSoft).fixedSize(horizontal: false, vertical: true) }
}

/// Everything that is not known yet, in one quiet place, with the words that would fill it.
struct UnknownTile: View {
    @Environment(\.theme) private var theme
    let energy, sleep, habits: Bool
    var body: some View {
        if energy || sleep || habits {
            VStack(alignment: .leading, spacing: 14) {
                Text("Not known yet").font(.subheadline.weight(.semibold)).foregroundStyle(theme.inkSoft)
                if sleep { row("Sleep", "Say when you fell asleep and woke up.") }
                if energy { row("Energy", "Needs your sleep and one more signal, for example “energy 5 of 10”.") }
                if habits { row("Habits", "Say “remind me to walk after lunch every day”.") }
            }
            .padding(18).frame(maxWidth: .infinity, alignment: .leading).tile()
        }
    }
    private func row(_ title: LocalizedStringKey, _ text: LocalizedStringKey) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.body.weight(.semibold)).foregroundStyle(theme.ink)
            Text(text).font(.subheadline).foregroundStyle(theme.inkSoft)
        }
        .accessibilityElement(children: .combine)
    }
}

struct EnergyTile: View {
    @Environment(\.theme) private var theme
    @Environment(\.dynamicTypeSize) private var typeSize
    let energy: Today.Energy
    let causes: [Today.Cause]

    var body: some View {
        let e = energy
        let large = typeSize.isAccessibilitySize
        AskTile(title: "Energy", ask: AskContext(
            title: String(localized: "Energy \(Int(e.score))"), context: "today.energy score \(Int(e.score)), \(e.label), confidence \(e.confidence.rawValue)",
            prompts: [String(localized: "Why this number?"), String(localized: "I feel worse than that"), String(localized: "What would help?")])) {
            if large {
                dial.frame(width: 190)
                ForEach(e.parts) { part($0) }
                notes
            } else if e.parts.count <= 3 {
                HStack(spacing: 22) {
                    dial.frame(width: 128)
                    VStack(spacing: 13) { ForEach(e.parts) { part($0) } }
                }
                notes.padding(.top, 8)
            } else {
                // Many parts: the reasons sit next to the dial, the parts get their own grid.
                HStack(spacing: 22) { dial.frame(width: 128); notes }
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 20, alignment: .top), count: 2), spacing: 14) {
                    ForEach(e.parts) { part($0) }
                }
                .padding(.top, 10)
            }
        }
    }

    private var dial: some View {
        TickDial(value: energy.score / 100, faint: energy.confidence == .low)
            .overlay {
                VStack(spacing: -2) {
                    Text("\(Int(energy.score))").numeral(46).foregroundStyle(theme.ink)
                    Text(energy.label).font(.footnote.weight(.semibold)).foregroundStyle(theme.inkSoft).lineLimit(1).minimumScaleFactor(0.6)
                }
                .dynamicTypeSize(...DynamicTypeSize.accessibility1)
                .padding(.horizontal, 26)
            }
    }

    private func part(_ p: Today.Energy.Part) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                Text(p.label).font(.subheadline.weight(.semibold)).foregroundStyle(theme.ink).lineLimit(typeSize.isAccessibilitySize ? 3 : 1).minimumScaleFactor(0.75)
                Spacer(minLength: 4)
                Text("\(Int(p.value))").numeral(17, weight: .semibold).foregroundStyle(theme.inkSoft)
            }
            SegmentBar(value: p.value / 100, count: energy.parts.count > 3 ? 8 : 12, height: 7)
        }
        .accessibilityElement(children: .combine)
        .accessibilityValue(p.text)
    }

    @ViewBuilder
    private var notes: some View {
        if !causes.isEmpty || energy.confidence != .high {
            VStack(alignment: .leading, spacing: 7) {
                ForEach(causes.prefix(3), id: \.text) { c in
                    HStack(alignment: .firstTextBaseline, spacing: 9) {
                        Image(systemName: c.tone == .good ? "arrow.up" : c.tone == .bad ? "arrow.down" : "minus")
                            .font(.caption.weight(.bold)).foregroundStyle(c.tone == .good ? theme.good : c.tone == .bad ? theme.caution : theme.inkSoft).frame(width: typeSize.isAccessibilitySize ? 40 : 14)
                            .accessibilityLabel(c.tone == .good ? "Helped" : c.tone == .bad ? "Took energy" : "Neutral")
                        Text(c.text).font(.subheadline).foregroundStyle(theme.ink)
                    }
                }
                if energy.confidence != .high {
                    Text(energy.confidence == .low ? "A rough estimate: there is little data for today." : "An estimate from part of the data.").font(.footnote).foregroundStyle(theme.inkSoft)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// The night as a column: falls asleep at the top, wakes at the bottom, next to your usual length.
struct SleepTile: View {
    @Environment(\.theme) private var theme
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let sleep: Today.Sleep
    @State private var shown = false

    var body: some View {
        let s = sleep
        AskTile(title: "Sleep", ask: AskContext(
            title: String(localized: "Sleep \(Format.duration(s.minutes))"), context: "today.sleep \(s.minutes) min, bedtime \(s.bedtime ?? "unknown"), wake \(s.wake ?? "unknown")",
            prompts: [String(localized: "How was my night?"), String(localized: "This is wrong"), String(localized: "When should I sleep tonight?")]), fill: true) {
            Figure(minutes: s.minutes, size: 36)
            if let u = s.usualMinutes {
                let d = s.minutes - u
                Text(abs(d) < 10 ? "Your usual" : d > 0 ? "\(Format.duration(d)) more than usual" : "\(Format.duration(-d)) less than usual")
                    .font(.subheadline).foregroundStyle(theme.inkSoft)
            }
            if s.bedtime != nil || s.wake != nil {
                Spacer(minLength: 10)
                night(s).frame(minHeight: typeSize.isAccessibilitySize ? 200 : 132)
            }
        }
    }

    private func night(_ s: Today.Sleep) -> some View {
        HStack(spacing: 14) {
            GeometryReader { g in
                let longest = Double(max(s.minutes, s.usualMinutes ?? 0, 1))
                ZStack(alignment: .top) {
                    if let u = s.usualMinutes {
                        RoundedRectangle(cornerRadius: 11, style: .continuous)
                            .strokeBorder(theme.ink.opacity(0.28), style: StrokeStyle(lineWidth: 1.5, dash: [3, 4]))
                            .frame(height: g.size.height * Double(u) / longest)
                    }
                    RoundedRectangle(cornerRadius: 11, style: .continuous)
                        .fill(LinearGradient(colors: [theme.accent, theme.accentBright], startPoint: .top, endPoint: .bottom))
                        .frame(height: shown ? g.size.height * Double(s.minutes) / longest : 22)
                }
            }
            .frame(width: 34)
            VStack(alignment: .leading) {
                if let b = s.bedtime { label(b, "asleep") }
                Spacer()
                if let w = s.wake { label(w, "awake") }
            }
        }
        .onAppear { withAnimation(reduceMotion ? nil : .spring(duration: 0.7)) { shown = true } }
    }

    private func label(_ time: String, _ text: LocalizedStringKey) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(ClockTime.display(time)).numeral(20, weight: .semibold).foregroundStyle(theme.ink).lineLimit(1).minimumScaleFactor(0.7)
            Text(text).font(.footnote).foregroundStyle(theme.inkSoft)
        }
    }
}

struct FoodTile: View {
    @Environment(\.theme) private var theme
    let food: Today.Food
    var body: some View {
        AskTile(title: "Food", ask: AskContext(
            title: String(localized: "Food today"), context: "today.food \(Int(food.kcal)) kcal, \(Int(food.proteinG)) g protein, \(food.meals) meals",
            prompts: food.meals == 0 ? [String(localized: "What should I eat first?")] : [String(localized: "What should I eat next?"), String(localized: "Something is missing"), String(localized: "Is this enough protein?")]), fill: true) {
            if food.meals == 0 {
                Missing(text: "Nothing yet. Say what you ate or send a photo.")
            } else {
                VStack(alignment: .leading, spacing: 4) {
                    Figure(Format.number(food.proteinG), unit: String(localized: "g protein"))
                    if let t = food.proteinTarget { SegmentBar(value: food.proteinG / max(t, 1), count: 8).padding(.vertical, 5) }
                    Text(food.kcalTarget.map { "\(Format.number(food.kcal)) of \(Format.number($0)) kcal" } ?? "\(Format.number(food.kcal)) kcal")
                        .font(.subheadline).foregroundStyle(theme.inkSoft)
                }
            }
        }
    }
}

struct MovementTile: View {
    @Environment(\.theme) private var theme
    let movement: Today.Movement?
    var body: some View {
        AskTile(title: "Movement", ask: AskContext(
            title: String(localized: "Movement today"), context: "today.movement steps \(movement?.steps.map(String.init) ?? "unknown"), workout minutes \(movement?.workoutMinutes.map(String.init) ?? "unknown")",
            prompts: [String(localized: "How much is enough today?"), String(localized: "I was active without my phone")]), fill: true) {
            if let steps = movement?.steps {
                VStack(alignment: .leading, spacing: 4) {
                    Figure(Format.number(steps), unit: String(localized: "steps"))
                    if let u = movement?.usualSteps {
                        Text("usually \(Format.number(u)) a day").font(.subheadline).foregroundStyle(theme.inkSoft)
                    }
                    if let w = movement?.workoutMinutes, w > 0 { Text("\(w) min of training").font(.subheadline).foregroundStyle(theme.inkSoft) }
                }
            } else if let w = movement?.workoutMinutes, w > 0 {
                Figure(minutes: w)
            } else {
                Missing(text: "Say “walked for 40 minutes”, or connect Apple Health.")
            }
        }
    }
}

struct HabitsTile: View {
    @Environment(\.theme) private var theme
    @Environment(\.dynamicTypeSize) private var typeSize
    let habits: [Habit]
    var body: some View {
        AskTile(title: "Habits", ask: AskContext(
            title: String(localized: "Habits"), context: "today.habits " + habits.map { "\($0.title): \($0.doneToday ? "done" : "open")" }.joined(separator: ", "),
            prompts: [String(localized: "Did one just now"), String(localized: "Change my habits"), String(localized: "Which one matters most?")])) {
                VStack(spacing: 14) {
                    ForEach(habits) { h in
                        let layout = typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8)) : AnyLayout(HStackLayout(spacing: 12))
                        layout {
                            HStack(spacing: 12) {
                                Image(systemName: UIImage(systemName: h.icon) == nil ? "circle.fill" : h.icon).font(.subheadline.weight(.semibold))
                                    .foregroundStyle(h.doneToday ? theme.accent : theme.inkSoft).frame(width: 24)
                                VStack(alignment: .leading, spacing: 1) {
                                    Text(h.title).font(.body.weight(.medium)).foregroundStyle(theme.ink)
                                    if let n = h.perWeek { Text("\(h.last7.count { $0 == true }) of \(n) this week").font(.footnote).foregroundStyle(theme.inkSoft) }
                                }
                            }
                            if !typeSize.isAccessibilitySize { Spacer(minLength: 8) }
                            WeekDots(days: h.last7)
                        }
                        .accessibilityElement(children: .ignore)
                        .accessibilityLabel("\(h.title), \(h.last7.count { $0 == true }) of the last 7 days\(h.doneToday ? ", " + String(localized: "done today") : "")")
                    }
                }
        }
    }
}
