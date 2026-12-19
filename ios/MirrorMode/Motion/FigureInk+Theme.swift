import Foundation

extension FigureInk {
    /// Greys of the body map, with the accent of the theme.
    init(_ p: Palette, dark: Bool) {
        self.init(crease: dark ? RGBA(0x232528) : RGBA(0x3C3E42), shade: dark ? RGBA(0x62656B) : RGBA(0x777A80), light: dark ? RGBA(0xA7AAB1) : RGBA(0xC3C5CA), seam: dark ? RGBA(0xC4C7CE) : RGBA(0xE6E7EA),
                  deep: FigureInk.mix(p.accent, RGBA(0x000000), dark ? 0.52 : 0.30), glow: FigureInk.mix(p.accent, RGBA(0x000000), dark ? 0.12 : 0), glowLight: FigureInk.mix(p.accentBright, RGBA(0xFFFFFF), dark ? 0.16 : 0.12),
                  metal: dark ? RGBA(0x33363B) : RGBA(0x5C6067), metalLight: dark ? RGBA(0x777C84) : RGBA(0x9BA0A8))
    }
    static let ember = FigureInk(Theme.ember.palette, dark: true)
    static let paper = FigureInk(Theme.paper.palette, dark: false)
}
