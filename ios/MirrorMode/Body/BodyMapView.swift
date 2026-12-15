import SwiftUI

enum BodySide: String { case front, back }

struct MuscleShape {
    let view: BodySide
    let group: String
    let sourceId: String
    let offsetX: CGFloat
    let offsetY: CGFloat
    let d: String
}

/// Parsed and positioned once; paths live in the illustration's viewBox units.
enum BodyGeometry {
    static let viewBox = CGSize(width: 361.156, height: 541.867)
    static let px2mm: CGFloat = 25.4 / 96

    struct Mask { let side: BodySide; let group: String; let path: Path }

    static let masks: [Mask] = MuscleShapes.all.map { s in
        let t = CGAffineTransform(translationX: s.offsetX * px2mm, y: s.offsetY * px2mm)
        return Mask(side: s.view, group: s.group, path: SVGPath.parse(s.d).applying(t))
    }

    static func masks(_ side: BodySide) -> [Mask] { masks.filter { $0.side == side } }

    static let names: [String: String] = [
        "chest": "Chest", "shoulders": "Shoulders", "biceps": "Biceps", "triceps": "Triceps", "forearms": "Forearms",
        "traps": "Traps", "upper_back": "Upper back", "lats": "Lats", "lower_back": "Lower back", "abs": "Abs",
        "obliques": "Obliques", "glutes": "Glutes", "quads": "Quads", "hamstrings": "Hamstrings", "adductors": "Adductors", "calves": "Calves",
    ]
}

enum BodyMode: String { case recovery, progress }

/// The anatomical figure. Recovery: each muscle tinted by the training load it still carries.
/// Progress: teal where a muscle is getting stronger, red where it is getting weaker, plain where it holds.
struct BodyFigure: View {
    let side: BodySide
    let muscles: [String: Profile.Muscle]
    var selected: String?
    var mode: BodyMode = .recovery
    var onTap: ((String) -> Void)?

    static let stronger = Color(hex: 0x2FD3B5)
    static let weaker = Color(hex: 0xFF5A5F)
    static let untrained = Color(hex: 0x9B8CFF)

    /// Colour and strength (0…1) of a muscle's tint in the current mode.
    private func tint(_ m: Profile.Muscle?) -> (Color, Double)? {
        switch mode {
        case .recovery:
            let i = Self.intensity(m)
            return i > 0 ? (Color(hex: 0xFF7A12), i) : nil
        case .progress:
            guard let m, let t = m.trend else { return nil }
            let mag = min(1, abs(m.trendPct ?? 6) / 8)
            if t == "up" { return (Self.stronger, 0.45 + 0.55 * mag) }
            if t == "down" { return (Self.weaker, 0.45 + 0.55 * mag) }
            if t == "none" { return (Self.untrained, 0) }
            return (Color.white, 0)
        }
    }

    var body: some View {
        GeometryReader { geo in
            let scale = min(geo.size.width / BodyGeometry.viewBox.width, geo.size.height / BodyGeometry.viewBox.height)
            let size = CGSize(width: BodyGeometry.viewBox.width * scale, height: BodyGeometry.viewBox.height * scale)
            let origin = CGPoint(x: (geo.size.width - size.width) / 2, y: (geo.size.height - size.height) / 2)
            let toView = CGAffineTransform(scaleX: scale, y: scale).concatenating(CGAffineTransform(translationX: origin.x, y: origin.y))

            ZStack {
                // Soft floor light under the figure.
                Ellipse()
                    .fill(RadialGradient(colors: [Theme.load.opacity(0.10), .clear], center: .center, startRadius: 2, endRadius: size.width * 0.45))
                    .frame(width: size.width * 0.9, height: size.height * 0.08)
                    .position(x: geo.size.width / 2, y: origin.y + size.height * 0.975)

                Image(uiImage: Self.image(side))
                    .resizable()
                    .interpolation(.high)
                    .frame(width: size.width, height: size.height)
                    .colorMultiply(Color(hex: 0x9AA6AE))
                    .position(x: geo.size.width / 2, y: geo.size.height / 2)

                // Colour layer blended with the illustration, so muscle fibres stay visible under the tint.
                Canvas { ctx, _ in
                    for mask in BodyGeometry.masks(side) {
                        guard let (c, i) = tint(muscles[mask.group]) else { continue }
                        ctx.fill(mask.path.applying(toView), with: .color(c.opacity(0.35 + 0.65 * i)))
                    }
                }
                .blendMode(.overlay)
                .allowsHitTesting(false)

                // A soft light pass on the strongest signals only.
                Canvas { ctx, _ in
                    for mask in BodyGeometry.masks(side) {
                        guard let (c, i) = tint(muscles[mask.group]), i > 0.6 else { continue }
                        ctx.fill(mask.path.applying(toView), with: .color(c.opacity(0.22 * i)))
                    }
                }
                .blendMode(.screen)
                .allowsHitTesting(false)
                .animation(.easeInOut(duration: 0.35), value: mode)

                Canvas { ctx, _ in
                    for mask in BodyGeometry.masks(side) where mask.group == selected {
                        ctx.stroke(mask.path.applying(toView), with: .color(Theme.ink.opacity(0.9)), lineWidth: 1.4)
                    }
                }
                .allowsHitTesting(false)
            }
            .compositingGroup()
            .contentShape(Rectangle())
            .onTapGesture { location in
                let inBox = location.applying(toView.inverted())
                if let hit = BodyGeometry.masks(side).first(where: { $0.path.contains(inBox) }) { onTap?(hit.group) }
            }
        }
        .aspectRatio(BodyGeometry.viewBox.width / BodyGeometry.viewBox.height, contentMode: .fit)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Self.accessibilitySummary(muscles))
    }

    private static let front = UIImage(named: "body-male-front") ?? UIImage()
    private static let back = UIImage(named: "body-male-back") ?? UIImage()
    static func image(_ side: BodySide) -> UIImage { side == .front ? front : back }

    /// Four steps like Strava's strength map: none, light, medium, full. Recovering muscles sit one step lower.
    static func intensity(_ m: Profile.Muscle?) -> Double {
        guard let m, m.load > 0.06 else { return 0 }
        let step: Double = m.load > 0.55 ? 1 : m.load > 0.3 ? 0.66 : 0.33
        return m.state == "fresh" ? step : step * 0.42
    }

    static func accessibilitySummary(_ muscles: [String: Profile.Muscle]) -> String {
        let loaded = muscles.values.filter { $0.load > 0.15 }.sorted { $0.load > $1.load }.map { BodyGeometry.names[$0.id] ?? $0.id }
        return loaded.isEmpty ? "All muscles recovered" : "Still loaded: " + loaded.joined(separator: ", ")
    }
}

struct SideToggle: View {
    @Binding var side: BodySide
    let change: (BodySide) -> Void
    var body: some View {
        HStack(spacing: 2) {
            ForEach([BodySide.front, .back], id: \.self) { s in
                Button { if s != side { change(s) } } label: {
                    Text(s.rawValue.capitalized)
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(side == s ? Theme.bg : Theme.muted)
                        .padding(.horizontal, 12).padding(.vertical, 6)
                        .background(side == s ? Theme.ink : .clear, in: Capsule())
                }
                .buttonStyle(.plain)
            }
        }
        .padding(3)
        .background(Theme.surface2, in: Capsule())
        .animation(.snappy, value: side)
    }
}

struct MuscleDetail: View {
    let muscle: Profile.Muscle
    var mode: BodyMode = .recovery
    var body: some View {
        if mode == .progress { progress } else { recovery }
    }

    private var progress: some View {
        let t = muscle.trend ?? "flat"
        let color = t == "up" ? BodyFigure.stronger : t == "down" ? BodyFigure.weaker : t == "none" ? BodyFigure.untrained : Theme.muted
        return HStack(alignment: .firstTextBaseline, spacing: 12) {
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    Text(BodyGeometry.names[muscle.id] ?? muscle.id).font(.system(size: 17, weight: .semibold)).foregroundStyle(Theme.ink)
                    if muscle.focus { MonoLabel(text: "goal", color: Theme.mind, size: 9.5) }
                }
                Text(muscle.trendNote ?? "").font(Theme.caption).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
            }
            Spacer()
            Stat(value: muscle.trendPct.map { String(format: "%+.1f%%", $0) } ?? "—",
                 label: t == "up" ? "stronger" : t == "down" ? "weaker" : t == "none" ? "not trained" : "holding", color: color)
        }
        .padding(14)
        .background(Theme.surface2.opacity(0.6), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
    }

    private var recovery: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    Text(BodyGeometry.names[muscle.id] ?? muscle.id)
                        .font(.system(size: 17, weight: .semibold))
                        .foregroundStyle(Theme.ink)
                    if muscle.focus { MonoLabel(text: "goal", color: Theme.mind, size: 9.5) }
                }
                Text(lastTrained)
                    .font(Theme.caption)
                    .foregroundStyle(Theme.muted)
            }
            Spacer()
            Stat(value: "\(muscle.recovery)%", label: "recovered", color: muscle.recovery < 60 ? Theme.load : Theme.ink)
            Stat(value: "\(muscle.weeklySets)", label: "sets / 7d", color: Theme.ink)
        }
        .padding(14)
        .background(Theme.surface2.opacity(0.6), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
    }

    private var lastTrained: String {
        guard let h = muscle.hoursSince else { return "Not trained in the last 10 days" }
        if h < 1 { return "Trained just now" }
        if h < 24 { return "Trained \(h) h ago" }
        return "Trained \(h / 24) d ago"
    }
}

struct Stat: View {
    let value: String
    let label: String
    let color: Color
    var body: some View {
        VStack(alignment: .trailing, spacing: 1) {
            Text(value).font(.system(size: 20, weight: .semibold, design: .rounded)).monospacedDigit().foregroundStyle(color)
            MonoLabel(text: label, size: 9)
        }
    }
}

struct LegendDot: View {
    let color: Color
    let label: String
    var dashed = false
    var body: some View {
        HStack(spacing: 6) {
            if dashed {
                RoundedRectangle(cornerRadius: 3).strokeBorder(color, style: StrokeStyle(lineWidth: 1.2, dash: [2, 2])).frame(width: 10, height: 10)
            } else {
                RoundedRectangle(cornerRadius: 3).fill(color).frame(width: 10, height: 10)
            }
            Text(label).font(.system(size: 11.5)).foregroundStyle(Theme.muted)
        }
    }
}
