import AuthenticationServices
import CryptoKit
import SwiftUI

struct WelcomeView: View {
    @Environment(\.theme) private var theme
    @Environment(AppModel.self) private var app
    @State private var asking = false
    @ScaledMetric(relativeTo: .largeTitle) private var titleSize: CGFloat = 43
    @Environment(\.authorizationController) private var authorization
    @State private var document: LegalDocument?

    var body: some View {
        @Bindable var app = app
        GeometryReader { geo in
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    RisingMark()
                        .frame(width: min(geo.size.width * 0.62, geo.size.height * 0.32))
                        .frame(maxWidth: .infinity)
                        .padding(.top, geo.size.height * 0.08)
                    Spacer(minLength: 32)
                    Text("Just say it.")
                        .font(.system(size: titleSize, weight: .heavy)).tracking(-1)
                        .foregroundStyle(theme.ink)
                        .accessibilityAddTraits(.isHeader)
                    Text("Food, training, sleep, work. Tell Mirror once, and it plans the rest of your day around you.")
                        .font(.title3).foregroundStyle(theme.inkSoft).lineSpacing(3)
                        .padding(.top, 14)
                    VStack(spacing: 12) {
                        AppleButton(dark: theme.isDark) { Task { await signIn() } }
                            .id(theme.isDark)
                            .frame(height: 54)
                        #if DEBUG
                        Button { Task { await app.signInForDevelopment() } } label: {
                            Text("Continue on this Mac").font(.body.weight(.semibold)).foregroundStyle(theme.ink)
                                .frame(maxWidth: .infinity, minHeight: 54)
                                .background(theme.ink.opacity(0.09), in: Capsule())
                        }
                        .buttonStyle(PressStyle())
                        .accessibilityIdentifier("dev.signin")
                        #endif
                    }
                    .disabled(app.signingIn || asking)
                    .opacity(app.signingIn || asking ? 0.5 : 1)
                    .padding(.top, 32)
                    HStack(spacing: 18) {
                        Button("Privacy") { document = .privacy }
                        Button("Terms") { document = .terms }
                    }
                    .font(.footnote.weight(.semibold)).foregroundStyle(theme.inkSoft)
                    .frame(maxWidth: .infinity, minHeight: 44)
                    .padding(.top, 6)
                }
                .padding(.horizontal, 24)
                .frame(minHeight: geo.size.height)
            }
            .scrollBounceBehavior(.basedOnSize)
        }
        .sheet(item: $document) { LegalView(document: $0) }
        .alert("Could not sign in", isPresented: $app.signInFailed) { Button("OK", role: .cancel) {} } message: { Text("Check your connection and try again.") }
        .alert("Could not sign in", isPresented: $app.sessionNotStored) { Button("OK", role: .cancel) {} } message: { Text("This iPhone could not store your session safely. Try again, or restart the phone.") }
        .alert("Your old account is still being deleted", isPresented: $app.accountClosing) { Button("OK", role: .cancel) {} } message: { Text("Try again in a minute.") }
    }

    /// Every attempt starts with a new challenge from the server; a used or failed one is never sent again.
    private func signIn() async {
        guard !asking else { return }
        asking = true
        defer { asking = false }
        do {
            let nonce = try await app.challenge().nonce
            let request = ASAuthorizationAppleIDProvider().createRequest()
            request.requestedScopes = [.fullName]
            request.nonce = SHA256.hash(data: Data(nonce.utf8)).map { String(format: "%02x", $0) }.joined()
            guard case .appleID(let c) = try await authorization.performRequest(request),
                  let token = c.identityToken.flatMap({ String(data: $0, encoding: .utf8) }),
                  let code = c.authorizationCode.flatMap({ String(data: $0, encoding: .utf8) }) else { app.signInFailed = true; return }
            await app.signInWithApple(identityToken: token, authorizationCode: code, nonce: nonce, name: c.fullName?.givenName)
        } catch let e as ASAuthorizationError where e.code == .canceled {
        } catch { app.signInFailed = true }
    }
}

/// Apple's own button. The SwiftUI version builds its request at once and cannot wait for the server's challenge.
private struct AppleButton: UIViewRepresentable {
    let dark: Bool
    let action: () -> Void
    func makeUIView(context: Context) -> ASAuthorizationAppleIDButton {
        let b = ASAuthorizationAppleIDButton(type: .continue, style: dark ? .white : .black)
        b.cornerRadius = 27
        b.addTarget(context.coordinator, action: #selector(Coordinator.tap), for: .touchUpInside)
        return b
    }
    func updateUIView(_ view: ASAuthorizationAppleIDButton, context: Context) { context.coordinator.action = action }
    func makeCoordinator() -> Coordinator { Coordinator(action) }

    @MainActor final class Coordinator: NSObject {
        var action: () -> Void
        init(_ action: @escaping () -> Void) { self.action = action }
        @objc func tap() { action() }
    }
}

/// Shown after sign-in, because only the server knows which AI provider answers. Nothing is sent to it before "Agree".
struct ConsentView: View {
    @Environment(\.theme) private var theme
    @Environment(AppModel.self) private var app
    @State private var health = false
    @State private var busy = false
    @State private var failed = false
    @State private var document: LegalDocument?

    var body: some View {
        let provider = app.me?.aiProvider ?? ""
        let processors = app.me?.processors ?? []
        ScrollView {
            VStack(alignment: .leading, spacing: 26) {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Before we talk").font(.largeTitle.bold()).tracking(-0.6).foregroundStyle(theme.ink).accessibilityAddTraits(.isHeader)
                    Text("Mirror thinks with AI from \(provider). Here is what that means.").font(.title3).foregroundStyle(theme.inkSoft)
                }
                VStack(alignment: .leading, spacing: 22) {
                    ForEach(processors, id: \.self) { p in
                        switch p.purpose {
                        case .replies: point("text.bubble.fill", "\(p.name) writes the answers", "It gets your messages, photos and what Mirror remembers about you.")
                        case .voice: point("waveform", "\(p.name) turns voice into text", "It gets your voice notes. The text then goes to the AI.")
                        case .other: point("server.rack", "\(p.name) also processes your data", "Only to run Mirror for you.")
                        }
                    }
                    point("lock.fill", "Never for ads, never sold", "You can export or delete everything in the app at any time.")
                    point("cross.case.fill", "Not medical advice", "Mirror can be wrong. For pain, illness or an eating disorder, talk to a doctor.")
                }
                Toggle(isOn: $health) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Let the AI see my health data").font(.body.weight(.semibold)).foregroundStyle(theme.ink)
                        Text("Daily sleep, heart, steps and weight, if you connect Apple Health. Works without it too.").font(.subheadline).foregroundStyle(theme.inkSoft)
                    }
                }
                .tint(theme.accent)
                .padding(18)
                .tile()
                HStack(spacing: 18) {
                    Button("Privacy") { document = .privacy }
                    Button("Terms") { document = .terms }
                }
                .font(.subheadline.weight(.semibold)).foregroundStyle(theme.ink).frame(minHeight: 44)
            }
            .padding(.horizontal, 24).padding(.top, 48).padding(.bottom, 20)
        }
        .scrollEdgeEffectHidden(true)
        .fadingEdges(.bottom)
        .safeAreaInset(edge: .bottom) {
            VStack(spacing: 4) {
                PrimaryButton(title: "I'm 18 or older and I agree", busy: busy) {
                    Task { busy = true; failed = !(await app.setConsent(accepted: true, healthToAi: health)); busy = false }
                }
                .accessibilityIdentifier("consent.agree")
                Button("Not now") { Task { _ = await app.signOut() } }
                    .font(.body.weight(.semibold)).foregroundStyle(theme.inkSoft).frame(maxWidth: .infinity, minHeight: 44)
            }
            .padding(.horizontal, 24)
        }
        .sheet(item: $document) { LegalView(document: $0) }
        .alert("Could not save your choice", isPresented: $failed) { Button("OK", role: .cancel) {} } message: { Text("Check your connection and try again.") }
    }

    private func point(_ icon: String, _ title: LocalizedStringKey, _ text: LocalizedStringKey) -> some View {
        HStack(alignment: .top, spacing: 16) {
            Image(systemName: icon).font(.title3).foregroundStyle(theme.accent).frame(width: 30).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 4) {
                Text(title).font(.body.weight(.semibold)).foregroundStyle(theme.ink)
                Text(text).font(.subheadline).foregroundStyle(theme.inkSoft)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

enum LegalDocument: String, Identifiable {
    case privacy, terms
    var id: String { rawValue }
}

struct LegalView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.dismiss) private var dismiss
    let document: LegalDocument

    var body: some View {
        let theme = app.theme
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    switch document {
                    case .privacy:
                        block("What is stored", "Your messages, photos, voice notes, the entries Mirror makes from them, and daily values from Apple Health if you connect it.")
                        block("Who processes it", "Our server and the companies named on the consent screen: one writes the answers, one turns voice into text. Health data reaches the AI only while that switch is on.")
                        block("What never happens", "No advertising, no tracking across apps, no selling of data. Mirror reads Apple Health and never writes to it.")
                        block("Your control", "Export everything or delete your account in You, Privacy. Deletion removes all data from the server and cannot be undone.")
                    case .terms:
                        block("For adults", "Mirror Mode is for people aged 18 or older.")
                        block("A coach, not a doctor", "Mirror gives general suggestions about food, training, sleep and work. It does not diagnose or treat. Stop and get help if you feel pain, faint or unwell.")
                        block("AI makes mistakes", "Calories and other values from text or photos are estimates. Every saved entry is shown to you and can be undone.")
                        block("Your part", "Use your own judgement, and do not rely on Mirror in an emergency.")
                    }
                }
                .padding(24)
            }
            .background(theme.base)
            .navigationTitle(document == .privacy ? "Privacy" : "Terms")
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
        .tint(theme.accent)
        .preferredColorScheme(theme.isDark ? .dark : .light)
    }

    private func block(_ title: LocalizedStringKey, _ text: LocalizedStringKey) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).font(.headline).foregroundStyle(app.theme.ink)
            Text(text).foregroundStyle(app.theme.inkSoft)
        }
    }
}
