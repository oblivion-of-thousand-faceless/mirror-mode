import PhotosUI
import SwiftUI

/// The input is the navigation: Today and You sit on both sides of the field where you talk.
/// While you write or speak, the field takes the whole width.
struct BottomBar: View {
    @Environment(AppModel.self) private var app
    @Environment(\.theme) private var theme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dynamicTypeSize) private var typeSize
    let chat: ChatStore

    @FocusState private var focused: Bool
    @State private var picking = false
    @State private var camera = false
    @State private var picked: [PhotosPickerItem] = []
    @State private var preparing = 0
    @State private var photoFailed = false
    @State private var sent = 0

    private var hasText: Bool { !app.draftText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    private var canSend: Bool { hasText || !app.drafts.isEmpty }
    private var wide: Bool { app.tab == .coach && (focused || canSend || app.about != nil) }

    var body: some View {
        @Bindable var app = app
        VStack(spacing: 10) {
            switch app.recorder.state {
            case .recording: RecordingPanel().transition(.move(edge: .bottom).combined(with: .opacity))
            case .denied: MicDeniedPanel { focused = true }.transition(.move(edge: .bottom).combined(with: .opacity))
            case .idle:
                if app.tab == .coach {
                    if let about = app.about { AboutChip(about: about) }
                    if !app.drafts.isEmpty || preparing > 0 { DraftTray(preparing: preparing) }
                }
                if app.recorder.tooShort { Text("Too short. Tap, talk, then send.").font(.footnote).foregroundStyle(theme.inkSoft) }
                row
            }
        }
        .padding(.horizontal, 14)
        .padding(.top, 8)
        .padding(.bottom, 6)
        .dynamicTypeSize(...(wide ? DynamicTypeSize.accessibility2 : .xLarge)) // resting, it is a tab bar; writing, it grows
        .animation(reduceMotion ? nil : .spring(duration: 0.35), value: wide)
        .animation(reduceMotion ? nil : .spring(duration: 0.35), value: app.tab)
        .animation(reduceMotion ? nil : .spring(duration: 0.35), value: app.recorder.state)
        .animation(reduceMotion ? nil : .spring(duration: 0.3), value: app.drafts.count)
        .onChange(of: app.focusComposer) { _, _ in Task { focused = true } }
        .onChange(of: focused) { _, on in if on { app.tab = .coach } }
        .onChange(of: app.tab) { _, t in if t != .coach { focused = false } }
        .sensoryFeedback(.impact(weight: .light), trigger: sent)
        .photosPicker(isPresented: $picking, selection: $picked, maxSelectionCount: max(1, 4 - app.drafts.count), matching: .images)
        .onChange(of: picked) { _, items in
            guard !items.isEmpty else { return }
            picked = []
            Task { for item in items { await add { try? await item.loadTransferable(type: Data.self) } } }
        }
        .fullScreenCover(isPresented: $camera) {
            CameraPicker { data in Task { await add { data } } }.ignoresSafeArea()
        }
        .alert("This photo could not be read", isPresented: $photoFailed) { Button("OK", role: .cancel) {} }
    }

    private func add(_ load: () async -> Data?) async {
        guard app.drafts.count + preparing < 4 else { return }
        preparing += 1
        defer { preparing -= 1 }
        if let data = await load(), let draft = await ImageTools.prepare(data) { app.drafts.append(draft) } else { photoFailed = true }
    }

    private var row: some View {
        HStack(alignment: .bottom, spacing: 8) {
            if !wide { tabButton(.today, "Today", "sun.horizon.fill") }
            field
            if !wide { tabButton(.you, "You", "figure.arms.open") }
        }
    }

    private func tabButton(_ tab: AppModel.Tab, _ title: LocalizedStringKey, _ icon: String) -> some View {
        let on = app.tab == tab
        return Button { app.tab = tab } label: {
            VStack(spacing: 3) {
                Image(systemName: icon).font(.system(size: 19, weight: .semibold)).frame(height: 22)
                Text(title).font(.caption2.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.7)
            }
            .foregroundStyle(on ? theme.accent : theme.inkSoft)
            .frame(width: 60, height: 56)
            .contentShape(Rectangle())
        }
        .buttonStyle(PressStyle())
        .accessibilityIdentifier("tab.\(tab.rawValue)")
        .accessibilityAddTraits(on ? [.isSelected] : [])
        .transition(.opacity.combined(with: .scale(scale: 0.8)))
    }

    private var field: some View {
        @Bindable var app = app
        return HStack(alignment: .bottom, spacing: 2) {
            if app.tab == .coach {
                Menu {
                    Button("Photos", systemImage: "photo.on.rectangle") { picking = true }
                    if UIImagePickerController.isSourceTypeAvailable(.camera) {
                        Button("Camera", systemImage: "camera") { camera = true }
                    }
                } label: {
                    Image(systemName: "plus").font(.system(size: 18, weight: .semibold)).foregroundStyle(theme.ink)
                        .frame(width: 44, height: 44).contentShape(Rectangle())
                }
                .disabled(app.drafts.count >= 4)
                .accessibilityLabel("Add a photo")
            } else {
                Button { app.tab = .coach } label: {
                    MirrorMark(active: chat.working != nil).frame(width: 26, height: 26).frame(width: 44, height: 44).contentShape(Rectangle())
                }
                .accessibilityLabel("Coach")
                .accessibilityIdentifier("tab.coach")
            }
            TextField(app.tab == .coach ? "Message" : "Talk to Mirror", text: $app.draftText,
                      prompt: Text(app.tab == .coach ? "Message" : "Talk to Mirror").foregroundStyle(theme.inkSoft), axis: .vertical)
                .font(.body)
                .foregroundStyle(theme.ink)
                .lineLimit(wide ? 1...6 : 1...1)
                .focused($focused)
                .padding(.vertical, 11)
                .frame(minHeight: 44)
                .accessibilityIdentifier("composer")
            Button {
                if canSend { sent += 1; app.send() } else { focused = false; app.record() }
            } label: {
                Image(systemName: canSend ? "arrow.up" : "mic.fill")
                    .font(.system(size: 18, weight: .bold))
                    .contentTransition(.symbolEffect(.replace))
                    .foregroundStyle(theme.accentInk)
                    .frame(width: 44, height: 44)
                    .background(theme.accentFill, in: Circle())
            }
            .buttonStyle(PressStyle())
            .accessibilityLabel(canSend ? "Send" : "Record a voice note")
            .accessibilityIdentifier(canSend ? "send" : "mic")
        }
        .padding(6)
        .background(theme.surfaceRaised, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
        .overlay { RoundedRectangle(cornerRadius: 28, style: .continuous).strokeBorder(theme.stroke, lineWidth: 1) }
        .shadow(color: .black.opacity(theme.isDark ? 0.35 : 0.08), radius: 18, y: 8)
    }
}

/// What the next message is about, with one-tap questions.
private struct AboutChip: View {
    @Environment(AppModel.self) private var app
    @Environment(\.theme) private var theme
    let about: AskContext
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ScrollView(.horizontal) {
                HStack(spacing: 8) {
                    ForEach(about.prompts, id: \.self) { p in
                        Button { app.send(p) } label: {
                            Text(p).font(.subheadline.weight(.medium)).foregroundStyle(theme.ink)
                                .padding(.horizontal, 14).frame(minHeight: 44)
                                .background(theme.surfaceRaised, in: Capsule())
                                .overlay { Capsule().strokeBorder(theme.stroke) }
                        }
                        .buttonStyle(PressStyle())
                    }
                }
            }
            .scrollIndicators(.hidden)
            .scrollClipDisabled()
            HStack(spacing: 4) {
                Text("About: \(about.title)").font(.footnote.weight(.semibold)).foregroundStyle(theme.accent).lineLimit(1)
                Button { app.about = nil } label: {
                    Image(systemName: "xmark").font(.caption2.weight(.bold)).foregroundStyle(theme.inkSoft).frame(width: 44, height: 30).contentShape(Rectangle())
                }
                .accessibilityLabel("Remove topic")
                Spacer()
            }
            .padding(.leading, 10)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .transition(.move(edge: .bottom).combined(with: .opacity))
    }
}

private struct DraftTray: View {
    @Environment(AppModel.self) private var app
    @Environment(\.theme) private var theme
    let preparing: Int
    var body: some View {
        HStack(spacing: 10) {
            ForEach(app.drafts) { d in
                DraftThumb(data: d.data)
                    .overlay(alignment: .topTrailing) {
                        Button { app.drafts.removeAll { $0.id == d.id } } label: {
                            Image(systemName: "xmark.circle.fill").font(.title3).symbolRenderingMode(.palette).foregroundStyle(.white, .black.opacity(0.65))
                                .frame(width: 44, height: 44, alignment: .topTrailing).contentShape(Rectangle())
                        }
                        .padding(4)
                        .accessibilityLabel("Remove photo")
                    }
            }
            ForEach(0..<preparing, id: \.self) { _ in
                RoundedRectangle(cornerRadius: 16, style: .continuous).fill(theme.surfaceRaised).frame(width: 76, height: 76).overlay { ProgressView() }
            }
            Spacer(minLength: 0)
        }
    }
}

private struct DraftThumb: View {
    let data: Data
    @State private var image: UIImage?
    var body: some View {
        Color.clear.frame(width: 76, height: 76)
            .overlay { if let image { Image(uiImage: image).resizable().scaledToFill() } }
            .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
            .task { image = await UIImage(data: data)?.byPreparingThumbnail(ofSize: CGSize(width: 240, height: 240)) }
            .accessibilityLabel("Photo")
    }
}

private struct RecordingPanel: View {
    @Environment(AppModel.self) private var app
    @Environment(\.theme) private var theme
    var body: some View {
        let r = app.recorder
        VStack(spacing: 14) {
            Text(Format.clock(r.elapsed)).numeral(44).foregroundStyle(theme.ink).contentTransition(.numericText())
                .accessibilityLabel("Recording, \(Format.clock(r.elapsed))")
            LiveWave(levels: r.levels).frame(height: 52)
            HStack {
                Button { r.cancel() } label: {
                    Text("Cancel").font(.body.weight(.semibold)).foregroundStyle(theme.ink).padding(.horizontal, 22).frame(minHeight: 52)
                        .background(theme.ink.opacity(0.10), in: Capsule())
                }
                .accessibilityIdentifier("record.cancel")
                Spacer()
                Button { app.sendRecording() } label: {
                    Label("Send", systemImage: "arrow.up").font(.body.weight(.bold)).foregroundStyle(theme.accentInk).padding(.horizontal, 26).frame(minHeight: 52)
                        .background(theme.accentFill, in: Capsule())
                }
                .accessibilityIdentifier("record.send")
            }
            .buttonStyle(PressStyle())
        }
        .padding(18)
        .background(theme.surfaceRaised, in: RoundedRectangle(cornerRadius: 34, style: .continuous))
        .overlay { RoundedRectangle(cornerRadius: 34, style: .continuous).strokeBorder(theme.stroke) }
        .sensoryFeedback(.impact(weight: .medium), trigger: r.state)
        .onChange(of: r.elapsed) { _, t in if t >= VoiceRecorder.maxLength { app.sendRecording() } }
    }
}

/// Newest sound on the right, older sound fades to the left.
private struct LiveWave: View {
    @Environment(\.theme) private var theme
    let levels: [Double]
    var body: some View {
        Canvas { ctx, size in
            let step = 6.0, n = Int(size.width / step)
            let tail = Array(levels.suffix(n))
            for i in 0..<n {
                let v = i < n - tail.count ? 0 : tail[i - (n - tail.count)]
                let h = max(3, v * size.height)
                let x = Double(i) * step + step / 2
                let bar = Path(roundedRect: CGRect(x: x - 1.6, y: (size.height - h) / 2, width: 3.2, height: h), cornerRadius: 1.6)
                ctx.fill(bar, with: .color(theme.accent.opacity(v == 0 ? 0.18 : 0.25 + 0.75 * Double(i) / Double(n))))
            }
        }
        .accessibilityHidden(true)
    }
}

private struct MicDeniedPanel: View {
    @Environment(AppModel.self) private var app
    @Environment(\.theme) private var theme
    @Environment(\.openURL) private var openURL
    let type: () -> Void
    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("The microphone is off for Mirror Mode").font(.headline).foregroundStyle(theme.ink)
            Text("Turn it on in Settings to send voice notes. Typing works just as well.").font(.subheadline).foregroundStyle(theme.inkSoft)
            HStack(spacing: 10) {
                Button { app.recorder.dismissDenied(); type() } label: {
                    Text("Type instead").font(.body.weight(.semibold)).foregroundStyle(theme.ink).frame(maxWidth: .infinity, minHeight: 50).background(theme.ink.opacity(0.10), in: Capsule())
                }
                Button { app.recorder.dismissDenied(); if let u = URL(string: UIApplication.openSettingsURLString) { openURL(u) } } label: {
                    Text("Open Settings").font(.body.weight(.semibold)).foregroundStyle(theme.accentInk).frame(maxWidth: .infinity, minHeight: 50).background(theme.accentFill, in: Capsule())
                }
            }
            .buttonStyle(PressStyle())
        }
        .padding(18)
        .background(theme.surfaceRaised, in: RoundedRectangle(cornerRadius: 34, style: .continuous))
        .overlay { RoundedRectangle(cornerRadius: 34, style: .continuous).strokeBorder(theme.stroke) }
    }
}
