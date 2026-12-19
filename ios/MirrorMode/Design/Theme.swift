import SwiftUI

/// Plain colour values, so contrast can be computed in tests.
struct RGBA: Sendable, Equatable {
    var r, g, b, a: Double

    init(_ hex: UInt32, _ a: Double = 1) {
        r = Double((hex >> 16) & 0xFF) / 255
        g = Double((hex >> 8) & 0xFF) / 255
        b = Double(hex & 0xFF) / 255
        self.a = a
    }

    var color: Color { Color(.sRGB, red: r, green: g, blue: b, opacity: a) }

    func over(_ back: RGBA) -> RGBA {
        var out = self
        out.r = r * a + back.r * (1 - a)
        out.g = g * a + back.g * (1 - a)
        out.b = b * a + back.b * (1 - a)
        out.a = 1
        return out
    }

    var luminance: Double {
        func lin(_ c: Double) -> Double { c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4) }
        return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
    }

    static func contrast(_ a: RGBA, _ b: RGBA) -> Double {
        let (x, y) = (a.luminance, b.luminance)
        return (max(x, y) + 0.05) / (min(x, y) + 0.05)
    }
}

enum ThemeID: String, CaseIterable, Codable, Sendable, Identifiable {
    case ember, tide, moss, paper
    var id: String { rawValue }
}

struct Palette: Sendable, Equatable {
    /// Page colour, and the three lights that glow behind it.
    var base, glowA, glowB, glowC: RGBA
    var surface, surfaceRaised, stroke: RGBA
    var ink, inkSoft: RGBA
    var accent, accentBright, accentInk: RGBA
    var good, caution, risk: RGBA
    /// Multiplied into the anatomical drawing.
    var figure: RGBA
}

@dynamicMemberLookup
struct Theme: Sendable, Equatable, Identifiable {
    let id: ThemeID
    let isDark: Bool
    let palette: Palette

    subscript(dynamicMember path: KeyPath<Palette, RGBA>) -> Color { palette[keyPath: path].color }

    var name: LocalizedStringKey {
        switch id {
        case .ember: "Ember"
        case .tide: "Tide"
        case .moss: "Moss"
        case .paper: "Paper"
        }
    }
    var feeling: LocalizedStringKey {
        switch id {
        case .ember: "Warm evening glow"
        case .tide: "Deep water, calm"
        case .moss: "Forest at night"
        case .paper: "Morning light"
        }
    }

    var accentFill: LinearGradient {
        LinearGradient(colors: [self.accentBright, self.accent], startPoint: .topLeading, endPoint: .bottomTrailing)
    }

    static let all: [ThemeID: Theme] = [.ember: ember, .tide: tide, .moss: moss, .paper: paper]

    static let ember = Theme(id: .ember, isDark: true, palette: Palette(
        base: RGBA(0x0A0706), glowA: RGBA(0x932804), glowB: RGBA(0x5A1404), glowC: RGBA(0x220A05),
        surface: RGBA(0x140D0A, 0.66), surfaceRaised: RGBA(0x2C211C, 0.86), stroke: RGBA(0xFFE4D2, 0.10),
        ink: RGBA(0xFFF5EE), inkSoft: RGBA(0xD6C6BC),
        accent: RGBA(0xFF6B1F), accentBright: RGBA(0xFF9A4A), accentInk: RGBA(0x1F0A00),
        good: RGBA(0x8FD6A6), caution: RGBA(0xFFC56B), risk: RGBA(0xFF9A90), figure: RGBA(0xE2CFC4)))

    static let tide = Theme(id: .tide, isDark: true, palette: Palette(
        base: RGBA(0x04090F), glowA: RGBA(0x0B4F78), glowB: RGBA(0x0A2B57), glowC: RGBA(0x061626),
        surface: RGBA(0x08121C, 0.66), surfaceRaised: RGBA(0x1A2935, 0.86), stroke: RGBA(0xD6ECFF, 0.10),
        ink: RGBA(0xF1F8FF), inkSoft: RGBA(0xAFC2D2),
        accent: RGBA(0x6CC8F7), accentBright: RGBA(0xB4E6FF), accentInk: RGBA(0x03192A),
        good: RGBA(0x86DDBF), caution: RGBA(0xF8CF7F), risk: RGBA(0xFFA3A0), figure: RGBA(0xC3D6E6)))

    static let moss = Theme(id: .moss, isDark: true, palette: Palette(
        base: RGBA(0x060A07), glowA: RGBA(0x2B5A1E), glowB: RGBA(0x123A2A), glowC: RGBA(0x0B1A10),
        surface: RGBA(0x0B130D, 0.66), surfaceRaised: RGBA(0x1F2A21, 0.86), stroke: RGBA(0xE4FFD9, 0.10),
        ink: RGBA(0xF4FAF1), inkSoft: RGBA(0xB6C5B4),
        accent: RGBA(0xB8E63C), accentBright: RGBA(0xDCF97A), accentInk: RGBA(0x131C02),
        good: RGBA(0x83DDB0), caution: RGBA(0xF6CC74), risk: RGBA(0xFFA79B), figure: RGBA(0xCAD8C6)))

    static let paper = Theme(id: .paper, isDark: false, palette: Palette(
        base: RGBA(0xF7F2EA), glowA: RGBA(0xFFD2B0), glowB: RGBA(0xFBE3C6), glowC: RGBA(0xF8EBDC),
        surface: RGBA(0xFFFFFF, 0.72), surfaceRaised: RGBA(0xFFFFFF, 0.92), stroke: RGBA(0x5A3A22, 0.10),
        ink: RGBA(0x231A14), inkSoft: RGBA(0x655649),
        accent: RGBA(0xB33F14), accentBright: RGBA(0xC44F1F), accentInk: RGBA(0xFFFFFF),
        good: RGBA(0x24694A), caution: RGBA(0x835300), risk: RGBA(0xAE2A23), figure: RGBA(0xFFF3E6)))
}

extension EnvironmentValues {
    @Entry var theme: Theme = .ember
}
