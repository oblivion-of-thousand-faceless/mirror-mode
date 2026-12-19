import SwiftUI

enum BodySide: String, CaseIterable { case front, back }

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
    private static let px2mm: CGFloat = 25.4 / 96

    struct Mask: Sendable { let side: BodySide; let group: String; let path: Path }

    static let masks: [Mask] = MuscleShapes.all.map { s in
        let t = CGAffineTransform(translationX: s.offsetX * px2mm, y: s.offsetY * px2mm)
        return Mask(side: s.view, group: s.group, path: SVGPath.parse(s.d).applying(t))
    }

    static func masks(_ side: BodySide) -> [Mask] { masks.filter { $0.side == side } }
}

extension Muscle {
    var name: String { Self.name(of: id) }

    static func name(of id: String) -> String {
        switch id {
        case "chest": String(localized: "Chest")
        case "shoulders": String(localized: "Shoulders")
        case "biceps": String(localized: "Biceps")
        case "triceps": String(localized: "Triceps")
        case "forearms": String(localized: "Forearms")
        case "traps": String(localized: "Traps")
        case "upper_back": String(localized: "Upper back")
        case "lats": String(localized: "Lats")
        case "lower_back": String(localized: "Lower back")
        case "abs": String(localized: "Abs")
        case "obliques": String(localized: "Obliques")
        case "glutes": String(localized: "Glutes")
        case "quads": String(localized: "Quads")
        case "hamstrings": String(localized: "Hamstrings")
        case "adductors": String(localized: "Adductors")
        case "calves": String(localized: "Calves")
        default: id.replacingOccurrences(of: "_", with: " ").capitalized
        }
    }
}

enum BodyMode: String, CaseIterable { case load, progress }

/// The anatomical figure. Load: how much training a muscle still carries.
/// Progress: where it gets stronger or weaker; muscles that hold stay plain.
struct BodyFigure: View {
    @Environment(\.theme) private var theme
    let side: BodySide
    let muscles: [String: Muscle]
    var selected: String?
    var mode: BodyMode = .load
    var onTap: ((String?) -> Void)?

    /// Colour and strength (0...1) of a muscle's tint in the current mode.
    private func tint(_ m: Muscle?) -> (Color, Double)? {
        guard let m else { return nil }
        switch mode {
        case .load:
            guard m.load >= 0.25 else { return nil }
            return (theme.accent, m.load > 0.75 ? 1 : m.load > 0.5 ? 0.72 : 0.42)
        case .progress:
            guard m.trend == .up || m.trend == .down, let pct = m.trendPct else { return nil }
            return (m.trend == .up ? theme.good : theme.caution, 0.45 + 0.55 * min(1, abs(pct) / 8))
        }
    }

    var body: some View {
        GeometryReader { geo in
            let scale = min(geo.size.width / BodyGeometry.viewBox.width, geo.size.height / BodyGeometry.viewBox.height)
            let size = CGSize(width: BodyGeometry.viewBox.width * scale, height: BodyGeometry.viewBox.height * scale)
            let origin = CGPoint(x: (geo.size.width - size.width) / 2, y: (geo.size.height - size.height) / 2)
            let toView = CGAffineTransform(scaleX: scale, y: scale).concatenating(CGAffineTransform(translationX: origin.x, y: origin.y))
            ZStack {
                Image(uiImage: Self.image(side))
                    .resizable().interpolation(.high)
                    .frame(width: size.width, height: size.height)
                    .colorMultiply(theme.figure)
                    .position(x: geo.size.width / 2, y: geo.size.height / 2)
                // Colour blended with the drawing, so the muscle fibres stay visible under the tint.
                Canvas { ctx, _ in
                    for mask in BodyGeometry.masks(side) {
                        guard let (c, i) = tint(muscles[mask.group]) else { continue }
                        ctx.fill(mask.path.applying(toView), with: .color(c.opacity(0.25 + 0.75 * i)))
                    }
                }
                .blendMode(.color)
                Canvas { ctx, _ in
                    for mask in BodyGeometry.masks(side) {
                        guard let (c, i) = tint(muscles[mask.group]) else { continue }
                        ctx.fill(mask.path.applying(toView), with: .color(c.opacity(0.55 * i)))
                    }
                }
                .blendMode(theme.isDark ? .overlay : .multiply)
                Canvas { ctx, _ in
                    for mask in BodyGeometry.masks(side) where mask.group == selected {
                        ctx.stroke(mask.path.applying(toView), with: .color(theme.ink), lineWidth: 1.8)
                    }
                }
            }
            .compositingGroup()
            .contentShape(Rectangle())
            .onTapGesture { location in
                let p = location.applying(toView.inverted())
                onTap?(BodyGeometry.masks(side).first { $0.path.contains(p) }?.group)
            }
        }
        .aspectRatio(BodyGeometry.viewBox.width / BodyGeometry.viewBox.height, contentMode: .fit)
        // VoiceOver finds every muscle where it is drawn.
        .accessibilityElement()
        .accessibilityLabel(summary)
        .accessibilityChildren {
            GeometryReader { geo in
                let scale = geo.size.height / BodyGeometry.viewBox.height
                ForEach(Self.zones[side] ?? [], id: \.group) { zone in
                    if let m = muscles[zone.group] {
                        Button(m.name) { onTap?(m.id) }
                            .accessibilityValue(value(m))
                            .accessibilityAddTraits(selected == m.id ? .isSelected : [])
                            .accessibilityIdentifier("muscle.\(m.id)")
                            .frame(width: zone.box.width * scale, height: zone.box.height * scale)
                            .position(x: zone.box.midX * scale, y: zone.box.midY * scale)
                    }
                }
            }
        }
    }

    private struct Zone { let group: String; let box: CGRect }
    private static let zones: [BodySide: [Zone]] = Dictionary(uniqueKeysWithValues: BodySide.allCases.map { side in
        var zones: [Zone] = []
        for m in BodyGeometry.masks(side) {
            let b = m.path.boundingRect
            if let i = zones.firstIndex(where: { $0.group == m.group }) { zones[i] = Zone(group: m.group, box: zones[i].box.union(b)) } else { zones.append(Zone(group: m.group, box: b)) }
        }
        // The drawing has no own shape for the adductors; they sit between the thighs.
        if side == .front, let q = zones.first(where: { $0.group == "quads" })?.box {
            zones.append(Zone(group: "adductors", box: q.insetBy(dx: q.width * 0.38, dy: q.height * 0.25)))
        }
        return (side, zones.sorted { ($0.box.minY, $0.box.minX) < ($1.box.minY, $1.box.minX) })
    })

    private func value(_ m: Muscle) -> String {
        switch mode {
        case .load: String(localized: "\(Int((m.load * 100).rounded()))% load left")
        case .progress: m.trendPct.map { String(localized: "\($0.formatted(.number.precision(.fractionLength(1)).sign(strategy: .always(includingZero: false))))% in a month") } ?? String(localized: "No comparison yet")
        }
    }

    private static let front = UIImage(named: "body-male-front") ?? UIImage()
    private static let back = UIImage(named: "body-male-back") ?? UIImage()
    private static func image(_ side: BodySide) -> UIImage { side == .front ? front : back }

    private var summary: String {
        let loaded = muscles.values.filter { $0.load > 0.3 }.sorted { $0.load > $1.load }.map(\.name)
        return loaded.isEmpty ? String(localized: "All muscles are fresh") : String(localized: "Still tired: \(loaded.formatted(.list(type: .and)))")
    }
}
