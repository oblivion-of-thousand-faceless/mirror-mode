import SwiftUI

/// Where the current exchange stands: the own message goes to the top of the screen once, the answer grows below it.
/// The exchange is at least one screen high, so its place is simply the end of the conversation until the answer outgrows the screen.
enum TurnLayout {
    /// The share of the screen a tall own message may keep. Of a longer one only the end stays visible, so that the answer has room.
    static let ownShare: CGFloat = 0.4

    static func minHeight(visible: CGFloat, own: CGFloat) -> CGFloat {
        guard visible > 0 else { return 0 }
        return visible + max(0, own - visible * ownShare)
    }
}

/// Holds one exchange at the top of a box that is at least `minHeight` high, and notes whether it still fits. The note is made while
/// the layout is placed, so it is never older than the sizes the scroll view reports afterwards.
struct TurnBox: Layout {
    /// Written and read on the main thread only: layout and scroll callbacks both run there.
    final class Note: @unchecked Sendable { var fits = true }

    let minHeight: CGFloat
    let note: Note

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let size = subviews.first?.sizeThatFits(.init(width: proposal.width, height: nil)) ?? .zero
        return CGSize(width: proposal.width ?? size.width, height: max(size.height, minHeight))
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        guard let turn = subviews.first else { return }
        let inside = ProposedViewSize(width: bounds.width, height: nil)
        note.fits = turn.sizeThatFits(inside).height <= minHeight + 1
        turn.place(at: bounds.origin, anchor: .topLeading, proposal: inside)
    }
}

/// Decides when the end of the conversation is put back after a change of sizes.
struct EndHold: Equatable {
    struct Place: Equatable {
        /// How far the end of the conversation is below the visible part.
        var distance: CGFloat
        var visible: CGFloat
        var content: CGFloat
    }

    /// The view stands at the end because the person left it there or has just sent something.
    private(set) var held = true

    mutating func sent() { held = true }
    /// A finger is on the conversation. Reaching the end again takes hold of it again.
    mutating func touched() { held = false }

    /// Measured, not guessed from gestures: VoiceOver and a tap on the status bar scroll as well.
    /// Only a move away from the end counts: the way there passes other places too. While the view is being put back (`settling`),
    /// the list still corrects its own estimates, and that is nobody's wish.
    mutating func moved(from old: Place, to new: Place, settling: Bool = false) {
        if new.distance <= 2 { held = true } else if !settling, new.distance > old.distance, old.content == new.content, old.visible == new.visible { held = false }
    }

    /// An answer that has outgrown the screen is read from its beginning, so its growth is never followed. The keyboard is.
    mutating func restores(from old: Place, to new: Place, fits: Bool) -> Bool {
        guard held, new.distance > 2 else { return false }
        if fits || old.content == new.content { return true }
        held = false
        return false
    }
}
