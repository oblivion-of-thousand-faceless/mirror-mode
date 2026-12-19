import SwiftUI

extension PlannedExercise {
    /// One set: "6 to 8 reps", "40 sec".
    var oneSet: String {
        if let s = seconds { return String(localized: "\(s) sec") }
        if let lo = repsLow, let hi = repsHigh, lo != hi { return String(localized: "\(lo) to \(hi) reps") }
        return (repsLow ?? repsHigh).map { String(localized: "\($0) reps") } ?? ""
    }
}

/// The training on the whole screen, one set at a time. The person taps once after a set; rest runs by itself.
struct GuideView: View {
    @Environment(\.theme) private var theme
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(AppModel.self) private var app
    let item: PlanItem
    @State private var sound = GuideSound()
    @State private var shown: PlannedExercise?
    @State private var asking = false
    @State private var hurting: PlannedExercise?

    private var context: AskContext { AskContext(title: item.title, about: About(topic: .item, ref: item.id)) }

    var body: some View {
        ZStack {
            Backdrop(strength: 0.4)
            if let s = app.guide, s.itemId == item.id {
                VStack(spacing: 0) {
                    header(s)
                    ScrollView {
                        content(s).padding(.horizontal, 20).padding(.top, 6).padding(.bottom, 20).frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .scrollBounceBehavior(.basedOnSize)
                    controls(s).padding(.horizontal, 20).padding(.top, 8).padding(.bottom, 10)
                }
                .animation(reduceMotion ? nil : .easeInOut(duration: 0.3), value: s.phase)
                .sensoryFeedback(trigger: s.phase) { old, new in
                    if case .rest = old, new == .work || new == .ready { return .success }
                    if case .hold = old, new != .ready { return .success }
                    return .impact(weight: .medium)
                }
                .task(id: Wake(phase: s.phase, active: scenePhase == .active)) { await stayAwake() }
            }
        }
        .tint(theme.ink)
        .preferredColorScheme(theme.isDark ? .dark : .light)
        .sheet(item: $shown) { e in
            NavigationStack {
                ExerciseView(item: item, exercise: e, guided: true)
                    .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close", systemImage: "xmark") { shown = nil } } }
            }
            .tint(theme.ink).environment(\.theme, theme)
        }
        .confirmationDialog("What is wrong?", isPresented: $asking, titleVisibility: .visible) { choices }
        .alert("Stop this exercise", isPresented: Binding { hurting != nil } set: { if !$0 { hurting = nil } }, presenting: hurting) { e in
            Button("Tell Mirror") { leave(); app.tell(String(localized: "\(e.name): this one hurts."), about: context) }
            Button("Go on without it", role: .cancel) { speak() }
            Button("End the training", role: .destructive) { app.guide?.finish() }
        } message: { _ in
            Text("It is out of this training now. If the pain is sharp, new or does not ease, end the training and see a doctor. With chest pain, trouble breathing or fainting, call emergency services.")
        }
        .onAppear {
            app.player.stop()
            sound.start()
            follow()
            app.guide?.tick(Date(), watching: false) // a rest may have ended while this was closed
            remind()
            speak()
        }
        .onDisappear { leave() }
        .onChange(of: scenePhase) { _, p in if p != .active { app.guide?.leave() } }
        .onChange(of: app.live(item)?.workout) { follow() }
        .onChange(of: app.guide.map(Moment.init)) { old, new in changed(old, new) }
        .task {
            while !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(200))
                guard var s = app.guide else { continue }
                s.tick(Date(), watching: scenePhase == .active && shown == nil)
                if s != app.guide { app.guide = s }
            }
        }
    }

    // MARK: Parts

    private func header(_ s: GuidedSession) -> some View {
        HStack(spacing: 14) {
            round("xmark", "Close") { dismiss() }.accessibilityIdentifier("guide.close")
            HStack(spacing: 5) {
                ForEach(Array(s.entries.enumerated()), id: \.offset) { _, e in
                    Capsule().fill(theme.ink.opacity(e.skipped || e.hurts ? 0.06 : 0.14)).overlay(alignment: .leading) {
                        GeometryReader { g in Capsule().fill(theme.accent).frame(width: g.size.width * Double(e.done) / Double(e.exercise.sets)) }
                    }
                }
            }
            .frame(height: 6)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text("\(s.confirmed) sets done"))
            if sound.canSpeak {
                round(sound.speaks ? "speaker.wave.2.fill" : "speaker.slash.fill", sound.speaks ? "Turn the voice off" : "Turn the voice on") {
                    sound.toggle()
                    speak()
                }
                .accessibilityIdentifier("guide.voice")
            }
        }
        .padding(.horizontal, 20).padding(.vertical, 8)
    }

    private func round(_ icon: String, _ label: LocalizedStringKey, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon).font(.system(size: 15, weight: .semibold)).foregroundStyle(theme.ink)
                .frame(width: 44, height: 44).background(theme.ink.opacity(0.10), in: Circle())
        }
        .buttonStyle(PressStyle())
        .accessibilityLabel(Text(label))
    }

    @ViewBuilder private func content(_ s: GuidedSession) -> some View {
        switch s.phase {
        case .warmup: warmup(s)
        case .ready, .work, .hold: set(s)
        case .rest(let from, let until): rest(s, from, until)
        case .finished: end(s)
        }
    }

    private func warmup(_ s: GuidedSession) -> some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Warm up first").font(.largeTitle.bold()).tracking(-0.7).foregroundStyle(theme.ink).accessibilityAddTraits(.isHeader)
            if let w = item.workout?.warmup { Text(w).font(.title3).foregroundStyle(theme.ink).lineSpacing(3) }
            NextSet(title: "Then", exercise: s.current.exercise, set: s.setNumber).padding(.top, 12)
        }
        .padding(.top, 20)
    }

    private func set(_ s: GuidedSession) -> some View {
        let e = s.current.exercise
        return VStack(alignment: .leading, spacing: 4) {
            if let move = Move.all[e.move] {
                MotionFigure(move: move, style: .hero, active: shown == nil)
                    .frame(height: move.lies ? 210 : 310).frame(maxWidth: .infinity).padding(.bottom, 10)
            }
            Text("Set \(s.setNumber) of \(e.sets)").font(.title3.weight(.semibold)).foregroundStyle(theme.inkSoft).accessibilityIdentifier("guide.set")
            Text(e.name).font(.title.bold()).tracking(-0.5).foregroundStyle(theme.ink).accessibilityAddTraits(.isHeader)
            if case .hold(let from, let until) = s.phase {
                TimelineView(.periodic(from: .now, by: 0.2)) { c in
                    let waiting = c.date < from
                    VStack(alignment: .leading, spacing: 0) {
                        Text(waiting ? "Get into position" : "Hold").font(.title3.weight(.semibold)).foregroundStyle(theme.inkSoft)
                        Text(Format.clock(max(0, (waiting ? from : until).timeIntervalSince(c.date)).rounded(.up))).numeral(92).foregroundStyle(waiting ? theme.ink : theme.accent)
                    }
                }
            } else {
                Text(e.oneSet).numeral(66).foregroundStyle(theme.accent).lineLimit(1).minimumScaleFactor(0.5)
            }
            if e.perSide { Text("on each side").font(.title3.weight(.semibold)).foregroundStyle(theme.ink) }
            if let l = e.load { Text(l).font(.title2.weight(.semibold)).foregroundStyle(theme.ink) }
            if e.weightKg != nil, let effort = e.effort { Text(effort).foregroundStyle(theme.inkSoft) }
        }
    }

    private func rest(_ s: GuidedSession, _ from: Date, _ until: Date) -> some View {
        VStack(spacing: 14) {
            TimelineView(.periodic(from: .now, by: 0.2)) { c in
                let left = max(0, until.timeIntervalSince(c.date))
                ZStack {
                    TickDial(value: min(1, left / max(1, until.timeIntervalSince(from)))).frame(width: 236, height: 236)
                    VStack(spacing: 0) {
                        Text("Rest").font(.title3.weight(.semibold)).foregroundStyle(theme.inkSoft)
                        Text(Format.clock(left.rounded(.up))).numeral(74).foregroundStyle(theme.ink).lineLimit(1).minimumScaleFactor(0.5).frame(maxWidth: 170)
                    }
                    .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                }
            }
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("guide.rest")
            HStack(spacing: 10) {
                small("+30 sec") { app.guide?.addRest(30) }.accessibilityIdentifier("guide.more")
                small("Undo last set") { app.guide?.undoSet() }.accessibilityIdentifier("guide.undo")
            }
            .dynamicTypeSize(...DynamicTypeSize.xxLarge)
            NextSet(title: "Next", exercise: s.current.exercise, set: s.setNumber)
        }
        .frame(maxWidth: .infinity).padding(.top, 8)
    }

    private func end(_ s: GuidedSession) -> some View {
        VStack(alignment: .leading, spacing: 18) {
            Text("That was the training").font(.largeTitle.bold()).tracking(-0.7).foregroundStyle(theme.ink).accessibilityAddTraits(.isHeader)
            VStack(spacing: 0) {
                ForEach(Array((s.earlier + s.entries).enumerated()), id: \.offset) { i, e in
                    if i > 0 { Rectangle().fill(theme.stroke).frame(height: 1).padding(.leading, 18) }
                    HStack(alignment: .firstTextBaseline, spacing: 12) {
                        Text(e.exercise.name).font(.body.weight(.semibold)).foregroundStyle(e.done > 0 ? theme.ink : theme.inkSoft)
                        Spacer(minLength: 0)
                        Text(e.done > 0 ? String(localized: "\(e.done) of \(e.exercise.sets) sets") : String(localized: "left out")).foregroundStyle(e.done > 0 ? theme.accent : theme.inkSoft).monospacedDigit()
                    }
                    .padding(.horizontal, 18).padding(.vertical, 15)
                    .accessibilityElement(children: .combine)
                }
            }
            .tile()
            Text("Mirror does not know about it yet. Add your reps and weights, or just say how it felt.").foregroundStyle(theme.inkSoft)
            if s.canUndo { small("Undo last set") { app.guide?.undoSet() } }
        }
        .padding(.top, 20)
    }

    private func small(_ title: LocalizedStringKey, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title).font(.body.weight(.semibold)).foregroundStyle(theme.ink).multilineTextAlignment(.center)
                .padding(.horizontal, 12).padding(.vertical, 8).frame(maxWidth: .infinity, minHeight: 48).background(theme.ink.opacity(0.10), in: Capsule())
        }
        .buttonStyle(PressStyle())
    }

    /// One large button for tired hands, always in the same place.
    private func controls(_ s: GuidedSession) -> some View {
        VStack(spacing: 10) {
            if s.phase != .finished, s.phase != .warmup {
                HStack(spacing: 10) {
                    small("How to do it") { app.guide?.leave(); shown = s.current.exercise }
                    small("Something's off") { app.guide?.leave(); asking = true }.accessibilityIdentifier("guide.wrong")
                }
            }
            Button { act(s) } label: {
                Text(mainTitle(s)).font(.title2.bold()).multilineTextAlignment(.center).padding(.horizontal, 16).padding(.vertical, 8)
                    .frame(maxWidth: .infinity, minHeight: 78)
                    .foregroundStyle(theme.accentInk)
                    .background(theme.accentFill, in: RoundedRectangle(cornerRadius: 30, style: .continuous))
            }
            .buttonStyle(PressStyle())
            .accessibilityIdentifier("guide.main")
        }
        // The buttons are large anyway. Growing further they would push the exercise off the screen.
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
    }

    private func mainTitle(_ s: GuidedSession) -> LocalizedStringKey {
        switch s.phase {
        case .warmup: "I'm warm"
        case .ready: "Start the hold"
        case .work: s.current.exercise.perSide ? "Both sides done" : "Set done"
        case .hold: "Stop here"
        case .rest: "Start now"
        case .finished: "Tell Mirror how it went"
        }
    }

    private func act(_ s: GuidedSession) {
        let now = Date()
        switch s.phase {
        case .warmup: app.guide?.begin()
        case .ready: app.guide?.startHold(now)
        case .work, .hold: app.guide?.setDone(now)
        case .rest: app.guide?.skipRest(now)
        case .finished:
            leave()
            app.tell(s.summary + "\n", about: context)
        }
    }

    @ViewBuilder private var choices: some View {
        if let s = app.guide {
            // During a rest the set before it is the likely reason.
            let e = s.isResting ? (s.lastWorked ?? s.current.exercise) : s.current.exercise
            Button("\(e.name) hurts", role: .destructive) { app.guide?.hurts(e.move); hurting = e }
            if s.isResting, s.current.exercise.move != e.move {
                let next = s.current.exercise
                Button("\(next.name) hurts", role: .destructive) { app.guide?.hurts(next.move); hurting = next }
            }
            Button("I don't have this equipment") { let e = s.current.exercise; leave(); app.tell(String(localized: "\(e.name): I don't have this equipment."), about: context) }
            Button("Leave out \(s.current.exercise.name)") { app.guide?.skipExercise() }
            Button("End the training") { app.guide?.finish() }
            Button("Cancel", role: .cancel) {}
        }
    }

    // MARK: Around the session

    private func follow() {
        guard var s = app.guide, s.itemId == item.id else { return }
        if s.follow(app.live(item)?.workout?.exercises ?? []) {
            app.guide = s
            shown = nil
        }
    }

    private func leave() {
        app.guide?.leave()
        sound.stop()
        Reminders.cancelRest()
        UIApplication.shared.isIdleTimerDisabled = false
    }

    private struct Wake: Equatable { var phase: GuidedSession.Phase; var active: Bool }

    /// The phone lies next to the person, so it stays on, but not for ever.
    private func stayAwake() async {
        UIApplication.shared.isIdleTimerDisabled = scenePhase == .active && app.guide?.phase != .finished
        try? await Task.sleep(for: .seconds(600))
        if !Task.isCancelled { UIApplication.shared.isIdleTimerDisabled = false }
    }

    /// What is on screen: another exercise or set is news, also when both are just "work".
    private struct Moment: Equatable {
        var phase: GuidedSession.Phase, move: String, set: Int
        init(_ s: GuidedSession) { (phase, move, set) = (s.phase, s.current.exercise.move, s.setNumber) }
    }

    private func changed(_ old: Moment?, _ new: Moment?) {
        if old?.phase != new?.phase { remind() }
        if case .rest = old?.phase, case .rest = new?.phase { return } // longer, or something else comes next
        if hurting == nil { speak() }
    }

    private func remind() {
        guard !app.options.demo else { return }
        if case .rest(_, let until) = app.guide?.phase { Task { await Reminders.restEnds(at: until) } } else { Reminders.cancelRest() }
    }

    private func speak() {
        guard let s = app.guide, s.itemId == item.id, scenePhase == .active else { return }
        let e = s.current.exercise
        let set = [e.name, String(localized: "Set \(s.setNumber) of \(e.sets)"), e.oneSet, e.perSide ? String(localized: "on each side") : nil, e.weightKg == nil ? nil : e.load]
            .compactMap { $0 }.joined(separator: ". ")
        switch s.phase {
        case .warmup: sound.cue(String(localized: "Warm up first"), alert: false)
        case .ready, .work: sound.cue(set, alert: s.confirmed > 0)
        case .hold: sound.cue(String(localized: "Get into position"), alert: false)
        case .rest(_, let until):
            let left = Int(until.timeIntervalSinceNow.rounded())
            if left > 3 { sound.cue(String(localized: "Rest \(Duration.seconds(left).formatted(.units(allowed: [.minutes, .seconds], width: .wide)))"), alert: false) }
        case .finished: sound.cue(String(localized: "That was the training"), alert: false)
        }
    }
}

extension PlannedExercise: Identifiable { var id: String { move } }

/// What comes after the rest, small enough to leave the clock the main thing.
private struct NextSet: View {
    @Environment(\.theme) private var theme
    @Environment(\.dynamicTypeSize) private var typeSize
    let title: LocalizedStringKey
    let exercise: PlannedExercise
    let set: Int

    var body: some View {
        HStack(alignment: .center, spacing: 8) {
            VStack(alignment: .leading, spacing: 4) {
                Text(title).font(.subheadline.weight(.semibold)).foregroundStyle(theme.inkSoft)
                Text(exercise.name).font(.title3.bold()).foregroundStyle(theme.ink)
                Text("Set \(set) of \(exercise.sets)").foregroundStyle(theme.inkSoft)
                Text(exercise.oneSet).font(.title3.weight(.semibold)).foregroundStyle(theme.accent)
                if exercise.perSide { Text("on each side").foregroundStyle(theme.inkSoft) }
                if exercise.weightKg != nil, let l = exercise.load { Text(l).font(.body.weight(.semibold)).foregroundStyle(theme.ink) }
            }
            .multilineTextAlignment(.leading)
            Spacer(minLength: 0)
            if let move = Move.all[exercise.move], !typeSize.isAccessibilitySize {
                let width = move.lies ? 140.0 : 104.0
                MotionFigure(move: move, style: .card).frame(width: width, height: min(156, width * move.card.h / move.card.w))
            }
        }
        .padding(.leading, 18).padding(.trailing, 14).padding(.vertical, 14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .tile(radius: 26)
        .accessibilityElement(children: .combine)
    }
}
