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
        .onDisappear { if store.openAsset == id { store.openAsset = nil } }
    }

    func content(_ a: Asset) -> some View {
        ScrollView {
            VStack(spacing: 14) {
                priceHeader(a)
                chartCard(a)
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
        VStack(alignment: .leading, spacing: 6) {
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
            if let st = store.live[a.id]?.st, !st.isEmpty { Text(TR.t(st)).font(.caption).foregroundStyle(Q.muted) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    func chartCard(_ a: Asset) -> some View {
        let tfs = a.isCrypto ? ["15m", "1h", "4h", "1d", "1w"] : ["15m", "1h", "1d", "1w"]
        let pts = bars.suffix(tf == "1d" ? 180 : 120)
        let lo = pts.map { $0[3] }.min() ?? 0, hi = pts.map { $0[2] }.max() ?? 1
        let up = (pts.last?[4] ?? 0) >= (pts.first?[4] ?? 0)
        return VStack(spacing: 10) {
            ZStack {
                if pts.count > 1 {
                    Chart(Array(pts.enumerated()), id: \.offset) { e in
                        let i = e.offset, b = e.element
                        AreaMark(x: .value("t", i), yStart: .value("lo", lo), yEnd: .value("c", b[4]))
                            .foregroundStyle(LinearGradient(colors: [(up ? Q.up : Q.dn).opacity(0.22), .clear], startPoint: .top, endPoint: .bottom))
                        LineMark(x: .value("t", i), y: .value("c", b[4])).foregroundStyle(up ? Q.up : Q.dn).lineStyle(StrokeStyle(lineWidth: 1.8))
                    }
                    .chartYScale(domain: lo...max(hi, lo + 1e-9))
                    .chartXAxis(.hidden)
                    .chartYAxis { AxisMarks(position: .trailing, values: .automatic(desiredCount: 4)) { _ in
                        AxisGridLine().foregroundStyle(Q.line)
                        AxisValueLabel().foregroundStyle(Q.muted)
                    } }
                } else if !loadingBars {
                    Sparkline(values: a.spark).padding(.vertical, 20)
                }
                if loadingBars { ProgressView() }
            }
            .frame(height: 210)
            Picker("", selection: $tf) { ForEach(tfs, id: \.self) { Text($0.uppercased()).tag($0) } }.pickerStyle(.segmented)
        }
        .card()
    }

    func loadBars(_ a: Asset) async {
        loadingBars = true
        let b = await store.candles(a, tf: tf)
        if !b.isEmpty { bars = b } else if bars.isEmpty { bars = [] }
        loadingBars = false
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
        let cells: [(String, String, Color)] = [
            ("RSI 14", rsi.map { String(format: "%.0f", $0) } ?? "–", rsi.map { $0 < 30 ? Q.up : $0 > 70 ? Q.dn : Q.ink } ?? Q.muted),
            ("5 days", Fmt.pct(a.r5), Q.tone(a.r5)),
            ("20 days", Fmt.pct(a.r20), Q.tone(a.r20)),
            ("vs 200-day avg", Fmt.pct(a.vs200), Q.tone(a.vs200)),
            ("Market cap", Fmt.cap(a.cap).isEmpty ? "–" : Fmt.cap(a.cap), Q.ink),
            ("ADX", a.i("adx").map { String(format: "%.0f", $0) } ?? "–", Q.ink),
        ]
        return LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible()), GridItem(.flexible())], spacing: 8) {
            ForEach(cells, id: \.0) { c in
                VStack(alignment: .leading, spacing: 4) {
                    Text(c.0).font(.caption2).foregroundStyle(Q.muted)
                    Text(c.1).font(.system(.subheadline, design: .monospaced).weight(.semibold)).foregroundStyle(c.2)
                }
                .frame(maxWidth: .infinity, alignment: .leading).padding(10)
                .background(Q.card, in: RoundedRectangle(cornerRadius: 12)).overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(Q.line))
            }
        }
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
