import SwiftUI

/// Everything the agents go by. Nothing is edited here: a line that is wrong is tapped and talked about.
struct KnownView: View {
    @Environment(\.theme) private var theme
    let dashboard: Dashboard

    var body: some View {
        let k = dashboard.known
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                VStack(alignment: .leading, spacing: 8) {
                    Text("What I go by").font(.largeTitle.bold()).tracking(-0.7).foregroundStyle(theme.ink).accessibilityAddTraits(.isHeader)
                    Text("Your plans are built on this. If something is wrong, tap it and tell me.").foregroundStyle(theme.inkSoft)
                }
                .padding(.bottom, 8)
                if let k, !k.isEmpty { lines(k) } else if k == nil, dashboard.failed {
                    Text("This could not be loaded. It comes back when you are online.").foregroundStyle(theme.inkSoft)
                } else if k != nil {
                    Text("Nothing yet. Tell me a little about yourself.").foregroundStyle(theme.inkSoft)
                    SayThis(sentence: String(localized: "I like short sessions in the evening and I don't eat fish"))
                } else { ProgressView().frame(maxWidth: .infinity, minHeight: 120) }
            }
            .padding(.horizontal, 20).padding(.top, 4).padding(.bottom, 24)
        }
        .refreshable { await dashboard.refresh() }
        .accessibilityIdentifier("known.root")
    }

    @ViewBuilder private func lines(_ k: Known) -> some View {
        if !k.noticed.isEmpty {
            SectionTitle("What I've noticed")
            ForEach(k.noticed) { NoticedCard(finding: $0) }
            Text("From the last 28 days. Days you said nothing about are not counted.").font(.footnote).foregroundStyle(theme.inkSoft).padding(.horizontal, 4)
        }
        if k.paused {
            Text("Health sharing is off, so nothing here comes from your health data.").font(.footnote).foregroundStyle(theme.inkSoft).padding(.horizontal, 4)
        }
        if !k.limits.isEmpty {
            SectionTitle("Right now").padding(.top, 20)
            FactList(facts: k.limits)
        }
        if !k.said.isEmpty {
            SectionTitle("What you told me").padding(.top, 20)
            // The server sends them in a good order; each area keeps the place of its first line.
            ForEach(k.said.reduce(into: [Area]()) { if !$0.contains($1.area) { $0.append($1.area) } }, id: \.self) { area in
                FactList(facts: k.said.filter { $0.area == area }, area: area)
            }
        }
        if !k.remembered.isEmpty {
            SectionTitle("Small things I keep in mind").padding(.top, 20)
            FactList(facts: k.remembered)
        }
    }
}

/// The way in from You: the findings themselves, not a menu entry.
struct KnownTile: View {
    @Environment(\.theme) private var theme
    let known: Known
    @ScaledMetric(relativeTo: .body) private var iconWidth: CGFloat = 26
    var body: some View {
        NavigationLink(value: YouRoute.known) {
            VStack(alignment: .leading, spacing: 14) {
                HStack {
                    Text(known.noticed.isEmpty ? "What I go by" : "What I've noticed").font(.subheadline.weight(.semibold)).foregroundStyle(theme.inkSoft)
                    Spacer(minLength: 8)
                    Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(theme.inkSoft.opacity(0.7)).accessibilityHidden(true)
                }
                ForEach(known.noticed.prefix(2)) { n in
                    HStack(alignment: .firstTextBaseline, spacing: 12) {
                        Image(systemName: n.area.icon).font(.body.weight(.medium)).foregroundStyle(theme.accent).frame(width: iconWidth).accessibilityHidden(true)
                        VStack(alignment: .leading, spacing: 1) {
                            Text(n.area.name).font(.footnote).foregroundStyle(theme.inkSoft)
                            Text(n.text).font(.title3.weight(.semibold)).foregroundStyle(theme.ink)
                        }
                    }
                }
                if known.factCount > 0 { Text("Things you told me: \(known.factCount)").font(.subheadline).foregroundStyle(theme.inkSoft) }
            }
            .multilineTextAlignment(.leading)
            .padding(18).frame(maxWidth: .infinity, alignment: .leading).tile()
        }
        .buttonStyle(PressStyle())
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("you.known")
    }
}

private struct NoticedCard: View {
    @Environment(\.theme) private var theme
    @Environment(AppModel.self) private var app
    let finding: Known.Noticed
    var body: some View {
        Button { app.ask(finding.ask) } label: {
            VStack(alignment: .leading, spacing: 14) {
                HStack(spacing: 8) {
                    Image(systemName: finding.area.icon).font(.footnote.weight(.semibold)).foregroundStyle(theme.accent).accessibilityHidden(true)
                    Text(finding.area.name).font(.subheadline.weight(.semibold)).foregroundStyle(theme.inkSoft)
                    Spacer(minLength: 0)
                    AskGlyph()
                }
                Text(finding.text).font(.title2.bold()).tracking(-0.3).foregroundStyle(theme.ink)
                if !finding.parts.isEmpty {
                    VStack(alignment: .leading, spacing: 12) { ForEach(finding.parts, id: \.label) { PartRow(part: $0) } }
                }
                ForEach(finding.notes, id: \.self) { Text($0).font(.subheadline).foregroundStyle(theme.inkSoft) }
            }
            .multilineTextAlignment(.leading)
            .padding(18).frame(maxWidth: .infinity, alignment: .leading).tile()
        }
        .buttonStyle(PressStyle())
        .accessibilityElement(children: .combine)
        .accessibilityHint(Text("Ask about this"))
        .accessibilityIdentifier(finding.ref)
    }
}

/// One mark for each planned time, so a share of three never looks as certain as one of twenty.
private struct PartRow: View {
    @Environment(\.theme) private var theme
    let part: Known.Part
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                Text(part.label).foregroundStyle(theme.ink)
                Spacer(minLength: 8)
                Text("\(part.done) of \(part.of) done").monospacedDigit().foregroundStyle(theme.inkSoft).lineLimit(1).fixedSize()
            }
            .font(.subheadline)
            PartMarks(part: part)
        }
    }
}

struct PartMarks: View {
    @Environment(\.theme) private var theme
    let part: Known.Part
    var width: CGFloat = 26
    var height: CGFloat = 7
    var body: some View {
        HStack(spacing: 3) {
            ForEach(0..<part.marks.all, id: \.self) { i in
                Capsule().fill(i < part.marks.lit ? AnyShapeStyle(theme.accent) : AnyShapeStyle(theme.ink.opacity(0.13))).frame(maxWidth: width).frame(height: height)
            }
            Spacer(minLength: 0)
        }
        .accessibilityHidden(true)
    }
}

private struct FactList: View {
    @Environment(\.theme) private var theme
    @Environment(AppModel.self) private var app
    let facts: [Known.Fact]
    var area: Area?
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let area {
                HStack(spacing: 8) {
                    Image(systemName: area.icon).font(.footnote.weight(.semibold)).accessibilityHidden(true)
                    Text(area.name).font(.subheadline.weight(.semibold))
                }
                .foregroundStyle(theme.inkSoft).padding(.horizontal, 18).padding(.top, 16).padding(.bottom, 4)
                .accessibilityElement(children: .combine).accessibilityAddTraits(.isHeader)
            }
            ForEach(facts) { f in
                if f.id != facts.first?.id { Rectangle().fill(theme.stroke).frame(height: 1).padding(.leading, 18) }
                Button { app.ask(f.ask) } label: {
                    HStack(alignment: .firstTextBaseline, spacing: 12) {
                        VStack(alignment: .leading, spacing: 2) {
                            if let l = f.label { Text(l).font(.footnote).foregroundStyle(theme.inkSoft) }
                            Text(f.text).foregroundStyle(theme.ink)
                            if let d = f.detail { Text(d.prefix(1).uppercased() + d.dropFirst()).font(.footnote).foregroundStyle(theme.inkSoft) }
                        }
                        Spacer(minLength: 0)
                        AskGlyph()
                    }
                    .multilineTextAlignment(.leading)
                    .padding(.horizontal, 18).padding(.vertical, 12).frame(maxWidth: .infinity, minHeight: 52, alignment: .leading)
                    .contentShape(Rectangle())
                }
                .buttonStyle(PressStyle())
                .accessibilityElement(children: .combine)
                .accessibilityHint(Text("Ask about this"))
                .accessibilityIdentifier("fact.\(f.ref.prefix { $0 != "~" })")
            }
        }
        .tile()
    }
}

extension Known.Part {
    /// One mark each, as long as they can be told apart; beyond that the share.
    var marks: (lit: Int, all: Int) {
        let most = 28
        return of <= most ? (done, max(of, 1)) : (Int((Double(done) / Double(of) * Double(most)).rounded()), most)
    }
}

extension Known.Noticed {
    var ask: AskContext {
        AskContext(title: "\(area.name): \(text)", about: About(topic: .known, ref: ref),
                   prompts: [String(localized: "That's not right"), String(localized: "Count this from scratch"), String(localized: "How do you know?")])
    }
}

extension Known.Fact {
    /// A limit ends when the person says how it is now, never by being switched off.
    var isLimit: Bool { ref.hasPrefix("c_") || ref.hasPrefix("profile.limits") }
    var ask: AskContext {
        let prompts = isLimit ? [String(localized: "This no longer holds"), String(localized: "It's still the same"), String(localized: "What does it change?")]
            : droppable ? [String(localized: "That's not right"), String(localized: "Don't use this any more"), String(localized: "How do you know?")]
            : [String(localized: "That's not right"), String(localized: "What does it change?")]
        return AskContext(title: text, about: About(topic: .known, ref: ref), prompts: prompts)
    }
}
