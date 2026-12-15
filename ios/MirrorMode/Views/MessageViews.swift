import SwiftUI

// MARK: - One row in the chat

struct MessageRow: View {
    let message: ChatMessage
    @Environment(ChatStore.self) private var store

    var body: some View {
        if message.isUser {
            UserMessageView(message: message)
        } else {
            CoachMessageView(message: message, coach: store.coach(message.coach))
        }
    }
}

// MARK: - Your message

struct UserMessageView: View {
    let message: ChatMessage
    @Environment(ChatStore.self) private var store

    private var photos: [PhotoSource] {
        if let local = store.local[message.id] {
            return local.filter { $0.kind == .photo }.map { .data($0.data) }
        }
        return message.attachments.filter { $0.kind == "photo" }.compactMap { a in store.api.map { .url($0.mediaURL(a.url)) } }
    }

    private var voice: (data: Data?, url: URL?, duration: TimeInterval)? {
        if let a = store.local[message.id]?.first(where: { $0.kind == .audio }) { return (a.data, nil, a.duration) }
        if let a = message.attachments.first(where: { $0.kind == "audio" }), let api = store.api {
            return (nil, api.mediaURL(a.url), a.durationSec ?? 0)
        }
        return nil
    }

    var body: some View {
        VStack(alignment: .trailing, spacing: 6) {
            if !photos.isEmpty { PhotoStrip(photos: photos) }
            if let v = voice {
                VoiceBubble(id: message.id, data: v.data, url: v.url, duration: v.duration, transcript: message.transcript)
            }
            if !message.text.isEmpty {
                Text(message.text)
                    .font(Theme.body)
                    .foregroundStyle(Theme.ink)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .background(Theme.userBubble, in: UnevenRoundedRectangle(cornerRadii: .init(topLeading: 20, bottomLeading: 20, bottomTrailing: 6, topTrailing: 20)))
                    .textSelection(.enabled)
            }
            if message.status == "sending" {
                MonoLabel(text: "sending")
            } else if message.status == "failed" {
                Button { store.retry(message.id) } label: {
                    MonoLabel(text: "not sent · tap to retry", color: Theme.surplus)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .trailing)
        .padding(.leading, 48)
    }
}

enum PhotoSource: Hashable {
    case data(Data)
    case url(URL)
}

struct PhotoStrip: View {
    let photos: [PhotoSource]
    var body: some View {
        HStack(spacing: 6) {
            ForEach(Array(photos.enumerated()), id: \.offset) { _, p in
                Group {
                    switch p {
                    case .data(let d):
                        if let img = UIImage(data: d) { Image(uiImage: img).resizable().scaledToFill() }
                    case .url(let u):
                        AsyncImage(url: u) { img in img.resizable().scaledToFill() } placeholder: { Theme.surface2 }
                    }
                }
                .frame(width: photos.count == 1 ? 180 : 88, height: photos.count == 1 ? 180 : 88)
                .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
            }
        }
    }
}

struct VoiceBubble: View {
    let id: String
    let data: Data?
    let url: URL?
    let duration: TimeInterval
    let transcript: String?
    @Environment(VoicePlayer.self) private var player
    @State private var loaded: Data?

    private var playing: Bool { player.playingId == id }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 10) {
                Button {
                    Task {
                        if let d = data ?? loaded { player.toggle(id: id, data: d); return }
                        if let url, let (d, _) = try? await URLSession.shared.data(from: url) {
                            loaded = d
                            player.toggle(id: id, data: d)
                        }
                    }
                } label: {
                    Image(systemName: playing ? "pause.fill" : "play.fill")
                        .font(.system(size: 13, weight: .bold))
                        .foregroundStyle(Theme.userBubble)
                        .frame(width: 30, height: 30)
                        .background(Theme.ink, in: Circle())
                }
                WaveformBars(seed: id, progress: playing ? player.progress : 0)
                    .frame(height: 24)
                Text(formatDuration(duration))
                    .font(Theme.label(11))
                    .monospacedDigit()
                    .foregroundStyle(Theme.ink.opacity(0.7))
            }
            if let transcript, !transcript.isEmpty {
                Text(transcript)
                    .font(Theme.caption)
                    .foregroundStyle(Theme.ink.opacity(0.75))
                    .textSelection(.enabled)
            } else {
                HStack(spacing: 6) {
                    ProgressView().controlSize(.mini).tint(Theme.muted)
                    MonoLabel(text: "transcribing")
                }
            }
        }
        .padding(12)
        .frame(width: 270, alignment: .leading)
        .background(Theme.userBubble, in: UnevenRoundedRectangle(cornerRadii: .init(topLeading: 20, bottomLeading: 20, bottomTrailing: 6, topTrailing: 20)))
    }
}

/// Deterministic pseudo-waveform per message, filled up to the play position.
struct WaveformBars: View {
    let seed: String
    var progress: Double = 0
    var body: some View {
        GeometryReader { geo in
            let count = max(Int(geo.size.width / 5), 8)
            let heights = Self.heights(seed: seed, count: count)
            HStack(alignment: .center, spacing: 2) {
                ForEach(0..<count, id: \.self) { i in
                    Capsule()
                        .fill(Double(i) / Double(count) < progress ? Theme.ink : Theme.ink.opacity(0.4))
                        .frame(width: 3, height: max(4, geo.size.height * heights[i]))
                }
            }
            .frame(maxHeight: .infinity)
        }
    }
    static func heights(seed: String, count: Int) -> [CGFloat] {
        var h = UInt64(truncatingIfNeeded: seed.hashValue == 0 ? 7 : abs(seed.utf8.reduce(5381) { ($0 &* 33) &+ Int($1) }))
        return (0..<count).map { _ in
            h = h &* 6364136223846793005 &+ 1442695040888963407
            return 0.25 + CGFloat((h >> 33) % 1000) / 1000 * 0.75
        }
    }
}

func formatDuration(_ t: TimeInterval) -> String {
    let s = Int(t.rounded())
    return String(format: "%d:%02d", s / 60, s % 60)
}

// MARK: - Coach reply with live processing

struct CoachMessageView: View {
    let message: ChatMessage
    let coach: Coach?

    /// Inline markdown (bold, italics, code) while keeping line breaks.
    static func rich(_ s: String) -> AttributedString {
        let cleaned = phoneFriendly(s)
        return (try? AttributedString(markdown: cleaned, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(cleaned)
    }

    /// Markdown tables and list dashes become plain lines: "Lat pulldown · 4 × 8–10 · 55 · 2 min".
    static func phoneFriendly(_ s: String) -> String {
        var out: [String] = []
        var header = true
        for raw in s.components(separatedBy: "\n") {
            let line = raw.trimmingCharacters(in: .whitespaces)
            if line.hasPrefix("|") {
                let cells = line.split(separator: "|").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
                if cells.allSatisfy({ $0.allSatisfy { "-:".contains($0) } }) { continue }
                if header { header = false; continue } // drop the column titles
                out.append(cells.joined(separator: " · "))
            } else {
                header = true
                if line.hasPrefix("- ") { out.append("· " + line.dropFirst(2)) }
                else if line.hasPrefix("#") { out.append("**" + line.drop(while: { $0 == "#" || $0 == " " }) + "**") }
                else { out.append(raw) }
            }
        }
        return out.joined(separator: "\n")
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if !message.steps.isEmpty {
                ProcessingCard(message: message)
            } else if message.isWorking {
                ThinkingDots()
            }
            if !message.text.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    MonoLabel(text: coach?.title ?? (message.coach ?? "orchestrator"), color: Theme.coachColor(coach?.color))
                    Text(Self.rich(message.text))
                        .font(Theme.body)
                        .foregroundStyle(message.status == "error" ? Theme.surplus : Theme.ink)
                        .monospacedDigit()
                        .textSelection(.enabled)
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 11)
                .background(Theme.surface, in: UnevenRoundedRectangle(cornerRadii: .init(topLeading: 20, bottomLeading: 6, bottomTrailing: 20, topTrailing: 20)))
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.trailing, 32)
    }
}

struct ProcessingCard: View {
    let message: ChatMessage
    @State private var expanded = false
    @State private var now = Date()
    private let tick = Timer.publish(every: 1, on: .main, in: .common).autoconnect()

    private var working: Bool { message.isWorking }
    private var elapsed: Int { Int((working ? now : message.updated).timeIntervalSince(message.created)) }
    private var failed: Bool { message.status == "error" }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Button {
                if !working { withAnimation(.spring(duration: 0.3)) { expanded.toggle() } }
            } label: {
                HStack {
                    MonoLabel(text: working ? "processing" : failed ? "failed" : message.steps.count == 1 ? "1 step" : "\(message.steps.count) steps", color: failed ? Theme.surplus : Theme.muted)
                    Spacer()
                    Text("\(elapsed) s")
                        .font(Theme.label(11))
                        .monospacedDigit()
                        .foregroundStyle(Theme.muted)
                    if !working {
                        Image(systemName: "chevron.down")
                            .font(.system(size: 10, weight: .semibold))
                            .foregroundStyle(Theme.muted)
                            .rotationEffect(.degrees(expanded ? 180 : 0))
                    }
                }
            }
            .buttonStyle(.plain)

            if working || expanded {
                VStack(alignment: .leading, spacing: 7) {
                    ForEach(message.steps) { step in
                        StepRow(step: step)
                            .transition(.asymmetric(insertion: .move(edge: .top).combined(with: .opacity), removal: .opacity))
                    }
                }
            }
        }
        .padding(12)
        .frame(maxWidth: 300, alignment: .leading)
        .background(Theme.bg, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(Theme.line, lineWidth: 1))
        .onReceive(tick) { now = $0 }
        .animation(.spring(duration: 0.35), value: message.steps)
        .sensoryFeedback(.success, trigger: message.status == "done")
    }
}

struct StepRow: View {
    let step: Step
    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 9) {
            Group {
                switch step.state {
                case "running": Spinner()
                case "error": Image(systemName: "xmark").font(.system(size: 8, weight: .heavy)).foregroundStyle(Theme.bg).frame(width: 14, height: 14).background(Theme.surplus, in: Circle())
                default: Image(systemName: "checkmark").font(.system(size: 8, weight: .heavy)).foregroundStyle(Theme.bg).frame(width: 14, height: 14).background(Theme.deficit, in: Circle())
                }
            }
            .frame(width: 14, height: 14)
            .alignmentGuide(.firstTextBaseline) { $0[VerticalAlignment.center] + 4 }
            VStack(alignment: .leading, spacing: 2) {
                Text(step.label)
                    .font(Theme.caption)
                    .foregroundStyle(step.state == "running" ? Theme.ink : Theme.ink.opacity(0.85))
                if let d = step.detail, !d.isEmpty {
                    Text(d)
                        .font(.system(size: 11.5))
                        .foregroundStyle(Theme.muted)
                        .lineLimit(2)
                }
            }
        }
    }
}

struct Spinner: View {
    @State private var spin = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    var body: some View {
        Circle()
            .trim(from: 0.15, to: 1)
            .stroke(Theme.load, style: StrokeStyle(lineWidth: 2, lineCap: .round))
            .frame(width: 12, height: 12)
            .rotationEffect(.degrees(spin ? 360 : 0))
            .onAppear {
                guard !reduceMotion else { return }
                withAnimation(.linear(duration: 0.9).repeatForever(autoreverses: false)) { spin = true }
            }
    }
}

struct ThinkingDots: View {
    @State private var phase = 0.0
    var body: some View {
        HStack(spacing: 5) {
            ForEach(0..<3) { i in
                Circle().fill(Theme.muted).frame(width: 6, height: 6)
                    .opacity(0.3 + 0.7 * abs(sin(phase + Double(i) * 0.6)))
            }
        }
        .padding(.horizontal, 14).padding(.vertical, 12)
        .background(Theme.surface, in: Capsule())
        .onAppear { withAnimation(.linear(duration: 1.2).repeatForever(autoreverses: false)) { phase = .pi } }
    }
}
