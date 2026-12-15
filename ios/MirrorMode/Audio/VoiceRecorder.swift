import AVFoundation
import Observation

/// Records one voice note at a time as AAC m4a and publishes the live level for the UI.
@MainActor
@Observable
final class VoiceRecorder {
    var isRecording = false
    var level: Float = 0 // 0...1
    var elapsed: TimeInterval = 0
    var permissionDenied = false

    private var recorder: AVAudioRecorder?
    private var meter: Timer?
    private var url: URL { FileManager.default.temporaryDirectory.appendingPathComponent("voice-note.m4a") }

    func start() async {
        let granted = await AVAudioApplication.requestRecordPermission()
        guard granted else { permissionDenied = true; return }
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playAndRecord, mode: .spokenAudio, options: [.defaultToSpeaker, .allowBluetoothHFP])
            try session.setActive(true)
            try? FileManager.default.removeItem(at: url)
            let r = try AVAudioRecorder(url: url, settings: [
                AVFormatIDKey: kAudioFormatMPEG4AAC,
                AVSampleRateKey: 44_100,
                AVNumberOfChannelsKey: 1,
                AVEncoderAudioQualityKey: AVAudioQuality.high.rawValue,
            ])
            r.isMeteringEnabled = true
            r.record()
            recorder = r
            isRecording = true
            elapsed = 0
            meter = Timer.scheduledTimer(withTimeInterval: 0.05, repeats: true) { [weak self] _ in
                Task { @MainActor in self?.tick() }
            }
        } catch {
            isRecording = false
        }
    }

    private func tick() {
        guard let r = recorder else { return }
        r.updateMeters()
        let db = r.averagePower(forChannel: 0) // -160...0
        let norm = max(0, min(1, (db + 50) / 50))
        level = level * 0.6 + norm * 0.4
        elapsed = r.currentTime
    }

    /// Stops and returns the note, or nil if it was too short to be real.
    func stop() -> LocalAttachment? {
        meter?.invalidate()
        meter = nil
        let duration = recorder?.currentTime ?? 0
        recorder?.stop()
        recorder = nil
        isRecording = false
        level = 0
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        guard duration > 0.6, let data = try? Data(contentsOf: url) else { return nil }
        return LocalAttachment(kind: .audio, data: data, mime: "audio/m4a", duration: duration)
    }

    func cancel() {
        _ = stop()
    }
}

/// Plays one voice note at a time.
@MainActor
@Observable
final class VoicePlayer: NSObject, AVAudioPlayerDelegate {
    var playingId: String?
    var progress: Double = 0
    private var player: AVAudioPlayer?
    private var timer: Timer?

    func toggle(id: String, data: Data) {
        if playingId == id { stopPlayback(); return }
        stopPlayback()
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .spokenAudio)
        try? AVAudioSession.sharedInstance().setActive(true)
        guard let p = try? AVAudioPlayer(data: data) else { return }
        p.delegate = self
        p.play()
        player = p
        playingId = id
        timer = Timer.scheduledTimer(withTimeInterval: 0.05, repeats: true) { [weak self] _ in
            Task { @MainActor in
                guard let self, let p = self.player, p.duration > 0 else { return }
                self.progress = p.currentTime / p.duration
            }
        }
    }

    func stopPlayback() {
        player?.stop()
        player = nil
        timer?.invalidate()
        timer = nil
        playingId = nil
        progress = 0
    }

    nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        Task { @MainActor in self.stopPlayback() }
    }
}
