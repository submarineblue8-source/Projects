import Foundation

// Los datos del bot vienen en español; la app es en inglés. Usa el mismo diccionario que la web
// (en.json, generado desde web/i18n-en.js): coincidencia exacta y, si no, plantilla con números {n}.
enum TR {
    static let dict: [String: String] = {
        guard let u = Bundle.main.url(forResource: "en", withExtension: "json"),
              let d = try? Data(contentsOf: u),
              let m = try? JSONSerialization.jsonObject(with: d) as? [String: String] else { return [:] }
        return m
    }()
    private static let num = try! NSRegularExpression(pattern: "[+\\-−]?\\d(?:[\\d.,]*\\d)?(?:\\s?%)?")
    private static var memo: [String: String] = [:]

    static func t(_ s: String?) -> String {
        guard let s, !s.isEmpty else { return "" }
        if let m = memo[s] { return m }
        let r = translate(s)
        if memo.count > 5000 { memo.removeAll() }
        memo[s] = r
        return r
    }

    private static func translate(_ s: String) -> String {
        if let e = dict[s] { return e }
        let ns = s as NSString
        let ms = num.matches(in: s, range: NSRange(location: 0, length: ns.length))
        if !ms.isEmpty {
            var key = "", last = 0, vals: [String] = []
            for m in ms {
                key += ns.substring(with: NSRange(location: last, length: m.range.location - last)) + "{n}"
                vals.append(enNum(ns.substring(with: m.range)))
                last = m.range.location + m.range.length
            }
            key += ns.substring(from: last)
            if var out = dict[key] {
                for v in vals { if let r = out.range(of: "{n}") { out.replaceSubrange(r, with: v) } }
                return out
            }
        }
        if s.contains(" · ") { return s.components(separatedBy: " · ").map { t($0) }.joined(separator: " · ") }
        return s
    }

    // 1.234,5 % → 1,234.5%
    static func enNum(_ v: String) -> String {
        String(v.map { $0 == "," ? "." : $0 == "." ? "," : $0 }).replacingOccurrences(of: " %", with: "%")
    }
}
