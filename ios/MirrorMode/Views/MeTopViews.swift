import SwiftUI

// MARK: - Today's verdict and energy

/// The first thing in the morning: how much energy is left and what that means for training and food.
struct VerdictCard: View {
    let energy: Profile.Energy
    @State private var shown = 0.0
    @State private var showParts = false

    private var color: Color {
        switch energy.score {
        case 75...: Theme.deficit
        case 55..<75: Theme.ink
        case 35..<55: Theme.load
        default: Theme.surplus
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(alignment: .center, spacing: 18) {
                EnergyGauge(value: shown, color: color)
                    .frame(width: 112, height: 112)
                    .overlay {
                        VStack(spacing: 0) {
                            Text("\(energy.score)")
                                .font(.system(size: 38, weight: .semibold, design: .rounded)).monospacedDigit()
                                .foregroundStyle(Theme.ink)
                                .contentTransition(.numericText())
                            MonoLabel(text: "energy", size: 9)
                        }
                    }
                VStack(alignment: .leading, spacing: 10) {
                    VerdictLine(icon: trainIcon, color: trainColor, title: energy.train.text)
                    VerdictLine(icon: "fork.knife", color: energy.eat.delta == 0 ? Theme.ink : energy.eat.delta > 0 ? Theme.deficit : Theme.load, title: energy.eat.text)
                }
            }
            Button { withAnimation(.snappy) { showParts.toggle() } } label: {
                HStack(spacing: 6) {
                    Text(energy.why).font(Theme.caption).foregroundStyle(Theme.muted).lineLimit(2).multilineTextAlignment(.leading)
                    Spacer(minLength: 4)
                    Image(systemName: "chevron.down").font(.system(size: 10, weight: .semibold)).foregroundStyle(Theme.muted)
                        .rotationEffect(.degrees(showParts ? 180 : 0))
                }
            }
            .buttonStyle(.plain)
            if showParts {
                VStack(spacing: 9) {
                    ForEach(energy.parts) { p in EnergyPartRow(part: p) }
                }
                .transition(.opacity.combined(with: .move(edge: .top)))
            }
        }
        .onAppear { withAnimation(.spring(duration: 1.1).delay(0.15)) { shown = Double(energy.score) / 100 } }
        .onChange(of: energy.score) { _, s in withAnimation(.spring(duration: 0.8)) { shown = Double(s) / 100 } }
    }

    private var trainIcon: String {
        switch energy.train.level {
        case "harder": "arrow.up.forward"
        case "lighter": "arrow.down.forward"
        case "rest": "bed.double"
        default: "dumbbell"
        }
    }
    private var trainColor: Color {
        switch energy.train.level {
        case "harder": Theme.deficit
        case "lighter": Theme.load
        case "rest": Theme.surplus
        default: Theme.ink
        }
    }
}

struct VerdictLine: View {
    let icon: String
    let color: Color
    let title: String
    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            Image(systemName: icon)
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(color)
                .frame(width: 18)
            Text(title)
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(Theme.ink)
                .monospacedDigit()
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

/// A 270° battery arc. One colour; no rings that look like WHOOP's.
struct EnergyGauge: View {
    let value: Double
    let color: Color
    var body: some View {
        ZStack {
            Circle().trim(from: 0, to: 0.75)
                .stroke(Theme.surface2, style: StrokeStyle(lineWidth: 10, lineCap: .round))
                .rotationEffect(.degrees(135))
            Circle().trim(from: 0, to: 0.75 * value)
                .stroke(color, style: StrokeStyle(lineWidth: 10, lineCap: .round))
                .rotationEffect(.degrees(135))
        }
    }
}

struct EnergyPartRow: View {
    let part: Profile.EnergyPart
    var body: some View {
        HStack(spacing: 10) {
            Text(part.label).font(.system(size: 13, weight: .medium)).foregroundStyle(Theme.ink).frame(width: 78, alignment: .leading)
            GeometryReader { geo in
                ZStack(alignment: .leading) {
                    Capsule().fill(Theme.surface2)
                    Capsule().fill(part.value >= 67 ? Theme.deficit : part.value >= 40 ? Theme.load : Theme.surplus)
                        .frame(width: geo.size.width * CGFloat(part.value) / 100)
                }
            }
            .frame(height: 6)
            Text(part.detail).font(.system(size: 11.5)).monospacedDigit().foregroundStyle(Theme.muted).frame(width: 124, alignment: .trailing).lineLimit(1).minimumScaleFactor(0.8)
        }
    }
}

// MARK: - Muscles and forecast

/// The anatomy figure in two modes, then the 1, 3 and 6 month forecast in numbers.
struct BodyCard: View {
    let profile: Profile
    @State private var horizon = 0
    @State private var selected: String?
    @State private var side: BodySide = .front
    @State private var flip = 0.0
    @State private var mode: BodyMode = .progress

    private var byId: [String: Profile.Muscle] { Dictionary(uniqueKeysWithValues: profile.muscles.map { ($0.id, $0) }) }

    /// The tapped muscle, or the most telling one on the visible side.
    private var focusMuscle: Profile.Muscle? {
        if let selected, let m = profile.muscle(selected) { return m }
        let visible = Set(BodyGeometry.masks(side).map(\.group))
        let shown = profile.muscles.filter { visible.contains($0.id) }
        switch mode {
        case .recovery: return shown.max { $0.load < $1.load }.flatMap { $0.load > 0.04 ? $0 : nil }
        case .progress: return shown.filter { $0.trend == "up" }.max { ($0.trendPct ?? 0) < ($1.trendPct ?? 0) } ?? shown.first
        }
    }

    private func count(_ t: String) -> Int { profile.muscles.filter { $0.trend == t }.count }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                MonoLabel(text: "muscles")
                MonoLabel(text: "· tap one", size: 9)
                Spacer()
                SideToggle(side: $side) { new in
                    withAnimation(.spring(duration: 0.6, bounce: 0.2)) { flip += 180 }
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.18) { side = new }
                }
            }

            ModeToggle(mode: $mode)

            BodyFigure(side: side, muscles: byId, selected: selected, mode: mode) { group in
                withAnimation(.snappy) { selected = (selected == group ? nil : group) }
            }
            .frame(height: 430)
            .frame(maxWidth: .infinity)
            .rotation3DEffect(.degrees(flip), axis: (x: 0, y: 1, z: 0), perspective: 0.5)
            .scaleEffect(x: Int(flip / 180) % 2 == 0 ? 1 : -1, y: 1)
            .gesture(DragGesture(minimumDistance: 30).onEnded { v in
                guard abs(v.translation.width) > abs(v.translation.height) else { return }
                let new: BodySide = side == .front ? .back : .front
                withAnimation(.spring(duration: 0.6, bounce: 0.2)) { flip += v.translation.width > 0 ? 180 : -180 }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.18) { side = new }
            })
            .sensoryFeedback(.selection, trigger: selected)

            if let m = focusMuscle { MuscleDetail(muscle: m, mode: mode).transition(.opacity) }

            HStack(spacing: 14) {
                if mode == .progress {
                    LegendDot(color: BodyFigure.stronger, label: "stronger · \(count("up"))")
                    LegendDot(color: BodyFigure.weaker, label: "weaker · \(count("down"))")
                    LegendDot(color: Theme.muted, label: "holding · \(count("flat"))")
                    LegendDot(color: BodyFigure.untrained, label: "not trained · \(count("none"))")
                } else {
                    LegendDot(color: Theme.load, label: "trained < 24 h")
                    LegendDot(color: Theme.load.opacity(0.45), label: "recovering")
                }
                Spacer(minLength: 0)
            }

            Divider().overlay(Theme.line)

            VStack(alignment: .leading, spacing: 12) {
                HStack {
                    MonoLabel(text: horizon == 0 ? "body · now" : "forecast · in \(profile.projection.points[horizon - 1].label)")
                    Spacer()
                    if horizon > 0 { MonoLabel(text: "projection · last \(min(14, profile.projection.daysOfData)) days", color: Theme.mind, size: 9) }
                    else if profile.body.fromPhoto { MonoLabel(text: "from your photo", color: Theme.mind, size: 9) }
                }
                HorizonPicker(horizon: $horizon, points: profile.projection.points, unlocked: profile.projection.unlocked,
                              daysLeft: max(0, profile.projection.unlockAt - profile.projection.daysOfData))
                if horizon == 0 { NowStats(now: profile.body.now) }
                else { FutureStats(now: profile.body.now, point: profile.projection.points[horizon - 1], projection: profile.projection) }
            }
        }
    }
}

struct ModeToggle: View {
    @Binding var mode: BodyMode
    var body: some View {
        HStack(spacing: 4) {
            ForEach([BodyMode.progress, .recovery], id: \.self) { m in
                Button { withAnimation(.snappy) { mode = m } } label: {
                    Text(m == .progress ? "Progress" : "Recovery")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(mode == m ? Theme.bg : Theme.ink)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 8)
                        .background(mode == m ? Theme.ink : .clear, in: Capsule())
                }
                .buttonStyle(.plain)
            }
        }
        .padding(3)
        .background(Theme.surface2, in: Capsule())
        .sensoryFeedback(.impact(weight: .light), trigger: mode)
    }
}

struct HorizonPicker: View {
    @Binding var horizon: Int
    let points: [Profile.Point]
    let unlocked: Bool
    let daysLeft: Int

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 4) {
                ForEach(0...points.count, id: \.self) { i in
                    let locked = i > 0 && !unlocked
                    Button {
                        guard !locked else { return }
                        withAnimation(.snappy) { horizon = i }
                    } label: {
                        HStack(spacing: 4) {
                            if locked { Image(systemName: "lock.fill").font(.system(size: 9)) }
                            Text(i == 0 ? "Now" : short(points[i - 1].days))
                                .font(.system(size: 13, weight: .semibold))
                        }
                        .foregroundStyle(horizon == i ? Theme.bg : locked ? Theme.muted.opacity(0.6) : Theme.ink)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 8)
                        .background(horizon == i ? (i == 0 ? Theme.ink : Theme.mind) : .clear, in: Capsule())
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(3)
            .background(Theme.surface2, in: Capsule())
            .sensoryFeedback(.impact(weight: .light), trigger: horizon)
            if !unlocked {
                Text("Future you unlocks after 10 days of data · \(daysLeft) to go")
                    .font(.system(size: 11.5)).foregroundStyle(Theme.muted)
            }
        }
    }

    private func short(_ days: Int) -> String { days <= 31 ? "1 mo" : days <= 92 ? "3 mo" : "6 mo" }
}

struct NowStats: View {
    let now: Profile.BodyNow
    var body: some View {
        HStack(spacing: 0) {
            BigStat(value: String(format: "%.1f", now.weightKg), unit: "kg", label: "trend weight")
            BigStat(value: String(format: "%.0f", now.bodyFatPct), unit: "%", label: "body fat est.")
            BigStat(value: String(format: "%.0f", now.heightCm), unit: "cm", label: "height")
        }
    }
}

struct FutureStats: View {
    let now: Profile.BodyNow
    let point: Profile.Point
    let projection: Profile.Projection

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 0) {
                BigStat(value: String(format: "%.1f", point.weightKg), unit: "kg", label: "±\(String(format: "%.1f", point.rangeKg)) kg", color: Theme.mind)
                BigStat(value: String(format: "%.0f", point.bodyFatPct), unit: "%", label: "body fat", color: Theme.mind)
                BigStat(value: String(format: "%+.1f", point.weightKg - now.weightKg).replacingOccurrences(of: "-", with: "\u{2212}"), unit: "kg", label: "from now", color: Theme.ink)
            }
            let fatNow = now.weightKg * now.bodyFatPct / 100, leanNow = now.weightKg - fatNow
            HStack(spacing: 16) {
                Label("fat \(String(format: "%+.1f", point.fatKg - fatNow).replacingOccurrences(of: "-", with: "\u{2212}")) kg", systemImage: "arrow.down")
                    .foregroundStyle(Theme.deficit)
                Label("muscle \(String(format: "%+.1f", point.leanKg - leanNow).replacingOccurrences(of: "-", with: "\u{2212}")) kg", systemImage: point.leanKg >= leanNow ? "arrow.up" : "arrow.down")
                    .foregroundStyle(point.leanKg >= leanNow ? Theme.load : Theme.surplus)
            }
            .font(.system(size: 15, weight: .semibold)).monospacedDigit()
            Text("If the last \(min(14, projection.daysOfData)) days continue: \(grouped(projection.dailyDeficitKcal)) kcal/day under what you burn, about \(Int(projection.sessionsPerWeek.rounded())) sessions a week, \(String(format: "%.1f", projection.proteinPerKg)) g protein per kg.")
                .font(.system(size: 11.5)).foregroundStyle(Theme.muted)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

struct BigStat: View {
    let value: String
    let unit: String
    let label: String
    var color: Color = Theme.ink
    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(alignment: .firstTextBaseline, spacing: 3) {
                Text(value).font(.system(size: 24, weight: .semibold, design: .rounded)).monospacedDigit().foregroundStyle(color)
                    .contentTransition(.numericText())
                Text(unit).font(.system(size: 12, weight: .medium)).foregroundStyle(Theme.muted)
            }
            MonoLabel(text: label, size: 9)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
