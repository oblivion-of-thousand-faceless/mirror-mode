import SwiftUI

/// The morning answer in one card: can I eat more, can I train, how did I sleep, and why I feel like this.
struct DayCard: View {
    let energy: Profile.Energy
    let today: Profile.Today
    @State private var shown = 0.0
    @State private var showWhy = false

    private var energyColor: Color {
        switch energy.score {
        case 75...: Theme.deficit
        case 55..<75: Theme.ink
        case 35..<55: Theme.load
        default: Theme.surplus
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(alignment: .center, spacing: 16) {
                EnergyGauge(value: shown, color: energyColor)
                    .frame(width: 84, height: 84)
                    .overlay {
                        VStack(spacing: 0) {
                            Text("\(energy.score)")
                                .font(.system(size: 30, weight: .semibold, design: .rounded)).monospacedDigit()
                                .foregroundStyle(Theme.ink)
                                .contentTransition(.numericText())
                            MonoLabel(text: "energy", size: 8.5)
                        }
                    }
                Text(today.headline)
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(Theme.ink)
                    .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
            }

            HStack(spacing: 8) {
                FoodTile(food: today.food)
                TrainTile(train: today.train)
                SleepTile(sleep: today.sleep)
            }

            // Everything that explains the day sits behind one tap, so the card opens on the answers.
            Button { withAnimation(.snappy) { showWhy.toggle() } } label: {
                HStack(spacing: 8) {
                    MonoLabel(text: "why")
                    Text(today.causes.isEmpty ? "what makes up \(energy.score)" : "\(today.causes.count) reasons behind \(energy.score)")
                        .font(Theme.caption).foregroundStyle(Theme.muted)
                    Spacer(minLength: 4)
                    Image(systemName: "chevron.down").font(.system(size: 11, weight: .semibold)).foregroundStyle(Theme.muted)
                        .rotationEffect(.degrees(showWhy ? 180 : 0))
                }
                .padding(.vertical, 4)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityHint(showWhy ? "Hides the reasons" : "Shows the reasons behind today's energy")

            if showWhy {
                VStack(alignment: .leading, spacing: 16) {
                    if !today.causes.isEmpty {
                        VStack(alignment: .leading, spacing: 9) {
                            ForEach(today.causes) { c in CauseRow(cause: c) }
                        }
                    }

                    if let pattern = today.pattern {
                        HStack(alignment: .top, spacing: 10) {
                            Image(systemName: "chart.line.downtrend.xyaxis")
                                .font(.system(size: 12, weight: .semibold)).foregroundStyle(Theme.mind)
                                .padding(.top, 2)
                            Text(pattern)
                                .font(.system(size: 13.5)).foregroundStyle(Theme.ink.opacity(0.9))
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        .padding(12)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Theme.mind.opacity(0.10), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    }

                    if let b = today.body { BodySignals(body: b) }

                    VStack(alignment: .leading, spacing: 9) {
                        MonoLabel(text: "how energy is counted", size: 9)
                        ForEach(energy.parts) { p in EnergyPartRow(part: p) }
                        Text(energy.eat.text).font(.system(size: 12)).foregroundStyle(Theme.muted)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
                .transition(.opacity.combined(with: .move(edge: .top)))
            }
        }
        .onAppear { withAnimation(.spring(duration: 1.1).delay(0.15)) { shown = Double(energy.score) / 100 } }
        .onChange(of: energy.score) { _, s in withAnimation(.spring(duration: 0.8)) { shown = Double(s) / 100 } }
    }
}

private struct Tile<Content: View>: View {
    let title: String
    let color: Color
    @ViewBuilder let content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            MonoLabel(text: title, color: color, size: 9)
            content
        }
        .padding(12)
        .frame(maxWidth: .infinity, minHeight: 104, alignment: .topLeading)
        .background(Theme.surface2, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
    }
}

private struct FoodTile: View {
    let food: Profile.TodayFood
    var body: some View {
        let over = food.left < 0
        Tile(title: "food", color: over ? Theme.surplus : Theme.deficit) {
            HStack(alignment: .firstTextBaseline, spacing: 2) {
                Text(over ? "+\(grouped(-food.left))" : grouped(food.left))
                    .font(.system(size: 24, weight: .semibold, design: .rounded)).monospacedDigit()
                    .foregroundStyle(over ? Theme.surplus : Theme.ink)
                    .minimumScaleFactor(0.7).lineLimit(1)
            }
            Text(over ? "kcal over" : "kcal left").font(.system(size: 12, weight: .medium)).foregroundStyle(Theme.ink.opacity(0.8))
            Spacer(minLength: 0)
            GeometryReader { g in
                ZStack(alignment: .leading) {
                    Capsule().fill(Theme.line)
                    Capsule().fill(over ? Theme.surplus : Theme.deficit)
                        .frame(width: g.size.width * min(1, Double(food.eaten) / Double(max(1, food.target))))
                }
            }
            .frame(height: 4)
            Text("\(grouped(food.eaten)) of \(grouped(food.target))").font(.system(size: 10.5)).monospacedDigit().foregroundStyle(Theme.muted)
        }
    }
}

private struct TrainTile: View {
    let train: Profile.Verdict
    private var title: String {
        switch train.level { case "harder": "Harder"; case "lighter": "Lighter"; case "rest": "Rest"; default: "As planned" }
    }
    private var icon: String {
        switch train.level { case "harder": "arrow.up.forward"; case "lighter": "arrow.down.forward"; case "rest": "bed.double"; default: "dumbbell" }
    }
    private var color: Color {
        switch train.level { case "harder": Theme.deficit; case "lighter": Theme.load; case "rest": Theme.surplus; default: Theme.ink }
    }
    private var detail: String {
        let parts = train.text.split(separator: ":", maxSplits: 1)
        return parts.count > 1 ? parts[1].trimmingCharacters(in: .whitespaces) : "full session"
    }
    var body: some View {
        Tile(title: "train", color: color) {
            Image(systemName: icon).font(.system(size: 15, weight: .semibold)).foregroundStyle(color)
            Text(title).font(.system(size: 18, weight: .semibold)).foregroundStyle(Theme.ink).lineLimit(1).minimumScaleFactor(0.8)
            Spacer(minLength: 0)
            Text(detail).font(.system(size: 10.5)).foregroundStyle(Theme.muted).lineLimit(2)
        }
    }
}

private struct SleepTile: View {
    let sleep: Profile.TodaySleep?
    var body: some View {
        let perf = sleep?.performance ?? 0
        let color = perf >= 85 ? Theme.deficit : perf >= 70 ? Theme.load : Theme.surplus
        Tile(title: "sleep", color: sleep == nil ? Theme.muted : color) {
            if let s = sleep, let m = s.minutes {
                Text("\(Int(m) / 60):\(String(format: "%02d", Int(m) % 60))")
                    .font(.system(size: 24, weight: .semibold, design: .rounded)).monospacedDigit().foregroundStyle(Theme.ink)
                Text(s.performance.map { "\(Int($0))% of need" } ?? "asleep").font(.system(size: 12, weight: .medium)).foregroundStyle(Theme.ink.opacity(0.8))
                Spacer(minLength: 0)
                if let bed = s.bedtime {
                    Text("bed \(bed)\(s.usualBedtime.map { " · usual \($0)" } ?? "")").font(.system(size: 10.5)).monospacedDigit().foregroundStyle(Theme.muted).lineLimit(2)
                }
            } else {
                Text("–").font(.system(size: 24, weight: .semibold, design: .rounded)).foregroundStyle(Theme.muted)
                Spacer(minLength: 0)
                Text("connect WHOOP or say it in chat").font(.system(size: 10.5)).foregroundStyle(Theme.muted)
            }
        }
    }
}

private struct CauseRow: View {
    let cause: Profile.Cause
    private var color: Color { cause.tone == "bad" ? Theme.surplus : cause.tone == "good" ? Theme.deficit : Theme.load }
    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: cause.icon)
                .font(.system(size: 12, weight: .semibold)).foregroundStyle(color)
                .frame(width: 26, height: 26)
                .background(color.opacity(0.13), in: Circle())
            Text(cause.text)
                .font(.system(size: 14)).monospacedDigit().foregroundStyle(Theme.ink)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, 4)
            Spacer(minLength: 0)
        }
    }
}

/// WHOOP-style numbers with the user's own usual next to each, so a bad morning is obvious at a glance.
private struct BodySignals: View {
    let body_: Profile.TodayBody
    init(body: Profile.TodayBody) { body_ = body }

    var body: some View {
        HStack(spacing: 0) {
            signal("recovery", body_.recovery.map { "\(Int($0))%" }, usual: body_.usualRecovery.map { "\(Int($0))%" }, worse: (body_.recovery ?? 0) < (body_.usualRecovery ?? 0) - 7)
            signal("hrv", body_.hrv.map { "\(Int($0.rounded()))" }, usual: body_.usualHrv.map { "\(Int($0.rounded())) ms" }, worse: (body_.hrv ?? 99) < (body_.usualHrv ?? 0) * 0.88)
            signal("rhr", body_.rhr.map { "\(Int($0.rounded()))" }, usual: body_.usualRhr.map { "\(Int($0.rounded())) bpm" }, worse: (body_.rhr ?? 0) > (body_.usualRhr ?? 999) + 3)
            signal("strain", body_.strainYesterday.map { String(format: "%.1f", $0) }, usual: "yesterday", worse: false)
        }
        .padding(.vertical, 10)
        .background(Theme.surface2.opacity(0.6), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
    }

    private func signal(_ label: String, _ value: String?, usual: String?, worse: Bool) -> some View {
        VStack(spacing: 3) {
            MonoLabel(text: label, size: 8.5)
            Text(value ?? "–")
                .font(.system(size: 18, weight: .semibold, design: .rounded)).monospacedDigit()
                .foregroundStyle(worse ? Theme.surplus : Theme.ink)
            Text(usual.map { label == "strain" ? $0 : "usual \($0)" } ?? "")
                .font(.system(size: 9.5)).monospacedDigit().foregroundStyle(Theme.muted).lineLimit(1).minimumScaleFactor(0.8)
        }
        .frame(maxWidth: .infinity)
    }
}
