import SwiftUI

struct PhotoRef: Identifiable, Hashable { let key: String; var id: String { key } }

struct MessageRow: View {
    @Environment(\.theme) private var theme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let item: ChatItem
    let chat: ChatStore
    let open: (PhotoRef) -> Void

    private var m: Message { item.message }

    var body: some View {
        Group {
            if m.role == .user { mine } else { mirror }
        }
        .transition(reduceMotion ? .opacity : .move(edge: .bottom).combined(with: .opacity))
    }

    // MARK: You

    private var mine: some View {
        VStack(alignment: .trailing, spacing: 6) {
            let photos = m.attachments.filter { $0.kind == .photo }
            if !photos.isEmpty { PhotoGroup(photos: photos, media: chat.media, open: open) }
            ForEach(m.attachments.filter { $0.kind == .audio }, id: \.key) { a in
                VoiceBubble(attachment: a, transcript: m.transcript, media: chat.media)
            }
            if !m.text.isEmpty {
                Text(m.text).font(.body).foregroundStyle(theme.ink).textSelection(.enabled)
                    .padding(.horizontal, 16).padding(.vertical, 11)
                    .background(theme.surfaceRaised, in: bubble)
                    .overlay { bubble.strokeBorder(theme.stroke) }
            }
            delivery
        }
        .frame(maxWidth: .infinity, alignment: .trailing)
        .padding(.leading, 52)
        .opacity(item.delivery == .delivered ? 1 : 0.82)
    }

    private var bubble: some InsettableShape {
        UnevenRoundedRectangle(topLeadingRadius: 22, bottomLeadingRadius: 22, bottomTrailingRadius: 8, topTrailingRadius: 22, style: .continuous)
    }

    @ViewBuilder
    private var delivery: some View {
        switch item.delivery {
        case .delivered:
            if m.status == .error { problem(Text("Mirror could not process this."), discard: false) }
        case .sending: EmptyView()
        case .waiting:
            Label("Will be sent when you are online", systemImage: "clock").font(.footnote).foregroundStyle(theme.inkSoft)
        case .failed(let f):
            switch f {
            case .limit(let at):
                problem(at.map { Text("That is all for today. Mirror is back at \($0.formatted(date: .omitted, time: .shortened)).") } ?? Text("That is all for today."), discard: true)
            case .tooLarge: problem(Text("This is too big to send."), discard: true)
            case .rejected: problem(Text("This could not be sent."), discard: true)
            }
        }
    }

    private func problem(_ text: Text, discard: Bool) -> some View {
        VStack(alignment: .trailing, spacing: 0) {
            text.font(.footnote).foregroundStyle(theme.risk).multilineTextAlignment(.trailing)
            HStack(spacing: 20) {
                if discard { Button("Remove") { Task { await chat.discard(item.id) } }.foregroundStyle(theme.inkSoft) }
                Button("Try again") { Task { await chat.retry(item) } }.foregroundStyle(theme.accent)
            }
            .font(.footnote.weight(.semibold)).frame(minHeight: 44)
        }
    }

    // MARK: Mirror

    private var mirror: some View {
        VStack(alignment: .leading, spacing: 12) {
            // What was saved arrives first and stays first: the text comes below, so nothing moves under the finger.
            if !m.receipts.isEmpty { ReceiptCard(receipts: m.receipts, chat: chat) }
            if !m.text.isEmpty {
                Text(Self.rich(m.text)).font(.body).lineSpacing(3).foregroundStyle(theme.ink).textSelection(.enabled).padding(.trailing, 28)
            }
            if m.status == .working || m.status == .queued {
                ActivityLine(text: m.activity ?? String(localized: "Thinking"))
            }
            if m.status == .error {
                if m.text.isEmpty { Text("Something went wrong on our side.").foregroundStyle(theme.inkSoft) }
                if m.replyTo != nil { Button("Try again") { Task { await chat.retry(item) } }.font(.subheadline.weight(.semibold)).foregroundStyle(theme.accent).frame(minHeight: 44) }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    static func rich(_ s: String) -> AttributedString {
        (try? AttributedString(markdown: s, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(s)
    }
}

/// What Mirror is doing right now, in one live line.
private struct ActivityLine: View {
    @Environment(\.theme) private var theme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let text: String
    @State private var bright = false
    var body: some View {
        HStack(spacing: 11) {
            MirrorMark(active: true).frame(width: 24)
            Text(text).font(.body.weight(.medium)).foregroundStyle(theme.inkSoft).opacity(bright || reduceMotion ? 1 : 0.62)
                .contentTransition(.opacity)
                .animation(.easeInOut(duration: 0.25), value: text)
        }
        .onAppear { if !reduceMotion { withAnimation(.easeInOut(duration: 1).repeatForever()) { bright = true } } }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.updatesFrequently)
        .accessibilityIdentifier("activity")
    }
}

// MARK: Receipts

private struct ReceiptCard: View {
    @Environment(\.theme) private var theme
    @Environment(\.dynamicTypeSize) private var typeSize
    let receipts: [Receipt]
    let chat: ChatStore
    var body: some View {
        VStack(spacing: 0) {
            ForEach(Array(receipts.enumerated()), id: \.element.id) { i, r in
                if i > 0 { Rectangle().fill(theme.stroke).frame(height: 1).padding(.leading, 60) }
                row(r)
            }
        }
        .tile(radius: 20)
    }

    private func row(_ r: Receipt) -> some View {
        let large = typeSize.isAccessibilitySize
        let layout = large ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8)) : AnyLayout(HStackLayout(alignment: (r.detail?.count ?? 0) > 70 ? .top : .center, spacing: 12))
        return layout {
            Image(systemName: r.undone ? "arrow.uturn.backward" : r.area.icon)
                .font(.system(size: 15, weight: .semibold))
                .foregroundStyle(r.undone ? theme.inkSoft : theme.accent)
                .frame(width: 34, height: 34)
                .background((r.undone ? theme.ink : theme.accent).opacity(0.14), in: RoundedRectangle(cornerRadius: 11, style: .continuous))
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(r.title).font(.subheadline.weight(.semibold)).foregroundStyle(r.undone ? theme.inkSoft : theme.ink).strikethrough(r.undone)
                if r.undone { Text("Removed").font(.subheadline).foregroundStyle(theme.inkSoft) } else if let d = r.detail { Text(d).font(.subheadline).foregroundStyle(theme.inkSoft) }
            }
            .accessibilityElement(children: .combine)
            if !large { Spacer(minLength: 0) }
            if r.undoable, !r.undone {
                Button { Task { await chat.undo(r) } } label: {
                    Group { if chat.undoing.contains(r.id) { ProgressView() } else { Text("Undo") } }
                        .font(.subheadline.weight(.semibold)).foregroundStyle(theme.inkSoft).fixedSize().frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
                }
                .buttonStyle(PressStyle())
                .accessibilityLabel("Undo \(r.title)")
                .accessibilityIdentifier("undo")
            }
        }
        .padding(.leading, 13).padding(.trailing, 15).padding(.vertical, 9)
        .frame(maxWidth: .infinity, alignment: .leading)
        .animation(.easeInOut(duration: 0.2), value: r.undone)
    }
}

// MARK: Media

private struct PhotoGroup: View {
    let photos: [Attachment]
    let media: MediaStore
    let open: (PhotoRef) -> Void
    var body: some View {
        let side: CGFloat = photos.count == 1 ? 232 : 124
        LazyVGrid(columns: Array(repeating: GridItem(.fixed(side), spacing: 6), count: photos.count == 1 ? 1 : 2), alignment: .trailing, spacing: 6) {
            ForEach(photos, id: \.key) { p in
                Button { open(PhotoRef(key: p.key)) } label: {
                    RemotePhoto(key: p.key, media: media, pixels: side * 3).frame(width: side, height: side)
                        .clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
                }
                .buttonStyle(PressStyle())
                .accessibilityLabel("Photo")
                .accessibilityHint("Opens full screen")
            }
        }
        .fixedSize()
    }
}

struct RemotePhoto: View {
    @Environment(\.theme) private var theme
    let key: String
    let media: MediaStore
    var pixels: CGFloat = 700
    var fit = false
    @State private var image: UIImage?
    @State private var failed = false
    var body: some View {
        Color.clear
            .overlay {
                if let image {
                    Image(uiImage: image).resizable().aspectRatio(contentMode: fit ? .fit : .fill).transition(.opacity)
                } else {
                    ZStack {
                        if !fit { theme.surfaceRaised }
                        if failed { Image(systemName: "photo").foregroundStyle(theme.inkSoft) } else { ProgressView() }
                    }
                }
            }
            .clipped()
            .contentShape(Rectangle())
            .task(id: key) {
                guard let data = try? await media.data(for: key), let full = UIImage(data: data) else { failed = true; return }
                let k = min(1, pixels / max(1, min(full.size.width, full.size.height)))
                image = await full.byPreparingThumbnail(ofSize: CGSize(width: full.size.width * k, height: full.size.height * k)) ?? full
            }
    }
}

private struct VoiceBubble: View {
    @Environment(\.theme) private var theme
    @Environment(AppModel.self) private var app
    let attachment: Attachment
    let transcript: String?
    let media: MediaStore
    @State private var peaks: [Double]?

    var body: some View {
        let playing = app.player.playingId == attachment.key
        VStack(alignment: .leading, spacing: 10) {
            Button { Task { if let d = try? await media.data(for: attachment.key) { app.player.toggle(id: attachment.key, data: d) } } } label: {
                HStack(spacing: 12) {
                    Image(systemName: playing ? "pause.fill" : "play.fill").font(.system(size: 15, weight: .bold)).foregroundStyle(theme.accentInk)
                        .frame(width: 38, height: 38).background(theme.accentFill, in: Circle())
                    HStack(spacing: 2.5) {
                        ForEach(0..<30, id: \.self) { i in
                            let v = peaks.map { $0[i] } ?? 0.12
                            Capsule().fill(playing && Double(i) / 30 <= app.player.progress ? theme.accent : theme.ink.opacity(0.45)).frame(width: 2.5, height: max(3, v * 26))
                        }
                    }
                    .frame(height: 28)
                    if let d = attachment.durationSec { Text(Format.clock(d)).numeral(17, weight: .semibold).foregroundStyle(theme.inkSoft) }
                }
                .frame(minHeight: 44)
                .contentShape(Rectangle())
            }
            .buttonStyle(PressStyle())
            .accessibilityLabel(playing ? "Stop voice note" : "Play voice note")
            if let transcript, !transcript.isEmpty {
                Text(transcript).font(.body).foregroundStyle(theme.ink).textSelection(.enabled)
            }
        }
        .padding(.horizontal, 12).padding(.vertical, transcript == nil ? 6 : 10)
        .padding(.bottom, transcript == nil ? 0 : 3)
        .background(theme.surfaceRaised, in: UnevenRoundedRectangle(topLeadingRadius: 22, bottomLeadingRadius: 22, bottomTrailingRadius: 8, topTrailingRadius: 22, style: .continuous))
        .overlay { UnevenRoundedRectangle(topLeadingRadius: 22, bottomLeadingRadius: 22, bottomTrailingRadius: 8, topTrailingRadius: 22, style: .continuous).strokeBorder(theme.stroke) }
        .task(id: attachment.key) {
            if let d = try? await media.data(for: attachment.key) { peaks = await Waveform.peaks(d, count: 30) }
        }
    }
}

struct PhotoViewer: View {
    @Environment(\.dismiss) private var dismiss
    let ref: PhotoRef
    let media: MediaStore
    @State private var zoom = 1.0
    @State private var base = 1.0
    @State private var offset = CGSize.zero
    @State private var start = CGSize.zero

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea().opacity(zoom > 1 ? 1 : max(0.4, 1 - abs(offset.height) / 500))
            RemotePhoto(key: ref.key, media: media, pixels: 1600, fit: true)
                .scaleEffect(zoom).offset(offset)
                .gesture(MagnifyGesture().onChanged { zoom = min(5, max(1, base * $0.magnification)) }.onEnded { _ in base = zoom; if zoom == 1 { reset() } })
                .simultaneousGesture(DragGesture().onChanged { offset = CGSize(width: zoom > 1 ? start.width + $0.translation.width : 0, height: start.height + $0.translation.height) }
                    .onEnded { v in if zoom <= 1 { if abs(v.translation.height) > 120 { dismiss() } else { withAnimation(.spring(duration: 0.3)) { reset() } } } else { start = offset } })
                .onTapGesture(count: 2) { withAnimation(.spring(duration: 0.3)) { if zoom > 1 { reset() } else { zoom = 2.5; base = 2.5 } } }
                .accessibilityLabel("Photo")
        }
        .overlay(alignment: .topTrailing) {
            Button { dismiss() } label: {
                Image(systemName: "xmark").font(.body.weight(.bold)).foregroundStyle(.white).frame(width: 44, height: 44).background(.white.opacity(0.18), in: Circle())
            }
            .padding(16).accessibilityLabel("Close")
        }
        .presentationBackground(.clear)
        .accessibilityAction(.escape) { dismiss() }
    }

    private func reset() { zoom = 1; base = 1; offset = .zero; start = .zero }
}
