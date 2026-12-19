import CoreGraphics
import Foundation
import UIKit

/// Generated media for the demo, so the app ships no stock photos and needs no network.
enum DemoMedia {
    /// A soft hum with the rhythm of speech, 16-bit mono WAV.
    static func voice(seconds: Double) -> Data {
        let rate = 8000.0
        let n = Int(seconds * rate)
        var pcm = Data(capacity: n * 2)
        for i in 0..<n {
            let t = Double(i) / rate
            let env = VoiceRecorder.speech(t)
            let v = (sin(2 * .pi * 170 * t) + 0.4 * sin(2 * .pi * 340 * t)) * env * 0.35
            withUnsafeBytes(of: Int16(v * 12_000).littleEndian) { pcm.append(contentsOf: $0) }
        }
        var out = Data("RIFF".utf8)
        func u32(_ v: Int) { withUnsafeBytes(of: UInt32(v).littleEndian) { out.append(contentsOf: $0) } }
        func u16(_ v: Int) { withUnsafeBytes(of: UInt16(v).littleEndian) { out.append(contentsOf: $0) } }
        u32(36 + pcm.count); out += Data("WAVEfmt ".utf8); u32(16); u16(1); u16(1); u32(Int(rate)); u32(Int(rate) * 2); u16(2); u16(16)
        out += Data("data".utf8); u32(pcm.count); out += pcm
        return out
    }

    /// A drawn bowl seen from above: rice, salmon, avocado, cucumber, egg.
    static func bowl() -> Data {
        let s = CGSize(width: 1200, height: 1200)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        return UIGraphicsImageRenderer(size: s, format: format).jpegData(withCompressionQuality: 0.85) { r in
            let c = r.cgContext
            let space = CGColorSpaceCreateDeviceRGB()
            func rgb(_ h: UInt32, _ a: CGFloat = 1) -> CGColor { UIColor(red: CGFloat(h >> 16 & 255) / 255, green: CGFloat(h >> 8 & 255) / 255, blue: CGFloat(h & 255) / 255, alpha: a).cgColor }
            func radial(_ colors: [CGColor], _ at: [CGFloat], _ p: CGPoint, _ radius: CGFloat) {
                c.drawRadialGradient(CGGradient(colorsSpace: space, colors: colors as CFArray, locations: at)!, startCenter: p, startRadius: 0, endCenter: p, endRadius: radius, options: .drawsAfterEndLocation)
            }
            func circle(_ p: CGPoint, _ r: CGFloat) -> CGRect { CGRect(x: p.x - r, y: p.y - r, width: r * 2, height: r * 2) }
            let mid = CGPoint(x: 600, y: 610)
            // Table
            radial([rgb(0x7B5A42), rgb(0x4A3325)], [0, 1], CGPoint(x: 380, y: 260), 1150)
            c.setStrokeColor(rgb(0x2E1D13, 0.25)); c.setLineWidth(3)
            for i in 0..<7 { let y = CGFloat(i) * 190 + 40; c.move(to: CGPoint(x: 0, y: y)); c.addLine(to: CGPoint(x: 1200, y: y + 14)); c.strokePath() }
            // Bowl
            c.saveGState(); c.setShadow(offset: CGSize(width: 30, height: 46), blur: 90, color: rgb(0x120A05, 0.75))
            c.setFillColor(rgb(0x23343C)); c.fillEllipse(in: circle(mid, 470)); c.restoreGState()
            c.saveGState(); c.addEllipse(in: circle(mid, 470)); c.clip(); radial([rgb(0x2B4049), rgb(0x3C5661), rgb(0x1A272D)], [0, 0.88, 1], mid, 470); c.restoreGState()
            c.saveGState(); c.addEllipse(in: circle(mid, 412)); c.clip()
            radial([rgb(0xFFFBF0), rgb(0xE9DFCB)], [0, 1], mid, 412)
            for i in 0..<900 { // rice
                let a = Double(DemoData.noise(i, 71)) * .pi, d = (DemoData.noise(i, 72) * 0.5 + 0.5).squareRoot() * 405
                c.saveGState(); c.translateBy(x: mid.x + CGFloat(cos(a) * d), y: mid.y + CGFloat(sin(a) * d)); c.rotate(by: CGFloat(DemoData.noise(i, 73)) * 3)
                c.setFillColor(rgb(i % 3 == 0 ? 0xD9CCB2 : 0xFFFDF6)); c.fillEllipse(in: CGRect(x: -15, y: -5, width: 30, height: 10)); c.restoreGState()
            }
            // Salmon slices
            for i in 0..<5 {
                c.saveGState(); c.translateBy(x: 330 + CGFloat(i) * 74, y: 440 - CGFloat(i) * 18); c.rotate(by: -0.42)
                c.setShadow(offset: CGSize(width: 6, height: 12), blur: 18, color: rgb(0x3A1407, 0.45))
                let rect = CGRect(x: -52, y: -150, width: 104, height: 300)
                c.addPath(UIBezierPath(roundedRect: rect, cornerRadius: 46).cgPath); c.setFillColor(rgb(0xF2794A)); c.fillPath(); c.setShadow(offset: .zero, blur: 0, color: nil)
                c.addPath(UIBezierPath(roundedRect: rect, cornerRadius: 46).cgPath); c.clip()
                c.drawLinearGradient(CGGradient(colorsSpace: space, colors: [rgb(0xFF9E6B), rgb(0xE4612F)] as CFArray, locations: [0, 1])!, start: CGPoint(x: -52, y: 0), end: CGPoint(x: 52, y: 0), options: [])
                c.setStrokeColor(rgb(0xFFD9C2, 0.8)); c.setLineWidth(7)
                for k in -4..<6 { let y = CGFloat(k) * 44; c.move(to: CGPoint(x: -60, y: y)); c.addQuadCurve(to: CGPoint(x: 60, y: y - 10), control: CGPoint(x: 0, y: y + 40)); c.strokePath() }
                c.restoreGState()
            }
            // Avocado fan
            for i in 0..<6 {
                c.saveGState(); c.translateBy(x: 800, y: 560); c.rotate(by: CGFloat(i) * 0.24 - 0.25)
                c.setShadow(offset: CGSize(width: 4, height: 8), blur: 12, color: rgb(0x1D2A0A, 0.4))
                let p = UIBezierPath(); p.move(to: CGPoint(x: 0, y: -190)); p.addQuadCurve(to: CGPoint(x: 0, y: 130), controlPoint: CGPoint(x: 120, y: -30)); p.addQuadCurve(to: CGPoint(x: 0, y: -190), controlPoint: CGPoint(x: 26, y: -30)); p.close()
                c.addPath(p.cgPath); c.setFillColor(rgb(0xDDE58B)); c.fillPath(); c.setShadow(offset: .zero, blur: 0, color: nil)
                c.addPath(p.cgPath); c.setStrokeColor(rgb(0x6F9A34)); c.setLineWidth(9); c.strokePath(); c.restoreGState()
            }
            // Cucumber
            for i in 0..<7 {
                let p = CGPoint(x: 330 + CGFloat(i % 4) * 92 + (i > 3 ? 44 : 0), y: 800 + CGFloat(i / 4) * 78)
                c.saveGState(); c.setShadow(offset: CGSize(width: 3, height: 7), blur: 10, color: rgb(0x14240C, 0.4)); c.setFillColor(rgb(0x4C8A3A)); c.fillEllipse(in: circle(p, 60)); c.restoreGState()
                c.saveGState(); c.addEllipse(in: circle(p, 51)); c.clip(); radial([rgb(0xF1F7CF), rgb(0xC5DF95)], [0, 1], p, 51); c.restoreGState()
                c.setFillColor(rgb(0xA9C676)); for k in 0..<7 { let a = Double(k) / 7 * 2 * .pi; c.fillEllipse(in: circle(CGPoint(x: p.x + CGFloat(cos(a)) * 24, y: p.y + CGFloat(sin(a)) * 24), 5)) }
            }
            // Egg halves
            for p in [CGPoint(x: 720, y: 830), CGPoint(x: 862, y: 770)] {
                c.saveGState(); c.setShadow(offset: CGSize(width: 5, height: 10), blur: 16, color: rgb(0x2A1B0A, 0.4)); c.setFillColor(rgb(0xFFFDF8)); c.fillEllipse(in: CGRect(x: p.x - 74, y: p.y - 92, width: 148, height: 184)); c.restoreGState()
                c.saveGState(); let y = circle(CGPoint(x: p.x, y: p.y + 12), 47); c.addEllipse(in: y); c.clip(); radial([rgb(0xFFC445), rgb(0xF08A1A)], [0, 1], CGPoint(x: p.x - 10, y: p.y), 56); c.restoreGState()
            }
            for i in 0..<130 { // sesame
                let a = Double(DemoData.noise(i, 81)) * .pi, d = (DemoData.noise(i, 82) * 0.5 + 0.5).squareRoot() * 330
                c.saveGState(); c.translateBy(x: mid.x + CGFloat(cos(a) * d), y: mid.y + CGFloat(sin(a) * d)); c.rotate(by: CGFloat(i)); c.setFillColor(rgb(i % 4 == 0 ? 0x2A211A : 0xFFF3D2)); c.fillEllipse(in: CGRect(x: -7, y: -4, width: 14, height: 8)); c.restoreGState()
            }
            c.restoreGState()
            // Window light
            c.setBlendMode(.softLight); radial([rgb(0xFFFFFF, 0.55), rgb(0x000000, 0.35)], [0, 1], CGPoint(x: 300, y: 220), 1200)
        }
    }
}
