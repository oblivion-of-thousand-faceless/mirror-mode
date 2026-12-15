import PhotosUI
import SwiftUI

struct Composer: View {
    @Binding var text: String
    @Binding var attachments: [LocalAttachment]
    let coaches: [Coach]
    let onSend: () -> Void

    @Environment(VoiceRecorder.self) private var recorder
    @State private var pickerItems: [PhotosPickerItem] = []
    @State private var showCamera = false
    @State private var showAttachMenu = false
    @FocusState private var focused: Bool

    private var hasContent: Bool { !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || !attachments.isEmpty }

    /// What follows the slash, tolerant of a space the keyboard may insert right after "/".
    private var slashBody: Substring? {
        guard text.hasPrefix("/") else { return nil }
        return text.dropFirst().drop(while: { $0 == " " })
    }

    /// "/gy" → matching coaches; nil when the slash list should be hidden.
    private var slashMatches: [Coach]? {
        guard let body = slashBody, !body.contains(" "), !body.contains("\n") else { return nil }
        let q = body.lowercased()
        return coaches.filter { $0.slug != "orchestrator" && (q.isEmpty || $0.slug.hasPrefix(q)) }
    }

    private var activeCoach: Coach? {
        guard let body = slashBody, let end = body.firstIndex(of: " ") else { return nil }
        let slug = body[..<end].lowercased()
        return coaches.first { $0.slug == slug }
    }

    var body: some View {
        VStack(spacing: 8) {
            if let matches = slashMatches, !matches.isEmpty {
                SlashList(coaches: matches) { slug in
                    text = "/\(slug) "
                }
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }
            if let c = activeCoach {
                HStack {
                    Text("talking to: \(c.title)")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(Theme.coachColor(c.color))
                        .padding(.horizontal, 10).padding(.vertical, 5)
                        .background(Theme.coachColor(c.color).opacity(0.15), in: Capsule())
                    Spacer()
                }
                .transition(.opacity)
            }
            if !attachments.isEmpty { AttachmentTray(attachments: $attachments) }

            if recorder.isRecording {
                RecordingBar(onCancel: { recorder.cancel() }, onSend: {
                    if let note = recorder.stop() {
                        attachments.append(note)
                        onSend()
                    }
                })
            } else {
                HStack(alignment: .bottom, spacing: 8) {
                    Menu {
                        if UIImagePickerController.isSourceTypeAvailable(.camera) {
                            Button("Camera", systemImage: "camera") { showCamera = true }
                        }
                        Button("Photos", systemImage: "photo.on.rectangle") { showAttachMenu = true }
                    } label: {
                        Image(systemName: "plus")
                            .font(.system(size: 17, weight: .semibold))
                            .foregroundStyle(Theme.muted)
                            .frame(width: 40, height: 40)
                            .background(Theme.surface, in: Circle())
                    }

                    TextField("Dump your day…", text: $text, axis: .vertical)
                        .font(Theme.body)
                        .foregroundStyle(Theme.ink)
                        .tint(Theme.load)
                        .lineLimit(1...6)
                        .autocorrectionDisabled(text.hasPrefix("/"))
                        .focused($focused)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 10)
                        .frame(minHeight: 44)
                        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 22, style: .continuous))

                    Button {
                        if hasContent { onSend() } else { Task { await recorder.start() } }
                    } label: {
                        Image(systemName: hasContent ? "arrow.up" : "mic.fill")
                            .font(.system(size: hasContent ? 19 : 20, weight: .bold))
                            .foregroundStyle(Color(hex: 0x2A1A02))
                            .frame(width: 48, height: 48)
                            .background(Theme.load, in: Circle())
                            .contentTransition(.symbolEffect(.replace))
                    }
                    .sensoryFeedback(.impact(weight: .medium), trigger: recorder.isRecording)
                    .accessibilityLabel(hasContent ? "Send" : "Record voice note")
                }
            }
        }
        .animation(.spring(duration: 0.3), value: slashMatches?.map(\.slug))
        .animation(.spring(duration: 0.3), value: recorder.isRecording)
        .animation(.spring(duration: 0.3), value: attachments.count)
        .photosPicker(isPresented: $showAttachMenu, selection: $pickerItems, maxSelectionCount: 6, matching: .images)
        .onChange(of: pickerItems) { _, items in
            Task {
                for item in items {
                    if let data = try? await item.loadTransferable(type: Data.self), let jpeg = ImageTools.prepare(data) {
                        attachments.append(LocalAttachment(kind: .photo, data: jpeg, mime: "image/jpeg"))
                    }
                }
                pickerItems = []
            }
        }
        .fullScreenCover(isPresented: $showCamera) {
            CameraPicker { data in
                if let jpeg = ImageTools.prepare(data) { attachments.append(LocalAttachment(kind: .photo, data: jpeg, mime: "image/jpeg")) }
            }
            .ignoresSafeArea()
        }
    }
}

struct SlashList: View {
    let coaches: [Coach]
    let pick: (String) -> Void
    var body: some View {
        VStack(spacing: 2) {
            ForEach(coaches) { c in
                Button { pick(c.slug) } label: {
                    SlashRow(badge: String(c.slug.prefix(1)).uppercased(), color: Theme.coachColor(c.color), title: "/\(c.slug)", subtitle: c.title)
                }
            }
        }
        .buttonStyle(.plain)
        .padding(6)
        .background(Theme.surface, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
    }
}

struct SlashRow: View {
    let badge: String
    let color: Color
    let title: String
    let subtitle: String
    var body: some View {
        HStack(spacing: 10) {
            Text(badge)
                .font(.system(size: 13, weight: .bold, design: .monospaced))
                .foregroundStyle(Theme.bg)
                .frame(width: 32, height: 32)
                .background(color, in: RoundedRectangle(cornerRadius: 9, style: .continuous))
            VStack(alignment: .leading, spacing: 1) {
                Text(title).font(.system(size: 14, weight: .semibold, design: .monospaced)).foregroundStyle(Theme.ink)
                Text(subtitle).font(.system(size: 12)).foregroundStyle(Theme.muted).lineLimit(1)
            }
            Spacer()
        }
        .padding(8)
        .contentShape(Rectangle())
    }
}

struct AttachmentTray: View {
    @Binding var attachments: [LocalAttachment]
    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(Array(attachments.enumerated()), id: \.offset) { i, a in
                    ZStack(alignment: .topTrailing) {
                        Group {
                            if a.kind == .photo, let img = UIImage(data: a.data) {
                                Image(uiImage: img).resizable().scaledToFill()
                            } else {
                                VStack(spacing: 4) {
                                    Image(systemName: "waveform").foregroundStyle(Theme.load)
                                    Text(formatDuration(a.duration)).font(Theme.label(10)).foregroundStyle(Theme.muted)
                                }
                                .frame(maxWidth: .infinity, maxHeight: .infinity)
                                .background(Theme.surface)
                            }
                        }
                        .frame(width: 64, height: 64)
                        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                        Button { attachments.remove(at: i) } label: {
                            Image(systemName: "xmark")
                                .font(.system(size: 9, weight: .heavy))
                                .foregroundStyle(Theme.ink)
                                .frame(width: 20, height: 20)
                                .background(Theme.surface2, in: Circle())
                        }
                        .offset(x: 6, y: -6)
                    }
                }
            }
            .padding(.top, 6)
            .padding(.trailing, 6)
        }
    }
}

struct RecordingBar: View {
    let onCancel: () -> Void
    let onSend: () -> Void
    @Environment(VoiceRecorder.self) private var recorder
    @State private var levels: [CGFloat] = Array(repeating: 0.1, count: 36)

    var body: some View {
        HStack(spacing: 10) {
            Button(action: onCancel) {
                Image(systemName: "xmark")
                    .font(.system(size: 15, weight: .bold))
                    .foregroundStyle(Theme.muted)
                    .frame(width: 40, height: 40)
                    .background(Theme.surface, in: Circle())
            }
            HStack(spacing: 8) {
                Circle().fill(Theme.surplus).frame(width: 8, height: 8)
                Text(formatDuration(recorder.elapsed))
                    .font(Theme.label(13))
                    .monospacedDigit()
                    .foregroundStyle(Theme.ink)
                HStack(spacing: 2) {
                    ForEach(levels.indices, id: \.self) { i in
                        Capsule().fill(Theme.load).frame(width: 3, height: 4 + levels[i] * 26)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .trailing)
                .clipped()
            }
            .padding(.horizontal, 14)
            .frame(height: 44)
            .background(Theme.surface, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
            Button(action: onSend) {
                Image(systemName: "arrow.up")
                    .font(.system(size: 19, weight: .bold))
                    .foregroundStyle(Color(hex: 0x2A1A02))
                    .frame(width: 48, height: 48)
                    .background(Theme.load, in: Circle())
                    .scaleEffect(1 + CGFloat(recorder.level) * 0.12)
                    .background(Circle().fill(Theme.load.opacity(0.25)).scaleEffect(1.1 + CGFloat(recorder.level) * 0.5))
            }
            .accessibilityLabel("Send voice note")
        }
        .onChange(of: recorder.elapsed) { _, _ in
            levels.removeFirst()
            levels.append(CGFloat(recorder.level))
        }
    }
}

enum ImageTools {
    /// Downscale to 1600 px on the long side and re-encode as JPEG, so uploads stay small.
    static func prepare(_ data: Data) -> Data? {
        guard let img = UIImage(data: data) else { return nil }
        let maxSide: CGFloat = 1600
        let scale = min(1, maxSide / max(img.size.width, img.size.height))
        let size = CGSize(width: img.size.width * scale, height: img.size.height * scale)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let out = UIGraphicsImageRenderer(size: size, format: format).image { _ in img.draw(in: CGRect(origin: .zero, size: size)) }
        return out.jpegData(compressionQuality: 0.82)
    }
}

struct CameraPicker: UIViewControllerRepresentable {
    let onPick: (Data) -> Void
    @Environment(\.dismiss) private var dismiss

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let c = UIImagePickerController()
        c.sourceType = .camera
        c.delegate = context.coordinator
        return c
    }
    func updateUIViewController(_ uiViewController: UIImagePickerController, context: Context) {}
    func makeCoordinator() -> Coordinator { Coordinator(self) }

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let parent: CameraPicker
        init(_ parent: CameraPicker) { self.parent = parent }
        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            if let img = info[.originalImage] as? UIImage, let d = img.jpegData(compressionQuality: 0.9) { parent.onPick(d) }
            parent.dismiss()
        }
        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { parent.dismiss() }
    }
}
