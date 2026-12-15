import Charts
import SwiftUI

struct MeView: View {
    @Environment(ChatStore.self) private var store

    var body: some View {
        VStack(spacing: 0) {
            MeHeader(profile: store.profile, link: store.link)
            if let p = store.profile {
                ScrollView {
                    VStack(spacing: 14) {
                        if let s = p.summary {
                            Text(s)
                                .font(.system(size: 15, weight: .medium))
                                .foregroundStyle(Theme.muted)
                                .monospacedDigit()
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .padding(.horizontal, 4)
                                .padding(.top, 4)
                                .contentTransition(.opacity)
                        }
                        Card { DayCard(energy: p.energy, today: p.today) }
                        Card { BodyCard(profile: p) }
                        Card { FuelCard(profile: p) }
                        if p.goal != nil || p.weight.target != nil { Card { GoalCard(profile: p) } }
                        if !p.next.gym.isEmpty || !p.next.food.isEmpty { Card { NextCard(next: p.next) } }
                        if !p.timeline.isEmpty { Card { TodayCard(moments: p.timeline) } }
                        SourcesFooter()
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 12)
                }
                .refreshable { await store.refreshProfile() }
            } else {
                Spacer()
                VStack(spacing: 10) {
                    ProgressView().tint(Theme.muted)
                    MonoLabel(text: store.link == .online ? "loading your day" : "waiting for the communicator")
                }
                Spacer()
            }
        }
        .background(Theme.bg)
    }
}

struct MeHeader: View {
    let profile: Profile?
    let link: ChatStore.Link
    var body: some View {
        HStack(alignment: .lastTextBaseline) {
            Text("Me").font(Theme.wordmark(30)).foregroundStyle(Theme.ink)
            if let p = profile {
                Text("\(p.weekday) · \(Self.pretty(p.date))")
                    .font(Theme.label(11)).tracking(0.8)
                    .foregroundStyle(Theme.muted)
                    .padding(.leading, 6)
            }
            Spacer()
            HStack(spacing: 6) {
                Circle().fill(link == .online ? Theme.deficit : link == .connecting ? Theme.load : Theme.surplus).frame(width: 7, height: 7)
                MonoLabel(text: link == .online ? "connected" : link == .connecting ? "connecting" : "offline")
            }
        }
        .padding(.horizontal, 16)
        .padding(.top, 6)
        .padding(.bottom, 10)
        .overlay(alignment: .bottom) { Rectangle().fill(Theme.line).frame(height: 0.5) }
    }

    static func pretty(_ iso: String) -> String {
        let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd"
        guard let d = f.date(from: iso) else { return iso }
        let o = DateFormatter(); o.dateFormat = "d MMM"
        return o.string(from: d).uppercased()
    }
}

struct Card<Content: View>: View {
    @ViewBuilder let content: Content
    var body: some View {
        content
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.surface, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
    }
}

// MARK: - Goal

struct GoalCard: View {
    let profile: Profile
    @Environment(ChatStore.self) private var store
    @State private var showReference = false

    private var target: Double? { profile.goal?.targetKg ?? profile.weight.target }
    private var start: Double? { profile.weight.start }
    private var current: Double? { profile.weight.current }

    /// Progress from the starting weight to the target, on the trend line.
    private var progress: Double {
        guard let t = target, let s = start, let c = current, s != t else { return 0 }
        return max(0, min(1, (s - c) / (s - t)))
    }

    /// ETA from the same projection the forecast shows, so the two never disagree; trend as a fallback.
    private var eta: String? {
        if let t = target, let now = current, profile.projection.unlocked {
            var prev = (days: 0.0, kg: now)
            for p in profile.projection.points {
                if p.weightKg <= t {
                    let f = (prev.kg - t) / max(0.01, prev.kg - p.weightKg)
                    let days = prev.days + f * (Double(p.days) - prev.days)
                    let date = Calendar.current.date(byAdding: .day, value: Int(days), to: .now) ?? .now
                    let o = DateFormatter(); o.dateFormat = "d MMM yyyy"
                    let first = profile.projection.points.first!
                    return "\(String(format: "%.1f", (now - first.weightKg) / (Double(first.days) / 7))) kg/week · \(o.string(from: date))"
                }
                prev = (Double(p.days), p.weightKg)
            }
        }
        return trendEta
    }

    private var trendEta: String? {
        let pts = profile.weight.series.suffix(14)
        guard let t = target, let first = pts.first, let last = pts.last, pts.count >= 5 else { return nil }
        let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd"
        guard let d0 = f.date(from: first.date), let d1 = f.date(from: last.date) else { return nil }
        let days = d1.timeIntervalSince(d0) / 86_400
        let perDay = (first.trend - last.trend) / max(days, 1)
        guard perDay > 0.01 else { return nil }
        let remaining = (last.trend - t) / perDay
        let date = Calendar.current.date(byAdding: .day, value: Int(remaining), to: .now) ?? .now
        let o = DateFormatter(); o.dateFormat = "d MMM yyyy"
        return "\(String(format: "%.1f", perDay * 7)) kg/week · \(o.string(from: date))"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .top, spacing: 14) {
                VStack(alignment: .leading, spacing: 4) {
                    HStack {
                        MonoLabel(text: "goal", color: Theme.mind)
                        Spacer()
                        if let photo = profile.goal?.photo, let api = store.api {
                            Button { showReference = true } label: {
                                HStack(spacing: 6) {
                                    AsyncImage(url: api.mediaURL(photo)) { img in img.resizable().scaledToFill() } placeholder: { Theme.surface2 }
                                        .frame(width: 22, height: 22).clipShape(Circle())
                                    Text("reference").font(.system(size: 12, weight: .medium)).foregroundStyle(Theme.mind)
                                }
                                .padding(.leading, 3).padding(.trailing, 10).padding(.vertical, 3)
                                .background(Theme.mind.opacity(0.12), in: Capsule())
                            }
                            .buttonStyle(.plain)
                            .sheet(isPresented: $showReference) {
                                AsyncImage(url: api.mediaURL(photo)) { img in img.resizable().scaledToFit() } placeholder: { ProgressView() }
                                    .padding(16)
                                    .presentationDetents([.large])
                                    .presentationDragIndicator(.visible)
                                    .presentationBackground(Theme.bg)
                            }
                        }
                    }
                    HStack(alignment: .firstTextBaseline, spacing: 4) {
                        Text(target.map { String(format: "%.0f", $0) } ?? "–")
                            .font(.system(size: 40, weight: .semibold, design: .rounded)).monospacedDigit()
                            .foregroundStyle(Theme.ink)
                        Text("kg").font(.system(size: 15, weight: .medium)).foregroundStyle(Theme.muted)
                    }
                    if let look = profile.goal?.look {
                        Text(look.prefix(1).uppercased() + look.dropFirst())
                            .font(Theme.caption).foregroundStyle(Theme.muted).lineLimit(2)
                    }
                }
                Spacer(minLength: 0)
            }

            if profile.goal?.photo == nil {
                Text("Send a photo of the body you want and your target weight in Chat. The coaches rebuild the plan around it.")
                    .font(Theme.caption).foregroundStyle(Theme.muted)
            }

            GoalTrack(start: start, current: current, target: target, progress: progress)

            WeightChart(series: profile.weight.series, target: target)
                .frame(height: 120)

            HStack {
                if let c = current, let s = start {
                    Text("\(String(format: "%.1f", c)) kg trend · \(String(format: "%+.1f", c - s).replacingOccurrences(of: "-", with: "\u{2212}")) since start")
                        .font(Theme.caption).monospacedDigit().foregroundStyle(Theme.ink.opacity(0.85))
                }
                Spacer()
                if let eta { Text(eta).font(Theme.caption).monospacedDigit().foregroundStyle(Theme.muted) }
            }
        }
    }
}

struct GoalTrack: View {
    let start: Double?
    let current: Double?
    let target: Double?
    let progress: Double
    @State private var shown = 0.0

    var body: some View {
        VStack(spacing: 6) {
            GeometryReader { geo in
                ZStack(alignment: .leading) {
                    Capsule().fill(Theme.surface2).frame(height: 8)
                    Capsule()
                        .fill(LinearGradient(colors: [Theme.deficit.opacity(0.55), Theme.deficit], startPoint: .leading, endPoint: .trailing))
                        .frame(width: max(8, geo.size.width * shown), height: 8)
                    Circle().fill(Theme.ink).frame(width: 14, height: 14)
                        .overlay(Circle().stroke(Theme.bg, lineWidth: 3))
                        .offset(x: max(0, geo.size.width * shown - 7))
                }
            }
            .frame(height: 14)
            HStack {
                Text(start.map { String(format: "%.1f", $0) } ?? "").font(Theme.label(10.5)).foregroundStyle(Theme.muted)
                Spacer()
                Text("\(Int((progress * 100).rounded()))%").font(Theme.label(10.5)).foregroundStyle(Theme.deficit)
                Spacer()
                Text(target.map { String(format: "%.0f", $0) } ?? "").font(Theme.label(10.5)).foregroundStyle(Theme.mind)
            }
        }
        .onAppear { withAnimation(.spring(duration: 1.1).delay(0.2)) { shown = progress } }
        .onChange(of: progress) { _, p in withAnimation(.spring(duration: 0.8)) { shown = p } }
    }
}

struct WeightChart: View {
    let series: [Profile.WeightPoint]
    let target: Double?

    private static let parser: DateFormatter = { let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd"; return f }()
    private func date(_ s: String) -> Date { Self.parser.date(from: s) ?? .now }

    var body: some View {
        let lo = (series.map(\.kg).min() ?? 80) - 0.6
        let hi = (series.map(\.kg).max() ?? 110) + 0.6
        Chart {
            ForEach(series) { p in
                PointMark(x: .value("Day", date(p.date)), y: .value("kg", p.kg))
                    .symbolSize(14)
                    .foregroundStyle(Theme.muted.opacity(0.45))
            }
            ForEach(series) { p in
                AreaMark(x: .value("Day", date(p.date)), yStart: .value("base", lo), yEnd: .value("Trend", p.trend))
                    .foregroundStyle(LinearGradient(colors: [Theme.deficit.opacity(0.22), Theme.deficit.opacity(0)], startPoint: .top, endPoint: .bottom))
                    .interpolationMethod(.monotone)
                LineMark(x: .value("Day", date(p.date)), y: .value("Trend", p.trend))
                    .foregroundStyle(Theme.deficit)
                    .lineStyle(StrokeStyle(lineWidth: 2.4, lineCap: .round))
                    .interpolationMethod(.monotone)
            }
            if let last = series.last {
                PointMark(x: .value("Day", date(last.date)), y: .value("Trend", last.trend))
                    .symbolSize(70)
                    .foregroundStyle(Theme.deficit)
            }
        }
        .chartYScale(domain: lo...hi)
        .chartXAxis { AxisMarks(values: .stride(by: .day, count: 7)) { _ in AxisValueLabel(format: .dateTime.day().month(.abbreviated)).foregroundStyle(Theme.muted) } }
        .chartYAxis { AxisMarks(position: .trailing, values: .automatic(desiredCount: 4)) { _ in
            AxisGridLine().foregroundStyle(Theme.line)
            AxisValueLabel().foregroundStyle(Theme.muted)
        } }
    }
}

// MARK: - Fuel

struct FuelCard: View {
    let profile: Profile
    /// Same threshold as the server's projection: 1.4 g per kg above 25% body fat, else 1.6, rounded to 5 g.
    private var proteinFloor: Int {
        let b = profile.body.now
        let perKg = b.bodyFatPct > 25 ? 1.4 : 1.6
        return Int((b.weightKg * perKg / 5).rounded()) * 5
    }
    var body: some View {
        let f = profile.food
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                MonoLabel(text: "fuel · what moves the forecast")
                Spacer()
                MonoLabel(text: "\(f.meals) entries")
            }
            Meter(label: "Protein", value: Double(f.proteinG), target: Double(f.plan.proteinG), unit: "g", color: Theme.deficit)
            // Protein is the one food number besides kcal that changes the forecast: too little and a cut takes muscle too.
            Text("Plan \(f.plan.proteinG) g. It keeps muscle while you cut: a week average under \(proteinFloor) g a day and the forecast counts muscle loss.")
                .font(.system(size: 12)).foregroundStyle(Theme.muted)
                .fixedSize(horizontal: false, vertical: true)
            Divider().overlay(Theme.line)
            WeekBalance(week: profile.week, plan: f.plan.kcal)
        }
    }
}

struct Meter: View {
    let label: String
    let value: Double
    let target: Double
    let unit: String
    let color: Color
    @State private var shown = 0.0

    var body: some View {
        VStack(spacing: 7) {
            HStack(alignment: .firstTextBaseline) {
                Text(label).font(.system(size: 15, weight: .medium)).foregroundStyle(Theme.ink)
                Spacer()
                Text(grouped(Int(value))).font(.system(size: 20, weight: .semibold, design: .rounded)).monospacedDigit().foregroundStyle(Theme.ink)
                Text("/ \(grouped(Int(target))) \(unit)").font(Theme.caption).monospacedDigit().foregroundStyle(Theme.muted)
            }
            GeometryReader { geo in
                ZStack(alignment: .leading) {
                    Capsule().fill(Theme.surface2)
                    Capsule().fill(color).frame(width: geo.size.width * min(1, shown))
                    if value > target {
                        Capsule().fill(Theme.surplus.opacity(0.9))
                            .frame(width: geo.size.width * min(0.3, (value - target) / target))
                            .offset(x: geo.size.width * (1 - min(0.3, (value - target) / target)))
                    }
                }
            }
            .frame(height: 8)
        }
        .onAppear { withAnimation(.spring(duration: 0.9).delay(0.1)) { shown = target > 0 ? value / target : 0 } }
        .onChange(of: value) { _, v in withAnimation(.spring(duration: 0.7)) { shown = target > 0 ? v / target : 0 } }
    }
}

struct WeekBalance: View {
    let week: Profile.Week
    let plan: Int
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline) {
                Text("Week vs plan").font(.system(size: 15, weight: .medium)).foregroundStyle(Theme.ink)
                Spacer()
                Text("\(grouped(week.balance, sign: true)) kcal")
                    .font(.system(size: 20, weight: .semibold, design: .rounded)).monospacedDigit()
                    .foregroundStyle(week.balance > 0 ? Theme.surplus : Theme.deficit)
            }
            HStack(alignment: .center, spacing: 6) {
                ForEach(week.days) { d in
                    VStack(spacing: 4) {
                        GeometryReader { geo in
                            let h = geo.size.height / 2
                            let v = Double(d.vsPlan)
                            let bar = min(h, CGFloat(abs(v) / 1500.0) * h)
                            ZStack {
                                Rectangle().fill(Theme.line).frame(height: 1).position(x: geo.size.width / 2, y: h)
                                RoundedRectangle(cornerRadius: 3)
                                    .fill(v > 0 ? Theme.surplus : Theme.deficit)
                                    .frame(width: 10, height: max(2, bar))
                                    .position(x: geo.size.width / 2, y: v > 0 ? h - bar / 2 : h + bar / 2)
                            }
                        }
                        .frame(height: 54)
                        Text(Self.dayLetter(d.date)).font(Theme.label(9.5)).foregroundStyle(Theme.muted)
                    }
                    .frame(maxWidth: .infinity)
                }
            }
            Text("Above the line: over the \(grouped(plan)) kcal plan. Below: under it.")
                .font(.system(size: 11.5)).foregroundStyle(Theme.muted)
        }
    }

    static func dayLetter(_ iso: String) -> String {
        let f = DateFormatter(); f.dateFormat = "yyyy-MM-dd"
        guard let d = f.date(from: iso) else { return "" }
        let o = DateFormatter(); o.dateFormat = "EEEEE"
        return o.string(from: d)
    }
}

// MARK: - Tomorrow

struct NextCard: View {
    let next: Profile.Next
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            MonoLabel(text: "next")
            if let head = next.gym.first {
                PlanBlock(coach: "Gym coach", color: Theme.load, headline: head, lines: Array(next.gym.dropFirst().prefix(4)))
            }
            if let head = next.food.first {
                PlanBlock(coach: "Nutrition coach", color: Theme.deficit, headline: head, lines: Array(next.food.dropFirst().prefix(2)))
            }
        }
    }
}

struct PlanBlock: View {
    let coach: String
    let color: Color
    let headline: String
    let lines: [String]
    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            RoundedRectangle(cornerRadius: 2).fill(color).frame(width: 3)
            VStack(alignment: .leading, spacing: 5) {
                MonoLabel(text: coach, color: color, size: 9.5)
                Text(CoachMessageView.rich(headline.replacingOccurrences(of: "**", with: "")))
                    .font(.system(size: 16, weight: .semibold)).foregroundStyle(Theme.ink)
                ForEach(lines, id: \.self) { l in
                    Text(CoachMessageView.rich(l.replacingOccurrences(of: "- ", with: "")))
                        .font(Theme.caption).monospacedDigit().foregroundStyle(Theme.ink.opacity(0.75))
                }
            }
        }
        .fixedSize(horizontal: false, vertical: true)
    }
}

// MARK: - Today

struct TodayCard: View {
    let moments: [Profile.Moment]
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            MonoLabel(text: "today").padding(.bottom, 10)
            ForEach(Array(moments.enumerated()), id: \.offset) { i, m in
                HStack(alignment: .top, spacing: 12) {
                    Text(m.time).font(Theme.label(11)).monospacedDigit().foregroundStyle(Theme.muted).frame(width: 40, alignment: .leading)
                    VStack(spacing: 0) {
                        Circle().fill(color(m.kind)).frame(width: 9, height: 9).padding(.top, 4)
                        if i < moments.count - 1 { Rectangle().fill(Theme.line).frame(width: 1).frame(maxHeight: .infinity) }
                    }
                    .frame(width: 9)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(m.title).font(.system(size: 15, weight: .medium)).foregroundStyle(Theme.ink)
                        Text(m.detail).font(Theme.caption).foregroundStyle(Theme.muted).lineLimit(2)
                    }
                    .padding(.bottom, 14)
                    Spacer(minLength: 0)
                    if m.source == "box" { MonoLabel(text: "box", size: 9) } else if m.source == "photo" { MonoLabel(text: "photo", size: 9) }
                }
            }
        }
    }
    func color(_ kind: String) -> Color {
        switch kind {
        case "meal": Theme.deficit
        case "workout": Theme.load
        case "weight": Theme.ink
        default: Theme.mind
        }
    }
}

struct SourcesFooter: View {
    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: "applewatch").foregroundStyle(Theme.muted)
            Text("WHOOP and Apple Health not connected yet · numbers come from your chat")
                .font(.system(size: 11.5)).foregroundStyle(Theme.muted)
        }
        .padding(.vertical, 8)
    }
}
