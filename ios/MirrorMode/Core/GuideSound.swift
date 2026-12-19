import AVFoundation
import Observation
import SwiftUI

/// The only voice of a guided session: a short tone, or spoken words when the person wants them.
@MainActor
@Observable
final class GuideSound: NSObject, AVSpeechSynthesizerDelegate {
    /// Words are on by themselves only with headphones on a wire: Bluetooth can also be a loudspeaker in the room. Otherwise they need a tap, every time anew.
    private(set) var speaks = false
    @ObservationIgnored private let synthesizer = AVSpeechSynthesizer()
    @ObservationIgnored private let voice = AVSpeechSynthesisVoice(language: Bundle.main.preferredLocalizations.first == "uk" ? "uk-UA" : "en-US")
    @ObservationIgnored private var tone: AVAudioPlayer?
    @ObservationIgnored private var release: Task<Void, Never>?
    @ObservationIgnored private var holdsAudio = false
    @ObservationIgnored private var running = false

    private static let refused = "guide.voice.off"
    var canSpeak: Bool { voice != nil }

    override init() {
        super.init()
        synthesizer.delegate = self
        NotificationCenter.default.addObserver(forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main) { [weak self] n in
            guard n.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt == AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue else { return }
            MainActor.assumeIsolated { self?.unplugged() }
        }
    }

    func start() {
        running = true
        speaks = canSpeak && Self.hasHeadphones && !UserDefaults.standard.bool(forKey: Self.refused)
    }

    func toggle() {
        speaks.toggle()
        UserDefaults.standard.set(!speaks, forKey: Self.refused)
        if !speaks { quiet() }
    }

    /// Ends every sound and gives the audio back to other apps.
    func stop() {
        running = false
        tone?.stop()
        quiet()
    }

    private func quiet() {
        synthesizer.stopSpeaking(at: .immediate)
        releaseSoon()
    }

    private func unplugged() {
        guard running, speaks else { return }
        speaks = false
        quiet()
    }

    private static var hasHeadphones: Bool {
        AVAudioSession.sharedInstance().currentRoute.outputs.contains { $0.portType == .headphones }
    }

    /// `alert`: something ended, so it is heard also without words.
    func cue(_ words: String, alert: Bool) {
        guard running else { return }
        if UIAccessibility.isVoiceOverRunning {
            AccessibilityNotification.Announcement(words).post()
            return
        }
        if speaks { say(words) } else if alert { ring() }
    }

    private func say(_ words: String) {
        release?.cancel()
        synthesizer.stopSpeaking(at: .immediate)
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .voicePrompt, options: [.duckOthers, .interruptSpokenAudioAndMixWithOthers])
        guard (try? session.setActive(true)) != nil else { return } // a call has the audio
        holdsAudio = true
        let u = AVSpeechUtterance(string: words)
        u.voice = voice
        synthesizer.speak(u)
    }

    /// Plays next to music and is silent when the phone is on silent.
    private func ring() {
        guard !synthesizer.isSpeaking else { return }
        try? AVAudioSession.sharedInstance().setCategory(.ambient)
        if tone == nil { tone = try? AVAudioPlayer(data: Self.chime) }
        tone?.currentTime = 0
        tone?.play()
    }

    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        Task { @MainActor in self.releaseSoon() }
    }

    /// The synthesizer still holds the audio for a moment after its last word, so music would stay lowered.
    private func releaseSoon() {
        guard holdsAudio else { return }
        release?.cancel()
        release = Task {
            try? await Task.sleep(for: .milliseconds(500))
            guard !Task.isCancelled, !synthesizer.isSpeaking else { return }
            holdsAudio = false
            // Something else of the app (a voice note) may have taken over by now.
            guard AVAudioSession.sharedInstance().mode == .voicePrompt else { return }
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        }
    }

    /// Two soft notes as a WAV file.
    nonisolated static let chime: Data = {
        let rate = 22_050, notes: [(hz: Double, at: Double)] = [(660, 0), (880, 0.16)], length = 0.75
        let samples = (0..<Int(length * Double(rate))).map { i -> Int16 in
            let t = Double(i) / Double(rate)
            let v = notes.reduce(0.0) { sum, n in
                let x = t - n.at
                return x < 0 ? sum : sum + sin(2 * .pi * n.hz * x) * min(1, x / 0.008) * exp(-x * 7)
            }
            return Int16(max(-1, min(1, v * 0.45)) * 32_000)
        }
        var d = Data()
        func put<T: FixedWidthInteger>(_ v: T) { withUnsafeBytes(of: v.littleEndian) { d.append(contentsOf: $0) } }
        let bytes = UInt32(samples.count * 2)
        d.append(contentsOf: Array("RIFF".utf8)); put(36 + bytes); d.append(contentsOf: Array("WAVEfmt ".utf8))
        put(UInt32(16)); put(UInt16(1)); put(UInt16(1)); put(UInt32(rate)); put(UInt32(rate * 2)); put(UInt16(2)); put(UInt16(16))
        d.append(contentsOf: Array("data".utf8)); put(bytes)
        samples.forEach { put($0) }
        return d
    }()
}
