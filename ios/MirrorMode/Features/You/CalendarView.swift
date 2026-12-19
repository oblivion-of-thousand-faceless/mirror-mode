import SwiftUI

extension CalendarRange.Entry {
    /// How much of the plan happened, or nil when there was no plan.
    var share: Double? { total > 0 && state != .open ? Double(done) / Double(total) : nil }
}

private struct HeatColor {
    let theme: Theme
    /// A quiet day looks the same whether nothing was planned or nothing was done. No guilt.
    func fill(_ e: CalendarRange.Entry?) -> Color {
        guard let s = e?.share, s > 0 else { return theme.ink.opacity(0.08) }
        return theme.accent.opacity(0.28 + 0.72 * s)
    }
}

/// The past year in weeks, like light in windows.
struct YearTile: View {
    @Environment(\.theme) private var theme
    let range: CalendarRange?

    var body: some View {
        NavigationLink(value: YouRoute.calendar(nil)) {
            VStack(alignment: .leading, spacing: 12) {
                HStack(alignment: .firstTextBaseline) {
                    Text("Calendar").font(.subheadline.weight(.semibold)).foregroundStyle(theme.inkSoft)
                    Spacer()
                    Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(theme.inkSoft.opacity(0.7)).accessibilityHidden(true)
                }
                let active = range?.days.count { ($0.share ?? 0) > 0 } ?? 0
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text("\(active)").numeral(34).foregroundStyle(theme.ink)
                    Text("days with something done").font(.subheadline).foregroundStyle(theme.inkSoft)
                }
                YearHeat(range: range).frame(height: 74)
            }
            .padding(18).tile()
        }
        .buttonStyle(PressStyle())
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("you.calendar")
    }
}

private struct YearHeat: View {
    @Environment(\.theme) private var theme
    let range: CalendarRange?
    var body: some View {
        let byDay = Dictionary((range?.days ?? []).map { ($0.date, $0) }, uniquingKeysWith: { a, _ in a })
        let heat = HeatColor(theme: theme)
        Canvas { ctx, size in
            let today = Day.today
            let gap = 2.0, cell = (size.height - gap * 6) / 7
            let weeks = Int((size.width + gap) / (cell + gap))
            let lastStart = today.adding(-today.weekdayIndex)
            let inset = size.width - Double(weeks) * (cell + gap) + gap
            for w in 0..<weeks {
                for d in 0..<7 {
                    let day = lastStart.adding((w - weeks + 1) * 7 + d)
                    guard day <= today else { continue }
                    let rect = CGRect(x: inset + Double(w) * (cell + gap), y: Double(d) * (cell + gap), width: cell, height: cell)
                    let p = Path(roundedRect: rect, cornerRadius: cell * 0.28)
                    ctx.fill(p, with: .color(heat.fill(byDay[day])))
                    if day == today { ctx.stroke(Path(roundedRect: rect.insetBy(dx: 0.75, dy: 0.75), cornerRadius: cell * 0.25), with: .color(theme.ink), lineWidth: 1.5) }
                }
            }
        }
        .accessibilityHidden(true)
    }
}

struct CalendarView: View {
    enum Span: Hashable { case month, year }
    @Environment(\.theme) private var theme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(AppModel.self) private var app
    let dashboard: Dashboard
    let media: MediaStore
    let initial: Day?
    @State private var span = Span.month
    @State private var month = Day.today.firstOfMonth
    @State private var selected = Day.today
    @State private var photo: PhotoRef?

    private var byDay: [Day: CalendarRange.Entry] { Dictionary((dashboard.year?.days ?? []).map { ($0.date, $0) }, uniquingKeysWith: { a, _ in a }) }
    private var firstMonth: Day { max(dashboard.year?.firstDate ?? Day.today, Day.today.adding(-370)).firstOfMonth }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Switcher<Span>(options: [(.month, "Month"), (.year, "Year")], selection: $span).frame(maxWidth: .infinity)
                if span == .month {
                    monthHeader
                    MonthGrid(month: month, byDay: byDay, selected: selected, large: true) { pick($0) }
                        .gesture(DragGesture(minimumDistance: 30).onEnded { v in
                            guard abs(v.translation.width) > abs(v.translation.height) * 1.5 else { return }
                            move(v.translation.width < 0 ? 1 : -1)
                        })
                    DayDetailView(day: selected, detail: dashboard.days[selected], media: media) { photo = $0 }
                } else {
                    year
                }
            }
            .padding(20)
        }
        .navigationTitle("Calendar")
        .onAppear { if app.options.screen == "calendar-year" { span = .year }; if let initial { selected = initial; month = initial.firstOfMonth } }
        .task(id: selected) { await dashboard.loadDay(selected) }
        .fullScreenCover(item: $photo) { PhotoViewer(ref: $0, media: media) }
        .sensoryFeedback(.selection, trigger: selected)
    }

    private func pick(_ d: Day) { withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) { selected = d } }
    private var canGoBack: Bool { month > firstMonth }
    private var canGoForward: Bool { month < Day.today.adding(7).firstOfMonth }
    private func move(_ n: Int) {
        guard n < 0 ? canGoBack : canGoForward else { return }
        withAnimation(reduceMotion ? nil : .easeInOut(duration: 0.2)) { month = month.addingMonths(n) }
    }

    private var monthHeader: some View {
        HStack {
            Text(month.formatted(.dateTime.month(.wide).year())).font(.title.bold()).tracking(-0.5).foregroundStyle(theme.ink).accessibilityAddTraits(.isHeader)
            Spacer()
            arrow("chevron.left", "Previous month", canGoBack) { move(-1) }
            arrow("chevron.right", "Next month", canGoForward) { move(1) }
        }
    }

    private func arrow(_ icon: String, _ label: LocalizedStringKey, _ on: Bool, _ act: @escaping () -> Void) -> some View {
        Button(action: act) { Image(systemName: icon).font(.body.weight(.semibold)).foregroundStyle(theme.ink).frame(width: 44, height: 44).contentShape(Rectangle()) }
            .disabled(!on).opacity(on ? 1 : 0.3).accessibilityLabel(label)
    }

    private var year: some View {
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 18, alignment: .top), count: 3), spacing: 24) {
            ForEach(Array((0..<12).map { Day.today.addingMonths($0 - 11) }), id: \.self) { m in
                Button { withAnimation(reduceMotion ? nil : .easeInOut(duration: 0.25)) { month = m; span = .month } } label: {
                    VStack(alignment: .leading, spacing: 8) {
                        Text(m.formatted(.dateTime.month(.abbreviated))).font(.subheadline.weight(.semibold)).foregroundStyle(m == Day.today.firstOfMonth ? theme.accent : theme.ink)
                        MonthGrid(month: m, byDay: byDay, selected: nil, large: false) { _ in }.allowsHitTesting(false)
                    }
                }
                .buttonStyle(PressStyle())
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(m.formatted(.dateTime.month(.wide).year()))
                .accessibilityAddTraits(.isButton)
            }
        }
    }
}

private struct MonthGrid: View {
    @Environment(\.theme) private var theme
    let month: Day
    let byDay: [Day: CalendarRange.Entry]
    let selected: Day?
    let large: Bool
    let tap: (Day) -> Void

    var body: some View {
        let heat = HeatColor(theme: theme)
        let lead = month.weekdayIndex
        let today = Day.today
        let gap: CGFloat = large ? 6 : 2.5
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: gap), count: 7), spacing: gap) {
            if large {
                ForEach(0..<7, id: \.self) { i in
                    Text(month.adding(i - lead).formatted(.dateTime.weekday(.narrow))).font(.footnote.weight(.semibold)).foregroundStyle(theme.inkSoft).accessibilityHidden(true)
                }
            }
            ForEach(0..<(lead + month.daysInMonth), id: \.self) { i in
                if i < lead { Color.clear.frame(height: 1) } else {
                    let day = month.adding(i - lead)
                    let entry = byDay[day]
                    if large {
                        let strong = (entry?.share ?? 0) >= 0.5
                        Button { tap(day) } label: {
                            Text("\(day.day)").numeral(19, weight: .semibold)
                                .foregroundStyle(strong ? theme.accentInk : day > today ? theme.inkSoft : theme.ink)
                                .dynamicTypeSize(...DynamicTypeSize.accessibility1)
                                .frame(maxWidth: .infinity).frame(height: 46)
                                .background(day > today ? .clear : fill(entry), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                                .overlay {
                                    if day == selected { RoundedRectangle(cornerRadius: 17, style: .continuous).strokeBorder(theme.ink, lineWidth: 2).padding(-3) }
                                    else if day == today { RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(theme.accent, lineWidth: 2) }
                                    else if entry?.state == .open { RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(theme.inkSoft.opacity(0.5), style: StrokeStyle(lineWidth: 1.2, dash: [3, 3])) }
                                }
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(day.formatted(.dateTime.weekday(.wide).day().month(.wide)))
                        .accessibilityValue(entry.map { $0.total > 0 ? String(localized: "\($0.done) of \($0.total) done") : String(localized: "No plan") } ?? String(localized: "No plan"))
                        .accessibilityAddTraits(day == selected ? .isSelected : [])
                    } else {
                        RoundedRectangle(cornerRadius: 3.5, style: .continuous).fill(day > today ? theme.ink.opacity(0.03) : heat.fill(entry)).aspectRatio(1, contentMode: .fit)
                    }
                }
            }
        }
    }

    /// Two solid steps on the big grid keep the numbers readable on every theme.
    private func fill(_ e: CalendarRange.Entry?) -> Color {
        guard let s = e?.share, s > 0 else { return theme.ink.opacity(0.06) }
        return s >= 1 ? theme.accentBright : s >= 0.5 ? theme.accent : theme.accent.opacity(0.22)
    }
}

private struct DayDetailView: View {
    @Environment(\.theme) private var theme
    let day: Day
    let detail: DayDetail?
    let media: MediaStore
    let open: (PhotoRef) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(day == Day.today ? String(localized: "Today") : day.formatted(.dateTime.weekday(.wide).day().month(.wide))).font(.subheadline.weight(.semibold)).foregroundStyle(theme.inkSoft)
            if let d = detail {
                if d.items.isEmpty && d.entries.isEmpty {
                    Text(day > Day.today ? "Not planned yet." : "Nothing was written down. That is fine.").foregroundStyle(theme.ink)
                } else {
                    if let h = d.headline { Text(h).font(.title3.weight(.semibold)).foregroundStyle(theme.ink) }
                    if !d.items.isEmpty { PlanList(items: d.items.sorted(by: PlanItem.byTime)) }
                    if !d.entries.isEmpty {
                        Text("What you said").font(.headline).foregroundStyle(theme.ink).padding(.top, 10).accessibilityAddTraits(.isHeader)
                        VStack(alignment: .leading, spacing: 18) { ForEach(d.entries) { entry($0) } }.padding(.vertical, 4)
                    }
                    AskButton(ask: AskContext(title: day.formatted(.dateTime.day().month(.wide)), about: About(topic: .day, ref: day.description), prompts: [String(localized: "How was this day?"), String(localized: "Something is missing")])).padding(.top, 6)
                }
            } else { ProgressView().frame(maxWidth: .infinity, minHeight: 80) }
        }
    }

    private func entry(_ e: DayDetail.Entry) -> some View {
        HStack(alignment: .top, spacing: 14) {
            Image(systemName: e.area.icon).font(.subheadline.weight(.semibold)).foregroundStyle(theme.accent).frame(width: 24, height: 24).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(e.title).font(.body.weight(.medium)).foregroundStyle(theme.ink)
                if let d = e.detail { Text(d).font(.subheadline).foregroundStyle(theme.inkSoft) }
                HStack(spacing: 5) {
                    if let t = e.time { Text(ClockTime.display(t)) }
                    if e.source == .appleHealth { Text("Apple Health") }
                }
                .font(.footnote).foregroundStyle(theme.inkSoft)
            }
            Spacer(minLength: 0)
            if let key = e.photoKey {
                Button { open(PhotoRef(key: key)) } label: {
                    RemotePhoto(key: key, media: media, pixels: 200).frame(width: 60, height: 60).clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                }
                .accessibilityLabel("Photo")
            }
        }
        .accessibilityElement(children: .combine)
    }
}
