import Foundation
import SwiftUI

// Datos: los mismos ficheros que la web (rama «vivo», cada 15 min) + precios en directo (/api/precios cada 30 s)
// + precio al segundo de Binance para el activo abierto.
@MainActor
final class Store: ObservableObject {
    static let vivo = "https://raw.githubusercontent.com/submarineblue8-source/Projects/vivo/"
    static let mercado = "https://raw.githubusercontent.com/submarineblue8-source/Projects/mercado/"

    @Published var daily: DataFile?
    @Published var hourly: DataFile?
    @Published var apertura: Apertura?
    @Published var ext: [Asset] = [] { didSet { extIdx = Store.index(ext) } }
    @Published var resto: [Asset] = [] { didSet { restoIdx = Store.index(resto) } }
    private var extIdx: [String: Int] = [:], restoIdx: [String: Int] = [:]
    static func index(_ l: [Asset]) -> [String: Int] { Dictionary(l.enumerated().map { ($1.id, $0) }, uniquingKeysWith: { a, _ in a }) }
    @Published var restoLoading = false
    @Published var live: [String: LiveQuote] = [:]     // clave: clase|símbolo
    @Published var tick: [String: (p: Double, t: Date)] = [:]  // Binance al segundo
    @Published var loading = false
    @Published var error: String?
    @Published var lastLive: Date?
    @Published var watch: [String] = UserDefaults.standard.stringArray(forKey: "qg-watch") ?? [] {
        didSet { UserDefaults.standard.set(watch, forKey: "qg-watch") }
    }
    var ruleNames: [String: RuleInfo] = [:]
    private var timer: Timer?
    private var ws: URLSessionWebSocketTask?
    private var wsKey = ""

    var assets: [Asset] { (daily?.assets ?? []) + ext + resto }
    func asset(_ id: String) -> Asset? {
        if let a = daily?.assets.first(where: { $0.id == id }) { return a }
        if let i = extIdx[id], i < ext.count { return ext[i] }
        if let i = restoIdx[id], i < resto.count { return resto[i] }
        return nil
    }
    func hourlyAsset(_ a: Asset) -> Asset? { hourly?.assets.first { $0.id == a.id } }

    // ---------- carga ----------
    func load() async {
        loading = true; defer { loading = false }
        do {
            var d = try await fetch(DataFile.self, Store.vivo + "latest.json")
            rerank(&d.assets)
            daily = d
            ruleNames = Dictionary((d.ruleInfo ?? []).map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
            error = nil
        } catch { self.error = "Couldn't load market data. Pull to retry." }
        if let h = try? await fetch(DataFile.self, Store.vivo + "latest_1h.json") { hourly = h }
        if let ap = try? await fetch(Apertura.self, Store.vivo + "apertura.json") { apertura = ap }
        await pollLive()
        startTimer()
    }
    func loadExt() async {
        guard ext.isEmpty else { return }
        var got = try? await fetch(DataFile.self, Store.mercado + "ampliado.json")
        if got == nil { got = try? await fetch(DataFile.self, Store.vivo + "ampliado.json") }
        guard var x = got else { return }
        let core = Set(daily?.assets.map(\.id) ?? [])
        x.assets.removeAll { core.contains($0.id) }
        var all = (daily?.assets ?? []) + x.assets
        rerank(&all)
        let ranked = Dictionary(all.map { ($0.id, $0.rank) }, uniquingKeysWith: { a, _ in a })
        ext = x.assets.map { var a = $0; a.ext = true; a.rank = ranked[a.id] ?? 9999; return a }
    }
    // Resto del mercado (acciones del puesto 1001 en adelante): datos de la lista; la ficha completa al abrirla
    func loadResto() async {
        guard resto.isEmpty, !restoLoading else { return }
        restoLoading = true; defer { restoLoading = false }
        await loadExt()
        guard let x = try? await fetch(DataFile.self, Store.mercado + "resto.json") else { return }
        let have = Set(assets.map(\.id))
        resto = x.assets.filter { !have.contains($0.id) }.map { var a = $0; a.ext = true; a.resto = true; return a }
        var all = (daily?.assets ?? []) + ext + resto
        rerank(&all)
        let r = Dictionary(all.map { ($0.id, $0.rank) }, uniquingKeysWith: { a, _ in a })
        ext = ext.map { var a = $0; a.rank = r[a.id] ?? a.rank; return a }
        resto = resto.map { var a = $0; a.rank = r[a.id] ?? a.rank; return a }
    }
    // Índice de búsqueda de todo el mercado (símbolo, nombre, clase, puesto): sirve a cualquier plan
    struct IndexItem: Identifiable, Hashable { let clase: String; let symbol: String; let name: String; let rank: Int; var id: String { clase + "|" + symbol } }
    @Published var index: [IndexItem] = []
    func loadIndex() async {
        guard index.isEmpty, let u = URL(string: Store.mercado + "buscar.json"),
              let (d, _) = try? await URLSession.shared.data(from: u),
              let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any], let a = j["a"] as? [[Any]] else { return }
        index = a.compactMap { r in
            guard r.count >= 4, let c = r[0] as? String, let s = r[1] as? String else { return nil }
            return IndexItem(clase: c == "c" ? "cripto" : "acciones", symbol: s, name: r[2] as? String ?? s, rank: (r[3] as? Int) ?? 9999)
        }
    }
    func search(_ q: String, limit: Int = 30) -> [IndexItem] {
        let q = q.trimmingCharacters(in: .whitespaces).lowercased()
        guard !q.isEmpty else { return [] }
        var out: [(Int, Int, IndexItem)] = []
        for x in index {
            let s = x.symbol.lowercased(), n = x.name.lowercased()
            let sc = s == q ? 0 : s.hasPrefix(q) ? 1 : (" " + n).contains(" " + q) ? 2 : n.contains(q) ? 3 : -1
            if sc >= 0 { out.append((sc, x.rank, x)) }
        }
        return out.sorted { ($0.0, $0.1) < ($1.0, $1.1) }.prefix(limit).map { $0.2 }
    }
    private var shards: [String: [Asset]] = [:]
    func loadFull(_ id: String) async {
        guard let i = resto.firstIndex(where: { $0.id == id }), !resto[i].full else { return }
        let sym = resto[i].symbol
        let k = sym.first.map { $0.isLetter ? String($0).uppercased() : "_" } ?? "_"
        if shards[k] == nil {
            struct Shard: Decodable { let assets: Lossy<Asset> }
            if let sh = try? await fetch(Shard.self, Store.mercado + "det/acciones/\(k).json") { shards[k] = sh.assets.items }
        }
        guard var f = shards[k]?.first(where: { $0.symbol == sym }), let j = resto.firstIndex(where: { $0.id == id }) else { return }
        f.ext = true; f.resto = true; f.full = true; f.rank = resto[j].rank
        resto[j] = f
    }

    private func rerank(_ list: inout [Asset]) {
        for cls in ["acciones", "cripto"] {
            let idx = list.indices.filter { list[$0].clase == cls }.sorted { (list[$0].cap ?? 0) > (list[$1].cap ?? 0) }
            for (k, i) in idx.enumerated() { list[i].rank = k + 1 }
        }
    }
    private func fetch<T: Decodable>(_ t: T.Type, _ url: String) async throws -> T {
        var r = URLRequest(url: URL(string: url)!)
        r.cachePolicy = .reloadIgnoringLocalCacheData
        r.timeoutInterval = 20
        let (d, _) = try await URLSession.shared.data(for: r)
        return try JSONDecoder().decode(T.self, from: d)
    }

    // ---------- precios en directo ----------
    private func startTimer() {
        timer?.invalidate()
        timer = Timer.scheduledTimer(withTimeInterval: 30, repeats: true) { [weak self] _ in
            Task { @MainActor in await self?.pollLive() }
        }
    }
    var openAsset: String? { didSet { syncSocket() } }

    func pollLive() async {
        let base = daily?.assets ?? []
        let crypto = base.filter { $0.isCrypto }
        let ids = Set(crypto.compactMap(\.live)).joined(separator: ",")
        let bn = Set(crypto.filter(\.onBinance).map(\.symbol)).joined(separator: ",")
        let want = Set(watch + [openAsset].compactMap { $0 })
        let stocks = base.filter { !$0.isCrypto }
        let prio = stocks.filter { want.contains($0.id) }.compactMap(\.live)
        let rest = stocks.filter { !want.contains($0.id) }.compactMap(\.live)
        var groups: [String] = ["c=\(enc(ids))&b=\(enc(bn))&s=\(enc(prio.joined(separator: ",")))"]
        for k in stride(from: 0, to: rest.count, by: 25) { groups.append("f=0&s=" + enc(rest[k..<min(k + 25, rest.count)].joined(separator: ","))) }
        let results = await withTaskGroup(of: LiveResponse?.self) { g -> [LiveResponse] in
            for q in groups { g.addTask { try? await self.fetchLive(q) } }
            var out: [LiveResponse] = []
            for await r in g { if let r { out.append(r) } }
            return out
        }
        guard !results.isEmpty else { return }
        var next = live
        var byLive: [String: Asset] = [:]
        for a in base { if let l = a.live { byLive[a.clase + "|" + l] = a } }
        for r in results {
            for (k, q) in r.acciones ?? [:] { if let a = byLive["acciones|" + k] { next[a.id] = q } }
            for (k, q) in r.cripto ?? [:] { if let a = byLive["cripto|" + k] { next[a.id] = newer(next[a.id], q) } }
            for (k, q) in r.binance ?? [:] { next["cripto|" + k] = newer(next["cripto|" + k], q) }
        }
        live = next
        lastLive = Date()
    }
    private func newer(_ a: LiveQuote?, _ b: LiveQuote) -> LiveQuote {
        guard let a else { return b }
        return (b.t ?? 0) >= (a.t ?? 0) ? b : a
    }
    nonisolated private func fetchLive(_ q: String) async throws -> LiveResponse {
        var r = URLRequest(url: URL(string: Account.site + "/api/precios?" + q)!)
        r.timeoutInterval = 12
        let (d, _) = try await URLSession.shared.data(for: r)
        return try JSONDecoder().decode(LiveResponse.self, from: d)
    }
    private func enc(_ s: String) -> String { s.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? s }

    func price(_ a: Asset) -> Double? {
        if let t = tick[a.id], Date().timeIntervalSince(t.t) < 30 { return t.p }
        return live[a.id]?.p ?? a.price
    }
    func change(_ a: Asset) -> Double? { live[a.id]?.ch ?? a.r1 }
    func isTicking(_ a: Asset) -> Bool { (tick[a.id].map { Date().timeIntervalSince($0.t) < 15 }) ?? false }

    // RSI(14) en directo: estado de Wilder de la última vela cerrada + precio actual.
    func liveRsi(_ x: Asset?, priceOf a: Asset) -> Double? {
        guard let x else { return nil }
        let base = x.i("rsi14") ?? x.rsi
        guard let rw = x.rw, rw.count == 3, let ag0 = rw[0], let al0 = rw[1], let pc = rw[2], let p = price(a) else { return base }
        let ch = p - pc
        let ag = (ag0 * 13 + max(ch, 0)) / 14, al = (al0 * 13 + max(-ch, 0)) / 14
        return al == 0 ? 100 : 100 - 100 / (1 + ag / al)
    }

    // Binance al segundo para el activo abierto y la lista de seguimiento (solo planes con tiempo real)
    var realtimeAllowed = true { didSet { syncSocket() } }
    private func syncSocket() {
        let ids = ([openAsset].compactMap { $0 } + watch).compactMap { asset($0) }.filter(\.onBinance).prefix(30)
        let key = realtimeAllowed ? ids.map { $0.symbol.lowercased() + "usdt@miniTicker" }.sorted().joined(separator: "/") : ""
        guard key != wsKey else { return }
        ws?.cancel(with: .goingAway, reason: nil); ws = nil; wsKey = key
        guard !key.isEmpty, let u = URL(string: "wss://data-stream.binance.vision/stream?streams=" + key) else { return }
        let map = Dictionary(ids.map { ($0.symbol.uppercased() + "USDT", $0.id) }, uniquingKeysWith: { a, _ in a })
        let t = URLSession.shared.webSocketTask(with: u)
        ws = t; t.resume()
        receive(t, map)
    }
    private func receive(_ t: URLSessionWebSocketTask, _ map: [String: String]) {
        t.receive { [weak self] r in
            Task { @MainActor in
                guard let self, self.ws === t else { return }
                if case .success(.string(let s)) = r, let d = s.data(using: .utf8),
                   let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any], let m = j["data"] as? [String: Any],
                   let sym = m["s"] as? String, let c = Double(m["c"] as? String ?? ""), let id = map[sym] {
                    self.tick[id] = (c, Date())
                }
                if case .failure = r {
                    self.wsKey = ""
                    try? await Task.sleep(for: .seconds(5))
                    self.syncSocket()
                    return
                }
                self.receive(t, map)
            }
        }
    }

    // ---------- lectura por plazos (las tres flechas) ----------
    enum Dir { case up, down, flat }
    struct Horizon { let label: String; let dir: Dir; let strong: Bool; let why: String }
    func horizons(_ a: Asset) -> [Horizon] {
        let ranges: [(String, ClosedRange<Int>?, String)] = a.isCrypto
            ? [("1–7 days", 1...7, "c"), ("7–30 days", 14...30, "m"), ("1–6 months", nil, "l")]
            : [("1–7 days", 1...5, "c"), ("7–30 days", 10...20, "m"), ("1–6 months", nil, "l")]
        let opps = (daily?.opportunities ?? []).filter { $0.clase == a.clase && $0.activo == a.symbol && $0.metrica != "abs" }
        return ranges.map { item in
            let (lab, r, k) = item
            if let r, let o = opps.filter({ r.contains($0.horizonte) }).max(by: { abs(($0.prob_subida ?? 0.5) - ($0.prob_normal ?? 0.5)) < abs(($1.prob_subida ?? 0.5) - ($1.prob_normal ?? 0.5)) }) {
                return Horizon(label: lab, dir: o.bullish ? .up : .down, strong: false, why: TR.t(o.senal))
            }
            let s = trendVote(a, k)
            return Horizon(label: lab, dir: s > 0.2 ? .up : s < -0.2 ? .down : .flat, strong: abs(s) >= 0.8, why: "Trend indicators")
        }
    }
    private func trendVote(_ a: Asset, _ k: String) -> Double {
        var v: [Double] = []
        func add(_ cond: Bool?, _ ok: Bool = true) { if ok, let cond { v.append(cond ? 1 : -1) } }
        let c = a.i("close")
        if k == "c" {
            if let c, let e = a.i("ema20") { add(c > e) }
            if let s = a.i("st_dir") { add(s > 0) }
            if let m = a.i("macd"), let s = a.i("macd_sig") { add(m > s) }
            if let r = a.i("rsi14") { add(r > 50) }
        } else if k == "m" {
            if let c, let s = a.i("sma50") { add(c > s) }
            if let e = a.i("ema20"), let f = a.i("ema50") { add(e > f) }
            if let p = a.i("pdi"), let m = a.i("mdi") { add(p > m) }
            if let u = a.i("aroon_up"), let d = a.i("aroon_dn") { add(u > d) }
        } else {
            if let c, let s = a.i("sma200") { add(c > s) }
            if let s = a.i("sma50"), let t = a.i("sma200") { add(s > t) }
            if let m = a.i("mom_3m") { add(m > 0) }
            if let m = a.i("mom_12m") { add(m > 0) }
        }
        return v.isEmpty ? 0 : v.reduce(0, +) / Double(v.count)
    }

    // ---------- lectura rápida (filtros y «de un vistazo») ----------
    struct Near { let sup: Double?; let res: Double?; let atS: Bool; let atR: Bool }
    func near(_ a: Asset) -> Near? {
        guard let lv = a.lv, let p = price(a), p > 0 else { return nil }
        let tol = max((lv.atr ?? p * 0.02) * 0.5, p * 0.005)
        let s = (lv.sup ?? []).compactMap { $0.first }.filter { $0 <= p * 1.002 }.max()
        let r = (lv.res ?? []).compactMap { $0.first }.filter { $0 >= p * 0.998 }.min()
        return Near(sup: s, res: r, atS: s.map { p - $0 <= tol } ?? false, atR: r.map { $0 - p <= tol } ?? false)
    }
    // Divergencias recientes: [(temporalidad, velas desde la señal)]
    func divergences(_ a: Asset, bull: Bool) -> [(String, Int)] {
        var out: [(String, Int)] = []
        let side = bull ? "alcista" : "bajista"
        let h = hourlyAsset(a)
        if let h, h.signals.contains("div_\(side)_rsi") || h.signals.contains("div_\(side)_macd") { out.append(("1h", 0)) }
        else if let n = h?.dv?[bull ? "u" : "d"] { out.append(("1h", n)) }
        if let h, h.signals.contains("div_\(side)_4h") { out.append(("4h", 0)) }
        if let h, h.signals.contains("div_\(side)_12h") { out.append(("12h", 0)) }
        if a.signals.contains("div_\(side)_rsi") || a.signals.contains("div_\(side)_macd") { out.append(("1d", 0)) }
        else if let n = a.dv?[bull ? "u" : "d"] { out.append(("1d", n)) }
        return out
    }

    // ---------- gráficas ----------
    func candles(_ a: Asset, tf: String) async -> [[Double]] {
        if tf == "4h" {   // como en la web: velas de 4 h construidas con las de 1 h (UTC 0, 4, 8…)
            let h = await candles(a, tf: "1h")
            var out: [[Double]] = []
            for b in h {
                let k = b[0] - b[0].truncatingRemainder(dividingBy: 4 * 3_600_000)
                if var l = out.last, l[0] == k {
                    l[2] = max(l[2], b[2]); l[3] = min(l[3], b[3]); l[4] = b[4]; l[5] += b.count > 5 ? b[5] : 0
                    out[out.count - 1] = l
                } else { out.append([k, b[1], b[2], b[3], b[4], b.count > 5 ? b[5] : 0]) }
            }
            return out
        }
        let sym = a.isCrypto ? a.symbol : (a.live ?? a.symbol)
        var q = "c=\(a.clase)&s=\(enc(sym))&tf=\(tf)"
        if a.isCrypto, let p = price(a), p > 0 { q += "&p=" + String(format: "%.3g", p) }
        guard let u = URL(string: Account.site + "/api/velas?" + q),
              let (d, _) = try? await URLSession.shared.data(from: u),
              let c = try? JSONDecoder().decode(Candles.self, from: d) else { return [] }
        return c.bars.compactMap { b -> [Double]? in
            guard b.count >= 5, let t = b[0], let o = b[1], let h = b[2], let l = b[3], let cl = b[4] else { return nil }
            return [t, o, h, l, cl, b.count > 5 ? (b[5] ?? 0) : 0]
        }
    }

    func toggleWatch(_ id: String) {
        if let i = watch.firstIndex(of: id) { watch.remove(at: i) } else { watch.append(id) }
        syncSocket()
    }
}
