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
        let w = Format.number(kg, digits: kg == kg.rounded() ? 0 : 1) + "\u{00A0}" + String(localized: "kg")
        return weightPer == .hand ? String(localized: "\(w) in each hand") : w
    }
}

/// All exercises of one training, in order. Nothing to tick off: the person says how it went.
struct SessionView: View {
    @Environment(\.theme) private var theme
    @Environment(\.dismiss) private var dismiss
    @Environment(AppModel.self) private var app
    let item: PlanItem
    @State private var path: [PlannedExercise] = []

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
                        ForEach(Array((item.workout?.exercises ?? []).enumerated()), id: \.offset) { i, e in
                            NavigationLink(value: e) { ExerciseRow(number: i + 1, exercise: e) }.buttonStyle(PressStyle()).accessibilityIdentifier("exercise.\(e.move)")
                        }
                    }
                    AskButton(ask: item.ask).padding(.top, 10)
                }
                .padding(20)
            }
            .background { Backdrop(strength: 0.3) }
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close", systemImage: "xmark") { dismiss() } } }
            .navigationDestination(for: PlannedExercise.self) { ExerciseView(item: item, exercise: $0) }
        }
        .tint(theme.ink)
        .preferredColorScheme(theme.isDark ? .dark : .light)
        .accessibilityIdentifier("session")
        .onAppear {
            if path.isEmpty, let s = app.options.screen, s.hasPrefix("exercise:") { path = [DemoData.exercise(String(s.dropFirst(9)), kg: 16, per: s.hasSuffix("press") ? .hand : .total, last: "3 x 8 with 16 kg")] }
        }
    }
}

private struct ExerciseRow: View {
    @Environment(\.theme) private var theme
    @Environment(\.dynamicTypeSize) private var typeSize
    let number: Int
    let exercise: PlannedExercise

    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            VStack(alignment: .leading, spacing: 3) {
                Text("\(number)  \(Muscle.name(of: exercise.muscle))").font(.subheadline.weight(.semibold)).foregroundStyle(theme.inkSoft)
                Text(exercise.name).font(.title3.bold()).foregroundStyle(theme.ink)
                Text(exercise.dose).numeral(34).foregroundStyle(theme.accent).lineLimit(1).minimumScaleFactor(0.6).padding(.top, 4)
                if exercise.perSide { Text("on each side").font(.subheadline).foregroundStyle(theme.inkSoft) }
                if let l = exercise.load { Text(l).font(.subheadline.weight(.semibold)).foregroundStyle(theme.ink).padding(.top, 2) }
                Text("rest \(exercise.rest)").font(.subheadline).foregroundStyle(theme.inkSoft)
            }
            .multilineTextAlignment(.leading)
            Spacer(minLength: 0)
            if let move = Move.all[exercise.move], !typeSize.isAccessibilitySize {
                MotionFigure(move: move, style: .card).frame(width: 130, height: 168)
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
    let item: PlanItem
    let exercise: PlannedExercise

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                if let move = Move.all[exercise.move] {
                    MotionFigure(move: move).frame(maxWidth: .infinity).frame(height: move.frame.w > 170 ? 300 : 380)
                }
                VStack(alignment: .leading, spacing: 4) {
                    Text(exercise.name).font(.title.bold()).tracking(-0.5).foregroundStyle(theme.ink).accessibilityAddTraits(.isHeader)
                    Text(verbatim: "\(Muscle.name(of: exercise.muscle)) · \(exercise.equipment)").foregroundStyle(theme.inkSoft)
                }
                VStack(alignment: .leading, spacing: 6) {
                    HStack(alignment: .firstTextBaseline, spacing: 12) {
                        Text(exercise.dose).numeral(46).foregroundStyle(theme.accent).lineLimit(1).minimumScaleFactor(0.6)
                        Text("rest \(exercise.rest)").font(.body.weight(.medium)).foregroundStyle(theme.inkSoft)
                    }
                    if exercise.perSide { Text("on each side").foregroundStyle(theme.inkSoft) }
                    if let l = exercise.load { Text(l).font(.body.weight(.semibold)).foregroundStyle(theme.ink) }
                    if exercise.weightKg != nil, let e = exercise.effort { Text(e).foregroundStyle(theme.inkSoft) }
                    if let l = exercise.last { Text("Last time: \(l)").foregroundStyle(theme.inkSoft) }
                }
                block("Get ready") { Text(exercise.setup).foregroundStyle(theme.ink) }
                block("The movement") {
                    ForEach(Array(exercise.steps.enumerated()), id: \.offset) { i, s in
                        HStack(alignment: .firstTextBaseline, spacing: 12) {
                            Text(verbatim: "\(i + 1)").numeral(20).foregroundStyle(theme.accent).frame(width: 14, alignment: .leading)
                            Text(s).foregroundStyle(theme.ink)
                        }
                        .accessibilityElement(children: .combine)
                    }
                }
                block("Common mistakes") {
                    ForEach(exercise.watch, id: \.self) { w in
                        HStack(alignment: .firstTextBaseline, spacing: 12) {
                            Image(systemName: "xmark").font(.caption.weight(.bold)).foregroundStyle(theme.caution).frame(width: 14, alignment: .leading).accessibilityHidden(true)
                            Text(w).foregroundStyle(theme.ink)
                        }
                    }
                }
                AskButton(ask: AskContext(title: exercise.name, about: About(topic: .item, ref: item.id), prompts: [String(localized: "I don't have this equipment"), String(localized: "This one hurts"), String(localized: "Give me another exercise")]))
            }
            .padding(20)
        }
        .background { Backdrop(strength: 0.3) }
        .navigationBarTitleDisplayMode(.inline)
        .accessibilityIdentifier("exercise.detail")
    }

    private func block(_ title: LocalizedStringKey, @ViewBuilder _ content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(title).font(.headline).foregroundStyle(theme.ink).accessibilityAddTraits(.isHeader)
            content()
        }
    }
}
