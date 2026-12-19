import AVFoundation
import Observation
import UIKit

/// Records one voice note at a time as AAC m4a and publishes the live level for the UI.
@MainActor
@Observable
final class VoiceRecorder: NSObject, AVAudioRecorderDelegate {
    enum State: Equatable {
        case idle, recording, denied
        /// Stopped by something else than the user. Nothing is sent without their word.
        case review(Draft)
    }

    private(set) var state = State.idle
    private(set) var level: Double = 0 // 0...1
    private(set) var levels: [Double] = []
    private(set) var elapsed: TimeInterval = 0
    /// The last note was too short to be real.
    private(set) var tooShort = false

    static let maxLength: TimeInterval = 5 * 60

    @ObservationIgnored private var recorder: AVAudioRecorder?
    @ObservationIgnored private var attempt = 0
    @ObservationIgnored private var meter: Task<Void, Never>?
    @ObservationIgnored private let url = URL.temporaryDirectory.appending(path: "voice-note.m4a")
    @ObservationIgnored private let simulated: Bool

    init(simulated: Bool = false) {
        self.simulated = simulated
        super.init()
        let center = NotificationCenter.default
        center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] n in
            guard n.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt == AVAudioSession.InterruptionType.began.rawValue else { return }
            MainActor.assumeIsolated { self?.interrupt() }
        }
        for name in [AVAudioSession.mediaServicesWereResetNotification, UIApplication.didEnterBackgroundNotification] {
            center.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in MainActor.assumeIsolated { self?.interrupt() } }
        }
    }

    /// A call, the background, an error or the time limit: keep what was said and let the user decide.
    func interrupt() {
        guard state == .recording else { return }
        if let note = stop() { state = .review(note) }
    }

    /// Puts a note back that could not be stored.
    func keep(_ note: Draft) { state = .review(note) }

    nonisolated func audioRecorderDidFinishRecording(_ recorder: AVAudioRecorder, successfully flag: Bool) { Task { @MainActor in self.interrupt() } }
    nonisolated func audioRecorderEncodeErrorDidOccur(_ recorder: AVAudioRecorder, error: (any Error)?) { Task { @MainActor in self.interrupt() } }

    func start() async {
        switch state {
        case .recording, .review: return
        case .idle, .denied: break
        }
        attempt += 1
        let mine = attempt
        tooShort = false
        levels = []
        elapsed = 0
        if simulated { state = .recording; return simulate() }
        let allowed = await AVAudioApplication.requestRecordPermission()
        guard mine == attempt else { return } // cancelled while the system asked
        guard allowed else { state = .denied; return }
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playAndRecord, mode: .spokenAudio, options: [.defaultToSpeaker, .allowBluetoothHFP])
            try session.setActive(true)
            try? FileManager.default.removeItem(at: url)
            let r = try AVAudioRecorder(url: url, settings: [
                AVFormatIDKey: kAudioFormatMPEG4AAC,
                AVSampleRateKey: 24_000,
                AVNumberOfChannelsKey: 1,
                AVEncoderBitRateKey: 48_000,
            ])
            r.isMeteringEnabled = true
            r.delegate = self
            guard r.record() else { state = .idle; return }
            recorder = r
            state = .recording
            meter = Task { [weak self] in
                while !Task.isCancelled {
                    try? await Task.sleep(for: .milliseconds(50))
                    guard let self, let r = self.recorder else { return }
                    r.updateMeters()
                    self.push(Double(max(0, min(1, (r.averagePower(forChannel: 0) + 50) / 45))))
                    guard r.isRecording else { return self.interrupt() }
                    self.elapsed = r.currentTime
                    if self.elapsed >= Self.maxLength { return self.interrupt() }
                }
            }
        } catch {
            state = .idle
        }
    }

    private func push(_ value: Double) {
        level = level * 0.5 + value * 0.5
        levels.append(level)
        if levels.count > 240 { levels.removeFirst(levels.count - 240) }
    }

    private func simulate() {
        for i in 0..<90 { push(Self.speech(Double(i) * 0.05)) }
        elapsed = 7
        meter = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(50))
                guard let self else { return }
                self.elapsed += 0.05
                self.push(Self.speech(self.elapsed))
                if self.elapsed >= Self.maxLength { return self.interrupt() }
            }
        }
    }

    /// A speech-like envelope for the demo: syllables inside phrases.
    nonisolated static func speech(_ t: Double) -> Double {
        let phrase = min(1, max(0, sin(t * 1.7) * 0.9 + 0.75))
        let syllable = abs(sin(t * 8.3)) * (0.55 + 0.45 * cos(t * 3.1 + 0.7))
        return min(1, 0.05 + phrase * syllable)
    }

    /// Stops and returns the note, or nil if it was too short to be real.
    func stop() -> Draft? {
        let duration = simulated ? elapsed : max(recorder?.currentTime ?? 0, elapsed) // a stopped recorder says 0
        finish()
        if simulated { return Draft(kind: .audio, mime: "audio/wav", data: DemoMedia.voice(seconds: 4), durationSec: duration) }
        guard duration > 0.6, let data = try? Data(contentsOf: url) else { tooShort = true; return nil }
        try? FileManager.default.removeItem(at: url)
        return Draft(kind: .audio, mime: "audio/m4a", data: data, durationSec: duration)
    }

    func cancel() {
        finish()
        try? FileManager.default.removeItem(at: url)
    }

    func dismissDenied() { if state == .denied { state = .idle } }
    #if DEBUG
    func showDenied() { state = .denied }
    #endif

    private func finish() {
        attempt += 1
        recorder?.delegate = nil
        meter?.cancel()
        meter = nil
        recorder?.stop()
        recorder = nil
        state = .idle
        level = 0
        if !simulated { try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation) }
    }
}

/// Plays one voice note at a time.
@MainActor
@Observable
final class VoicePlayer {
    private(set) var playingId: String?
    private(set) var progress: Double = 0
    @ObservationIgnored private var player: AVAudioPlayer?
    @ObservationIgnored private var ticker: Task<Void, Never>?

    func toggle(id: String, data: Data) {
        if playingId == id { return stop() }
        stop()
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio)
        try? AVAudioSession.sharedInstance().setActive(true)
        guard let p = try? AVAudioPlayer(data: data), p.play() else { return }
        player = p
        playingId = id
        ticker = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(50))
                guard let self, let p = self.player else { return }
                if !p.isPlaying { return self.stop() }
                self.progress = p.duration > 0 ? p.currentTime / p.duration : 0
            }
        }
    }

    func stop() {
        player?.stop()
        player = nil
        ticker?.cancel()
        ticker = nil
        playingId = nil
        progress = 0
    }
}

enum Waveform {
    /// Real loudness of a note in `count` steps, 0...1. Nil when the audio cannot be read.
    nonisolated static func peaks(_ data: Data, count: Int) async -> [Double]? {
        let url = URL.temporaryDirectory.appending(path: "wave-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: url) }
        guard (try? data.write(to: url)) != nil, let file = try? AVAudioFile(forReading: url),
              file.length > 0, let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(file.length)),
              (try? file.read(into: buffer)) != nil, let samples = buffer.floatChannelData?[0] else { return nil }
        let n = Int(buffer.frameLength)
        guard n >= count else { return nil }
        let step = n / count
        let raw = (0..<count).map { i -> Double in
            var sum: Float = 0
            for j in stride(from: i * step, to: (i + 1) * step, by: 8) { sum += samples[j] * samples[j] }
            return Double((sum / Float(max(1, step / 8))).squareRoot())
        }
        let top = max(raw.max() ?? 1, 0.0001)
        return raw.map { ($0 / top).squareRoot() }
    }
}
