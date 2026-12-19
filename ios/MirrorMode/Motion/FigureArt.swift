import Foundation
import simd

/// One drawn piece: two edges from one end to the other, in centimetres of the standing reference drawing.
struct Flesh: Sendable {
    enum Chain: Sendable { case trunk, arm, leg, pelvis }
    enum Kind: Sendable { case muscle, base, tendon, bone }
    var name: String
    var group: String
    var chain: Chain
    var kind: Kind
    var a: [P2], b: [P2]
    var fibres: Int
    /// Where the light sits, -1 edge a, +1 edge b.
    var light: Double
    /// Cross lines, as in the straight abdominal muscle.
    var bands: [Double] = []
    /// The first end stays broad, where a muscle is attached along a bone.
    var broad = false

    init(_ name: String, _ group: String = "", _ chain: Chain, kind: Kind = .muscle, _ a: [P2], _ b: [P2], fibres: Int = 5, light: Double = 0, bands: [Double] = []) {
        (self.name, self.group, self.chain, self.kind, self.a, self.b, self.fibres, self.light, self.bands) = (name, group, chain, kind, a, b, fibres, light, bands)
    }
}

private func p(_ x: Double, _ y: Double) -> P2 { P2(x, y) }

/// The body from its left side, facing right. Edge a is the back, edge b the front.
enum SideArt {
    static let trunkRest = [p(0, 93), p(-2, 106), p(-1, 151), p(3, 178)]
    static let armRest = [p(-1, 151), p(-1, 144), p(-2, 113), p(0, 87), p(0.5, 79)]
    static let legRest = [p(-2, 106), p(0, 93), p(1, 50), p(-1, 8)]

    static let leg: [Flesh] = [
        Flesh("leg", "", .leg, kind: .base,
              [p(-6.4, 105), p(-10.4, 99), p(-12.6, 92), p(-12.3, 85), p(-10.8, 78), p(-9.9, 71), p(-9.4, 64), p(-7.8, 56), p(-6, 50), p(-7, 44), p(-9.2, 37), p(-8.8, 30), p(-6.6, 23), p(-4.9, 16), p(-4.6, 9), p(-4.4, 5)],
              [p(7.5, 104), p(9, 98), p(10, 92), p(11, 84), p(11.3, 75), p(10.4, 65), p(8.8, 58), p(7.8, 53), p(7.2, 48), p(5.2, 43), p(4.8, 36), p(4.1, 28), p(3.2, 20), p(3, 13), p(4.2, 9), p(5, 5)]),
        Flesh("semitendinosus", "hamstrings", .leg, [p(-10.6, 81), p(-9.8, 71), p(-9.2, 61), p(-7, 53), p(-5.4, 45)], [p(-6.5, 81), p(-6.6, 71), p(-6.2, 61), p(-5, 53), p(-4.2, 45)], fibres: 3),
        Flesh("biceps femoris", "hamstrings", .leg, [p(-7, 83), p(-7.6, 72), p(-6.8, 62), p(-5.2, 54), p(-3, 46)], [p(-3.6, 85), p(-3.6, 74), p(-3.1, 63), p(-2.2, 55), p(-1, 46)], fibres: 4),
        Flesh("vastus lateralis", "quads", .leg, [p(-2, 91), p(-4, 80), p(-3.4, 69), p(-0.8, 60), p(2.8, 53.5)], [p(4, 91), p(6.8, 80), p(7.1, 69), p(6.9, 60), p(5.8, 53.5)], fibres: 7, light: 0.1),
        Flesh("rectus femoris", "quads", .leg, [p(4, 93), p(6.2, 86), p(7, 77), p(6.8, 66), p(5.8, 56)], [p(7, 94), p(10.4, 87), p(11.1, 77), p(10, 66), p(7.8, 55)], fibres: 4, light: 0.2),
        Flesh("gluteus medius", "glutes", .pelvis, [p(-8.4, 106), p(-8, 100), p(-5.4, 94), p(-1.4, 90)], [p(3.6, 107), p(3.4, 101), p(2, 95), p(1, 91)], fibres: 6),
        Flesh("gluteus maximus", "glutes", .leg, [p(-7.6, 107), p(-10.8, 99.5), p(-12.9, 92), p(-12.4, 84), p(-10.6, 76.5), p(-8.4, 70)], [p(-6, 105), p(-3.2, 98.5), p(-1.4, 91.5), p(-2, 84.5), p(-5, 77.5), p(-7.4, 70.5)], fibres: 8, light: 0),
        Flesh("gastrocnemius", "calves", .leg, [p(-5, 49.5), p(-7.8, 43.5), p(-9.3, 36.5), p(-8.4, 29.5), p(-5.6, 22.5)], [p(-1.8, 48), p(-1.5, 42), p(-2.6, 35), p(-4, 28), p(-4.6, 22.5)], fibres: 6, light: -0.1),
        Flesh("soleus", "calves", .leg, [p(-2.4, 37), p(-4, 29.5), p(-5.5, 23), p(-4.8, 16), p(-4.2, 9)], [p(-1, 37), p(-1.3, 29.5), p(-2, 22), p(-2.9, 15), p(-3.3, 9)], fibres: 3),
        Flesh("peroneus", "", .leg, [p(-1, 46), p(-1, 37), p(-1.2, 27), p(-2, 17), p(-2.2, 9)], [p(1.5, 46), p(1.4, 37), p(0.8, 27), p(-0.4, 17), p(-0.8, 8)], fibres: 3),
        Flesh("tibialis anterior", "", .leg, [p(2, 45.5), p(1.6, 37), p(1.1, 27), p(0.8, 18), p(1.8, 10)], [p(4.4, 45), p(4.9, 36), p(4.1, 27), p(3.1, 18), p(3.8, 10)], fibres: 4),
    ]

static let foot = [p(-6, 8.8), p(-7.3, 4), p(-6, 0.2), p(-1, 0.5), p(5, 1.4), p(11, 0.2), p(16.5, 0), p(18.6, 1.6), p(17.8, 4.2), p(13.6, 5.8), p(8.8, 8.2), p(4.8, 10.6)]
    static let toes: [[P2]] = [
        [p(15, 0.1), p(20.6, 0.1), p(22.6, 1.4), p(21.6, 3.3), p(17, 4.5), p(15, 3)],
        [p(13.4, 0.1), p(17.4, 0), p(18.6, 1.2), p(17.8, 2.8), p(14.6, 3.6), p(13, 2.4)],
    ]
    static let instep = [[p(3.6, 9), p(9.5, 6.6), p(16.6, 3.8)], [p(1.6, 7.4), p(8, 5), p(14, 2.8)]]

    static let trunk: [Flesh] = [
        Flesh("neck", "", .trunk, kind: .base, [p(-11, 143), p(-7.8, 151), p(-6.6, 157), p(-6.4, 165)], [p(7, 144), p(6, 150), p(6.6, 155), p(8, 161)], fibres: 0),
        Flesh("trunk", "", .trunk, kind: .base,
              [p(-10.4, 94), p(-9, 101), p(-8.3, 107), p(-8.9, 114), p(-11.2, 123), p(-13.2, 132), p(-13, 140), p(-9.6, 147), p(-6.4, 152)],
              [p(9.6, 94), p(9.8, 101), p(9.8, 108), p(9.8, 115), p(11.4, 122), p(13.6, 130), p(13.2, 137), p(9.6, 144), p(5, 150)]),
        Flesh("erector spinae", "lower_back", .trunk, [p(-9.6, 100), p(-8.5, 107), p(-9, 114), p(-11.4, 123)], [p(-5, 100), p(-4.8, 107), p(-6, 114), p(-9, 122)], fibres: 4),
        Flesh("external oblique", "obliques", .trunk, [p(-5, 101), p(-4.8, 108), p(-3.6, 115), p(0, 122)], [p(5.4, 98), p(6.6, 106), p(6.8, 114), p(7.2, 121)], fibres: 7),
        Flesh("rectus abdominis", "abs", .trunk, [p(5.4, 96), p(6.6, 104), p(6.8, 113), p(7.6, 122)], [p(9.4, 96), p(9.8, 104), p(9.8, 113), p(11.4, 122)], fibres: 2, light: 0.1),
        Flesh("latissimus", "lats", .trunk, [p(-7, 105), p(-9, 114), p(-11.6, 123), p(-12.8, 131), p(-7, 138)], [p(-5.4, 105), p(-3.6, 114), p(-0.8, 122), p(1.4, 130), p(0.4, 138)], fibres: 9, light: -0.1),
        Flesh("serratus 1", "", .trunk, [p(-0.4, 123), p(2.6, 120.6), p(6, 119)], [p(0, 126), p(3.4, 124.6), p(6.8, 121.6)], fibres: 2),
        Flesh("serratus 2", "", .trunk, [p(0.4, 127), p(3.4, 125), p(7, 123)], [p(0.8, 130), p(4.2, 129), p(7.8, 126)], fibres: 2),
        Flesh("teres and infraspinatus", "upper_back", .trunk, [p(-12.9, 130.5), p(-12.8, 136), p(-9.6, 142)], [p(-5, 131), p(-3.6, 136), p(-4, 142)], fibres: 6),
        Flesh("trapezius", "upper_back", .trunk, [p(-12.8, 130), p(-13, 138), p(-10, 146), p(-6.4, 152), p(-5.2, 160)], [p(-11, 130), p(-9, 138), p(-4.6, 145.5), p(-2.8, 151), p(-3.6, 160)], fibres: 4),
        Flesh("pectoralis", "chest", .trunk, [p(1, 143), p(0.6, 137), p(2.4, 131), p(7, 126.6)], [p(8.4, 144.4), p(12.4, 139), p(13.8, 133), p(11.8, 127.4)], fibres: 7, light: 0.2),
        Flesh("sternomastoid", "", .trunk, [p(2.6, 148), p(0.8, 153.5), p(-2.8, 160.5)], [p(5.2, 148.4), p(3.8, 154), p(0, 161.5)], fibres: 3),
    ]

    /// Head as one closed outline from the back of the skull. Calm and without a face, like the body map.
    static let head = [p(-7.4, 167), p(-6.2, 173.6), p(-1.6, 178), p(4.6, 178.4), p(9.6, 175.2), p(11.6, 170.4), p(12, 167), p(12.7, 164.4), p(12.1, 162.4), p(12, 159.8), p(11, 156.8), p(8, 155.2), p(4, 156.4), p(0.8, 158.6), p(-3.4, 159.4), p(-6.6, 162)]
    static let ear = [p(-0.4, 168.6), p(1, 169), p(1.9, 167.8), p(1.6, 165.4), p(0.6, 164), p(-0.2, 165.4)]
    /// Planes of the head: temple to jaw.
    static let face = [p(5, 177.6), p(6.4, 171), p(5.8, 164.6), p(7.4, 156)]

    static let arm: [Flesh] = [
        Flesh("arm", "", .arm, kind: .base,
              [p(-5, 148), p(-8, 142), p(-7.8, 135), p(-7.6, 127), p(-6.8, 119.5), p(-5.2, 113), p(-5.4, 107), p(-4.6, 100), p(-3, 92), p(-2.8, 86)],
              [p(3.4, 149), p(6.6, 143), p(5.6, 135), p(5, 127), p(4, 119.5), p(3.2, 113.5), p(4, 108), p(3.4, 101), p(2.6, 93), p(2.8, 86)]),
        Flesh("triceps long", "triceps", .arm, [p(-6.6, 135), p(-7.9, 127), p(-6.9, 119.5), p(-4.6, 114)], [p(-4.6, 134), p(-5.4, 127), p(-5, 120), p(-3.8, 114)], fibres: 3),
        Flesh("triceps lateral", "triceps", .arm, [p(-5, 133.5), p(-5.9, 127), p(-5.4, 120), p(-3.8, 114)], [p(-2.4, 130), p(-2.2, 124), p(-2.6, 118.6), p(-2.8, 114)], fibres: 4),
        Flesh("brachialis", "biceps", .arm, [p(-2.2, 127), p(-2.2, 121), p(-1.8, 115)], [p(-0.4, 127), p(0, 121), p(0.6, 114)], fibres: 2),
        Flesh("biceps", "biceps", .arm, [p(-0.4, 132), p(-0.3, 126), p(0, 119.5), p(0.9, 112.6)], [p(3.6, 133), p(5.1, 126.4), p(4.1, 119.5), p(1.9, 112.4)], fibres: 4, light: 0.1),
        Flesh("deltoid rear", "shoulders", .arm, [p(-5, 147.5), p(-8.1, 141.6), p(-6.9, 134), p(-2.9, 126)], [p(-2.8, 148.6), p(-4, 141.6), p(-3.6, 134), p(-2.2, 126)], fibres: 4),
        Flesh("deltoid front", "shoulders", .arm, [p(1, 149), p(2, 142), p(1.2, 134.6), p(-1.2, 126)], [p(3.6, 148.6), p(6.7, 142.6), p(5.2, 134.6), p(-0.6, 126)], fibres: 4),
        Flesh("deltoid middle", "shoulders", .arm, [p(-3, 149), p(-4.4, 141.6), p(-3.9, 134), p(-2.1, 125)], [p(1.2, 149.4), p(2.2, 142), p(1.5, 134.4), p(-1, 125)], fibres: 5, light: 0),
        Flesh("flexors", "forearms", .arm, [p(-4.9, 112), p(-5.4, 106), p(-4.4, 99), p(-2.6, 89)], [p(-2.6, 112.5), p(-2.7, 106), p(-2.2, 99), p(-1.5, 89)], fibres: 3),
        Flesh("extensors", "forearms", .arm, [p(-2.6, 113), p(-2.8, 106), p(-2.2, 98), p(-1.4, 89)], [p(-0.4, 114), p(0.2, 106.5), p(0.1, 98), p(0.2, 89)], fibres: 3),
        Flesh("brachioradialis", "forearms", .arm, [p(-1.2, 119), p(-0.1, 110), p(0.4, 101.5), p(0.6, 92)], [p(1.4, 118.4), p(3.9, 109.6), p(3.3, 101.5), p(1.9, 92)], fibres: 4, light: 0.1),
    ]
}

/// Everything the frontal drawings need; the front and the back fill it differently.
struct FrontalArt: Sendable {
    var bases: [Flesh], middle: [Flesh], line: [P2], trunk: [Flesh], leg: [Flesh], arm: [Flesh], foot: [P2], kneecap: [P2]?
    /// Muscles that end on the upper arm and follow it.
    var tied: Set<String>
    /// Shoulder cap: along the collarbone or the shoulder blade, then to the outer side of the upper arm.
    var cap: (inner: P2, outer: P2, insertion: P2)
    var plane: [P2]
}

/// The body from the front. Traced by eye in the proportions of the body map: edge a is the inner side, edge b the outer one.
/// Only the figure's left half is described, the other one is its mirror image.
enum FrontArt {
    /// From a sheet 1365 x 2048 to centimetres: the middle of the body is x = 0, the sole y = 0.
    private static func q(_ x: Double, _ y: Double) -> P2 { P2((x - 683) / 10.75, (1975 - y) / 10.75) }
    private static func e(_ v: [(Double, Double)]) -> [P2] { v.map { q($0.0, $0.1) } }

    static let armRest = [q(884, 372), q(905, 452), q(985, 730), q(1062, 985), q(1086, 1075)]
    static let legRest = [q(755, 845), q(765, 985), q(832, 1400), q(850, 1845)]
    static let wristRest = q(1062, 985)

    private static func both(_ v: [(Double, Double)]) -> (a: [P2], b: [P2]) { (e(v.map { (1366 - $0.0, $0.1) }), e(v)) }
    static let bases: [Flesh] = [
        { let s = both([(752, 235), (758, 310), (800, 372)]); return Flesh("neck", "", .trunk, kind: .base, s.a, s.b) }(),
        { let s = both([(812, 372), (905, 420), (900, 540), (872, 660), (848, 775), (858, 880), (830, 985), (760, 1062)]); return Flesh("trunk", "", .trunk, kind: .base, s.a, s.b) }(),
    ]
    /// Pieces on the middle line, drawn once.
    static let middle: [Flesh] = [
        Flesh("pelvis", "", .trunk, kind: .bone, e([(606, 925), (628, 985), (662, 1050)]), e([(760, 925), (738, 985), (704, 1050)]), fibres: 0, light: 0),
    ]
    static let line = e([(683, 408), (683, 560), (683, 700), (683, 850), (683, 978)])

    static let trunk: [Flesh] = [
        Flesh("gluteus medius", "glutes", .trunk, e([(800, 905), (800, 960), (796, 1020)]), e([(856, 868), (874, 950), (868, 1040)]), fibres: 4),
        Flesh("latissimus", "lats", .trunk, e([(866, 520), (860, 600), (846, 700)]), e([(898, 505), (892, 610), (856, 720)]), fibres: 2),
        Flesh("external oblique", "obliques", .trunk, e([(790, 640), (778, 740), (770, 830), (770, 900), (748, 950)]), e([(862, 640), (848, 730), (843, 800), (852, 862), (790, 925)]), fibres: 5),
        Flesh("serratus 1", "", .trunk, e([(786, 592), (826, 590), (866, 560)]), e([(790, 622), (832, 624), (868, 594)]), fibres: 2),
        Flesh("serratus 2", "", .trunk, e([(790, 628), (828, 630), (862, 602)]), e([(794, 660), (830, 664), (862, 636)]), fibres: 2),
        Flesh("serratus 3", "", .trunk, e([(788, 668), (824, 670), (856, 644)]), e([(788, 700), (822, 704), (850, 680)]), fibres: 2),
        Flesh("rectus abdominis", "abs", .trunk, e([(687, 582), (686, 690), (686, 800), (686, 900), (687, 985)]), e([(772, 588), (784, 680), (770, 780), (764, 870), (712, 985)]), fibres: 3, light: 0, bands: [0.2, 0.41, 0.61]),
        Flesh("pectoralis", "chest", .trunk, e([(696, 424), (752, 402), (828, 408), (900, 452)]), e([(696, 556), (742, 586), (826, 566), (902, 486)]), fibres: 8, light: -0.1),
        Flesh("trapezius", "traps", .trunk, e([(750, 290), (768, 340), (822, 368), (884, 386)]), e([(738, 330), (752, 374), (806, 392), (868, 400)]), fibres: 3),
        Flesh("sternomastoid", "", .trunk, e([(728, 276), (710, 340), (688, 402)]), e([(750, 280), (740, 342), (706, 408)]), fibres: 2),
        Flesh("collarbone", "", .trunk, kind: .tendon, e([(694, 404), (760, 396), (826, 400), (872, 396)]), e([(694, 414), (760, 406), (826, 409), (872, 406)]), fibres: 0),
    ]

    static let leg: [Flesh] = [
        Flesh("leg", "", .leg, kind: .base, e([(686, 1040), (694, 1120), (710, 1230), (742, 1330), (770, 1400), (768, 1470), (764, 1560), (784, 1660), (814, 1760), (822, 1840), (818, 1880)]),
              e([(852, 880), (888, 1000), (908, 1110), (914, 1210), (906, 1310), (886, 1390), (894, 1455), (916, 1545), (906, 1645), (886, 1745), (872, 1835), (880, 1880)])),
        Flesh("adductors", "", .leg, e([(694, 1058), (708, 1160), (734, 1260)]), e([(778, 1000), (760, 1110), (752, 1240)]), fibres: 4),
        Flesh("vastus lateralis", "quads", .leg, e([(858, 985), (856, 1110), (850, 1240), (850, 1352)]), e([(884, 985), (910, 1120), (907, 1250), (880, 1368)]), fibres: 4, light: -0.1),
        Flesh("rectus femoris", "quads", .leg, e([(806, 985), (786, 1110), (790, 1240), (816, 1356)]), e([(852, 965), (856, 1110), (850, 1240), (840, 1358)]), fibres: 5, light: 0),
        Flesh("vastus medialis", "quads", .leg, e([(770, 1170), (750, 1262), (758, 1340), (798, 1384)]), e([(786, 1170), (792, 1262), (810, 1330), (818, 1378)]), fibres: 4),
        Flesh("sartorius", "", .leg, e([(838, 884), (788, 1000), (756, 1120), (748, 1250), (764, 1392)]), e([(856, 896), (812, 1010), (776, 1130), (765, 1255), (778, 1396)]), fibres: 2),
        Flesh("gastrocnemius", "calves", .leg, e([(772, 1440), (766, 1545), (786, 1662)]), e([(806, 1436), (816, 1545), (812, 1662)]), fibres: 3),
        Flesh("lateral calf", "calves", .leg, e([(874, 1440), (890, 1550), (876, 1672)]), e([(892, 1440), (914, 1548), (894, 1668)]), fibres: 2),
        Flesh("tibialis anterior", "", .leg, e([(842, 1440), (846, 1560), (846, 1690), (838, 1810)]), e([(872, 1440), (888, 1556), (872, 1690), (854, 1812)]), fibres: 4),
        Flesh("shin bone", "", .leg, kind: .tendon, e([(812, 1446), (820, 1560), (822, 1690), (824, 1810)]), e([(838, 1446), (842, 1560), (842, 1690), (836, 1810)]), fibres: 0),
    ]
    static let kneecap = e([(833, 1358), (862, 1376), (860, 1412), (834, 1436), (806, 1412), (804, 1376)])
    static let foot = e([(820, 1840), (872, 1838), (892, 1886), (924, 1934), (930, 1962), (884, 1976), (836, 1976), (812, 1958), (810, 1896)])

    static let arm: [Flesh] = [
        Flesh("arm", "", .arm, kind: .base, e([(884, 452), (890, 500), (898, 560), (918, 645), (938, 720), (944, 765), (962, 845), (996, 920), (1030, 985), (1038, 1010)]),
              e([(930, 420), (972, 440), (994, 490), (1004, 570), (1026, 650), (1032, 722), (1048, 775), (1074, 850), (1088, 920), (1092, 985), (1094, 1010)])),
        Flesh("triceps inner", "triceps", .arm, e([(892, 520), (902, 600), (924, 690), (950, 742)]), e([(912, 530), (922, 610), (942, 690), (958, 742)]), fibres: 2),
        Flesh("biceps", "biceps", .arm, e([(914, 516), (920, 590), (942, 680), (976, 748)]), e([(950, 530), (982, 600), (996, 680), (990, 750)]), fibres: 5),
        Flesh("triceps outer", "triceps", .arm, e([(974, 548), (990, 620), (1004, 690), (1004, 738)]), e([(996, 540), (1026, 630), (1032, 705), (1016, 742)]), fibres: 3),
        Flesh("flexors inner", "forearms", .arm, e([(944, 752), (962, 835), (996, 915), (1034, 985)]), e([(982, 770), (1002, 845), (1028, 915), (1050, 985)]), fibres: 3),
        Flesh("flexors", "forearms", .arm, e([(986, 772), (1006, 845), (1032, 915), (1054, 985)]), e([(1004, 766), (1034, 850), (1058, 920), (1070, 985)]), fibres: 3),
        Flesh("brachioradialis", "forearms", .arm, e([(1004, 690), (1010, 770), (1040, 860), (1066, 950)]), e([(1030, 700), (1054, 785), (1080, 865), (1084, 950)]), fibres: 4),
    ]
    static let head = e([(683, 60), (728, 68), (760, 100), (770, 150), (766, 200), (750, 246), (722, 280), (683, 292), (644, 280), (616, 246), (600, 200), (596, 150), (606, 100), (638, 68)])
    static let ear = e([(768, 180), (782, 182), (780, 212), (766, 232)])
    static let plane = e([(722, 70), (742, 130), (738, 200), (716, 282)])

    static let art = FrontalArt(bases: bases, middle: middle, line: line, trunk: trunk, leg: leg, arm: arm, foot: foot, kneecap: kneecap, tied: ["chest"],
                                cap: (q(846, 404), q(922, 404), q(974, 592)), plane: plane)

    // MARK: From behind

    private static let backTrunk: [Flesh] = [
        Flesh("gluteus medius", "glutes", .trunk, e([(776, 858), (822, 888), (846, 960)]), e([(846, 858), (878, 930), (872, 1030)]), fibres: 4),
        Flesh("external oblique", "obliques", .trunk, e([(792, 770), (786, 820), (790, 862)]), e([(850, 715), (846, 790), (850, 866)]), fibres: 3),
        Flesh("erector spinae", "lower_back", .trunk, e([(690, 640), (688, 740), (688, 840), (689, 930)]), e([(712, 650), (756, 760), (748, 850), (702, 935)]), fibres: 4),
        Flesh("latissimus", "lats", .trunk, e([(700, 655), (764, 590), (838, 566), (902, 520)]), e([(770, 826), (826, 764), (872, 672), (906, 560)]), fibres: 9, light: -0.1),
        Flesh("teres and infraspinatus", "upper_back", .trunk, e([(790, 560), (786, 498), (816, 428)]), e([(868, 566), (898, 506), (874, 432)]), fibres: 5),
        Flesh("trapezius", "upper_back", .trunk, e([(687, 236), (687, 330), (687, 430), (687, 540), (688, 650)]), e([(744, 246), (790, 352), (842, 418), (768, 520), (698, 650)]), fibres: 7, light: -0.1),
        Flesh("trapezius top", "traps", .trunk, e([(742, 262), (768, 336), (822, 366), (892, 386)]), e([(728, 300), (756, 372), (808, 396), (872, 406)]), fibres: 3),
        Flesh("gluteus maximus", "glutes", .trunk, e([(688, 956), (690, 1010), (706, 1062), (748, 1100)]), e([(766, 872), (838, 902), (858, 990), (838, 1092)]), fibres: 8, light: 0),
    ]
    private static let backLeg: [Flesh] = [
        leg[0],
        Flesh("vastus lateralis", "quads", .leg, e([(866, 1030), (876, 1180), (868, 1350)]), e([(892, 1040), (910, 1190), (886, 1366)]), fibres: 3),
        Flesh("semitendinosus", "hamstrings", .leg, e([(700, 1078), (714, 1190), (744, 1310), (776, 1412)]), e([(764, 1086), (770, 1200), (786, 1320), (798, 1408)]), fibres: 5),
        Flesh("biceps femoris", "hamstrings", .leg, e([(772, 1086), (778, 1200), (798, 1320), (838, 1412)]), e([(852, 1082), (866, 1200), (862, 1320), (866, 1412)]), fibres: 5),
        Flesh("soleus", "calves", .leg, e([(790, 1620), (812, 1720), (830, 1850)]), e([(900, 1620), (884, 1720), (858, 1850)]), fibres: 3),
        Flesh("gastrocnemius inner", "calves", .leg, e([(786, 1424), (770, 1540), (798, 1676)]), e([(836, 1420), (842, 1550), (838, 1660)]), fibres: 5),
        Flesh("gastrocnemius outer", "calves", .leg, e([(842, 1420), (846, 1550), (850, 1660)]), e([(884, 1424), (914, 1540), (896, 1680)]), fibres: 5),
    ]
    private static let backArm: [Flesh] = [
        arm[0],
        Flesh("triceps long", "triceps", .arm, e([(900, 520), (904, 600), (932, 690), (968, 742)]), e([(944, 526), (972, 600), (978, 670), (982, 742)]), fibres: 4),
        Flesh("triceps lateral", "triceps", .arm, e([(950, 530), (982, 600), (994, 676), (990, 734)]), e([(986, 540), (1022, 620), (1030, 700), (1010, 742)]), fibres: 4),
        Flesh("flexors", "forearms", .arm, e([(944, 752), (962, 835), (996, 915), (1034, 985)]), e([(972, 770), (994, 845), (1022, 915), (1046, 985)]), fibres: 3),
        Flesh("extensors", "forearms", .arm, e([(978, 768), (1000, 845), (1028, 915), (1050, 985)]), e([(1010, 758), (1040, 850), (1060, 920), (1068, 985)]), fibres: 4),
        Flesh("brachioradialis", "forearms", .arm, e([(1010, 690), (1020, 770), (1048, 860), (1070, 960)]), e([(1032, 700), (1056, 785), (1082, 865), (1086, 960)]), fibres: 3),
    ]
    static let back = FrontalArt(bases: bases, middle: [], line: e([(683, 300), (683, 500), (683, 700), (683, 930)]), trunk: backTrunk, leg: backLeg, arm: backArm,
                                 foot: e([(818, 1840), (872, 1840), (890, 1890), (914, 1940), (912, 1970), (876, 1982), (832, 1982), (812, 1960), (810, 1896)]), kneecap: nil, tied: ["lats"],
                                 cap: (q(840, 404), q(922, 404), q(976, 592)), plane: e([(700, 250), (740, 240), (764, 205)]))
}
