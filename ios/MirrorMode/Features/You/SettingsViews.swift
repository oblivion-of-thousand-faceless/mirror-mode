import AuthenticationServices
import SwiftUI
import UIKit

// MARK: Appearance

struct AppearanceView: View {
    @Environment(\.theme) private var theme
    @Environment(AppModel.self) private var app
    @Environment(\.dynamicTypeSize) private var typeSize
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 14, alignment: .top), count: typeSize.isAccessibilitySize ? 1 : 2), spacing: 22) {
                    ForEach(ThemeID.allCases) { id in
                        let t = Theme.all[id] ?? .ember
                        let on = app.themeID == id
                        Button { withAnimation(.easeInOut(duration: 0.35)) { app.choose(id) } } label: {
                            VStack(alignment: .leading, spacing: 10) {
                                ThemePreview().environment(\.theme, t)
                                    .clipShape(RoundedRectangle(cornerRadius: 26, style: .continuous))
                                    .padding(4)
                                    .overlay { RoundedRectangle(cornerRadius: 30, style: .continuous).strokeBorder(on ? theme.accent : theme.stroke, lineWidth: on ? 2.5 : 1) }
                                HStack(alignment: .top) {
                                    VStack(alignment: .leading, spacing: 1) {
                                        Text(t.name).font(.body.weight(.semibold)).foregroundStyle(theme.ink)
                                        Text(t.feeling).font(.footnote).foregroundStyle(theme.inkSoft).multilineTextAlignment(.leading)
                                    }
                                    Spacer(minLength: 0)
                                    if on { Image(systemName: "checkmark.circle.fill").foregroundStyle(theme.accent) }
                                }
                                .padding(.horizontal, 6)
                            }
                        }
                        .buttonStyle(PressStyle())
                        .accessibilityElement(children: .combine)
                        .accessibilityAddTraits(on ? .isSelected : [])
                        .accessibilityIdentifier("theme.\(id.rawValue)")
                    }
                }
                Text("You can also just say “make it lighter”.").font(.subheadline).foregroundStyle(theme.inkSoft)
            }
            .padding(20)
        }
        .navigationTitle("Appearance")
        .sensoryFeedback(.selection, trigger: app.themeID)
    }
}

/// A small live version of Today in another theme.
private struct ThemePreview: View {
    @Environment(\.theme) private var theme
    var body: some View {
        ZStack(alignment: .topLeading) {
            Backdrop(strength: 0.7)
            VStack(alignment: .leading, spacing: 7) {
                Capsule().fill(theme.ink).frame(width: 96, height: 9)
                Capsule().fill(theme.ink).frame(width: 62, height: 9)
                Capsule().fill(theme.inkSoft).frame(width: 108, height: 4).padding(.top, 3)
                RoundedRectangle(cornerRadius: 12, style: .continuous).fill(theme.accentFill).frame(height: 62)
                    .overlay(alignment: .bottomLeading) { Text(verbatim: "11:00").font(.system(size: 21, weight: .bold).width(.condensed)).foregroundStyle(theme.accentInk).padding(9) }
                    .padding(.top, 7)
                HStack(spacing: 7) {
                    RoundedRectangle(cornerRadius: 11, style: .continuous).fill(theme.surface).overlay { TickDial(value: 0.78).padding(9) }
                    RoundedRectangle(cornerRadius: 11, style: .continuous).fill(theme.surface).overlay(alignment: .bottom) { SegmentBar(value: 0.6, count: 5, height: 6).padding(10) }
                }
                .frame(height: 56)
            }
            .padding(13).padding(.top, 5)
        }
        .frame(height: 196)
        .dynamicTypeSize(.large)
        .accessibilityHidden(true)
    }
}

// MARK: Health

struct HealthView: View {
    @Environment(\.theme) private var theme
    @Environment(AppModel.self) private var app
    let person: Person
    @State private var busy = false

    var body: some View {
        @Bindable var app = app
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                VStack(alignment: .leading, spacing: 10) {
                    Text(app.healthEnabled ? "Apple Health is connected" : "Let your phone do the counting").font(.largeTitle.bold()).tracking(-0.6).foregroundStyle(theme.ink)
                    Text("Sleep, heart, steps, weight and workouts come in by themselves. Mirror only reads and never writes.").foregroundStyle(theme.inkSoft)
                }
                if !HealthSync.isAvailable {
                    Text("Apple Health is not available on this device.").foregroundStyle(theme.caution)
                } else if app.healthEnabled {
                    VStack(alignment: .leading, spacing: 14) {
                        if let last = app.lastHealthSync { Text("Last synced \(last.formatted(.relative(presentation: .named)))").foregroundStyle(theme.ink) } else { Text("No data has arrived yet.").foregroundStyle(theme.ink) }
                        Text("If something is missing, check Settings, Apps, Health, Data Access. iOS does not tell apps what you turned off.").font(.subheadline).foregroundStyle(theme.inkSoft)
                        Button { Task { busy = true; await app.syncHealth(); busy = false } } label: {
                            ZStack { Text("Sync now").opacity(busy ? 0 : 1); if busy { ProgressView() } }
                                .font(.body.weight(.semibold)).foregroundStyle(theme.ink).padding(.horizontal, 20).frame(minHeight: 48).background(theme.ink.opacity(0.10), in: Capsule())
                        }
                    }
                    .padding(18).frame(maxWidth: .infinity, alignment: .leading).tile()
                } else {
                    PrimaryButton(title: "Connect Apple Health", busy: busy) { Task { busy = true; await app.connectHealth(); busy = false } }
                    Text("Everything works without it too. Then just tell Mirror how you slept.").font(.subheadline).foregroundStyle(theme.inkSoft)
                }
                if app.me?.features.whoop == true { WhoopRow(api: person.api) }
                HealthToAIToggle()
            }
            .padding(20)
        }
        .navigationTitle("Health data")
        .task { if app.healthEnabled, !app.options.demo { app.lastHealthSync = await person.health.lastSync } }
    }
}

struct HealthToAIToggle: View {
    @Environment(\.theme) private var theme
    @Environment(AppModel.self) private var app
    @State private var failed = false
    var body: some View {
        Toggle(isOn: Binding(get: { app.me?.consent.healthToAi ?? false }, set: { on in Task { failed = !(await app.setConsent(accepted: true, healthToAi: on)) } })) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Let the AI see my health data").font(.body.weight(.semibold)).foregroundStyle(theme.ink)
                Text(app.me?.consent.healthToAi == true ? "\(app.me?.aiProvider ?? "AI") can use your daily sleep, heart, steps and weight for advice." : "\(app.me?.aiProvider ?? "AI") gets only what you say. The numbers stay visible to you.").font(.subheadline).foregroundStyle(theme.inkSoft)
            }
        }
        .tint(theme.accent).padding(18).tile()
        .alert("Could not save your choice", isPresented: $failed) { Button("OK", role: .cancel) {} } message: { Text("Check your connection and try again.") }
    }
}

/// Exists only while the server says the feature is on.
private struct WhoopRow: View {
    @Environment(\.theme) private var theme
    @Environment(\.webAuthenticationSession) private var webAuth
    let api: any MirrorAPI
    @State private var connected: Bool?
    @State private var busy = false
    @State private var failed = false
    var body: some View {
        HStack {
            VStack(alignment: .leading, spacing: 3) {
                Text(verbatim: "WHOOP").font(.body.weight(.semibold)).foregroundStyle(theme.ink)
                Text(connected == true ? "Connected" : "Not connected").font(.subheadline).foregroundStyle(theme.inkSoft)
            }
            Spacer()
            if connected == nil || busy { ProgressView() } else {
                Button(connected == true ? "Disconnect" : "Connect") { Task { await toggle() } }.font(.body.weight(.semibold)).foregroundStyle(theme.accent).frame(minHeight: 44)
            }
        }
        .padding(18).tile()
        .task { await reload() }
        .alert("WHOOP did not connect", isPresented: $failed) { Button("OK", role: .cancel) {} } message: { Text("Check your connection and try again.") }
    }
    private func reload() async { connected = (try? await api.connections())?.connections.first { $0.id == "whoop" }?.connected ?? false }
    private func toggle() async {
        busy = true
        defer { busy = false }
        do {
            if connected == true { try await api.disconnectWhoop() } else {
                _ = try await webAuth.authenticate(using: try await api.startWhoop(), callbackURLScheme: "mirrormode")
            }
        } catch let e as ASWebAuthenticationSessionError where e.code == .canceledLogin {} catch { failed = true }
        await reload()
    }
}

// MARK: Notifications

struct NotificationsView: View {
    @Environment(\.theme) private var theme
    @Environment(AppModel.self) private var app
    @Environment(\.openURL) private var openURL
    @AppStorage(Reminders.morningKey) private var morning = false
    @AppStorage(Reminders.eveningKey) private var evening = false
    @State private var denied = false

    var body: some View {
        let sleep = app.person?.dashboard.today?.sleep
        let t = Reminders.times(wake: sleep?.wake, bedtime: sleep?.bedtime)
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Two a day, at most").font(.largeTitle.bold()).tracking(-0.6).foregroundStyle(theme.ink)
                    Text("Quiet, useful and only if you want them. The time follows your sleep.").foregroundStyle(theme.inkSoft)
                }
                VStack(spacing: 0) {
                    row("Morning", "Your day is ready", t.morning, $morning)
                    Rectangle().fill(theme.stroke).frame(height: 1).padding(.leading, 18)
                    row("Evening", "Say how it went, tomorrow gets planned", t.evening, $evening)
                }
                .tile()
                if denied {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Notifications are off for Mirror Mode in Settings.").font(.subheadline).foregroundStyle(theme.caution)
                        Button("Open Settings") { if let u = URL(string: UIApplication.openNotificationSettingsURLString) { openURL(u) } }.font(.body.weight(.semibold)).foregroundStyle(theme.accent).frame(minHeight: 44)
                    }
                }
            }
            .padding(20)
        }
        .navigationTitle("Notifications")
        .task { denied = await Reminders.isDenied() }
    }

    private func row(_ title: LocalizedStringKey, _ text: LocalizedStringKey, _ time: Int, _ value: Binding<Bool>) -> some View {
        Toggle(isOn: Binding(get: { value.wrappedValue }, set: { on in
            Task {
                if on, !(await Reminders.requestPermission()) { denied = true; value.wrappedValue = false; return }
                value.wrappedValue = on
                await app.rescheduleReminders()
            }
        })) {
            VStack(alignment: .leading, spacing: 3) {
                HStack(alignment: .firstTextBaseline, spacing: 10) {
                    Text(title).font(.body.weight(.semibold)).foregroundStyle(theme.ink)
                    Text(ClockTime.display(ClockTime.string(time))).numeral(19, weight: .semibold).foregroundStyle(theme.accent)
                }
                Text(text).font(.subheadline).foregroundStyle(theme.inkSoft)
            }
        }
        .tint(theme.accent).padding(18)
    }
}

// MARK: Privacy

struct PrivacyView: View {
    @Environment(\.theme) private var theme
    @Environment(AppModel.self) private var app
    let person: Person
    @State private var exporting = false
    @State private var export: ExportFile?
    @State private var confirmDelete = false
    @State private var deleting = false
    @State private var failed = false
    @State private var document: LegalDocument?

    struct ExportFile: Identifiable { let url: URL; var id: URL { url } }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                VStack(alignment: .leading, spacing: 10) {
                    Text("It's your data").font(.largeTitle.bold()).tracking(-0.6).foregroundStyle(theme.ink)
                    Text("Mirror answers with AI from \(app.me?.aiProvider ?? "AI"). It gets your messages, photos, voice notes and what Mirror remembers about you.").foregroundStyle(theme.inkSoft)
                    if let d = app.me?.consent.acceptedAt { Text("You agreed on \(d.formatted(date: .long, time: .omitted)).").font(.subheadline).foregroundStyle(theme.inkSoft) }
                }
                HealthToAIToggle()
                VStack(spacing: 0) {
                    Button { Task { await runExport() } } label: {
                        SettingsRow(title: "Export everything", icon: "square.and.arrow.up", detail: exporting ? Text("Preparing") : nil, chevron: false)
                    }
                    .disabled(exporting)
                    Rectangle().fill(theme.stroke).frame(height: 1).padding(.leading, 56)
                    Button { document = .privacy } label: { SettingsRow(title: "Privacy", icon: "doc.text") }
                    Rectangle().fill(theme.stroke).frame(height: 1).padding(.leading, 56)
                    Button { document = .terms } label: { SettingsRow(title: "Terms", icon: "doc.text") }
                }
                .buttonStyle(PressStyle()).tile()
                Button { confirmDelete = true } label: {
                    Text(deleting ? "Deleting" : "Delete account and all data").font(.body.weight(.semibold)).foregroundStyle(theme.risk).frame(maxWidth: .infinity, minHeight: 50)
                }
                .disabled(deleting)
                .accessibilityIdentifier("delete.account")
            }
            .padding(20)
        }
        .navigationTitle("Privacy")
        .sheet(item: $export) { ShareSheet(url: $0.url).presentationDetents([.medium, .large]) }
        .sheet(item: $document) { LegalView(document: $0) }
        .alert("Delete everything?", isPresented: $confirmDelete) {
            Button("Delete", role: .destructive) { Task { deleting = true; failed = !(await app.deleteAccount()); deleting = false } }
            Button("Cancel", role: .cancel) {}
        } message: { Text("Your account, messages, photos, plans and history are removed from the server and this phone. This cannot be undone.") }
        .alert("That did not work", isPresented: $failed) { Button("OK", role: .cancel) {} } message: { Text("Check your connection and try again.") }
    }

    private func runExport() async {
        exporting = true
        defer { exporting = false }
        do {
            let data = try await person.api.export()
            let url = URL.temporaryDirectory.appending(path: "mirror-mode-\(Day.today).json")
            try data.write(to: url, options: [.atomic, .completeFileProtection])
            export = ExportFile(url: url)
        } catch { failed = true }
    }
}

private struct ShareSheet: UIViewControllerRepresentable {
    let url: URL
    func makeUIViewController(context: Context) -> UIActivityViewController {
        let c = UIActivityViewController(activityItems: [url], applicationActivities: nil)
        c.completionWithItemsHandler = { [url] _, _, _, _ in try? FileManager.default.removeItem(at: url) }
        return c
    }
    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}

// MARK: About

struct AboutView: View {
    @Environment(\.theme) private var theme
    private var version: String {
        let i = Bundle.main.infoDictionary
        return "\(i?["CFBundleShortVersionString"] as? String ?? "") (\(i?["CFBundleVersion"] as? String ?? ""))"
    }
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                MirrorMark(level: 0.1, active: true).frame(width: 120).frame(maxWidth: .infinity).padding(.vertical, 24)
                Text(verbatim: "Mirror Mode").font(.largeTitle.bold()).tracking(-0.6).foregroundStyle(theme.ink)
                Text("One place to talk, one look at your day. A coach for people who do not want to fill in forms.").font(.title3).foregroundStyle(theme.inkSoft)
                Text("Not medical advice. Numbers from text and photos are estimates.").font(.subheadline).foregroundStyle(theme.inkSoft)
                Text("Version \(version)").font(.subheadline).foregroundStyle(theme.inkSoft)
                VStack(alignment: .leading, spacing: 4) {
                    Text("Body illustration").font(.headline).foregroundStyle(theme.ink)
                    Text(verbatim: Self.licence).font(.footnote).foregroundStyle(theme.inkSoft)
                }
                .padding(.top, 10)
            }
            .padding(20)
        }
        .navigationTitle("About")
    }
    private static let licence: String = {
        guard let u = Bundle.main.url(forResource: "LICENSE-js-rich-body-highlighter", withExtension: "txt"), let s = try? String(contentsOf: u, encoding: .utf8) else { return "MIT" }
        // Hard line breaks of the file look broken on a phone; paragraphs stay.
        return s.components(separatedBy: "\n\n").map { $0.replacingOccurrences(of: "\n", with: " ") }.joined(separator: "\n\n")
    }()
}
