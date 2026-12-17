import Foundation
import Security

// Cuenta de usuario con Supabase (código de 6 dígitos por email) y plan (Gratis / Pro / Elite).
// El plan lo escribe solo el servidor (webhook de Stripe) en app_metadata: aquí solo se lee.
@MainActor
final class Account: ObservableObject {
    static let supabase = "https://mvjduvunwhxegduggrzc.supabase.co"
    static let key = "sb_publishable_1T6qAzbQlM8q8KsVNWlCoA_cLmV33ji"
    static let site = "https://radar-probabilidades.netlify.app"

    struct Session: Codable { var access: String; var refresh: String; var expires: Double }
    struct Limits { let top: Int; let alerts: Int; let watch: Int }
    static let limitsByPlan: [String: Limits] = [
        "gratis": Limits(top: 20, alerts: 3, watch: 5),
        "pro": Limits(top: 100, alerts: 25, watch: 100),
        "elite": Limits(top: 1000, alerts: 100, watch: 500),
    ]
    static let need: [String: String] = ["top100": "pro", "top1000": "elite", "corto": "pro", "filtros": "pro",
                                         "pre": "pro", "rank": "pro", "rt": "pro", "datos": "elite"]
    private static let rank = ["gratis": 0, "pro": 1, "elite": 2]

    @Published var session: Session? { didSet { Keychain.save(session) } }
    @Published var limitsOn = true
    @Published var preview: String? = UserDefaults.standard.string(forKey: "qg-vista") {
        didSet { UserDefaults.standard.set(preview, forKey: "qg-vista") }
    }

    init() {
        session = Keychain.load()
        Task { await loadConfig(); await refreshIfNeeded() }
    }

    // ---------- estado ----------
    var claims: [String: Any] {
        guard let s = session else { return [:] }
        let parts = s.access.split(separator: ".")
        guard parts.count > 1 else { return [:] }
        var b = String(parts[1]).replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        while b.count % 4 != 0 { b += "=" }
        guard let d = Data(base64Encoded: b), let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { return [:] }
        return j
    }
    var email: String? { claims["email"] as? String }
    var meta: [String: Any] { claims["app_metadata"] as? [String: Any] ?? [:] }
    var isAdmin: Bool { meta["role"] as? String == "admin" }
    var plan: String {
        #if DEBUG
        if let p = ProcessInfo.processInfo.environment["QG_PLAN"], Account.rank[p] != nil { return p }   // solo para capturas del simulador
        #endif
        guard session != nil else { return "gratis" }
        if isAdmin { return preview ?? "elite" }
        let p = meta["plan"] as? String ?? "gratis"
        if let until = meta["plan_hasta"] as? Double, until * 1000 < Date().timeIntervalSince1970 * 1000 - 3 * 86_400_000 { return "gratis" }
        return Account.rank[p] != nil ? p : "gratis"
    }
    var limits: Limits { limitsOn ? Account.limitsByPlan[plan]! : Account.limitsByPlan["elite"]! }
    func can(_ f: String) -> Bool { !limitsOn || (Account.rank[plan] ?? 0) >= (Account.rank[Account.need[f] ?? "gratis"] ?? 0) }
    static func planName(_ p: String) -> String { p == "pro" ? "Pro" : p == "elite" ? "Elite" : "Free" }

    // ---------- red ----------
    private func call(_ path: String, body: [String: Any]?, token: String? = nil) async throws -> [String: Any] {
        var r = URLRequest(url: URL(string: Account.supabase + "/auth/v1" + path)!)
        r.httpMethod = body == nil ? "GET" : "POST"
        r.setValue(Account.key, forHTTPHeaderField: "apikey")
        r.setValue("application/json", forHTTPHeaderField: "content-type")
        if let token { r.setValue("Bearer " + token, forHTTPHeaderField: "authorization") }
        if let body { r.httpBody = try JSONSerialization.data(withJSONObject: body) }
        let (d, resp) = try await URLSession.shared.data(for: r)
        let j = (try? JSONSerialization.jsonObject(with: d) as? [String: Any]) ?? [:]
        if let h = resp as? HTTPURLResponse, !(200..<300).contains(h.statusCode) {
            let msg = (j["msg"] as? String) ?? (j["error_description"] as? String) ?? (j["message"] as? String) ?? "Error \(h.statusCode)"
            throw NSError(domain: "auth", code: h.statusCode, userInfo: [NSLocalizedDescriptionKey: msg])
        }
        return j
    }
    private func store(_ j: [String: Any]) {
        guard let a = j["access_token"] as? String, let r = j["refresh_token"] as? String else { return }
        let exp = (j["expires_at"] as? Double) ?? (Date().timeIntervalSince1970 + ((j["expires_in"] as? Double) ?? 3600))
        session = Session(access: a, refresh: r, expires: exp)
    }

    func sendCode(_ email: String) async throws {
        _ = try await call("/otp", body: ["email": email, "create_user": true])
    }
    func verify(_ email: String, code: String) async throws {
        store(try await call("/verify", body: ["type": "email", "email": email, "token": code]))
    }
    func refreshIfNeeded(force: Bool = false) async {
        guard let s = session, force || s.expires - Date().timeIntervalSince1970 < 300 else { return }
        do { store(try await call("/token?grant_type=refresh_token", body: ["refresh_token": s.refresh])) }
        catch { if (error as NSError).code == 400 || (error as NSError).code == 401 { session = nil } }
    }
    func signOut() async {
        let t = session?.access
        session = nil
        if let t { _ = try? await call("/logout", body: [:], token: t) }
    }
    func loadConfig() async {
        guard let u = URL(string: Account.site + "/planes.json"),
              let (d, _) = try? await URLSession.shared.data(from: u),
              let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any] else { return }
        limitsOn = (j["limites_activos"] as? Bool ?? false) || (j["cobro_activo"] as? Bool ?? false)
    }
}

// Guarda la sesión en el llavero del iPhone (no en texto plano).
enum Keychain {
    private static let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "quantignus", kSecAttrAccount as String: "session"]
    static func save(_ s: Account.Session?) {
        SecItemDelete(q as CFDictionary)
        guard let s, let d = try? JSONEncoder().encode(s) else { return }
        var a = q; a[kSecValueData as String] = d; a[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
        SecItemAdd(a as CFDictionary, nil)
    }
    static func load() -> Account.Session? {
        var a = q; a[kSecReturnData as String] = true; a[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        guard SecItemCopyMatching(a as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return nil }
        return try? JSONDecoder().decode(Account.Session.self, from: d)
    }
}
