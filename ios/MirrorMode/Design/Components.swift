import SwiftUI

// MARK: Type

private struct NumeralStyle: ViewModifier {
    @ScaledMetric private var size: CGFloat
    private let weight: Font.Weight
    init(size: CGFloat, weight: Font.Weight) {
        _size = ScaledMetric(wrappedValue: size, relativeTo: .title)
        self.weight = weight
    }
    func body(content: Content) -> some View {
        content.font(.system(size: size, weight: weight).width(.condensed)).monospacedDigit().tracking(-size * 0.012)
    }
}

extension View {
    /// Big condensed figures.
    func numeral(_ size: CGFloat, weight: Font.Weight = .bold) -> some View { modifier(NumeralStyle(size: size, weight: weight)) }
}

/// "7 h 24 min" with loud digits and quiet units.
struct Figure: View {
    @Environment(\.theme) private var theme
    var parts: [(value: String, unit: String?)]
    var size: CGFloat = 34

    init(_ value: String, unit: String? = nil, size: CGFloat = 34) {
        parts = [(value, unit)]
        self.size = size
    }
    init(minutes: Int, size: CGFloat = 34) {
        let (h, m) = (minutes / 60, minutes % 60)
        let hour = String(localized: "unit.h", defaultValue: "h"), min = String(localized: "unit.min", defaultValue: "min")
        parts = h == 0 ? [("\(m)", min)] : m == 0 ? [("\(h)", hour)] : [("\(h)", hour), (String(format: "%02d", m), min)]
        self.size = size
    }

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: size * 0.14) {
            ForEach(Array(parts.enumerated()), id: \.offset) { _, p in
                HStack(alignment: .firstTextBaseline, spacing: size * 0.06) {
                    Text(p.value).numeral(size).foregroundStyle(theme.ink)
                    if let u = p.unit { Text(u).numeral(size * 0.5, weight: .semibold).foregroundStyle(theme.inkSoft) }
                }
            }
        }
        .lineLimit(1)
        .minimumScaleFactor(0.6)
    }
}

enum Format {
    static func number(_ v: Double, digits: Int = 0) -> String { v.formatted(.number.precision(.fractionLength(digits))) }
    static func number(_ v: Int) -> String { v.formatted() }
    static func duration(_ minutes: Int) -> String {
        let hour = String(localized: "unit.h", defaultValue: "h"), min = String(localized: "unit.min", defaultValue: "min")
        let (h, m) = (minutes / 60, minutes % 60)
        // No-break spaces keep a duration in one piece.
        return h == 0 ? "\(m)\u{00A0}\(min)" : m == 0 ? "\(h)\u{00A0}\(hour)" : "\(h)\u{00A0}\(hour) \(m)\u{00A0}\(min)"
    }
    static func clock(_ seconds: TimeInterval) -> String {
        Duration.seconds(Int(seconds)).formatted(.time(pattern: .minuteSecond))
    }
    static func trendValue(_ v: Double, unit: String) -> String {
        if unit == "min" || unit == "minutes" { return duration(Int(v.rounded())) }
        return number(v, digits: v < 100 && v != v.rounded() ? 1 : 0)
    }
}

// MARK: Surfaces

struct TileBackground: ViewModifier {
    @Environment(\.theme) private var theme
    @Environment(\.colorSchemeContrast) private var contrast
    var radius: CGFloat = 24
    var raised = false
    func body(content: Content) -> some View {
        let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
        content
            .background(raised ? theme.surfaceRaised : theme.surface, in: shape)
            .overlay {
                // Light catches the top edge and is gone by the bottom.
                shape.strokeBorder(LinearGradient(colors: [theme.stroke, theme.stroke.opacity(contrast == .increased ? 1 : 0.15)], startPoint: .top, endPoint: .bottom),
                                   lineWidth: contrast == .increased ? 1.5 : 1)
            }
            .shadow(color: theme.isDark ? .clear : Color(.sRGB, red: 0.45, green: 0.28, blue: 0.14, opacity: 0.07), radius: 14, y: 6)
    }
}

extension View {
    func tile(radius: CGFloat = 24, raised: Bool = false) -> some View { modifier(TileBackground(radius: radius, raised: raised)) }
}

/// Content fades away under the status bar, headers and the bottom bar, so the backdrop stays clean behind them.
private struct FadingEdges: ViewModifier {
    let edges: Edge.Set
    func body(content: Content) -> some View {
        content.mask {
            GeometryReader { g in
                let top = g.safeAreaInsets.top, bottom = g.safeAreaInsets.bottom
                VStack(spacing: 0) {
                    if edges.contains(.top) { LinearGradient(stops: [.init(color: .clear, location: 0), .init(color: .clear, location: max(0, (top - 14) / (top + 10))), .init(color: .black, location: 1)], startPoint: .top, endPoint: .bottom)
                        .frame(height: top + 10) }
                    Color.black
                    if edges.contains(.bottom) { LinearGradient(stops: [.init(color: .black, location: 0), .init(color: .clear, location: 34 / (bottom + 24)), .init(color: .clear, location: 1)], startPoint: .top, endPoint: .bottom)
                        .frame(height: bottom + 24) }
                }
                .frame(width: g.size.width, height: g.size.height + top + bottom)
                .offset(y: -top)
            }
        }
    }
}

extension View {
    func fadingEdges(_ edges: Edge.Set = .vertical) -> some View { modifier(FadingEdges(edges: edges)) }
}

struct PressStyle: ButtonStyle {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed && !reduceMotion ? 0.98 : 1)
            .opacity(configuration.isPressed ? 0.85 : 1)
            .animation(.spring(duration: 0.25), value: configuration.isPressed)
    }
}

/// The one filled button of a screen.
struct PrimaryButton: View {
    @Environment(\.theme) private var theme
    let title: LocalizedStringKey
    var busy = false
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            ZStack {
                Text(title).font(.body.weight(.semibold)).opacity(busy ? 0 : 1)
                if busy { ProgressView().tint(theme.accentInk) }
            }
            .frame(maxWidth: .infinity, minHeight: 54)
            .foregroundStyle(theme.accentInk)
            .background(theme.accentFill, in: Capsule())
        }
        .buttonStyle(PressStyle())
        .disabled(busy)
    }
}

// MARK: Tile with a question behind it

/// A read-only result. The whole tile can be questioned.
struct AskTile<Content: View>: View {
    @Environment(\.theme) private var theme
    @Environment(AppModel.self) private var app
    let title: LocalizedStringKey
    var ask: AskContext?
    var fill = false
    @ViewBuilder let content: Content

    var body: some View {
        Button { if let ask { app.ask(ask) } } label: {
            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 6) {
                    Text(title).font(.subheadline.weight(.semibold)).foregroundStyle(theme.inkSoft)
                    Spacer(minLength: 0)
                    if ask != nil { AskGlyph() }
                }
                content
            }
            .multilineTextAlignment(.leading)
            .padding(18)
            .frame(maxWidth: .infinity, maxHeight: fill ? .infinity : nil, alignment: .topLeading)
            .tile()
            .contentShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
        }
        .buttonStyle(PressStyle())
        .disabled(ask == nil)
        .accessibilityElement(children: .combine)
        .accessibilityHint(ask == nil ? Text(verbatim: "") : Text("Ask about this"))
    }
}

struct AskGlyph: View {
    @Environment(\.theme) private var theme
    var color: Color?
    var body: some View {
        Image(systemName: "bubble.left")
            .font(.caption.weight(.semibold))
            .foregroundStyle(color ?? theme.inkSoft.opacity(0.75))
            .accessibilityHidden(true)
    }
}

// MARK: Charts made of simple shapes

/// Ten quiet segments, filled once when they appear.
struct SegmentBar: View {
    @Environment(\.theme) private var theme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var value: Double // 0...1
    var count = 12
    var height: CGFloat = 8
    var tint: Color?
    @State private var shown = false

    var body: some View {
        let filled = max(0, min(1, value)) * Double(count)
        HStack(spacing: 3) {
            ForEach(0..<count, id: \.self) { i in
                let part = max(0, min(1, filled - Double(i)))
                RoundedRectangle(cornerRadius: height * 0.35, style: .continuous)
                    .fill(theme.ink.opacity(0.10))
                    .overlay(alignment: .leading) {
                        GeometryReader { g in
                            RoundedRectangle(cornerRadius: height * 0.35, style: .continuous)
                                .fill(tint ?? theme.accent)
                                .frame(width: shown ? g.size.width * part : 0)
                        }
                    }
                    .animation(reduceMotion ? nil : .easeOut(duration: 0.18).delay(Double(i) * 0.035), value: shown)
            }
        }
        .frame(height: height)
        .onAppear { shown = true }
        .accessibilityHidden(true)
    }
}

/// A dial of fine ticks. The last lit tick is the brightest.
struct TickDial: View {
    @Environment(\.theme) private var theme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var value: Double // 0...1
    var faint = false
    @State private var shown = 0.0

    var body: some View {
        DialTicks(value: shown, lit: theme.accentBright, deep: theme.accent, off: theme.ink.opacity(0.13), faint: faint)
            .aspectRatio(1, contentMode: .fit)
            .onAppear {
                if reduceMotion { shown = value } else { withAnimation(.easeOut(duration: 0.9).delay(0.1)) { shown = value } }
            }
            .onChange(of: value) { _, v in withAnimation(reduceMotion ? nil : .easeOut(duration: 0.5)) { shown = v } }
            .accessibilityHidden(true)
    }
}

private struct DialTicks: View, Animatable {
    var value: Double
    var lit, deep, off: Color
    var faint: Bool
    nonisolated var animatableData: Double { get { value } set { value = newValue } }

    var body: some View {
        Canvas { ctx, size in
            let n = 54, sweep = 270.0
            let r = min(size.width, size.height) / 2
            let c = CGPoint(x: size.width / 2, y: size.height / 2)
            let on = Int((value * Double(n)).rounded())
            for i in 0..<n {
                let angle = Angle.degrees(135 + sweep * Double(i) / Double(n - 1)).radians
                let last = i == on - 1
                let length = r * (last ? 0.26 : 0.17)
                var p = Path()
                p.move(to: CGPoint(x: c.x + cos(angle) * (r - length), y: c.y + sin(angle) * (r - length)))
                p.addLine(to: CGPoint(x: c.x + cos(angle) * (r - 1.5), y: c.y + sin(angle) * (r - 1.5)))
                let mix = on > 1 ? Double(i) / Double(on - 1) : 1
                let color = i < on ? deep.mix(with: lit, by: mix).opacity(faint ? 0.6 : 1) : off
                ctx.stroke(p, with: .color(color), style: StrokeStyle(lineWidth: last ? 3 : 2.2, lineCap: .round))
            }
        }
    }
}

/// Seven days, today last. Unknown days are only a trace: a missed day is not a failure.
struct WeekDots: View {
    @Environment(\.theme) private var theme
    var days: [Bool?]
    var size: CGFloat = 13
    var body: some View {
        HStack(spacing: 5) {
            ForEach(Array(days.suffix(7).enumerated()), id: \.offset) { i, v in
                let today = i == min(days.count, 7) - 1
                Circle()
                    .fill(v == true ? AnyShapeStyle(theme.accent) : AnyShapeStyle(theme.ink.opacity(v == nil ? 0 : 0.12)))
                    .overlay {
                        if v == nil { Circle().fill(theme.ink.opacity(0.16)).frame(width: 4, height: 4) }
                        if today, v != true { Circle().strokeBorder(theme.accent, lineWidth: 1.5) }
                    }
                    .frame(width: size, height: size)
            }
        }
        .accessibilityHidden(true)
    }
}

// MARK: Areas

extension Area {
    var icon: String {
        switch self {
        case .training: "dumbbell.fill"
        case .food: "fork.knife"
        case .sleep: "moon.fill"
        case .focus: "scope"
        case .habits: "repeat"
        case .mind: "brain.head.profile"
        case .body: "figure.arms.open"
        case .other: "sparkle"
        }
    }
    var name: String {
        switch self {
        case .training: String(localized: "Training")
        case .food: String(localized: "Food")
        case .sleep: String(localized: "Sleep")
        case .focus: String(localized: "Focus")
        case .habits: String(localized: "Habits")
        case .mind: String(localized: "Mind")
        case .body: String(localized: "Body")
        case .other: String(localized: "Note")
        }
    }
}

struct SectionTitle: View {
    @Environment(\.theme) private var theme
    let text: LocalizedStringKey
    init(_ text: LocalizedStringKey) { self.text = text }
    var body: some View {
        Text(text).font(.title3.weight(.semibold)).foregroundStyle(theme.ink)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityAddTraits(.isHeader)
    }
}

/// A sentence to say out loud, shown where data is missing. Tapping it puts the words into the composer.
struct SayThis: View {
    @Environment(\.theme) private var theme
    @Environment(AppModel.self) private var app
    let sentence: String
    var body: some View {
        Button {
            app.draftText = sentence
            app.tab = .coach
            app.focusComposer += 1
        } label: {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Text("“\(sentence)”").foregroundStyle(theme.ink).multilineTextAlignment(.leading)
                Spacer(minLength: 0)
                Image(systemName: "text.insert").foregroundStyle(theme.accent).accessibilityHidden(true)
            }
            .font(.callout)
            .padding(.horizontal, 16).padding(.vertical, 13)
            .frame(minHeight: 44)
            .tile(radius: 18, raised: true)
        }
        .buttonStyle(PressStyle())
        .accessibilityHint(Text("Puts these words into the message"))
    }
}
