import SwiftUI
import Charts

struct AssetView: View {
    @EnvironmentObject var store: Store
    @EnvironmentObject var account: Account
    @Environment(\.openURL) private var openURL
    let id: String
    @State private var tf = "1d"
    @State private var bars: [[Double]] = []
    @State private var loadingBars = false
    @State private var alertOpen = false
    @State private var opts = ChartOptions()

    var body: some View {
        Group {
            if let a = store.asset(id) {
                if a.rank > account.limits.top || (a.ext && account.limits.top < 1000) {
                    ScrollView {
                        LockCard(title: "\(a.symbol) is outside your plan",
                                 detail: "It ranks #\(a.rank) by market cap. Your plan covers the top \(account.limits.top).",
                                 plan: a.rank <= 100 ? "Pro" : "Elite").padding(16)
                    }
                } else { content(a) }
            } else { ProgressView() }
        }
        .background(Q.bg)
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { store.openAsset = id }
        .task(id: id) { await store.loadFull(id) }
        .onDisappear { if store.openAsset == id { store.openAsset = nil } }
    }

    func content(_ a: Asset) -> some View {
        ScrollView {
            VStack(spacing: 14) {
                priceHeader(a)
                chartCard(a)
                if let x = TfInd(bars, live: store.price(a)) { tfCard(x) }
                horizonsCard(a)
                glance(a)
                if !a.signals.isEmpty { signalsCard(a) }
                if let t = a.trend, let items = t.items, !items.isEmpty { trendCard(t, items) }
                if let lv = a.lv { levelsCard(lv, a) }
                alertButton(a)
                Text("Statistical indicators, not investment advice. Past behaviour doesn't guarantee future results.")
                    .font(.caption2).foregroundStyle(Q.muted).multilineTextAlignment(.center).padding(.top, 4)
            }
            .padding(16)
        }
        .toolbar {
            ToolbarItem(placement: .principal) { Text(a.symbol).font(.headline) }
            ToolbarItem(placement: .topBarTrailing) {
                Button { store.toggleWatch(a.id) } label: { Image(systemName: store.watch.contains(a.id) ? "star.fill" : "star") }
                    .disabled(!store.watch.contains(a.id) && store.watch.count >= account.limits.watch)
            }
        }
        .task(id: tf) { await loadBars(a) }
    }

    func priceHeader(_ a: Asset) -> some View {
        VStack(alignment: .center, spacing: 6) {
            HStack(spacing: 8) {
                Text(a.name ?? a.symbol).font(.subheadline).foregroundStyle(Q.muted).lineLimit(1)
                Pill(text: "#\(a.rank)")
                if store.isTicking(a) { Pill(text: "● live", color: Q.up) }
            }
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Text(Fmt.price(store.price(a)))
                    .font(.system(size: 36, weight: .bold, design: .rounded)).foregroundStyle(Q.ink)
                    .contentTransition(.numericText()).animation(.default, value: store.price(a))
                Text(Fmt.pct(store.change(a), digits: 2)).font(.headline.monospaced()).foregroundStyle(Q.tone(store.change(a)))
            }
            if let st = store.live[a.id]?.st, !st.isEmpty { Text(marketState(st)).font(.caption).foregroundStyle(Q.muted) }
        }
        .frame(maxWidth: .infinity, alignment: .center)
    }

    func chartCard(_ a: Asset) -> some View {
        let tfs = a.isCrypto ? ["15m", "1h", "4h", "1d", "1w", "1M"] : ["15m", "1h", "1d", "1w", "1M"]
        return VStack(spacing: 10) {
            ZStack {
                if bars.count > 1 {
                    ProChart(bars: bars, livePrice: store.price(a), levels: a.lv, tf: tf, opts: opts)
                } else if !loadingBars {
                    VStack(spacing: 6) {
                        Sparkline(values: a.spark).frame(height: 160)
                        Text("Couldn't load candles. Showing the last 90 days.").font(.caption2).foregroundStyle(Q.muted)
                    }
                }
                if loadingBars && bars.isEmpty { ProgressView() }
            }
            .frame(height: opts.rsi ? 330 : 260)
            Picker("", selection: $tf) { ForEach(tfs, id: \.self) { Text($0 == "1M" ? "1MO" : $0.uppercased()).tag($0) } }.pickerStyle(.segmented)
            HStack(spacing: 8) {
                toggle("EMA 20/50", $opts.ema, Q.acc)
                toggle("MA 200", $opts.ma200, Color(hex: 0x7FA8FF))
                toggle("S/R", $opts.levels, Q.up)
                toggle("RSI", $opts.rsi, Color(hex: 0xC9A7FF))
            }
            .frame(maxWidth: .infinity)
            Text("Hold and drag to inspect a candle · pinch to zoom").font(.caption2).foregroundStyle(Q.muted)
        }
        .card()
    }

    func tfCard(_ x: TfInd) -> some View {
        let name = ["15m": "15-minute", "1h": "1-hour", "4h": "4-hour", "1d": "daily", "1w": "weekly", "1M": "monthly"][tf] ?? tf
        let unit = ["15m": "candles", "1h": "hours", "4h": "candles", "1d": "days", "1w": "weeks", "1M": "months"][tf] ?? "candles"
        let v = x.verdict
        var now: [String] = []
        if let r = x.rsi { if r < 30 { now.append("RSI oversold") } else if r > 70 { now.append("RSI overbought") } }
        if let s = x.stoch { if s < 20 { now.append("stochastic oversold") } else if s > 80 { now.append("stochastic overbought") } }
        if let b = x.bb { if b < 0 { now.append("below the lower Bollinger band") } else if b > 1 { now.append("above the upper Bollinger band") } }
        var cells: [(String, String, String, Color)] = []
        let r = x.rsi
        cells.append(("RSI 14", r.map { String(Int($0.rounded())) } ?? "–", r.map { $0 < 30 ? "Oversold" : $0 > 70 ? "Overbought" : $0 < 45 ? "Weak" : $0 > 55 ? "Strong" : "Neutral" } ?? "", r.map { $0 < 30 ? Q.up : $0 > 70 ? Q.dn : Q.muted } ?? Q.muted))
        let st = x.stoch
        cells.append(("Stochastic 14", st.map { String(Int($0.rounded())) } ?? "–", st.map { $0 < 20 ? "Oversold" : $0 > 80 ? "Overbought" : "Mid range" } ?? "", st.map { $0 < 20 ? Q.up : $0 > 80 ? Q.dn : Q.muted } ?? Q.muted))
        if let u = x.macdUp { cells.append(("MACD", u ? "↑" : "↓", (u ? "Above signal" : "Below signal") + (x.momentumGrowing ? " · growing" : " · fading"), u ? Q.up : Q.dn)) }
        else { cells.append(("MACD", "–", "", Q.muted)) }
        if let a = x.adx { cells.append(("ADX 14", String(Int(a.rounded())), a < 20 ? "No clear trend" : (a < 25 ? "Weak trend " : "Strong trend ") + (x.adxUp ? "↑" : "↓"), a >= 25 ? (x.adxUp ? Q.up : Q.dn) : Q.muted)) }
        if let b = x.bb { cells.append(("Bollinger %B", "\(Int((b * 100).rounded()))%", b < 0 ? "Below lower band" : b > 1 ? "Above upper band" : b < 0.5 ? "Lower half" : "Upper half", b < 0 ? Q.up : b > 1 ? Q.dn : Q.muted)) }
        for (lab, m) in [("vs EMA 20", x.e20), ("vs EMA 50", x.e50), ("vs 200 MA", x.s200)] {
            if let m { cells.append((lab, Fmt.pct(x.p / m - 1), x.p >= m ? "Above" : "Below", x.p >= m ? Q.up : Q.dn)) } else { cells.append((lab, "–", "needs more \(unit)", Q.muted)) }
        }
        if let d = x.div { cells.append(("RSI divergence", d.bull ? "↑ Bullish" : "↓ Bearish", d.ago == 0 ? "on the last candle" : "\(d.ago) \(unit) back", d.bull ? Q.up : Q.dn)) }
        else { cells.append(("RSI divergence", "–", "none in the last 40 candles", Q.muted)) }
        if let a = x.atr { cells.append(("Volatility (ATR)", Fmt.pct(a, sign: false), "average range per candle", Q.muted)) }
        if let vv = x.vol { cells.append(("Volume", String(format: "%.1f×", vv), vv > 2 ? "Unusually high" : vv < 0.5 ? "Low" : "vs 20-candle avg", vv > 2 ? Q.acc : Q.muted)) }
        return VStack(alignment: .leading, spacing: 10) {
            HStack { SectionTitle(text: "Indicators · \(name) chart"); Spacer(); Pill(text: v.0, color: v.1) }
            Text("Computed from the \(x.n) \(name) candles on the chart. Change the timeframe to recalculate.").font(.caption).foregroundStyle(Q.muted)
            if !now.isEmpty {
                Text("Now: " + now.joined(separator: ", ") + ".").font(.caption.weight(.semibold))
                    .foregroundStyle((x.rsi ?? 50) < 30 || (x.stoch ?? 50) < 20 || (x.bb ?? 0.5) < 0 ? Q.up : Q.dn)
            }
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8)], spacing: 8) {
                ForEach(cells, id: \.0) { c in
                    VStack(alignment: .leading, spacing: 3) {
                        Text(c.0).font(.caption2).foregroundStyle(Q.muted)
                        Text(c.1).font(.system(.subheadline, design: .monospaced).weight(.semibold)).foregroundStyle(c.3 == Q.muted ? Q.ink : c.3)
                        Text(c.2).font(.system(size: 10)).foregroundStyle(c.3).lineLimit(2)
                    }
                    .frame(maxWidth: .infinity, minHeight: 58, alignment: .topLeading).padding(9)
                    .background(Q.sub, in: RoundedRectangle(cornerRadius: 11))
                }
            }
        }
        .card()
    }

    func toggle(_ t: String, _ on: Binding<Bool>, _ c: Color) -> some View {
        Button { on.wrappedValue.toggle() } label: {
            Text(t).font(.caption2.weight(.semibold)).lineLimit(1).padding(.horizontal, 9).padding(.vertical, 6)
                .foregroundStyle(on.wrappedValue ? c : Q.muted)
                .background((on.wrappedValue ? c : Q.muted).opacity(on.wrappedValue ? 0.15 : 0.08), in: Capsule())
        }
        .buttonStyle(.plain)
    }

    func loadBars(_ a: Asset) async {
        loadingBars = true
        bars = []
        bars = await store.candles(a, tf: tf)
        loadingBars = false
        // las velas se refrescan solas (cada minuto en intradía, cada 5 en diario)
        while !Task.isCancelled {
            try? await Task.sleep(for: .seconds(tf == "15m" || tf == "1h" || tf == "4h" ? 60 : 300))
            if Task.isCancelled { break }
            let b = await store.candles(a, tf: tf)
            if !b.isEmpty { bars = b }
        }
    }

    func marketState(_ s: String) -> String {
        switch s.lowercased() { case "post": return "After hours"; case "pre": return "Pre-market"; case "regular", "open": return "Market open"; case "closed": return "Market closed"; default: return TR.t(s) }
    }

    func horizonsCard(_ a: Asset) -> some View {
        let hz = store.horizons(a)
        return VStack(alignment: .leading, spacing: 10) {
            SectionTitle(text: "Outlook by horizon")
            HStack(spacing: 8) {
                ForEach(Array(hz.enumerated()), id: \.offset) { _, h in
                    let c = h.dir == .up ? Q.up : h.dir == .down ? Q.dn : Q.muted
                    VStack(spacing: 4) {
                        Text(h.dir == .up ? "↑" : h.dir == .down ? "↓" : "→").font(.title2.bold()).foregroundStyle(c)
                        Text(h.label).font(.caption.weight(.semibold)).foregroundStyle(Q.ink)
                        Text(h.dir == .up ? (h.strong ? "Strong up" : "Up") : h.dir == .down ? (h.strong ? "Strong down" : "Down") : "Neutral")
                            .font(.caption2).foregroundStyle(c)
                    }
                    .frame(maxWidth: .infinity).padding(.vertical, 10)
                    .background(c.opacity(0.1), in: RoundedRectangle(cornerRadius: 12))
                }
            }
        }
        .card()
    }

    func glance(_ a: Asset) -> some View {
        let rsi = store.liveRsi(a, priceOf: a)
        let h = store.hourlyAsset(a)
        let rsiH = h.flatMap { store.liveRsi($0, priceOf: a) }
        let p = store.price(a) ?? a.i("close") ?? 0
        func rsiSub(_ v: Double?) -> (String, Color) {
            guard let v else { return ("", Q.muted) }
            return v < 30 ? ("oversold", Q.up) : v > 70 ? ("overbought", Q.dn) : (v < 45 ? "weak" : v > 55 ? "strong" : "neutral", Q.muted)
        }
        let macdUp: Bool? = { if let m = a.i("macd"), let s = a.i("macd_sig") { return m > s }; return nil }()
        let adx = a.i("adx")
        let d50 = a.i("sma50").map { p / $0 - 1 }, d200 = a.i("sma200").map { p / $0 - 1 }
        let bb: Double? = { if let u = a.i("bb_up"), let d = a.i("bb_dn"), u > d { return (p - d) / (u - d) }; return nil }()
        let n = store.near(a)
        let dU = store.divergences(a, bull: true), dD = store.divergences(a, bull: false)
        let dv = dU.isEmpty ? dD : dU
        var dvAge = ""
        if let f = dv.first, dv.allSatisfy({ $0.1 > 0 }) { dvAge = ", \(f.1)\(f.0 == "1d" ? "d" : "h") ago" }
        var cells: [(String, String, String, Color)] = []
        cells.append(("RSI 14 · daily", rsi.map { String(Int($0.rounded())) } ?? "–", rsiSub(rsi).0, rsiSub(rsi).1))
        cells.append(("RSI 14 · 1 hour", rsiH.map { String(Int($0.rounded())) } ?? "–", rsiSub(rsiH).0, rsiSub(rsiH).1))
        if let m = macdUp { cells.append(("MACD", m ? "↑" : "↓", m ? "above signal" : "below signal", m ? Q.up : Q.dn)) }
        else { cells.append(("MACD", "–", "", Q.muted)) }
        let adxUp: Bool = (a.i("pdi") ?? 0) > (a.i("mdi") ?? 0)
        var adxSub = ""
        if let v = adx { adxSub = v < 20 ? "no trend" : (v < 25 ? "weak trend " : "strong trend ") + (adxUp ? "↑" : "↓") }
        let adxCol: Color = (adx ?? 0) >= 25 ? (adxUp ? Q.up : Q.dn) : Q.muted
        cells.append(("ADX", adx.map { String(Int($0.rounded())) } ?? "–", adxSub, adxCol))
        cells.append(("50-day avg", Fmt.pct(d50), d50.map { $0 >= 0 ? "above" : "below" } ?? "", Q.tone(d50)))
        cells.append(("200-day avg", Fmt.pct(d200), d200.map { $0 >= 0 ? "above" : "below" } ?? "", Q.tone(d200)))
        cells.append(("Bollinger", bb.map { Fmt.pct($0, sign: false, digits: 0) } ?? "–", bb.map { $0 < 0 ? "below lower band" : $0 > 1 ? "above upper band" : $0 < 0.5 ? "lower half" : "upper half" } ?? "", bb.map { $0 < 0 ? Q.up : $0 > 1 ? Q.dn : Q.muted } ?? Q.muted))
        cells.append(("Nearest support", n?.sup.map { Fmt.price($0) } ?? "–", n?.sup.map { Fmt.pct($0 / p - 1) + (n!.atS ? " · at support" : "") } ?? "", n?.atS == true ? Q.up : Q.muted))
        cells.append(("Nearest resistance", n?.res.map { Fmt.price($0) } ?? "–", n?.res.map { Fmt.pct($0 / p - 1) + (n!.atR ? " · at resistance" : "") } ?? "", n?.atR == true ? Q.dn : Q.muted))
        let dvTxt: String = dv.isEmpty ? "–" : (dU.isEmpty ? "↓ " : "↑ ") + dv.map { $0.0 }.joined(separator: " · ")
        let dvSub: String = dv.isEmpty ? "none in 10 days" : (dU.isEmpty ? "bearish" : "bullish") + dvAge
        let dvCol: Color = dv.isEmpty ? Q.muted : (dU.isEmpty ? Q.dn : Q.up)
        cells.append(("Divergences", dvTxt, dvSub, dvCol))
        cells.append(("From 1-year high", a.i("hi_52").map { Fmt.pct(p / $0 - 1) } ?? "–", a.i("hi_52").map { "high " + Fmt.price($0) } ?? "", Q.muted))
        cells.append(("Market cap", Fmt.cap(a.cap).isEmpty ? "–" : Fmt.cap(a.cap), "#\(a.rank)", Q.muted))
        return VStack(alignment: .leading, spacing: 10) {
            SectionTitle(text: "At a glance")
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8)], spacing: 8) {
                ForEach(cells, id: \.0) { c in
                    VStack(alignment: .leading, spacing: 3) {
                        Text(c.0).font(.caption2).foregroundStyle(Q.muted).lineLimit(1).minimumScaleFactor(0.8)
                        Text(c.1).font(.system(.subheadline, design: .monospaced).weight(.semibold)).foregroundStyle(c.3 == Q.muted ? Q.ink : c.3).lineLimit(1).minimumScaleFactor(0.7)
                        Text(c.2).font(.system(size: 10)).foregroundStyle(c.3).lineLimit(2).minimumScaleFactor(0.8)
                    }
                    .frame(maxWidth: .infinity, minHeight: 62, alignment: .topLeading).padding(9)
                    .background(Q.sub, in: RoundedRectangle(cornerRadius: 11))
                }
            }
        }
        .card()
    }

    func signalsCard(_ a: Asset) -> some View {
        let opps = (store.daily?.opportunities ?? []).filter { $0.clase == a.clase && $0.activo == a.symbol }
        return VStack(alignment: .leading, spacing: 10) {
            SectionTitle(text: "Active signals")
            ForEach(a.signals, id: \.self) { r in
                let info = store.ruleNames[r]
                let o = opps.first { $0.regla == r }
                VStack(alignment: .leading, spacing: 4) {
                    HStack {
                        Text(TR.t(info?.name ?? r)).font(.subheadline.weight(.semibold)).foregroundStyle(Q.ink)
                        Spacer()
                        if let o { Pill(text: TR.t(o.nota), color: o.bullish ? Q.up : Q.dn) }
                    }
                    if let o, let p = o.prob_subida, let n = o.prob_normal {
                        Text("Rose \(Int(p * 100))% of the time in \(o.horizonte) \(a.isCrypto ? "days" : "sessions") (normal: \(Int(n * 100))%)")
                            .font(.caption).foregroundStyle(Q.muted)
                    } else if let w = info?.why { Text(TR.t(w)).font(.caption).foregroundStyle(Q.muted).lineLimit(3) }
                }
                .padding(.vertical, 4)
            }
        }
        .card(highlight: true)
    }

    func trendCard(_ t: Trend, _ items: [TrendItem]) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack { SectionTitle(text: "Trend checklist"); Spacer(); if let l = t.label { Pill(text: TR.t(l), color: Q.tone(t.score)) } }
            ForEach(items, id: \.self) { it in
                HStack(alignment: .top, spacing: 8) {
                    Image(systemName: it.state > 0 ? "checkmark.circle.fill" : it.state < 0 ? "xmark.circle.fill" : "minus.circle")
                        .foregroundStyle(it.state > 0 ? Q.up : it.state < 0 ? Q.dn : Q.muted)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(TR.t(it.label)).font(.footnote).foregroundStyle(Q.ink)
                        if let d = it.detail, !d.isEmpty { Text(TR.t(d)).font(.caption2).foregroundStyle(Q.muted) }
                    }
                }
            }
        }
        .card()
    }

    func levelsCard(_ lv: Levels, _ a: Asset) -> some View {
        let p = store.price(a) ?? 0
        var rows: [(String, Double)] = []
        if let v = lv.h52 { rows.append(("52-week high", v)) }
        for r in (lv.res ?? []).prefix(2) where r.count > 0 { rows.append(("Resistance", r[0])) }
        if let v = lv.pdh { rows.append(("Yesterday's high", v)) }
        if let v = lv.pdl { rows.append(("Yesterday's low", v)) }
        for s in (lv.sup ?? []).prefix(2) where s.count > 0 { rows.append(("Support", s[0])) }
        if let v = lv.l52 { rows.append(("52-week low", v)) }
        rows.sort { $0.1 > $1.1 }
        return VStack(alignment: .leading, spacing: 8) {
            SectionTitle(text: "Key levels")
            ForEach(Array(rows.enumerated()), id: \.offset) { _, r in
                HStack {
                    Text(r.0).font(.footnote).foregroundStyle(Q.muted)
                    Spacer()
                    Text(Fmt.price(r.1)).font(.footnote.monospaced()).foregroundStyle(r.1 >= p ? Q.dn : Q.up)
                    Text(p > 0 ? Fmt.pct(r.1 / p - 1) : "").font(.caption2.monospaced()).foregroundStyle(Q.muted).frame(width: 58, alignment: .trailing)
                }
            }
        }
        .card()
    }

    func alertButton(_ a: Asset) -> some View {
        Button { alertOpen = true } label: {
            Label("Create alert in Telegram", systemImage: "bell.badge")
                .font(.subheadline.weight(.semibold)).frame(maxWidth: .infinity).padding(.vertical, 14)
                .foregroundStyle(Q.bg).background(Q.grad, in: RoundedRectangle(cornerRadius: 14))
        }
        .sheet(isPresented: $alertOpen) { AlertSheet(a: a, price: store.price(a) ?? 0).presentationDetents([.medium]) }
    }
}

struct AlertSheet: View {
    let a: Asset
    let price: Double
    @Environment(\.openURL) private var openURL
    @Environment(\.dismiss) private var dismiss
    @State private var kind = "pb"
    @State private var value = ""
    let kinds = [("pa", "Price rises above"), ("pb", "Price falls below"), ("rb", "RSI falls below"), ("ra", "RSI rises above"), ("se", "Any new signal")]

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Picker("Alert me when", selection: $kind) { ForEach(kinds, id: \.0) { Text($0.1).tag($0.0) } }
                    if kind != "se" {
                        TextField(kind.hasPrefix("r") ? "RSI level" : "Price", text: $value).keyboardType(.decimalPad)
                    }
                } footer: {
                    Text("Opens Quantignus in Telegram with the alert ready. Tap Start to confirm.")
                }
            }
            .scrollContentBackground(.hidden).background(Q.bg)
            .navigationTitle(a.symbol + " alert").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Open Telegram") { go() }.disabled(kind != "se" && Double(value.replacingOccurrences(of: ",", with: ".")) == nil) }
            }
            .onChange(of: kind) { _, k in value = defaultValue(k) }
            .onAppear { value = defaultValue(kind) }
        }
    }
    func defaultValue(_ k: String) -> String {
        switch k {
        case "pa": return clean(price * 1.05)
        case "pb": return clean(price * 0.95)
        case "rb": return "30"
        case "ra": return "70"
        default: return ""
        }
    }
    func clean(_ v: Double) -> String { String(format: v >= 100 ? "%.0f" : v >= 1 ? "%.2f" : "%.5f", v) }
    func go() {
        let sym = String(a.symbol.map { $0.isLetter || $0.isNumber || $0 == "-" ? $0 : "-" })
        var code = "\(a.isCrypto ? "c" : "s")_\(sym)__\(kind)"
        if kind != "se", let v = Double(value.replacingOccurrences(of: ",", with: ".")), v > 0 {
            var t = String(v); if t.hasSuffix(".0") { t.removeLast(2) }
            code += "_" + t.replacingOccurrences(of: ".", with: "p")
        }
        if let u = URL(string: "https://t.me/Radartikbot?start=" + code) { openURL(u) }
        dismiss()
    }
}
