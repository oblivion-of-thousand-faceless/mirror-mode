import SwiftUI

extension PlannedExercise {
    /// "3 × 6 to 8", "3 × 40 sec".
    var dose: String {
        let amount: String = if let s = seconds {
            String(localized: "\(s) sec")
        } else if let lo = repsLow, let hi = repsHigh, lo != hi {
            String(localized: "\(lo) to \(hi)")
        } else { (repsLow ?? repsHigh).map { Format.number($0) } ?? "" }
        return amount.isEmpty ? Format.number(sets) : "\(Format.number(sets)) × \(amount)"
    }

    var rest: String {
        guard restSec >= 60 else { return String(localized: "\(restSec) sec") }
        return restSec % 60 == 0 ? Format.duration(restSec / 60) : Duration.seconds(restSec).formatted(.time(pattern: .minuteSecond)) + "\u{00A0}" + String(localized: "unit.min", defaultValue: "min")
    }

    /// Weight comes only from what the person really lifted; without it the effort line says how it should feel.
    var load: String? {
        guard let kg = weightKg else { return effort }
        let w = Format.number(kg, digits: kg == kg.rounded() ? 0 : (kg * 2) == (kg * 2).rounded() ? 1 : 2) + "\u{00A0}" + String(localized: "kg")
        return weightPer == .hand ? String(localized: "\(w) in each hand") : w
    }
}

/// All exercises of one training, in order. Start leads through it set by set; what happened is still said, not ticked.
struct SessionView: View {
    @Environment(\.theme) private var theme
    @Environment(\.dismiss) private var dismiss
    @Environment(AppModel.self) private var app
    let item: PlanItem
    @State private var path: [PlannedExercise] = []
    @State private var guiding = false

    /// Only the training of today that is still open can be started. The plan may have changed since this screen opened.
    private var startable: PlanItem? {
        guard let i = app.live(item), i.date == Day.today, i.status == .open, i.workout?.exercises.isEmpty == false else { return nil }
        return i
    }
    private var begun: Bool { app.guide.map { $0.itemId == item.id && ($0.confirmed > 0 || $0.phase != .warmup) } ?? false }

    private func start(_ i: PlanItem) {
        if app.guide?.itemId != i.id || app.guide?.isUntouched == true { app.guide = GuidedSession(i) }
        guiding = app.guide != nil
    }

    var body: some View {
        NavigationStack(path: $path) {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    VStack(alignment: .leading, spacing: 8) {
                        Text(item.title).font(.largeTitle.bold()).tracking(-0.7).foregroundStyle(theme.ink).accessibilityAddTraits(.isHeader)
                        HStack(spacing: 14) {
                            if let w = item.when { Text(ClockTime.display(w)).foregroundStyle(theme.accent) }
                            if let m = item.workout?.minutes { Text(Format.duration(m)).foregroundStyle(theme.inkSoft) }
                        }
                        .font(.body.weight(.semibold))
                        if let w = item.workout?.warmup {
                            Text("Warm up: \(w)").font(.subheadline).foregroundStyle(theme.inkSoft).padding(.top, 4)
                        }
                    }
                    .padding(.bottom, 10)
                    LazyVStack(spacing: 12) {
                        ForEach(Array(((app.live(item) ?? item).workout?.exercises ?? []).enumerated()), id: \.offset) { i, e in
                            NavigationLink(value: e) { ExerciseRow(number: i + 1, exercise: e, active: path.isEmpty && !guiding) }.buttonStyle(PressStyle()).accessibilityIdentifier("exercise.\(e.move)")
                        }
                    }
                    AskButton(ask: item.ask).padding(.top, 10)
                }
                .padding(20)
            }
            .background { Backdrop(strength: 0.3) }
            .safeAreaInset(edge: .bottom) {
                if let i = startable {
                    PrimaryButton(title: begun ? "Continue" : "Start the training") { start(i) }
                        .accessibilityIdentifier("session.start")
                        .padding(.horizontal, 20).padding(.top, 18).padding(.bottom, 6)
                        .background { LinearGradient(colors: [theme.base.opacity(0), theme.base.opacity(0.92)], startPoint: .top, endPoint: .center).ignoresSafeArea() }
                }
            }
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close", systemImage: "xmark") { dismiss() } } }
            .navigationDestination(for: PlannedExercise.self) { ExerciseView(item: item, exercise: $0) }
        }
        .tint(theme.ink)
        .preferredColorScheme(theme.isDark ? .dark : .light)
        .accessibilityIdentifier("session")
        .fullScreenCover(isPresented: $guiding) { GuideView(item: app.live(item) ?? item).environment(\.theme, theme) }
        .onAppear {
            #if DEBUG
            if app.options.screen?.hasPrefix("guide") == true, app.guide == nil, let i = startable { app.guide = .demo(i, app.options.screen!); guiding = true }
            #endif
            if path.isEmpty, let s = app.options.screen, s.hasPrefix("exercise:") { path = [DemoData.exercise(String(s.dropFirst(9)), kg: 16, per: ["exercise:overhead_press", "exercise:dumbbell_bench_press"].contains(s) ? .hand : .total, last: "3 x 8 with 16 kg")] }
        }
    }
}

private struct ExerciseRow: View {
    @Environment(\.theme) private var theme
    @Environment(\.dynamicTypeSize) private var typeSize
    let number: Int
    let exercise: PlannedExercise
    let active: Bool

    var body: some View {
        let move = Move.all[exercise.move], large = typeSize.isAccessibilitySize
        let layout = large ? AnyLayout(VStackLayout(alignment: .leading, spacing: 12)) : AnyLayout(HStackLayout(alignment: .center, spacing: 8))
        layout {
            VStack(alignment: .leading, spacing: 3) {
                Text("\(number)  \(Muscle.name(of: exercise.muscle))").font(.subheadline.weight(.semibold)).foregroundStyle(theme.inkSoft)
                Text(exercise.name).font(.title3.bold()).foregroundStyle(theme.ink)
                Text(exercise.dose).numeral(34).foregroundStyle(theme.accent).lineLimit(1).minimumScaleFactor(0.6).padding(.top, 4)
                if exercise.perSide { Text("on each side").font(.subheadline).foregroundStyle(theme.inkSoft) }
                if let l = exercise.load { Text(l).font(.subheadline.weight(.semibold)).foregroundStyle(theme.ink).padding(.top, 2) }
                Text("rest \(exercise.rest)").font(.subheadline).foregroundStyle(theme.inkSoft)
            }
            .multilineTextAlignment(.leading)
            if !large { Spacer(minLength: 0) }
            if let move {
                let width = move.lies ? 158.0 : 124.0
                MotionFigure(move: move, style: .card, active: active)
                    .frame(width: large ? nil : width, height: large ? (move.lies ? 170 : 240) : min(186, width * move.card.h / move.card.w)).frame(maxWidth: large ? .infinity : nil)
            } else {
                Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(theme.inkSoft).accessibilityHidden(true)
            }
        }
        .padding(.leading, 18).padding(.trailing, 14).padding(.vertical, 14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .tile(radius: 26)
        .accessibilityElement(children: .combine)
    }
}

/// One exercise: how it looks, how to set up, how to move, what goes wrong.
struct ExerciseView: View {
    @Environment(\.theme) private var theme
    @Environment(\.dynamicTypeSize) private var typeSize
    let item: PlanItem
    let exercise: PlannedExercise
    /// Inside a guided session questions and pain go through the session, which takes the exercise out.
    var guided = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                if let move = Move.all[exercise.move] {
                    MotionFigure(move: move).frame(maxWidth: .infinity)
                }
                VStack(alignment: .leading, spacing: 4) {
                    Text(exercise.name).font(.title.bold()).tracking(-0.5).foregroundStyle(theme.ink).accessibilityAddTraits(.isHeader)
                    Text(verbatim: [Muscle.name(of: exercise.muscle), exercise.equipment].filter { !$0.isEmpty }.joined(separator: " · ")).foregroundStyle(theme.inkSoft)
                }
                VStack(alignment: .leading, spacing: 6) {
                    let line = typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4)) : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 12))
                    line {
                        Text(exercise.dose).numeral(46).foregroundStyle(theme.accent).lineLimit(1).minimumScaleFactor(0.6)
                        Text("rest \(exercise.rest)").font(.body.weight(.medium)).foregroundStyle(theme.inkSoft)
                    }
                    if exercise.perSide { Text("on each side").foregroundStyle(theme.inkSoft) }
                    if let l = exercise.load { Text(l).font(.body.weight(.semibold)).foregroundStyle(theme.ink) }
                    if exercise.weightKg != nil, let e = exercise.effort { Text(e).foregroundStyle(theme.inkSoft) }
                    if let l = exercise.last { Text("Last time: \(l)").foregroundStyle(theme.inkSoft) }
                }
                block("Get ready", shows: !exercise.setup.allSatisfy(\.isWhitespace)) {
                    // Setups can be long. One sentence per paragraph is easier to follow with a weight in hand.
                    ForEach(exercise.setup.sentences, id: \.self) { Text($0).foregroundStyle(theme.ink).lineSpacing(2) }
                }
                block("The movement", shows: !exercise.steps.isEmpty) {
                    ForEach(Array(exercise.steps.enumerated()), id: \.offset) { i, s in
                        HStack(alignment: .firstTextBaseline, spacing: 12) {
                            Text(verbatim: "\(i + 1)").numeral(20).foregroundStyle(theme.accent).frame(width: 14, alignment: .leading)
                            Text(s).foregroundStyle(theme.ink)
                        }
                        .accessibilityElement(children: .combine)
                    }
                }
                block("Common mistakes", shows: !exercise.watch.isEmpty) {
                    ForEach(exercise.watch, id: \.self) { w in
                        HStack(alignment: .firstTextBaseline, spacing: 12) {
                            Image(systemName: "xmark").font(.caption.weight(.bold)).foregroundStyle(theme.caution).frame(width: 14, alignment: .leading).accessibilityHidden(true)
                            Text(w).foregroundStyle(theme.ink)
                        }
                    }
                }
                if !guided { AskButton(ask: AskContext(title: exercise.name, about: About(topic: .item, ref: item.id), prompts: [String(localized: "I don't have this equipment"), String(localized: "This one hurts"), String(localized: "Give me another exercise")])) }
            }
            .padding(20)
        }
        .background { Backdrop(strength: 0.3) }
        .navigationBarTitleDisplayMode(.inline)
        .accessibilityIdentifier("exercise.detail")
    }

    /// A heading never stands alone: without text the whole block is left out.
    @ViewBuilder private func block(_ title: LocalizedStringKey, shows: Bool, @ViewBuilder _ content: () -> some View) -> some View {
        if shows {
            VStack(alignment: .leading, spacing: 10) {
                Text(title).font(.headline).foregroundStyle(theme.ink).accessibilityAddTraits(.isHeader)
                content()
            }
        }
    }
}

extension String {
    var sentences: [String] {
        var out: [String] = []
        enumerateSubstrings(in: startIndex..., options: .bySentences) { s, _, _, _ in
            if let t = s?.trimmingCharacters(in: .whitespacesAndNewlines), !t.isEmpty { out.append(t) }
        }
        return out.isEmpty ? [self] : out
    }
}
