import Charts
import SwiftUI

enum YouRoute: Hashable { case trend(String), calendar(Day?), known, appearance, health, notifications, privacy, about }

struct YouView: View {
    @Environment(\.theme) private var theme
    @Environment(AppModel.self) private var app
    let person: Person
    @State private var path: [YouRoute] = []

    var body: some View {
        NavigationStack(path: $path) {
            YouHome(person: person)
                .toolbarVisibility(.hidden, for: .navigationBar)
                .navigationDestination(for: YouRoute.self) { route in
                    Group {
                        switch route {
                        case .trend(let id): TrendDetail(dashboard: person.dashboard, id: id)
                        case .calendar(let day): CalendarView(dashboard: person.dashboard, media: person.chat.media, initial: day)
                        case .known: KnownView(dashboard: person.dashboard)
                        case .appearance: AppearanceView()
                        case .health: HealthView(person: person)
                        case .notifications: NotificationsView()
                        case .privacy: PrivacyView(person: person)
                        case .about: AboutView()
                        }
                    }
                    .modifier(SubPage())
                }
                .containerBackground(.clear, for: .navigation)
        }
        .fadingEdges(.bottom)
        .onAppear(perform: openInitial)
        .onChange(of: app.showKnown, initial: true) { _, show in if show { path = [.known]; app.showKnown = false } }
        .accessibilityIdentifier("you.root")
    }

    private func openInitial() {
        guard path.isEmpty, let s = app.options.screen else { return }
        switch s {
        case "calendar", "calendar-year": path = [.calendar(nil)]
        case "day": path = [.calendar(Day.today.adding(-2))]
        case "known": path = [.known]
        case "appearance": path = [.appearance]
        case "health": path = [.health]
        case "notifications": path = [.notifications]
        case "privacy": path = [.privacy]
        case "about": path = [.about]
        case let t where t.hasPrefix("trend:"): path = [.trend(String(t.dropFirst(6)))]
        default: break
        }
    }
}

struct SubPage: ViewModifier {
    @Environment(\.barHeight) private var barHeight
    func body(content: Content) -> some View {
        content
            .safeAreaPadding(.bottom, barHeight)
            .background { Backdrop(strength: 0.3) }
            .navigationBarTitleDisplayMode(.inline)
            .toolbarTitleDisplayMode(.inline)
    }
}

private struct YouHome: View {
    @Environment(\.theme) private var theme
    @Environment(AppModel.self) private var app
    @Environment(\.dynamicTypeSize) private var typeSize
    let person: Person
    @State private var confirmSignOut = false
    @State private var revokeFailed = false
    @Environment(\.barHeight) private var barHeight

    var body: some View {
        let d = person.dashboard
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    BodySection(state: d.body)
                    if let k = d.known, !k.isEmpty { KnownTile(known: k).id("known") }
                    if let w = d.body?.weight, !w.points.isEmpty { WeightTile(weight: w, goal: d.body?.goal) }
                    TrendsSection(trends: d.trends)
                    YearTile(range: d.year)
                    SectionTitle("Settings").padding(.top, 22).id("settings")
                    settings.id("end")
                }
                .padding(.horizontal, 20).padding(.top, 10).padding(.bottom, 24)
            }
            .refreshable { await d.refresh() }
            .accessibilityIdentifier("you.scroll")
            .safeAreaPadding(.bottom, barHeight)
            .scrollEdgeEffectHidden(true)
            .fadingEdges(.top)
            .onAppear {
                // Screenshots of lower sections.
                if app.options.screen == "you-trends" { Task { try? await Task.sleep(for: .seconds(1)); proxy.scrollTo("trends", anchor: .top) } }
                if app.options.screen == "you-known" { Task { try? await Task.sleep(for: .seconds(1)); proxy.scrollTo("known", anchor: .center) } }
                if app.options.screen == "you-end" { Task { try? await Task.sleep(for: .seconds(1)); proxy.scrollTo("end", anchor: .bottom) } }
                if app.options.screen == "you-settings" { Task { try? await Task.sleep(for: .seconds(1)); proxy.scrollTo("settings", anchor: .top) } }
            }
        }
        .confirmationDialog("Sign out of Mirror Mode?", isPresented: $confirmSignOut, titleVisibility: .visible) {
            Button("Sign out", role: .destructive) { Task { _ = await app.signOut() } }
            Button("Sign out on all devices", role: .destructive) { signOutEverywhere() }
        } message: { Text("Your data stays on the server. This phone forgets it.") }
        .alert("Other devices are still signed in", isPresented: $revokeFailed) {
            Button("Try again") { signOutEverywhere() }
            Button("Sign out here only", role: .destructive) { Task { _ = await app.signOut() } }
            Button("Cancel", role: .cancel) {}
        } message: { Text("The server could not be reached, so nothing has changed yet.") }
    }

    private func signOutEverywhere() { Task { revokeFailed = !(await app.signOut(everywhere: true)) } }

    private var settings: some View {
        VStack(spacing: 0) {
            link(.appearance, "Appearance", "paintpalette.fill", detail: Text(theme.name))
            line
            link(.health, "Health data", "heart.fill", detail: Text(app.healthEnabled ? "Connected" : "Off"))
            line
            link(.notifications, "Notifications", "bell.fill")
            line
            link(.privacy, "Privacy", "lock.fill")
            line
            link(.about, "About", "info.circle.fill")
            line
            Button { confirmSignOut = true } label: { SettingsRow(title: "Sign out", icon: "rectangle.portrait.and.arrow.right", chevron: false) }
                .buttonStyle(PressStyle())
        }
        .tile()
    }

    private var line: some View { Rectangle().fill(theme.stroke).frame(height: 1).padding(.leading, 56) }

    private func link(_ route: YouRoute, _ title: LocalizedStringKey, _ icon: String, detail: Text? = nil) -> some View {
        NavigationLink(value: route) { SettingsRow(title: title, icon: icon, detail: detail) }.buttonStyle(PressStyle())
    }
}

struct SettingsRow: View {
    @Environment(\.theme) private var theme
    let title: LocalizedStringKey
    let icon: String
    var detail: Text?
    var chevron = true
    var body: some View {
        HStack(spacing: 14) {
            Image(systemName: icon).font(.body.weight(.medium)).foregroundStyle(theme.inkSoft).frame(width: 24).accessibilityHidden(true)
            Text(title).foregroundStyle(theme.ink)
            Spacer(minLength: 8)
            detail?.foregroundStyle(theme.inkSoft)
            if chevron { Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(theme.inkSoft.opacity(0.7)).accessibilityHidden(true) }
        }
        .padding(.horizontal, 18).padding(.vertical, 8).frame(minHeight: 54)
        .contentShape(Rectangle())
    }
}

// MARK: Body

private struct BodySection: View {
    @Environment(AppModel.self) private var app
    @Environment(\.theme) private var theme
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let state: BodyState?
    @State private var side = BodySide.front
    @State private var mode = BodyMode.load
    @State private var selected: String?

    var body: some View {
        let muscles = Dictionary((state?.muscles ?? []).map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 6) {
                Text(headline(muscles)).font(.largeTitle.bold()).tracking(-0.7).foregroundStyle(theme.ink)
                    .fixedSize(horizontal: false, vertical: true).accessibilityAddTraits(.isHeader)
            }
            BodyFigure(side: side, muscles: muscles, selected: selected, mode: mode) { id in
                withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) { selected = id == selected ? nil : id }
            }
            .frame(maxWidth: .infinity)
            .frame(height: 340)
            .id(side)
            .transition(.opacity)
            .gesture(DragGesture(minimumDistance: 30).onEnded { v in if abs(v.translation.width) > abs(v.translation.height) * 1.5 { flip() } })
            .sensoryFeedback(.selection, trigger: selected)

            HStack(spacing: 10) {
                Switcher<BodyMode>(options: [(.load, "Load"), (.progress, "Progress")], selection: $mode)
                Spacer(minLength: 0)
                Switcher<BodySide>(options: [(.front, "Front"), (.back, "Back")], selection: Binding(get: { side }, set: { if $0 != side { flip() } }))
            }
            .dynamicTypeSize(...DynamicTypeSize.accessibility1)

            if let m = selected.flatMap({ muscles[$0] }) ?? leading(muscles, mode), !muscles.isEmpty {
                MuscleDetail(muscle: m, mode: mode)
            } else {
                SayThis(sentence: String(localized: "Trained chest and back today, 45 minutes"))
            }
            if let g = state?.goal?.text { Text("Goal: \(g)").font(.subheadline).foregroundStyle(theme.inkSoft).padding(.horizontal, 4) }
        }
        .onAppear(perform: openInitial)
    }

    /// Screenshot of the other side.
    private func openInitial() {
        if app.options.screen == "you-progress" { (mode, side) = (.progress, .back) }
    }

    private func flip() {
        withAnimation(reduceMotion ? nil : .easeInOut(duration: 0.25)) { side = side == .front ? .back : .front; selected = nil }
    }

    /// The muscle worth a headline, among those visible on this side.
    private func leading(_ all: [String: Muscle], _ mode: BodyMode) -> Muscle? {
        let visible = Set(BodyGeometry.masks(side).map(\.group))
        let m = all.filter { visible.contains($0.key) }
        return switch mode {
        case .load: m.values.max { ($0.load, $0.id) < ($1.load, $1.id) }
        case .progress: m.values.filter { $0.trend == .up }.max { ($0.trendPct ?? 0, $0.id) < ($1.trendPct ?? 0, $1.id) }
        }
    }

    private func headline(_ m: [String: Muscle]) -> String {
        guard let top = leading(m, .load) else { return String(localized: "Your body, once you train") }
        if mode == .progress {
            guard let best = leading(m, .progress) else { return String(localized: "Holding steady") }
            return String(localized: "\(best.name): growing the fastest")
        }
        return top.load > 0.3 ? String(localized: "\(top.name): still recovering") : String(localized: "Fresh and ready")
    }
}

struct Switcher<T: Hashable>: View {
    @Environment(\.theme) private var theme
    let options: [(T, LocalizedStringKey)]
    @Binding var selection: T
    var body: some View {
        HStack(spacing: 2) {
            ForEach(options, id: \.0) { value, title in
                Button { selection = value } label: {
                    Text(title).font(.subheadline.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.7)
                        .foregroundStyle(selection == value ? theme.ink : theme.inkSoft)
                        .padding(.horizontal, 11).frame(minHeight: 36)
                        .background(selection == value ? theme.ink.opacity(0.14) : .clear, in: Capsule())
                        .frame(minHeight: 44).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(selection == value ? .isSelected : [])
            }
        }
        .padding(.horizontal, 4)
        .background(theme.surface, in: Capsule())
        .overlay { Capsule().strokeBorder(theme.stroke) }
        .animation(.spring(duration: 0.3), value: selection)
    }
}

private struct MuscleDetail: View {
    @Environment(\.theme) private var theme
    let muscle: Muscle
    let mode: BodyMode
    var body: some View {
        AskTile(title: LocalizedStringKey(muscle.name), ask: AskContext(
            title: muscle.name, about: About(topic: .muscle, ref: muscle.id),
            prompts: [String(localized: "When can I train it again?"), String(localized: "How do I make it grow?"), String(localized: "It hurts")])) {
            VStack(alignment: .leading, spacing: 12) {
                HStack(alignment: .lastTextBaseline, spacing: 12) {
                    if mode == .load {
                        stat(Figure(Format.number(muscle.load * 100), unit: "%"), "load left")
                    } else {
                        if let pct = muscle.trendPct {
                            stat(Figure(pct.formatted(.number.precision(.fractionLength(1)).sign(strategy: .always(includingZero: false))), unit: "%"), "in a month")
                        } else {
                            Text("No comparison yet").font(.subheadline.weight(.semibold)).foregroundStyle(theme.ink).frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                    stat(Figure(Format.number(muscle.sets7d)), "sets in 7 days")
                    if let h = muscle.hoursSince { stat(h < 48 ? Figure(Format.number(h), unit: String(localized: "unit.h", defaultValue: "h")) : Figure(Format.number(h / 24), unit: String(localized: "unit.d", defaultValue: "d")), "since training") }
                }
                Text(muscle.note).font(.subheadline).foregroundStyle(theme.ink)
            }
        }
    }

    private func stat(_ figure: Figure, _ label: LocalizedStringKey) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            figure
            Text(label).font(.footnote).foregroundStyle(theme.inkSoft)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

private struct WeightTile: View {
    @Environment(\.theme) private var theme
    let weight: BodyState.Weight
    let goal: BodyState.Goal?
    var body: some View {
        let points = weight.points
        let values = points.map(\.kg) + points.map(\.trend)
        let low = (values.min() ?? 0) - 0.3, high = (values.max() ?? 1) + 0.3
        NavigationLink(value: YouRoute.trend("weight")) {
            VStack(alignment: .leading, spacing: 10) {
                HStack(alignment: .firstTextBaseline) {
                    Text("Weight").font(.subheadline.weight(.semibold)).foregroundStyle(theme.inkSoft)
                    Spacer()
                    if let g = weight.goalKg ?? goal?.targetKg { Text("goal \(Format.number(g, digits: g == g.rounded() ? 0 : 1)) kg").font(.subheadline).foregroundStyle(theme.inkSoft) }
                }
                HStack(alignment: .lastTextBaseline, spacing: 12) {
                    if let v = weight.trendKg ?? weight.latestKg { Figure(Format.number(v, digits: 1), unit: String(localized: "kg"), size: 44) }
                    if let f = points.first?.trend, let l = points.last?.trend, points.count > 6 {
                        let d = l - f
                        Text("\(d.formatted(.number.precision(.fractionLength(1)).sign(strategy: .always(includingZero: false)))) kg since \(points[0].date.formatted(.dateTime.month(.wide).day()))")
                            .font(.subheadline).foregroundStyle(theme.inkSoft)
                    }
                }
                Chart {
                    ForEach(points, id: \.date) { p in
                        PointMark(x: .value("Day", p.date.noonUTC), y: .value("kg", p.kg)).symbolSize(9).foregroundStyle(theme.ink.opacity(0.32))
                    }
                    ForEach(points, id: \.date) { p in
                        LineMark(x: .value("Day", p.date.noonUTC), y: .value("kg", p.trend)).interpolationMethod(.monotone)
                            .lineStyle(StrokeStyle(lineWidth: 3, lineCap: .round)).foregroundStyle(theme.accent)
                    }
                }
                .chartYScale(domain: low...high)
                .chartXAxis(.hidden).chartYAxis(.hidden)
                .frame(height: 92)
                .accessibilityHidden(true)
            }
            .padding(18).tile()
        }
        .buttonStyle(PressStyle())
        .accessibilityElement(children: .combine)
    }
}

// MARK: Trends

private struct TrendsSection: View {
    @Environment(\.theme) private var theme
    @Environment(\.dynamicTypeSize) private var typeSize
    let trends: Trends?
    var body: some View {
        let series = (trends?.series ?? []).filter { $0.id != "weight" }
        SectionTitle("Last 30 days").padding(.top, 22).id("trends")
        if series.isEmpty {
            Text("Trends appear after three days of data. Keep talking.").foregroundStyle(theme.inkSoft)
        } else {
            // Pairs; an odd one opens the list at full width instead of leaving a hole at the end.
            let single = typeSize.isAccessibilitySize
            let wide = single ? series : series.count % 2 == 1 ? Array(series.prefix(1)) : []
            let rest = single ? [] : Array(series.dropFirst(wide.count))
            ForEach(wide) { link($0) }
            if !rest.isEmpty {
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 12), count: 2), spacing: 12) {
                    ForEach(rest) { link($0) }
                }
            }
        }
    }
}

private extension TrendsSection {
    func link(_ s: Trends.Series) -> some View {
        NavigationLink(value: YouRoute.trend(s.id)) { TrendTile(series: s) }.buttonStyle(PressStyle())
    }
}

extension Trends.Series {
    /// Known series speak the user's language; new ones use the server's title.
    var label: String {
        switch id {
        case "sleep": String(localized: "Sleep")
        case "energy": String(localized: "Energy")
        case "mood": String(localized: "Mood")
        case "weight": String(localized: "Weight")
        case "protein": String(localized: "Protein")
        case "steps": String(localized: "Steps")
        case "hrv": String(localized: "Heart rhythm")
        case "restingHr": String(localized: "Resting heart rate")
        case "focus": String(localized: "Focus")
        default: title
        }
    }
    var unitLabel: String {
        switch unit {
        case "g": String(localized: "unit.g", defaultValue: "g")
        case "kg": String(localized: "kg")
        case "bpm": String(localized: "unit.bpm", defaultValue: "bpm")
        case "ms": String(localized: "unit.ms", defaultValue: "ms")
        default: unit
        }
    }
    var isMinutes: Bool { unit == "min" || unit == "minutes" }

    @MainActor func figure(_ v: Double, size: CGFloat) -> Figure {
        isMinutes ? Figure(minutes: Int(v.rounded()), size: size) : Figure(Format.trendValue(v, unit: unit), unit: unit.isEmpty ? nil : unitLabel, size: size)
    }
    var range: ClosedRange<Double> {
        let all = points.map(\.value) + [usualLow, usualHigh].compactMap { $0 }
        let (a, b) = (all.min() ?? 0, all.max() ?? 1)
        let pad = max((b - a) * 0.12, 0.2)
        return (a - pad)...(b + pad)
    }
}

private struct TrendTile: View {
    @Environment(\.theme) private var theme
    let series: Trends.Series
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(series.label).font(.subheadline.weight(.semibold)).foregroundStyle(theme.inkSoft).lineLimit(1).minimumScaleFactor(0.8)
            if let last = series.points.last { series.figure(last.value, size: 30) }
            TrendChart(series: series, compact: true).frame(height: 54)
        }
        .padding(16).frame(maxWidth: .infinity, alignment: .leading).tile()
        .accessibilityElement(children: .combine)
        .accessibilityValue(series.summary)
    }
}

struct TrendChart: View {
    @Environment(\.theme) private var theme
    let series: Trends.Series
    var compact = false
    var marked: Trends.Point?

    var body: some View {
        let pts = series.points
        Chart {
            if let lo = series.usualLow, let hi = series.usualHigh, let a = pts.first, let b = pts.last {
                RectangleMark(xStart: .value("From", a.date.noonUTC), xEnd: .value("To", b.date.noonUTC), yStart: .value("Low", lo), yEnd: .value("High", hi))
                    .foregroundStyle(theme.accent.opacity(0.13)).cornerRadius(compact ? 4 : 8)
            }
            ForEach(pts, id: \.date) { p in
                LineMark(x: .value("Day", p.date.noonUTC), y: .value(series.label, p.value)).interpolationMethod(.monotone)
                    .lineStyle(StrokeStyle(lineWidth: compact ? 2 : 3, lineCap: .round, lineJoin: .round)).foregroundStyle(theme.accent)
            }
            if let m = marked ?? pts.last {
                if marked != nil { RuleMark(x: .value("Day", m.date.noonUTC)).foregroundStyle(theme.ink.opacity(0.35)).lineStyle(StrokeStyle(lineWidth: 1)) }
                PointMark(x: .value("Day", m.date.noonUTC), y: .value(series.label, m.value)).symbolSize(compact ? 34 : 90).foregroundStyle(theme.accentBright)
            }
        }
        .chartYScale(domain: series.range)
        .chartXAxis(compact ? .hidden : .automatic)
        .chartYAxis(compact ? .hidden : .automatic)
    }
}

struct TrendDetail: View {
    @Environment(\.theme) private var theme
    @Environment(AppModel.self) private var app
    let dashboard: Dashboard
    let id: String
    @State private var picked: Date?

    var body: some View {
        ScrollView {
            if let s = dashboard.trends?.series.first(where: { $0.id == id }), let last = s.points.last {
                let marked = picked.flatMap { d in s.points.min { abs($0.date.noonUTC.timeIntervalSince(d)) < abs($1.date.noonUTC.timeIntervalSince(d)) } }
                let shown = marked ?? last
                VStack(alignment: .leading, spacing: 20) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(shown.date == Day.today ? String(localized: "Today") : shown.date.formatted(.dateTime.weekday(.wide).day().month(.wide))).font(.subheadline.weight(.semibold)).foregroundStyle(theme.inkSoft)
                        s.figure(shown.value, size: 64)
                    }
                    TrendChart(series: s, marked: marked)
                        .chartXSelection(value: $picked)
                        .chartXAxis {
                            AxisMarks(values: .stride(by: .day, count: 7)) { _ in
                                AxisValueLabel(format: .dateTime.day().month(.abbreviated)).foregroundStyle(theme.inkSoft)
                            }
                        }
                        .chartYAxis {
                            AxisMarks(position: .trailing, values: .automatic(desiredCount: 3)) { v in
                                AxisGridLine().foregroundStyle(theme.ink.opacity(0.08))
                                AxisValueLabel { if let d = v.as(Double.self) { Text(s.isMinutes ? "\(Format.number(d / 60, digits: 1)) \(String(localized: "unit.h", defaultValue: "h"))" : Format.trendValue(d, unit: s.unit)).foregroundStyle(theme.inkSoft) } }
                            }
                        }
                        .frame(height: 260)
                        .sensoryFeedback(.selection, trigger: marked?.date)
                        .accessibilityLabel(s.label)
                    Text(s.summary).font(.title3.weight(.semibold)).foregroundStyle(theme.ink)
                    if let lo = s.usualLow, let hi = s.usualHigh {
                        HStack(spacing: 10) {
                            RoundedRectangle(cornerRadius: 5).fill(theme.accent.opacity(0.22)).frame(width: 22, height: 14).accessibilityHidden(true)
                            Text("Your usual range: \(Format.trendValue(lo, unit: s.unit)) to \(Format.trendValue(hi, unit: s.unit)) \(s.isMinutes ? "" : s.unitLabel)").font(.subheadline).foregroundStyle(theme.inkSoft)
                        }
                    }
                    AskButton(ask: AskContext(title: s.label, about: s.id == "weight" ? About(topic: .weight) : About(topic: .trend, ref: s.id), prompts: [String(localized: "What changed?"), String(localized: "What should I do about it?")]))
                }
                .padding(20)
            } else {
                Text("Not enough data yet. It appears after three days.").foregroundStyle(theme.inkSoft).padding(20)
            }
        }
        .navigationTitle(dashboard.trends?.series.first { $0.id == id }?.label ?? "")
    }
}

struct AskButton: View {
    @Environment(\.theme) private var theme
    @Environment(AppModel.self) private var app
    let ask: AskContext
    var body: some View {
        Button { app.ask(ask) } label: {
            Label("Ask about this", systemImage: "bubble.left").font(.body.weight(.semibold)).foregroundStyle(theme.ink)
                .padding(.horizontal, 20).frame(minHeight: 48).background(theme.ink.opacity(0.10), in: Capsule())
        }
        .buttonStyle(PressStyle())
    }
}
