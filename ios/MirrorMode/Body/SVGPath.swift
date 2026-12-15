import SwiftUI

/// Minimal SVG path-data parser (M L H V C S Q T Z, absolute and relative) for the muscle masks.
enum SVGPath {
    static func parse(_ d: String) -> Path {
        var path = Path()
        var tokens = Tokenizer(d)
        var cmd: Character = "M"
        var current = CGPoint.zero
        var start = CGPoint.zero
        var lastControl: CGPoint?
        var lastCmd: Character = " "

        while let next = tokens.peek() {
            if case .command(let c) = next {
                cmd = c
                tokens.advance()
                if c == "Z" || c == "z" {
                    path.closeSubpath()
                    current = start
                    lastControl = nil
                    lastCmd = c
                    continue
                }
            }
            let rel = cmd.isLowercase
            func pt() -> CGPoint? {
                guard let x = tokens.number(), let y = tokens.number() else { return nil }
                return rel ? CGPoint(x: current.x + x, y: current.y + y) : CGPoint(x: x, y: y)
            }
            switch cmd.uppercased().first! {
            case "M":
                guard let p = pt() else { return path }
                path.move(to: p); current = p; start = p
                cmd = rel ? "l" : "L" // implicit lineto after the first pair
                lastControl = nil
            case "L":
                guard let p = pt() else { return path }
                path.addLine(to: p); current = p; lastControl = nil
            case "H":
                guard let x = tokens.number() else { return path }
                current = CGPoint(x: rel ? current.x + x : x, y: current.y)
                path.addLine(to: current); lastControl = nil
            case "V":
                guard let y = tokens.number() else { return path }
                current = CGPoint(x: current.x, y: rel ? current.y + y : y)
                path.addLine(to: current); lastControl = nil
            case "C":
                guard let c1 = pt(), let c2 = pt(), let p = pt() else { return path }
                path.addCurve(to: p, control1: c1, control2: c2); current = p; lastControl = c2
            case "S":
                let reflected = (lastControl != nil && "CcSs".contains(lastCmd)) ? CGPoint(x: 2 * current.x - lastControl!.x, y: 2 * current.y - lastControl!.y) : current
                guard let c2 = pt(), let p = pt() else { return path }
                path.addCurve(to: p, control1: reflected, control2: c2); current = p; lastControl = c2
            case "Q":
                guard let c = pt(), let p = pt() else { return path }
                path.addQuadCurve(to: p, control: c); current = p; lastControl = c
            case "T":
                let reflected = (lastControl != nil && "QqTt".contains(lastCmd)) ? CGPoint(x: 2 * current.x - lastControl!.x, y: 2 * current.y - lastControl!.y) : current
                guard let p = pt() else { return path }
                path.addQuadCurve(to: p, control: reflected); current = p; lastControl = reflected
            default:
                tokens.advance()
            }
            lastCmd = cmd
        }
        return path
    }

    private enum Token { case command(Character), number(CGFloat) }

    private struct Tokenizer {
        let chars: [Character]
        var i = 0
        init(_ s: String) { chars = Array(s) }

        mutating func skip() {
            while i < chars.count, chars[i] == " " || chars[i] == "," || chars[i] == "\n" || chars[i] == "\t" { i += 1 }
        }
        mutating func peek() -> Token? {
            skip()
            guard i < chars.count else { return nil }
            let c = chars[i]
            if c.isLetter && c != "e" && c != "E" { return .command(c) }
            return .number(0)
        }
        mutating func advance() { i += 1 }
        mutating func number() -> CGFloat? {
            skip()
            guard i < chars.count else { return nil }
            var s = ""
            var seenDot = false
            var seenExp = false
            if chars[i] == "-" || chars[i] == "+" { s.append(chars[i]); i += 1 }
            while i < chars.count {
                let c = chars[i]
                if c.isNumber { s.append(c) }
                else if c == "." && !seenDot && !seenExp { seenDot = true; s.append(c) }
                else if (c == "e" || c == "E") && !seenExp {
                    seenExp = true; s.append(c)
                    if i + 1 < chars.count, chars[i + 1] == "-" || chars[i + 1] == "+" { i += 1; s.append(chars[i]) }
                } else { break }
                i += 1
            }
            return Double(s).map { CGFloat($0) }
        }
    }
}
