import SwiftUI

// Quantignus: negro profundo, un acento turquesa. Verde y rojo solo para lo que sube y baja.
enum Q {
    static let bg = Color(hex: 0x05070B)
    static let card = Color(hex: 0x0B0F16)
    static let sub = Color(hex: 0x121823)
    static let line = Color(hex: 0x1B2230)
    static let ink = Color(hex: 0xE6EBF2)
    static let muted = Color(hex: 0x8691A4)
    static let acc = Color(hex: 0x2EE6D6)
    static let accDeep = Color(hex: 0x0FB5A8)
    static let up = Color(hex: 0x3DDC97)
    static let dn = Color(hex: 0xFF5C7A)
    static let amber = Color(hex: 0xF5B946)
    static let grad = LinearGradient(colors: [Color(hex: 0x12C9B8), acc, Color(hex: 0x7FF5EA)], startPoint: .leading, endPoint: .trailing)

    static func tone(_ v: Double?) -> Color {
        guard let v else { return muted }
        return v > 0 ? up : v < 0 ? dn : muted
    }
}

extension Color {
    init(hex: UInt32, alpha: Double = 1) {
        self.init(.sRGB, red: Double((hex >> 16) & 0xFF) / 255, green: Double((hex >> 8) & 0xFF) / 255,
                  blue: Double(hex & 0xFF) / 255, opacity: alpha)
    }
}

struct CardStyle: ViewModifier {
    var highlight = false
    func body(content: Content) -> some View {
        content
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Q.card, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous)
                .strokeBorder(highlight ? Q.acc.opacity(0.45) : Q.line, lineWidth: 1))
    }
}

extension View {
    func card(highlight: Bool = false) -> some View { modifier(CardStyle(highlight: highlight)) }
}

// Formato de cifras como en la web (inglés)
enum Fmt {
    static func price(_ v: Double?) -> String {
        guard let v else { return "–" }
        let f = NumberFormatter()
        f.numberStyle = .decimal
        f.locale = Locale(identifier: "en_US")
        let a = abs(v)
        let d = a >= 1000 ? 0 : a >= 100 ? 2 : a >= 1 ? 2 : a >= 0.01 ? 4 : 6
        f.minimumFractionDigits = d
        f.maximumFractionDigits = d
        return f.string(from: NSNumber(value: v)) ?? "–"
    }
    static func pct(_ v: Double?, sign: Bool = true, digits: Int = 1) -> String {
        guard let v else { return "–" }
        let s = String(format: "%.\(digits)f%%", v * 100)
        return sign && v > 0 ? "+" + s : s
    }
    static func cap(_ v: Double?) -> String {
        guard let v, v > 0 else { return "" }
        if v >= 1e12 { return String(format: "%.2fT$", v / 1e12) }
        if v >= 1e9 { return String(format: "%.1fB$", v / 1e9) }
        return String(format: "%.0fM$", v / 1e6)
    }
}
