import SwiftUI

struct TodayView: View {
    @Environment(\.theme) private var theme
    @Environment(AppModel.self) private var app
    @Environment(\.dynamicTypeSize) private var typeSize
    let dashboard: Dashboard

    var body: some View {
        ScrollViewReader { proxy in
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                if let t = dashboard.today {
                    content(t)
                } else if dashboard.failed {
                    TodayMessage(title: "Can't load your day", text: "It will appear as soon as you are back online. You can already talk, nothing gets lost.")
                } else {
                    MirrorMark(active: true).frame(width: 56).frame(maxWidth: .infinity).padding(.top, 220).accessibilityLabel(Text("Loading"))
                }
            }
            .padding(.horizontal, 20)
            .padding(.top, 14)
            .padding(.bottom, 24)
        }
        .refreshable { await dashboard.refresh() }
        .accessibilityIdentifier("today.scroll")
        .scrollEdgeEffectHidden(true)
        .fadingEdges()
        .onChange(of: dashboard.today == nil, initial: true) { _, empty in
            if !empty, ["today-numbers", "today-detailed"].contains(app.options.screen) { Task { proxy.scrollTo("numbers", anchor: .top) } }
        }
        }
    }

    @ViewBuilder
    private func content(_ t: Today) -> some View {
        header(t)
        switch t.planState {
        case .ready:
            if let c = t.course, c.leads { CourseCard(course: c) }
            plan(t.items)
            if let first = dashboard.known?.noticed.first { NoticedRow(finding: first) }
        case .planning:
            EmptyView()
        case .onboarding, .waiting:
            if let next = t.next { NextDay(next: next, known: dashboard.known) }
        }
        // While the very first plan is being made there is nothing to count yet.
        let empty = t.energy == nil && t.sleep == nil && t.movement == nil && t.food.meals == 0 && t.habits.isEmpty
        if t.planState != .onboarding, !(t.planState == .planning && empty) { numbers(t) }
        if t.planState == .ready, let c = t.course, !c.leads { CourseCard(course: c) }
        if t.planState == .ready, let next = t.next { NextDay(next: next, known: dashboard.known).padding(.top, 20) }
    }

    // MARK: Header: the decision

    @ViewBuilder
    private func header(_ t: Today) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .firstTextBaseline) {
                Text(t.date.formatted(.dateTime.weekday(.wide).day().month(.wide)))
                    .font(.subheadline.weight(.semibold)).foregroundStyle(theme.inkSoft)
                Spacer()
                if dashboard.failed || dashboard.isStale {
                    Label(dashboard.isStale ? "From yesterday" : "Offline", systemImage: "wifi.slash").font(.footnote.weight(.semibold)).foregroundStyle(theme.caution)
                }
            }
            switch t.planState {
            case .ready:
                sentence(t.headline ?? String(localized: "Your day is open."))
                if let words = changeReason(t) {
                    Label { Text("Changed after you said “\(words)”").foregroundStyle(theme.ink) } icon: { Image(systemName: "arrow.triangle.2.circlepath").foregroundStyle(theme.accentBright) }
                        .font(.subheadline.weight(.semibold)).accessibilityElement(children: .combine).accessibilityIdentifier("today.changed")
                }
                if let r = t.reason { Text(r).font(.body).foregroundStyle(theme.inkSoft).lineSpacing(2) }
            case .planning:
                sentence(String(localized: "Putting your day together"))
                HStack(spacing: 12) {
                    MirrorMark(active: true).frame(width: 30)
                    Text("Usually under a minute.").foregroundStyle(theme.inkSoft)
                }
            case .waiting:
                sentence(String(localized: "How did you sleep?"))
                Text(t.health.connected ? "Last night has not arrived from Apple Health yet. One sentence is enough to start the day." : "One sentence about the night is enough to plan the day.").foregroundStyle(theme.inkSoft)
                SayThis(sentence: String(localized: "Asleep at 23:30, up at 7, slept well")).padding(.top, 8)
            case .onboarding:
                if t.next != nil {
                    sentence(String(localized: "Tomorrow is planned."))
                    Text("Nothing to do today. Here is a first day to try, and you can change anything by saying so.").foregroundStyle(theme.inkSoft)
                } else {
                    sentence(String(localized: "First, let's get to know each other."))
                    Text("Tell Mirror what you want, what you enjoy and what your usual day looks like. Then your first plan appears here.").foregroundStyle(theme.inkSoft).lineSpacing(2)
                    VStack(spacing: 10) {
                        SayThis(sentence: String(localized: "I want to get stronger and stop crashing at 3 pm"))
                        SayThis(sentence: String(localized: "I like swimming, hate running and never eat fish"))
                    }
                    .padding(.top, 10)
                }
            }
        }
        .padding(.bottom, 14)
    }

    /// Shown only when today's items really changed during the day and the message behind it is known.
    private func changeReason(_ t: Today) -> String? {
        if app.options.screen == "today-changed" { return DemoData.kneeLine }
        guard let moved = dashboard.planMoved, Day.current(moved) == t.date, let chat = app.person?.chat else { return nil }
        return ChatStore.reason(forChangeAt: moved, in: chat.messages)
    }

    private func sentence(_ s: String) -> some View {
        Text(s).font(.largeTitle.bold()).tracking(-0.7).foregroundStyle(theme.ink)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityAddTraits(.isHeader)
            .accessibilityIdentifier("today.headline")
    }

    // MARK: Plan

    @ViewBuilder
    private func plan(_ items: [PlanItem]) -> some View {
        if let main = items.first(where: \.isMain) { MainItem(item: main, support: dashboard.known?.support(for: main)) }
        let rest = items.filter { !$0.isMain }.sorted(by: PlanItem.byTime)
        if !rest.isEmpty { PlanList(items: rest, known: dashboard.known) }
    }

    // MARK: Numbers

    @ViewBuilder
    private func numbers(_ t: Today) -> some View {
        let moved = (t.movement?.steps ?? 0) > 0 || (t.movement?.workoutMinutes ?? 0) > 0
        if let e = t.energy { EnergyTile(energy: e, causes: t.causes).id("numbers") }
        if typeSize.isAccessibilitySize {
            if let s = t.sleep { SleepTile(sleep: s) }
            FoodTile(food: t.food)
            if moved { MovementTile(movement: t.movement) }
        } else if let s = t.sleep {
            HStack(alignment: .top, spacing: 12) {
                SleepTile(sleep: s)
                VStack(spacing: 12) {
                    FoodTile(food: t.food)
                    MovementTile(movement: t.movement)
                }
            }
            .fixedSize(horizontal: false, vertical: true)
        } else {
            HStack(alignment: .top, spacing: 12) {
                FoodTile(food: t.food)
                if moved { MovementTile(movement: t.movement) }
            }
            .fixedSize(horizontal: false, vertical: true)
        }
        if !t.habits.isEmpty { HabitsTile(habits: t.habits) }
        // While Mirror waits for the night, the question above is enough.
        if t.planState == .ready { UnknownTile(energy: t.energy == nil, sleep: t.sleep == nil, habits: t.habits.isEmpty) }
    }
}

extension PlanItem {
    static func byTime(_ a: PlanItem, _ b: PlanItem) -> Bool { (ClockTime.minutes(a.when) ?? 1440) < (ClockTime.minutes(b.when) ?? 1440) }

    var ask: AskContext {
        AskContext(title: title, about: About(topic: .item, ref: id),
                   prompts: status == .done
                       ? [String(localized: "How did it go?"), String(localized: "What is next?")]
                       : [String(localized: "I can't do this today"), String(localized: "Why this?"), String(localized: "Make it shorter")])
    }
    var statusText: String? {
        switch status {
        case .open: nil
        case .done: String(localized: "Done")
        case .skipped: String(localized: "Not today")
        }
    }
}

private struct TodayMessage: View {
    @Environment(\.theme) private var theme
    let title: LocalizedStringKey
    let text: LocalizedStringKey
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(title).font(.largeTitle.bold()).tracking(-0.7).foregroundStyle(theme.ink)
            Text(text).foregroundStyle(theme.inkSoft)
        }
        .padding(.top, 60)
    }
}

/// The most important thing of the day. It leads by size and place; the accent only touches the time, a thin mark and the working muscle.
struct MainItem: View {
    @Environment(\.theme) private var theme
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(AppModel.self) private var app
    let item: PlanItem
    var support: Known.Part?

    private var move: Move? { item.workout?.exercises.lazy.compactMap { Move.all[$0.move] }.first }

    var body: some View {
        let hasSession = !(item.workout?.exercises.isEmpty ?? true)
        let below = move.map { $0.lies || typeSize.isAccessibilitySize } ?? false
        // Standing figures stand beside the text, lying ones get a line of their own.
        let layout = below ? AnyLayout(VStackLayout(alignment: .leading, spacing: 0)) : AnyLayout(HStackLayout(alignment: .top, spacing: 4))
        Button { app.open(item) } label: {
            layout {
                VStack(alignment: .leading, spacing: 0) {
                    HStack(spacing: 9) {
                        Capsule().fill(theme.accent).frame(width: 3, height: 15).accessibilityHidden(true)
                        Text(item.area.name).foregroundStyle(theme.inkSoft)
                        if let s = item.statusText { Text(s).foregroundStyle(item.status == .done ? theme.good : theme.inkSoft) }
                    }
                    .font(.subheadline.weight(.semibold))
                    if let w = item.when { Text(ClockTime.display(w)).numeral(58).foregroundStyle(theme.accent).lineLimit(1).minimumScaleFactor(0.5).padding(.top, 14) }
                    Text(item.title).font(.title.bold()).tracking(-0.5).foregroundStyle(theme.ink).padding(.top, item.when == nil ? 14 : 0)
                    if let t = item.target { Text(t).font(.body.weight(.medium)).foregroundStyle(theme.ink).padding(.top, 5) }
                    if let w = item.why { Text(w).font(.subheadline).foregroundStyle(theme.inkSoft).padding(.top, 10) }
                    if let support { SupportLine(part: support).padding(.top, 12) }
                    if hasSession, let n = item.workout?.exercises.count {
                        HStack(spacing: 6) {
                            Text("\(n) exercises")
                            Image(systemName: "chevron.right").font(.footnote.weight(.bold)).foregroundStyle(theme.accent)
                        }
                        .font(.body.weight(.semibold)).foregroundStyle(theme.ink).padding(.top, 18)
                    }
                }
                .multilineTextAlignment(.leading)
                .padding(.vertical, 22)
                if !below { Spacer(minLength: 0) }
                if let move {
                    let ratio = move.card.h / move.card.w
                    MotionFigure(move: move, style: .hero, active: app.tab == .today && app.openSession == nil)
                        .frame(width: below ? nil : 164, height: below ? min(300, 320 * ratio) : min(304, 164 * ratio))
                        .padding(.vertical, below ? 0 : 14).padding(.bottom, below ? 14 : 0)
                } else if !hasSession { AskGlyph().padding(.top, 24) }
            }
            .padding(.leading, 20).padding(.trailing, move == nil || below ? 20 : 8)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(alignment: .trailing) {
                // A breath of light behind the figure, not a fill.
                if move != nil { RadialGradient(colors: [theme.accent.opacity(theme.isDark ? 0.13 : 0.09), .clear], center: .init(x: 0.8, y: 0.5), startRadius: 4, endRadius: 190) }
            }
            .clipShape(RoundedRectangle(cornerRadius: 30, style: .continuous))
            .tile(radius: 30)
        }
        .buttonStyle(PressStyle())
        .accessibilityElement(children: .combine)
        .accessibilityHint(hasSession ? "Opens the exercises" : "Ask about this")
        .accessibilityIdentifier("today.main")
    }
}

struct PlanList: View {
    @Environment(\.theme) private var theme
    let items: [PlanItem]
    var known: Known?
    var body: some View {
        VStack(spacing: 0) {
            ForEach(Array(items.enumerated()), id: \.element.id) { i, item in
                if i > 0 { Rectangle().fill(theme.stroke).frame(height: 1).padding(.leading, 18) }
                PlanRow(item: item, support: known?.support(for: item))
            }
        }
        .tile()
    }
}

private struct PlanRow: View {
    @Environment(\.theme) private var theme
    @Environment(AppModel.self) private var app
    @Environment(\.dynamicTypeSize) private var typeSize
    @ScaledMetric(relativeTo: .title) private var timeWidth: CGFloat = 58
    let item: PlanItem
    var support: Known.Part?
    var body: some View {
        let quiet = item.status != .open
        let layout = typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4)) : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 14))
        Button { app.open(item) } label: {
            layout {
                Group {
                    if let w = item.when { Text(ClockTime.display(w)).numeral(22).lineLimit(1).minimumScaleFactor(0.6) } else { Image(systemName: item.area.icon).font(.body.weight(.semibold)) }
                }
                .foregroundStyle(quiet ? theme.inkSoft : theme.ink)
                .frame(width: typeSize.isAccessibilitySize ? nil : timeWidth, alignment: .leading)
                VStack(alignment: .leading, spacing: 3) {
                    Text(item.title).font(.body.weight(.semibold)).foregroundStyle(quiet ? theme.inkSoft : theme.ink)
                    if let line = quiet ? (item.note ?? item.target) : (item.target ?? item.why) {
                        Text(line).font(.subheadline).foregroundStyle(theme.inkSoft)
                    }
                    if let support { SupportLine(part: support).padding(.top, 5) }
                }
                if !typeSize.isAccessibilitySize { Spacer(minLength: 0) }
                if let s = item.statusText {
                    Text(s).font(.subheadline.weight(.semibold)).foregroundStyle(item.status == .done ? theme.good : theme.inkSoft)
                }
            }
            .multilineTextAlignment(.leading)
            .padding(.horizontal, 18).padding(.vertical, 14)
            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(PressStyle())
        .accessibilityElement(children: .combine)
        .accessibilityHint("Ask about this")
    }
}

/// Why this time: what got done at it lately. Counted, so it is said with its numbers.
private struct SupportLine: View {
    @Environment(\.theme) private var theme
    let part: Known.Part
    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            Text("This time suits you: \(part.done)\u{00A0}of\u{00A0}\(part.of) done").font(.footnote.weight(.medium)).foregroundStyle(theme.ink)
            PartMarks(part: part, width: 11, height: 4)
        }
    }
}

/// The strongest finding, and the way to everything the plan is built on.
private struct NoticedRow: View {
    @Environment(\.theme) private var theme
    @Environment(AppModel.self) private var app
    let finding: Known.Noticed
    var body: some View {
        Button { app.showKnown = true; app.tab = .you } label: {
            HStack(spacing: 14) {
                VStack(alignment: .leading, spacing: 3) {
                    Text("What I've noticed").font(.footnote).foregroundStyle(theme.inkSoft)
                    Text("\(finding.area.name): \(finding.text.prefix(1).lowercased() + finding.text.dropFirst())").font(.body.weight(.semibold)).foregroundStyle(theme.ink)
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(theme.inkSoft.opacity(0.7)).accessibilityHidden(true)
            }
            .multilineTextAlignment(.leading)
            .padding(.horizontal, 18).padding(.vertical, 14).frame(maxWidth: .infinity, alignment: .leading).tile()
        }
        .buttonStyle(PressStyle())
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("today.noticed")
    }
}

struct NextDay: View {
    @Environment(\.theme) private var theme
    let next: Today.Next
    var known: Known?
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionTitle(next.date == Day.today.adding(1) ? "Tomorrow" : "Next")
            if let h = next.headline { Text(h).foregroundStyle(theme.inkSoft) }
            if let main = next.items.first(where: \.isMain) { MainItem(item: main, support: known?.support(for: main)) }
            let rest = next.items.filter { !$0.isMain }.sorted(by: PlanItem.byTime)
            if !rest.isEmpty { PlanList(items: rest, known: known) }
        }
    }
}
