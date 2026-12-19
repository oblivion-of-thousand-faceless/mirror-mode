// Draws the app icon: a sun on the horizon and its reflection (the same sign as Design/MirrorMark.swift).
// Usage: swift tools/make_icon.swift MirrorMode/Resources/Assets.xcassets/AppIcon.appiconset
import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

let out = URL(fileURLWithPath: CommandLine.arguments[1])
let S: CGFloat = 1024
let space = CGColorSpace(name: CGColorSpace.sRGB)!

func rgb(_ h: UInt32, _ a: CGFloat = 1) -> CGColor {
    CGColor(colorSpace: space, components: [CGFloat(h >> 16 & 255) / 255, CGFloat(h >> 8 & 255) / 255, CGFloat(h & 255) / 255, a])!
}
func gradient(_ c: [CGColor], _ at: [CGFloat]) -> CGGradient { CGGradient(colorsSpace: space, colors: c as CFArray, locations: at)! }

enum Style { case standard, dark, tinted }

func draw(_ style: Style, _ name: String) {
    let opaque = style == .standard
    let c = CGContext(data: nil, width: Int(S), height: Int(S), bitsPerComponent: 8, bytesPerRow: 0, space: space,
                      bitmapInfo: (opaque ? CGImageAlphaInfo.noneSkipLast : .premultipliedLast).rawValue)!
    c.translateBy(x: 0, y: S); c.scaleBy(x: 1, y: -1)
    let mid = CGPoint(x: S / 2, y: S / 2 + 8), r: CGFloat = 316
    if style == .standard {
        c.drawLinearGradient(gradient([rgb(0x5A1404), rgb(0x1A0704), rgb(0x0A0403)], [0, 0.6, 1]), start: .zero, end: CGPoint(x: 0, y: S), options: [])
        c.drawRadialGradient(gradient([rgb(0xFF6B1F, 0.75), rgb(0xC23A08, 0.35), rgb(0xC23A08, 0)], [0, 0.5, 1]), startCenter: mid, startRadius: 0, endCenter: mid, endRadius: 560, options: [])
    }
    let fill = style == .tinted ? gradient([rgb(0xFFFFFF), rgb(0xBDBDBD)], [0, 1]) : gradient([rgb(0xFFD9A0), rgb(0xFF9A4A), rgb(0xFF5A14)], [0, 0.45, 1])
    func paint(_ path: CGPath, _ alpha: CGFloat) {
        c.saveGState(); c.setAlpha(alpha); c.addPath(path); c.clip()
        c.drawLinearGradient(fill, start: CGPoint(x: mid.x, y: mid.y - r), end: CGPoint(x: mid.x, y: mid.y + r), options: [.drawsAfterEndLocation])
        c.restoreGState()
    }
    let sun = CGMutablePath()
    sun.addArc(center: mid, radius: r, startAngle: .pi, endAngle: 0, clockwise: false)
    sun.closeSubpath()
    paint(sun, 1)
    let pitch = r / 4
    for i in 0..<4 {
        let dy = pitch * (CGFloat(i) + 0.64), h = pitch * (0.58 - 0.07 * CGFloat(i))
        let half = (r * r - dy * dy).squareRoot()
        paint(CGPath(roundedRect: CGRect(x: mid.x - half, y: mid.y + dy - h / 2, width: half * 2, height: h), cornerWidth: h / 2, cornerHeight: h / 2, transform: nil), 0.95 - 0.16 * CGFloat(i))
    }
    let dest = CGImageDestinationCreateWithURL(out.appendingPathComponent(name) as CFURL, UTType.png.identifier as CFString, 1, nil)!
    CGImageDestinationAddImage(dest, c.makeImage()!, nil)
    precondition(CGImageDestinationFinalize(dest))
}

draw(.standard, "icon-1024.png")
draw(.dark, "icon-1024-dark.png")
draw(.tinted, "icon-1024-tinted.png")
