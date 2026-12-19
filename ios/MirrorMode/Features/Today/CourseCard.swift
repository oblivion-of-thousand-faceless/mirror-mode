import SwiftUI

/// Where the weight is heading, in one sentence. No calories and no orders; a tap starts the conversation about it.
struct CourseCard: View {
    @Environment(\.theme) private var theme
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(AppModel.self) private var app
    let course: Today.Course

    var body: some View {
        let large = typeSize.isAccessibilitySize
        let layout = large ? AnyLayout(VStackLayout(alignment: .leading, spacing: 14)) : AnyLayout(HStackLayout(alignment: .center, spacing: 16))
        Button { app.ask(course.ask) } label: {
            layout {
                VStack(alignment: .leading, spacing: 5) {
                    Text(course.title).font(.title3.bold()).tracking(-0.2).foregroundStyle(theme.ink)
                    Text(course.text).font(.subheadline).foregroundStyle(theme.inkSoft)
                    if course.state == .learning { SegmentBar(value: Double(course.points.count) / 8, count: 8, height: 6).frame(maxWidth: 150).padding(.top, 6) }
                }
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                if course.leads { CourseChart(course: course).frame(width: large ? nil : 124, height: large ? 110 : 78) } else { AskGlyph() }
            }
            .multilineTextAlignment(.leading)
            .padding(18)
            .frame(maxWidth: .infinity, alignment: .leading)
            .tile()
            .contentShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
        }
        .buttonStyle(PressStyle())
        .accessibilityElement(children: .combine)
        .accessibilityHint("Ask about this")
        .accessibilityIdentifier("today.course")
    }
}

extension Today.Course {
    /// Something to say at the top of the day. The rest waits further down.
    var leads: Bool { corridor != nil && line != nil }

    var ask: AskContext {
        // A tap sends these words as their own, so none of them carries a value.
        let prompts: [String] = switch state {
        case .needs: [String(localized: "Why do you need that?")]
        case .learning, .stale: [String(localized: "How often should I weigh myself?"), String(localized: "Why does my weight jump around?")]
        case .slow: [String(localized: "Evenings are the hard part"), String(localized: "I'm hungry a lot"), String(localized: "How do you know?")]
        case .fast: [String(localized: "What should I change?"), String(localized: "I'm not doing it on purpose")]
        default: [String(localized: "How do you know?"), String(localized: "Why does my weight jump around?")]
        }
        return AskContext(title: title, about: About(topic: .course), prompts: prompts)
    }
}

/// The weigh-ins as dots, where they lead as a line, and the corridor a good pace stays in.
private struct CourseChart: View {
    @Environment(\.theme) private var theme
    let course: Today.Course

    var body: some View {
        Canvas { ctx, size in
            guard let c = course.corridor, let l = course.line else { return }
            let all = course.points.map(\.kg) + [c.startKg, c.lowKg, c.highKg, l.fromKg, l.toKg]
            let low = all.min()!, high = max(all.max()!, low + 0.1), span = Double(max(1, c.from.days(to: c.to))), inset = 5.0
            func at(_ day: Day, _ kg: Double) -> CGPoint {
                CGPoint(x: inset + (size.width - 2 * inset) * Double(c.from.days(to: day)) / span, y: inset + (size.height - 2 * inset) * (high - kg) / (high - low))
            }
            var wedge = Path()
            wedge.addLines([at(c.from, c.startKg), at(c.to, c.highKg), at(c.to, c.lowKg)])
            wedge.closeSubpath()
            ctx.fill(wedge, with: .color(theme.accent.opacity(theme.isDark ? 0.24 : 0.18)))
            for p in course.points where p.date >= c.from {
                let m = at(p.date, p.kg)
                ctx.fill(Path(ellipseIn: CGRect(x: m.x - 1.6, y: m.y - 1.6, width: 3.2, height: 3.2)), with: .color(theme.ink.opacity(0.45)))
            }
            let tint = course.state == .fast ? theme.caution : theme.accent, end = at(l.to, l.toKg)
            var line = Path()
            line.move(to: at(l.from, l.fromKg))
            line.addLine(to: end)
            ctx.stroke(line, with: .color(tint), style: StrokeStyle(lineWidth: 2.6, lineCap: .round))
            ctx.fill(Path(ellipseIn: CGRect(x: end.x - 4.5, y: end.y - 4.5, width: 9, height: 9)), with: .color(tint))
        }
        .accessibilityHidden(true)
    }
}
