import SwiftUI
import simd

/// Puts the body, the far limbs and the equipment on paper in the right order.
struct FigureScene {
    let move: Move
    let joints: Joints
    let pose: Pose
    let effort: Double
    let position: Double

    init(move: Move, position: Double, effort: Double) {
        self.move = move
        self.effort = effort
        self.position = position
        pose = move.pose(position)
        joints = Joints(pose)
    }

    /// Orthographic paper. The side view is turned by a few degrees, so the far limbs show.
    func paper(_ p: P3) -> P2 {
        switch move.view {
        case .side: P2(p.x - p.z * 0.12, p.y + p.z * 0.02)
        case .front: P2(p.z, p.y)
        case .back: P2(-p.z, p.y)
        }
    }

    /// The joint a mark points to. From the front or the back a label belongs to the limb on its own side of the picture.
    func anchor(_ a: Move.Anchor, _ side: Move.Side = .right) -> P2 {
        let far = switch move.view { case .side: false; case .front: side == .left; case .back: side == .right }
        let arm = far ? joints.armR : joints.armL, leg = far ? joints.legR : joints.legL
        let t = pose.trunk, deep = move.view == .side
        switch a {
        case .shoulder: return paper(arm.root)
        case .elbow: return paper(arm.mid)
        case .wrist: return paper(arm.end)
        case .hip: return paper(deep ? joints.hip - t.front * 8 : joints.hip)
        case .knee: return paper(leg.mid)
        case .toes:
            guard deep else { return paper(leg.end) + P2(side == .left ? -3 : 3, -5) }
            let d = simd_normalize(paper(leg.tip) - paper(leg.end))
            return paper(leg.end) + d * 12 + P2(d.y, -d.x) * 4.5
        case .waist: return paper(deep ? joints.waist - t.front * 7 : joints.waist) + (deep ? .zero : P2(side == .left ? -8 : 8, 2))
        case .chest: return paper(joints.neck - t.up * 15 + t.front * 10)
        case .head: return paper(joints.neck + (joints.crown - joints.neck) * 0.55 - P3(0, 9, 0))
        }
    }

    func draw(_ ctx: GraphicsContext, size: CGSize, ink: FigureInk, fine: Bool, close: Bool = false) {
        let (s, origin) = Self.fit(close ? move.card : move.frame, size)
        var r = FigureRenderer(ctx: ctx, ink: ink, scale: s, origin: origin, fine: fine)
        r.active = move.muscles.mapValues { $0 * effort }
        for tool in move.tools { Equipment.draw(tool, .behind, r, self) }
        if move.view == .side { drawSide(r) } else { drawFrontal(r, move.view == .back ? FrontArt.back : FrontArt.art) }
        for tool in move.tools { Equipment.draw(tool, .front, r, self) }
    }

    static func fit(_ f: Crop, _ size: CGSize) -> (scale: Double, origin: CGPoint) {
        let s = min(size.width / f.w, size.height / f.h)
        return (s, CGPoint(x: size.width / 2 - (f.x + f.w / 2) * s, y: size.height / 2 + (f.y + f.h / 2) * s))
    }

    private func rotate(_ d: P2, _ a: Double) -> P2 { P2(d.x * cos(a) - d.y * sin(a), d.x * sin(a) + d.y * cos(a)) }

    // MARK: Side

    func trunkChain() -> BoneChain {
        BoneChain(rest: SideArt.trunkRest, now: [joints.hip, joints.waist, joints.neck, joints.crown].map(paper), soft: [9, 5])
    }
    private func armChain(_ l: Joints.Limb) -> BoneChain {
        // The shoulder bends around the socket, starting from the line of the spine.
        let up = simd_normalize(paper(joints.neck) - paper(joints.waist))
        return BoneChain(rest: SideArt.armRest, now: [paper(l.root) + up * 7, paper(l.root), paper(l.mid), paper(l.end), paper(l.tip)], soft: [9, 5.5, 2.5])
    }
    private func legChain(_ l: Joints.Limb) -> BoneChain {
        let off = paper(l.root) - paper(joints.hip)
        return BoneChain(rest: SideArt.legRest, now: [paper(joints.waist) + off, paper(l.root), paper(l.mid), paper(l.end)], soft: [17, 7], flat: [0.2, 0])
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
        // With the heel up the toes bend and stay flat under the ball of the foot.
        let tilt = atan2(dir.y, dir.x), tucked = tilt < -0.4 && tilt > -1.6
        func sole(_ point: P2) -> P2 {
            var q = point
            if tucked, q.x > 10 {
                let hinge = P2(12, 1.2), k = min(1, (q.x - 10) / 3.5)
                q = hinge + rotate(q - hinge, -tilt * k)
            }
            let d = q - P2(-1, 8)
            return paper(l.end) + P2(d.x * dir.x - d.y * dir.y, d.x * dir.y + d.y * dir.x)
        }
        r.draw(SideArt.leg[0], place(SideArt.leg[0]))
        for (i, t) in SideArt.toes.enumerated() { r.blob(t, light: t[4] + P2(0, -0.8), map: sole, kind: i == 0 ? 0.95 : 0.8, edge: i == 0 ? 1.2 : 0.7) }
        r.blob(SideArt.foot, light: P2(3.5, 6.4), map: sole)
        if r.fine { for l in SideArt.instep { r.line(l, sole, r.ink.crease, 0.35, opacity: 0.3) } }
        for f in SideArt.leg.dropFirst() { r.draw(f, place(f)) }
        // Kneecap and ankle keep their shape and turn half way.
        let bend = chain.turn(2) - chain.turn(1) // the short way round, also across half a turn
        let half = chain.turn(1) + atan2(sin(bend), cos(bend)) / 2, knee = paper(l.mid)
        r.blob([P2(-0.6, 4), P2(1.8, 2.8), P2(2.2, 0), P2(1.2, -3), P2(-1, -3.4), P2(-2, 0)], light: P2(0.6, 1), map: { knee + rotate(P2(5.4, 0.6) + $0, half) }, edge: 0.5)
        r.blob([P2(-1.3, 0), P2(0, 1.6), P2(1.3, 0), P2(0, -1.6)], light: P2(0.2, 0.4), map: { paper(l.end) + rotate($0 + P2(0, 0.6), chain.turn(2)) }, kind: 0.8, edge: 0.3)
    }

    private func arm(_ r: FigureRenderer, _ l: Joints.Limb, grip: Move.Grip) {
        let chain = armChain(l)
        for f in SideArt.arm { r.draw(f) { chain($0) } }
        let dir = simd_normalize(paper(l.tip) - paper(l.end)), across = P2(-dir.y, dir.x), c = paper(l.end)
        hand(r, grip: grip) { c + dir * $0.x + across * $0.y }
    }

    /// x runs along the hand, y across it. A fist has four fingers wrapped around the handle and the thumb over them.
    private func hand(_ r: FigureRenderer, grip: Move.Grip, _ m: @escaping (P2) -> P2) {
        if grip == .open {
            r.blob([P2(-1.6, -2.4), P2(5, -2.6), P2(12, -2.2), P2(17.6, -1.6), P2(18.2, -0.4), P2(13, 0.8), P2(8, 1.8), P2(3.4, 3), P2(-1.4, 2.9)], light: P2(5, 0.8), map: m)
            guard r.fine else { return }
            r.line([P2(9, 0.9), P2(13, -0.2), P2(17.4, -0.9)], m, r.ink.crease, 0.35, opacity: 0.5)
            r.blob([P2(4, -2.6), P2(8, -2.9), P2(11, -2.5), P2(8, -1.2), P2(4.4, -0.8)], light: P2(7, -1.8), map: m, edge: 0.5)
            return
        }
        r.blob([P2(-1.5, -2.8), P2(2, -4), P2(6.4, -4.5), P2(9.4, -3.6), P2(10, 0.2), P2(9.2, 3.8), P2(5.6, 4.5), P2(1.6, 3.3), P2(-1.5, 2.6)], light: P2(4, 0.6), map: m)
        guard r.fine else { return }
        for i in 0..<4 {
            let y = -3.3 + 2.15 * Double(i), x = [8.4, 9.3, 9.2, 8.2][i]
            r.blob([P2(x - 3.4, y - 0.9), P2(x, y - 1.05), P2(x + 1.5, y), P2(x, y + 1.05), P2(x - 3.4, y + 0.9)], light: P2(x - 0.6, y), map: m, edge: 0.55)
        }
        r.blob([P2(2.2, -3.6), P2(5, -4.6), P2(7.6, -3.2), P2(8, -1.2), P2(6.2, -1.2), P2(3.8, -2)], light: P2(5.8, -3), map: m, edge: 0.55)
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
        // An arm that only supports the body does not glow.
        var farArm = far
        if pose.right != nil { farArm.active = [:] }
        arm(farArm, joints.armR, grip: pose.right == nil ? move.grip : .open)
        leg(far, joints.legR)
        let trunk = trunkChain()
        for pass in [FigureRenderer.Pass.outline, .fill] { for f in SideArt.trunk where f.kind == .base { r.draw(f, { trunk($0) }, only: pass) } }
        for f in SideArt.trunk where f.kind != .base { r.draw(f) { trunk($0) } }
        head(r)
        leg(r, joints.legL)
        for tool in move.tools { Equipment.draw(tool, .between, r, self) }
        arm(r, joints.armL, grip: move.grip)
    }

    // MARK: Front and back

    private func drawFrontal(_ r: FigureRenderer, _ art: FrontalArt) {
        let rise = joints.hip.y - 93, lift = pose.scapula.y, seated = joints.legL.mid.y > joints.hip.y - 20
        // The limb on the right side of the picture is +1.
        func arm(_ side: Double) -> Joints.Limb { (side > 0) == (move.view == .front) ? joints.armL : joints.armR }
        func leg(_ side: Double) -> Joints.Limb { (side > 0) == (move.view == .front) ? joints.legL : joints.legR }
        func mirror(_ chain: [P2], _ side: Double) -> [P2] { chain.map { P2($0.x * side, $0.y) } }
        let sides = [1.0, -1.0]
        // Raised shoulder blades take the top of the trunk along.
        func trunk(_ q: P2) -> P2 {
            let k = max(0, min(1, (q.y - 128) / 16)) * max(0, min(1, (abs(q.x) - 4) / 12))
            return P2(q.x, q.y + rise + lift * k)
        }
        func legMap(_ side: Double) -> (P2) -> P2 {
            let l = leg(side), knee = paper(l.mid), root = seated ? knee + P2(0, Build.thigh) : paper(l.root)
            let chain = BoneChain(rest: mirror(FrontArt.legRest, side), now: [root + P2(-1 * side, 13), root, knee, paper(l.end)], soft: [10, 6])
            return { chain(P2($0.x * side, $0.y)) }
        }
        func armMap(_ side: Double) -> (P2) -> P2 {
            let l = arm(side)
            let chain = BoneChain(rest: mirror(FrontArt.armRest, side), now: [paper(l.root) + P2(-2 * side, 7.4), paper(l.root), paper(l.mid), paper(l.end), paper(l.tip)], soft: [9.5, 5, 2])
            return { chain(P2($0.x * side, $0.y)) }
        }
        let maps = sides.map { (side: $0, leg: legMap($0), arm: armMap($0)) }
        // On a seat only the lower legs are seen below it.
        let legs = seated ? art.leg.filter { $0.a[0].y < 60 || $0.kind == .base }.map(Self.belowKnee) : art.leg

        for pass in [FigureRenderer.Pass.outline, .fill] {
            for m in maps { r.draw(legs[0], m.leg, only: pass) }
            for f in art.bases { r.draw(f, trunk, only: pass) }
            for m in maps { r.draw(art.arm[0], m.arm, only: pass) }
        }
        for m in maps {
            r.blob(art.foot, light: art.foot[0] + P2(2.6, -6), map: m.leg)
            if r.fine, move.view == .front { for x in [2.6, 5, 7.2] { r.line([art.foot[0] + P2(x + 1.4, -9), art.foot[0] + P2(x + 2, -11.6)], m.leg, r.ink.crease, 0.35, opacity: 0.45) } }
            for f in legs.dropFirst() { r.draw(f, m.leg) }
            if let cap = art.kneecap { r.blob(cap, light: cap[0] + P2(-0.4, -2.6), map: m.leg, edge: 0.5) }
        }
        for tool in move.tools { Equipment.draw(tool, .between, r, self) }
        for f in art.middle { r.draw(f, trunk) }
        for f in art.trunk {
            for m in maps {
                r.draw(f) { q in
                    let t = trunk(P2(q.x * m.side, q.y))
                    guard art.tied.contains(f.group) else { return t }
                    let k = max(0, min(1, (q.x - 14) / 6)) * max(0, min(1, (q.y - 118) / 12)) * 0.55
                    return t + (m.arm(q) - t) * k
                }
            }
        }
        r.line(art.line, trunk, r.ink.seam, 0.5, opacity: 0.5)
        let head: (P2) -> P2 = { P2($0.x, $0.y + rise) }
        for s in sides { r.blob(FrontArt.ear, light: FrontArt.ear[1], map: { head(P2($0.x * s, $0.y)) }, kind: 0.6) }
        r.blob(FrontArt.head, light: P2(-1, 166), map: head)
        if r.fine { for s in sides { r.line(art.plane, { head(P2($0.x * s, $0.y)) }, r.ink.crease, 0.45, opacity: 0.22) } }

        for m in maps {
            let l = arm(m.side)
            // Where the forearm crosses the body it needs its own ground.
            if l.end.y < joints.neck.y, abs(paper(l.end).x) < 34 { r.draw(art.arm[0], m.arm) }
            for f in art.arm.dropFirst() { r.draw(f, m.arm) }
            shoulderCap(r, art, trunk: { trunk(P2($0.x * m.side, $0.y)) }, arm: m.arm)
            var dir = paper(l.tip) - paper(l.end)
            dir = simd_length(dir) < 3 ? P2(0, 1) : simd_normalize(dir)
            let across = P2(dir.y, -dir.x) * m.side, c = paper(l.end)
            Equipment.held(move, r, at: c + dir * 5.6, side: m.side)
            hand(r, grip: move.grip) { c + dir * $0.x - across * $0.y }
        }
    }

    private static func belowKnee(_ f: Flesh) -> Flesh {
        guard f.kind == .base else { return f }
        var out = f
        out.a = f.a.filter { $0.y < 48 }
        out.b = f.b.filter { $0.y < 48 }
        return out
    }

    /// The deltoid wraps the shoulder: broad along the collarbone and the shoulder blade, pointed where it ends on the arm.
    /// Its three parts share their borders, so it reads as one cap that runs on into the arm.
    private func shoulderCap(_ r: FigureRenderer, _ art: FrontalArt, trunk: (P2) -> P2, arm: (P2) -> P2) {
        let inner = trunk(art.cap.inner), outer = trunk(art.cap.outer), end = arm(art.cap.insertion), middle = (inner + outer) / 2
        let axis = simd_normalize(end - middle), normal = P2(-axis.y, axis.x)
        // Which end of the bone lies on which side depends on how far the arm is up.
        var first = simd_dot(inner - middle, normal) < 0 ? inner : outer, second = simd_dot(inner - middle, normal) < 0 ? outer : inner
        // Seen along the bone the cap still has the thickness of the shoulder, most of it below the bone.
        let missing = max(0, 9.5 - simd_dot(second - first, normal)), under = normal.y < 0 ? 0.68 : 0.32
        first -= normal * (missing * (1 - under))
        second += normal * (missing * under)
        let hanging = max(0, (-axis.y + 0.25) / 1.25) // 1 when the arm hangs
        let body = P2(0, joints.hip.y + 44)
        func edge(_ from: P2, _ side: Double) -> [P2] {
            let away = simd_dot(normal * side, (from + end) / 2 - body) > 0
            let bow = away ? 1.5 + 3.5 * hanging : 0.9 - 0.6 * hanging
            return [0, 0.2, 0.45, 0.72, 1].map { t in from + (end - from) * t + normal * (side * bow * sin(.pi * pow(t, 0.8))) }
        }
        let a = edge(first, -1), b = edge(second, 1)
        for i in 0..<3 {
            func cut(_ u: Double) -> [P2] { zip(a, b).map { $0 + ($1 - $0) * u } }
            var f = Flesh("deltoid \(i)", "shoulders", .arm, cut(Double(i) / 3), cut(Double(i + 1) / 3), fibres: 4, light: 0)
            f.broad = true
            r.draw(f) { $0 }
        }
    }
}
