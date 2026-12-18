import Foundation

// Número que en el JSON puede venir como número, booleano o null.
struct Num: Decodable {
    let v: Double?
    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { v = nil }
        else if let d = try? c.decode(Double.self) { v = d }
        else if let b = try? c.decode(Bool.self) { v = b ? 1 : 0 }
        else { v = nil }
    }
}

struct TrendItem: Decodable, Hashable {
    let id: String
    let label: String
    let state: Int
    let detail: String?
    enum CodingKeys: String, CodingKey { case id, label, state, detail }
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: CodingKeys.self)
        id = (try? c.decode(String.self, forKey: .id)) ?? UUID().uuidString
        label = (try? c.decode(String.self, forKey: .label)) ?? ""
        let v = (try? c.decode(Num.self, forKey: .state))?.v ?? 0
        state = v > 0 ? 1 : v < 0 ? -1 : 0
        detail = try? c.decodeIfPresent(String.self, forKey: .detail)
    }
}

struct Trend: Decodable, Hashable {
    let score: Double?
    let label: String?
    let items: [TrendItem]?
}

struct Levels: Decodable {
    let pdh, pdl, pwh, pwl, atr, h52, l52: Double?
    let sup: [[Double]]?
    let res: [[Double]]?
}

struct Asset: Decodable, Identifiable {
    let clase: String
    let symbol: String
    let name: String?
    let live: String?
    let fuente: String?
    let cap: Double?
    let price: Double?
    let r1, r5, r20, rsi, vs200: Double?
    let bad: Bool?
    let signals: [String]
    let spark: [Double]
    let date: String?
    let ind: [String: Num]
    let trend: Trend?
    let lv: Levels?
    let rw: [Double?]?
    let dv: [String: Int]?
    var rank: Int = 0
    var ext = false
    var resto = false
    var full = false

    var id: String { clase + "|" + symbol }
    var isCrypto: Bool { clase == "cripto" }
    var onBinance: Bool { isCrypto && (fuente ?? "").contains("Binance") }
    func i(_ k: String) -> Double? { ind[k]?.v }

    enum CodingKeys: String, CodingKey {
        case clase, symbol, name, live, fuente, cap, price, r1, r5, r20, rsi, vs200, bad, signals, spark, date, ind, trend, lv, rw, dv
    }
    private static func num(_ c: KeyedDecodingContainer<CodingKeys>, _ k: CodingKeys) -> Double? {
        guard let n = try? c.decodeIfPresent(Num.self, forKey: k) else { return nil }
        return n.v
    }
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: CodingKeys.self)
        clase = try c.decode(String.self, forKey: .clase)
        symbol = try c.decode(String.self, forKey: .symbol)
        name = try? c.decodeIfPresent(String.self, forKey: .name)
        live = try? c.decodeIfPresent(String.self, forKey: .live)
        fuente = try? c.decodeIfPresent(String.self, forKey: .fuente)
        cap = Asset.num(c, .cap)
        price = Asset.num(c, .price)
        r1 = Asset.num(c, .r1)
        r5 = Asset.num(c, .r5)
        r20 = Asset.num(c, .r20)
        rsi = Asset.num(c, .rsi)
        vs200 = Asset.num(c, .vs200)
        bad = try? c.decodeIfPresent(Bool.self, forKey: .bad)
        signals = (try? c.decodeIfPresent([String].self, forKey: .signals)) ?? []
        spark = ((try? c.decodeIfPresent([Num].self, forKey: .spark)) ?? []).compactMap { $0.v }
        date = try? c.decodeIfPresent(String.self, forKey: .date)
        ind = (try? c.decodeIfPresent([String: Num].self, forKey: .ind)) ?? [:]
        trend = try? c.decodeIfPresent(Trend.self, forKey: .trend)
        lv = try? c.decodeIfPresent(Levels.self, forKey: .lv)
        rw = (try? c.decodeIfPresent([Num].self, forKey: .rw))?.map { $0.v }
        dv = (try? c.decodeIfPresent([String: Int].self, forKey: .dv)) ?? nil
    }
}

struct Opportunity: Decodable, Identifiable {
    let clase: String
    let activo: String
    let senal: String
    let regla: String
    let familia: String?
    let nota: String
    let direccion: String
    let horizonte: Int
    let prob_subida: Double?
    let prob_normal: Double?
    let rend_medio: Double?
    let rango_bajo: Double?
    let rango_alto: Double?
    let neto_oos: Double?
    let metrica: String?
    let score: Double?
    var id: String { clase + "|" + activo + "|" + regla + "|\(horizonte)" }
    var bullish: Bool { direccion == "alcista" }
}

struct RuleInfo: Decodable {
    let id: String
    let name: String
    let family: String?
    let why: String?
}

struct Gauge: Decodable {
    let valor: Double?
    let etiqueta: String?
    let fecha: String?
}

struct Sentiment: Decodable {
    let fng_cripto: Gauge?
    let fng_acciones: Gauge?
    let vix: Gauge?
}

struct BtcRegime: Decodable {
    let bajista: Bool?
    let alcista: Bool?
    let r20: Double?
}

struct Meta: Decodable {
    let generated: String
    let interval: String?
    let sentimiento: Sentiment?
    let btc: BtcRegime?
    enum CodingKeys: String, CodingKey { case generated, interval, sentimiento, btc }
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: CodingKeys.self)
        generated = (try? c.decode(String.self, forKey: .generated)) ?? ""
        interval = try? c.decodeIfPresent(String.self, forKey: .interval)
        sentimiento = try? c.decodeIfPresent(Sentiment.self, forKey: .sentimiento)
        btc = try? c.decodeIfPresent(BtcRegime.self, forKey: .btc)
    }
}

// Lista tolerante: un elemento raro no tumba todo el fichero.
struct Lossy<T: Decodable>: Decodable {
    let items: [T]
    private struct Skip: Decodable { init(from decoder: Decoder) throws {} }
    init(from d: Decoder) throws {
        var c = try d.unkeyedContainer()
        var out: [T] = []
        while !c.isAtEnd {
            if let v = try? c.decode(T.self) { out.append(v) } else { _ = try? c.decode(Skip.self) }
        }
        items = out
    }
}

struct DataFile: Decodable {
    let meta: Meta
    var assets: [Asset]
    let opportunities: [Opportunity]
    let ruleInfo: [RuleInfo]?
    enum CodingKeys: String, CodingKey { case meta, assets, opportunities, ruleInfo }
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: CodingKeys.self)
        meta = try c.decode(Meta.self, forKey: .meta)
        assets = (try? c.decode(Lossy<Asset>.self, forKey: .assets))?.items ?? []
        opportunities = (try? c.decode(Lossy<Opportunity>.self, forKey: .opportunities))?.items ?? []
        ruleInfo = (try? c.decode(Lossy<RuleInfo>.self, forKey: .ruleInfo))?.items
    }
}

struct LiveQuote: Decodable {
    let p: Double?
    let ch: Double?
    let t: Double?
    let st: String?
}

struct LiveResponse: Decodable {
    let t: Double?
    let cripto: [String: LiveQuote]?
    let binance: [String: LiveQuote]?
    let acciones: [String: LiveQuote]?
}

struct Candles: Decodable {
    let tf: String?
    let src: String?
    let bars: [[Double?]]
}

// ---------- Antes de la apertura (apertura.json) ----------
struct Futuro: Decodable { let symbol: String?; let alto, bajo, ultimo, cierre_ref: Double? }
struct Noche: Decodable { let alto, bajo, ultimo: Double? }
struct IdxLevels: Decodable {
    let pdh, pdl, pdc, pwh, pwl, h52, l52, sma50, sma200, atr: Double?
    let piv: [String: Double]?
    let sup: [[Double]]?
    let res: [[Double]]?
}
struct IndexItem: Decodable, Identifiable {
    let symbol: String
    let name: String?
    let clase: String?
    let precio: Double?
    let lv: IdxLevels?
    let futuro: Futuro?
    let noche: Noche?
    var id: String { symbol }
}
struct AgendaItem: Decodable, Identifiable {
    let fecha: String?
    let ts: String?
    let evento: String?
    let alto: Bool?
    let real: String?
    let previsto: String?
    let anterior: String?
    var id: String { (ts ?? fecha ?? "") + (evento ?? "") }
}
struct EarningsItem: Decodable, Identifiable {
    let fecha: String?
    let symbol: String
    let cuando: String?
    let eps: String?
    var id: String { (fecha ?? "") + symbol }
}
struct Apertura: Decodable {
    let generado: String?
    let indices: [IndexItem]
    let agenda: [AgendaItem]
    let fomc: [String]
    let resultados: [EarningsItem]
    enum CodingKeys: String, CodingKey { case generado, indices, agenda, fomc, resultados }
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: CodingKeys.self)
        generado = try? c.decodeIfPresent(String.self, forKey: .generado)
        indices = (try? c.decode(Lossy<IndexItem>.self, forKey: .indices))?.items ?? []
        agenda = (try? c.decode(Lossy<AgendaItem>.self, forKey: .agenda))?.items ?? []
        fomc = (try? c.decode([String].self, forKey: .fomc)) ?? []
        resultados = (try? c.decode(Lossy<EarningsItem>.self, forKey: .resultados))?.items ?? []
    }
}
