import SwiftUI
import simd

/// Puts the body, the far limbs and the equipment on paper in the right order.
struct FigureScene {
    let move: Move
    let joints: Joints
    let pose: Pose
    let effort: Double

    init(move: Move, position: Double, effort: Double) {
        self.move = move
        self.effort = effort
        pose = move.pose(position)
        joints = Joints(pose)
    }

    /// Orthographic paper. The side view is turned by a few degrees, so the far limbs show.
    func paper(_ p: P3) -> P2 {
        switch move.view {
        case .side: P2(p.x - p.z * 0.12, p.y + p.z * 0.02)
        case .front: P2(p.z, p.y)
        }
    }

    /// The joint a mark points to. From the front a label on the left belongs to the limb on the left of the picture.
    func anchor(_ a: Move.Anchor, _ side: Move.Side = .right) -> P2 {
        let other = move.view == .front && side == .left, arm = other ? joints.armR : joints.armL, leg = other ? joints.legR : joints.legL
        return switch a {
        case .shoulder: paper(arm.root)
        case .elbow: paper(arm.mid)
        case .wrist: paper(arm.end)
        case .hip: paper(joints.hip)
        case .knee: paper(leg.mid)
        case .toes: paper(leg.end) + P2(13, -5)
        case .waist: paper(joints.waist) + (move.view == .side ? P2(-6, 0) : .zero)
        case .chest: paper(joints.neck - simd_normalize(joints.neck - joints.waist) * 15) + P2(11, 0)
        case .head: paper(joints.crown)
        }
    }

    func draw(_ ctx: GraphicsContext, size: CGSize, ink: FigureInk, fine: Bool, close: Bool = false) {
        let (s, origin) = Self.fit(close ? move.card : move.frame, size)
        var r = FigureRenderer(ctx: ctx, ink: ink, scale: s, origin: origin, fine: fine)
        r.active = move.muscles.mapValues { $0 * effort }
        switch move.view {
        case .side: drawSide(r)
        case .front: drawFront(r)
        }
    }

    static func fit(_ f: (x: Double, y: Double, w: Double, h: Double), _ size: CGSize) -> (scale: Double, origin: CGPoint) {
        let s = min(size.width / f.w, size.height / f.h)
        return (s, CGPoint(x: size.width / 2 - (f.x + f.w / 2) * s, y: size.height / 2 + (f.y + f.h / 2) * s))
    }

    // MARK: Side

    private func trunkChain() -> BoneChain {
        BoneChain(rest: SideArt.trunkRest, now: [joints.hip, joints.waist, joints.neck, joints.crown].map(paper), soft: [9, 5])
    }
    private func armChain(_ l: Joints.Limb) -> BoneChain {
        // The shoulder bends around the socket, starting from the line of the spine.
        let up = simd_normalize(paper(joints.neck) - paper(joints.waist))
        return BoneChain(rest: SideArt.armRest, now: [paper(l.root) + up * 7, paper(l.root), paper(l.mid), paper(l.end), paper(l.tip)], soft: [9, 5.5, 2.5])
    }
    private func legChain(_ l: Joints.Limb) -> BoneChain {
        let off = paper(l.root) - paper(joints.hip)
        return BoneChain(rest: SideArt.legRest, now: [paper(joints.waist) + off, paper(l.root), paper(l.mid), paper(l.end)], soft: [15, 7])
    }

    private func leg(_ r: FigureRenderer, _ l: Joints.Limb) {
        let chain = legChain(l)
        let root = paper(l.root), pelvisTurn = chain.turn(0), dir = simd_normalize(paper(l.tip) - paper(l.end))
        func place(_ f: Flesh) -> (P2) -> P2 {
            switch f.chain {
            case .pelvis: { root + rotate($0 - SideArt.legRest[1], pelvisTurn) }
            default: { chain($0) }
            }
        }
        r.draw(SideArt.leg[0], place(SideArt.leg[0]))
        r.blob(SideArt.foot, light: P2(4, 6)) { q in
            let d = q - P2(-1, 8)
            return paper(l.end) + P2(d.x * dir.x - d.y * dir.y, d.x * dir.y + d.y * dir.x)
        }
        for f in SideArt.leg.dropFirst() { r.draw(f, place(f)) }
        // Kneecap and ankle keep their shape and turn half way.
        let half = (chain.turn(1) + chain.turn(2)) / 2, knee = paper(l.mid)
        r.blob([P2(-0.6, 4), P2(1.8, 2.8), P2(2.2, 0), P2(1.2, -3), P2(-1, -3.4), P2(-2, 0)], light: P2(0.6, 1), map: { knee + rotate(P2(5.4, 0.6) + $0, half) }, edge: 0.5)
        r.blob([P2(-1.3, 0), P2(0, 1.6), P2(1.3, 0), P2(0, -1.6)], light: P2(0.2, 0.4), map: { paper(l.end) + rotate($0 + P2(0, 0.6), chain.turn(2)) }, kind: 0.8, edge: 0.3)
    }

    private func rotate(_ d: P2, _ a: Double) -> P2 { P2(d.x * cos(a) - d.y * sin(a), d.x * sin(a) + d.y * cos(a)) }

    private func arm(_ r: FigureRenderer, _ l: Joints.Limb) {
        let chain = armChain(l)
        for f in SideArt.arm { r.draw(f) { chain($0) } }
        fist(r, l)
    }

    private func fist(_ r: FigureRenderer, _ l: Joints.Limb) {
        let dir = simd_normalize(paper(l.tip) - paper(l.end)), across = P2(-dir.y, dir.x)
        let c = paper(l.end)
        func m(_ q: P2) -> P2 { c + dir * q.x + across * q.y }
        r.blob([P2(-1.5, -2.8), P2(2, -4), P2(6.5, -4.4), P2(9.6, -3), P2(10.4, 0.4), P2(9.2, 3.6), P2(5.6, 4.4), P2(1.6, 3.2), P2(-1.5, 2.6)], light: P2(5, 0.8), map: m)
        if r.fine { for y in [-2.2, -0.1, 2.0] { r.line([P2(5, y), P2(7.8, y - 0.2), P2(9.8, y - 0.1)], m, r.ink.crease, 0.4, opacity: 0.55) } }
    }

    private func head(_ r: FigureRenderer) {
        let chain = trunkChain()
        r.blob(SideArt.head, light: P2(4, 171), map: { chain($0) })
        if r.fine {
            r.line(SideArt.face, { chain($0) }, r.ink.crease, 0.5, opacity: 0.3)
            r.blob(SideArt.ear, light: P2(0.9, 167.5), map: { chain($0) }, kind: 0.8, edge: 0.5)
        }
    }

    private func drawSide(_ r: FigureRenderer) {
        var far = r
        far.dim = 0.42
        far.active = r.active.mapValues { $0 * 0.6 }
        if move.tool == .cableRow { Equipment.rowBack(r, self) }
        arm(far, joints.armR)
        leg(far, joints.legR)
        let trunk = trunkChain()
        for pass in [FigureRenderer.Pass.outline, .fill] { for f in SideArt.trunk where f.kind == .base { r.draw(f, { trunk($0) }, only: pass) } }
        for f in SideArt.trunk where f.kind != .base { r.draw(f) { trunk($0) } }
        head(r)
        leg(r, joints.legL)
        switch move.tool {
        case .dumbbellUpright: Equipment.goblet(r, self)
        case .cableRow: Equipment.rowFront(r, self)
        case .dumbbells: break
        }
        arm(r, joints.armL)
    }

    // MARK: Front

    private func drawFront(_ r: FigureRenderer) {
        let rise = joints.hip.y - 93, lift = pose.scapula.y
        func half(_ side: Double, _ draw: (@escaping (P2) -> P2, Joints.Limb, Joints.Limb) -> Void) {
            // Raised shoulder blades take the top of the trunk along.
            let trunk: (P2) -> P2 = { q in
                let k = max(0, min(1, (q.y - 128) / 16)) * max(0, min(1, (q.x - 4) / 12))
                return P2(q.x * side, q.y + rise + lift * k)
            }
            draw(trunk, side > 0 ? joints.armL : joints.armR, side > 0 ? joints.legL : joints.legR)
        }
        func mirror(_ chain: [P2], _ side: Double) -> [P2] { chain.map { P2($0.x * side, $0.y) } }

        func legMap(_ l: Joints.Limb, _ side: Double) -> (P2) -> P2 {
            let chain = BoneChain(rest: mirror(FrontArt.legRest, side), now: [paper(l.root) + P2(-1 * side, 13), paper(l.root), paper(l.mid), paper(l.end)], soft: [10, 6])
            return { chain(P2($0.x * side, $0.y)) }
        }
        func armMap(_ l: Joints.Limb, _ side: Double) -> (P2) -> P2 {
            let chain = BoneChain(rest: mirror(FrontArt.armRest, side), now: [paper(l.root) + P2(-2 * side, 7.4), paper(l.root), paper(l.mid), paper(l.end), paper(l.tip)], soft: [9.5, 5, 2])
            return { chain(P2($0.x * side, $0.y)) }
        }
        let still: (P2) -> P2 = { P2($0.x, $0.y + rise + lift * max(0, min(1, ($0.y - 128) / 16)) * min(1, abs($0.x) / 16)) }
        for pass in [FigureRenderer.Pass.outline, .fill] {
            for side in [1.0, -1.0] { half(side) { _, _, l in r.draw(FrontArt.leg[0], legMap(l, side), only: pass) } }
            for f in FrontArt.bases { r.draw(f, still, only: pass) }
            for side in [1.0, -1.0] { half(side) { _, l, _ in r.draw(FrontArt.arm[0], armMap(l, side), only: pass) } }
        }
        for side in [1.0, -1.0] {
            half(side) { _, _, l in
                let map = legMap(l, side)
                r.blob(FrontArt.foot, light: FrontArt.foot[0] + P2(2.6, -6), map: map)
                for f in FrontArt.leg.dropFirst() { r.draw(f, map) }
                r.blob(FrontArt.kneecap, light: FrontArt.kneecap[0] + P2(-0.4, -2.6), map: map, edge: 0.5)
            }
        }
        for f in FrontArt.middle { r.draw(f, still) }
        for f in FrontArt.trunk {
            for side in [1.0, -1.0] {
                half(side) { trunk, l, _ in
                    guard f.group == "chest" else { return r.draw(f, trunk) }
                    // These end on the upper arm and follow it.
                    let arm = armMap(l, side)
                    r.draw(f) { q in
                        let k = max(0, min(1, (q.x - 14) / 6)) * 0.55, t = trunk(q)
                        return t + (arm(q) - t) * k
                    }
                }
            }
        }
        r.line(FrontArt.line, still, r.ink.seam, 0.5, opacity: 0.5)
        let head: (P2) -> P2 = { P2($0.x, $0.y + rise) }
        for s in [1.0, -1.0] { r.blob(FrontArt.ear, light: FrontArt.ear[1], map: { head(P2($0.x * s, $0.y)) }, kind: 0.6) }
        r.blob(FrontArt.head, light: P2(-1, 166), map: head)
        if r.fine { for s in [1.0, -1.0] { r.line(FrontArt.plane, { head(P2($0.x * s, $0.y)) }, r.ink.crease, 0.45, opacity: 0.22) } }

        for side in [1.0, -1.0] {
            half(side) { _, l, _ in
                let map = armMap(l, side)
                // Where the forearm crosses the body it needs its own ground.
                if joints.armL.end.y < joints.neck.y { r.draw(FrontArt.arm[0], map) }
                for f in FrontArt.arm.dropFirst() { r.draw(f, map) }
                half(side) { trunk, _, _ in deltoid(r, trunk, map) }
                Equipment.dumbbell(r, at: paper(l.end) + P2(0, 5.4))
                frontFist(r, paper(l.end), side)
            }
        }
    }

    private func deltoid(_ r: FigureRenderer, _ trunk: (P2) -> P2, _ arm: (P2) -> P2) {
        for (i, d) in FrontArt.deltoid.enumerated() {
            let a = trunk(d.origin), b = arm(d.insertion), rest = simd_length(d.insertion - d.origin)
            let length = simd_length(b - a), along = (b - a) / max(length, 0.1)
            // Outwards is away from the middle of the chest.
            var out = P2(-along.y, along.x)
            if simd_dot(out, (a + b) / 2 - P2(0, joints.hip.y + 42)) < 0 { out = -out }
            let w = d.width * min(1.12, (rest / max(length, 6)).squareRoot()), bow = d.bow * min(1, length / rest)
            func edge(_ s: Double) -> [P2] { [0, 0.22, 0.5, 0.78, 1].map { t in a + along * length * t + out * (bow * sin(.pi * t) + s * w / 2 * (0.35 + 0.65 * sin(.pi * min(1, t * 0.86 + 0.12)))) } }
            r.draw(Flesh("deltoid \(i)", "shoulders", .arm, edge(-1), edge(1), fibres: 5, light: 0.1)) { $0 }
        }
    }

    /// A closed hand around a level handle, palm forward.
    private func frontFist(_ r: FigureRenderer, _ c: P2, _ side: Double) {
        func m(_ q: P2) -> P2 { c + P2(q.x * side, q.y) }
        r.blob([P2(-2.6, -1.6), P2(-3.9, 2), P2(-4.3, 6), P2(-3, 9), P2(0.4, 9.6), P2(3.4, 8.6), P2(4.2, 5.6), P2(3.6, 1.8), P2(2.6, -1.6)], light: P2(0, 5), map: m)
        guard r.fine else { return }
        for x in [-2.1, 0, 2.0] { r.line([P2(x, 4.2), P2(x + 0.1, 7), P2(x, 9)], m, r.ink.crease, 0.4, opacity: 0.5) }
        r.line([P2(-4, 3.6), P2(-1, 4.4), P2(2, 3.8)], m, r.ink.crease, 0.4, opacity: 0.45)
    }
}
