import SwiftUI

// «Antes de la apertura», como en la web: futuros y gaps, agenda macro y resultados, niveles clave y tu lista.
struct PreMarketView: View {
    @EnvironmentObject var store: Store
    @EnvironmentObject var account: Account

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 14) {
                    session
                    if !account.can("pre") {
                        LockCard(title: "Pre-market is a Pro feature",
                                 detail: "Futures and gaps, today's macro data and earnings, and the key levels for SPY, QQQ and BTC before Wall Street opens.")
                    } else if let ap = store.apertura {
                        futures(ap)
                        agenda(ap)
                        levels(ap)
                        watchlist
                    } else {
                        ProgressView().padding(.top, 40)
                    }
                }
                .padding(16)
            }
            .background(Q.bg)
            .refreshable { await store.load() }
            .navigationTitle("Pre-market").navigationBarTitleDisplayMode(.inline)
            .navigationDestination(for: String.self) { id in AssetView(id: id) }
        }
    }

    // ---------- sesión de Nueva York ----------
    var session: some View {
        let (open, txt) = Self.nySession()
        return HStack(spacing: 8) {
            Circle().fill(open ? Q.up : Q.amber).frame(width: 8, height: 8)
            Text(txt).font(.subheadline.weight(.semibold))
            Spacer()
            if let g = store.apertura?.generado { Text("Data " + shortDate(g)).font(.caption2).foregroundStyle(Q.muted) }
        }
        .card()
    }

    static func nySession() -> (Bool, String) {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: "America/New_York")!
        let now = Date(), c = cal.dateComponents([.weekday, .hour, .minute], from: now)
        let m = (c.hour ?? 0) * 60 + (c.minute ?? 0), wd = c.weekday ?? 1
        if wd == 1 || wd == 7 { return (false, "Wall Street is closed for the weekend") }
        if m >= 570 && m < 960 { return (true, "Wall Street is open · closes in \(fmtMin(960 - m))") }
        if m >= 240 && m < 570 { return (false, "Pre-market · opens in \(fmtMin(570 - m))") }
        if m >= 960 && m < 1200 { return (false, "After hours · market closed") }
        return (false, "Market closed")
    }
    static func fmtMin(_ m: Int) -> String { m >= 60 ? "\(m / 60) h \(m % 60) min" : "\(m) min" }

    // ---------- futuros y gaps ----------
    func futures(_ ap: Apertura) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            SectionTitle(text: "Futures and gaps")
            Text("Where each market trades against yesterday's close, and the overnight range.").font(.caption).foregroundStyle(Q.muted)
            ForEach(ap.indices) { i in
                let f = i.futuro, n = i.noche
                let p = i.precio ?? n?.ultimo ?? f?.ultimo
                let ref = i.lv?.pdc ?? f?.cierre_ref
                let g = (p != nil && ref != nil && ref! > 0) ? p! / ref! - 1 : nil
                VStack(alignment: .leading, spacing: 4) {
                    HStack {
                        Text(i.symbol).font(.system(.subheadline, design: .rounded).weight(.bold))
                        Text(i.name ?? "").font(.caption).foregroundStyle(Q.muted).lineLimit(1)
                        Spacer()
                        Text(Fmt.price(p)).font(.subheadline.monospaced().weight(.semibold))
                        Text(Fmt.pct(g, digits: 2)).font(.caption.monospaced()).foregroundStyle(Q.tone(g)).frame(width: 64, alignment: .trailing)
                    }
                    if let lv = i.lv, let ph = lv.pdh, let pl = lv.pdl, let p {
                        HStack {
                            Text("Yesterday \(Fmt.price(pl)) – \(Fmt.price(ph))").font(.caption2).foregroundStyle(Q.muted)
                            Spacer()
                            Pill(text: p > ph ? "Above yesterday's high" : p < pl ? "Below yesterday's low" : "Inside yesterday's range",
                                 color: p > ph ? Q.up : p < pl ? Q.dn : Q.muted)
                        }
                    }
                    if let lo = (i.clase == "cripto" ? n?.bajo : f?.bajo), let hi = (i.clase == "cripto" ? n?.alto : f?.alto) {
                        Text((i.clase == "cripto" ? "Last 24 h" : "Overnight (\(f?.symbol ?? "futures"))") + ": \(Fmt.price(lo)) – \(Fmt.price(hi))")
                            .font(.caption2).foregroundStyle(Q.muted)
                    }
                }
                .padding(.vertical, 6)
                if i.id != ap.indices.last?.id { Divider().overlay(Q.line) }
            }
        }
        .card()
    }

    // ---------- agenda ----------
    func agenda(_ ap: Apertura) -> some View {
        let today = String(ISO8601DateFormatter().string(from: Date()).prefix(10))
        let week = String(ISO8601DateFormatter().string(from: Date().addingTimeInterval(7 * 86400)).prefix(10))
        let macro = ap.agenda.filter { $0.alto == true }
        let fomc = ap.fomc.filter { $0 >= today && $0 <= week }
        return VStack(alignment: .leading, spacing: 10) {
            SectionTitle(text: "Agenda: macro data and earnings")
            if macro.isEmpty && fomc.isEmpty && ap.resultados.isEmpty {
                Text("No high-impact events in the next few days.").font(.footnote).foregroundStyle(Q.muted)
            }
            ForEach(fomc, id: \.self) { d in
                row(time: d == today ? "Today" : dayLabel(d), title: "Fed rate decision (FOMC) and press conference", detail: nil, hot: true)
            }
            ForEach(macro) { x in
                row(time: timeLabel(x.ts, x.fecha), title: TR.t(x.evento ?? ""),
                    detail: [x.real.map { "actual \($0)" }, x.previsto.map { "forecast \($0)" }, x.anterior.map { "previous \($0)" }].compactMap { $0 }.joined(separator: " · "),
                    hot: true)
            }
            if !ap.resultados.isEmpty {
                Text("Earnings").font(.subheadline.weight(.semibold)).padding(.top, 4)
                ForEach(ap.resultados.prefix(20)) { e in
                    NavigationLink(value: "acciones|" + e.symbol) {
                        HStack {
                            Text(e.symbol).font(.footnote.weight(.bold)).foregroundStyle(Q.acc)
                            Text(e.cuando == "antes" ? "before the open" : e.cuando == "despues" ? "after the close" : "time not confirmed").font(.caption).foregroundStyle(Q.muted)
                            Spacer()
                            Text(dayLabel(e.fecha ?? "")).font(.caption2).foregroundStyle(Q.muted)
                        }
                    }
                    .buttonStyle(.plain)
                }
            }
            Text("Times in your time zone. Source: Nasdaq economic and earnings calendar; Fed meetings, official calendar.").font(.caption2).foregroundStyle(Q.muted)
        }
        .card()
    }

    func row(time: String, title: String, detail: String?, hot: Bool) -> some View {
        HStack(alignment: .top, spacing: 10) {
            Text(time).font(.caption.monospaced()).foregroundStyle(Q.muted).frame(width: 62, alignment: .leading)
            VStack(alignment: .leading, spacing: 2) {
                Text((hot ? "● " : "") + title).font(.footnote).foregroundStyle(Q.ink)
                if let detail, !detail.isEmpty { Text(detail).font(.caption2).foregroundStyle(Q.muted) }
            }
        }
    }
    func timeLabel(_ ts: String?, _ fecha: String?) -> String {
        guard let ts, let d = ISO8601DateFormatter().date(from: ts) else { return dayLabel(fecha ?? "") }
        let f = DateFormatter(); f.dateFormat = Calendar.current.isDateInToday(d) ? "HH:mm" : "EEE HH:mm"; f.locale = Locale(identifier: "en_US")
        return f.string(from: d)
    }
    func dayLabel(_ s: String) -> String {
        let g = DateFormatter(); g.dateFormat = "yyyy-MM-dd"; g.locale = Locale(identifier: "en_US_POSIX")
        guard let d = g.date(from: s) else { return s }
        if Calendar.current.isDateInToday(d) { return "Today" }
        if Calendar.current.isDateInTomorrow(d) { return "Tomorrow" }
        let o = DateFormatter(); o.dateFormat = "EEE d MMM"; o.locale = Locale(identifier: "en_US")
        return o.string(from: d)
    }

    // ---------- niveles clave ----------
    func levels(_ ap: Apertura) -> some View {
        let main = ap.indices.filter { ["SPY", "QQQ", "BTC"].contains($0.symbol) && $0.lv != nil }
        return VStack(alignment: .leading, spacing: 12) {
            SectionTitle(text: "Key levels")
            Text("Levels within 8% of the price: yesterday's and last week's highs and lows, classic pivots, moving averages, and support and resistance where price turned before.")
                .font(.caption).foregroundStyle(Q.muted)
            if main.isEmpty { Text("Levels for SPY and QQQ appear once the regular session data is in.").font(.footnote).foregroundStyle(Q.muted) }
            ForEach(main) { i in ladder(i) }
        }
        .card()
    }

    func ladder(_ i: IndexItem) -> some View {
        let lv = i.lv!
        let p = i.precio ?? i.noche?.ultimo ?? i.futuro?.ultimo ?? lv.pdc ?? 0
        var L: [(Double, String, Color)] = []
        func add(_ v: Double?, _ l: String, _ c: Color) { if let v { L.append((v, l, c)) } }
        add(lv.pdh, "Yesterday's high", Q.muted); add(lv.pdl, "Yesterday's low", Q.muted); add(lv.pdc, "Yesterday's close", Q.muted)
        add(lv.pwh, "Last week's high", Q.muted); add(lv.pwl, "Last week's low", Q.muted)
        for k in ["R2", "R1", "P", "S1", "S2"] { add(lv.piv?[k], "Pivot " + k, Q.amber) }
        add(lv.sma50, "50-day average", Color(hex: 0x7FA8FF)); add(lv.sma200, "200-day average", Color(hex: 0x7FA8FF))
        for r in lv.res ?? [] where r.count > 1 { add(r[0], "Resistance · \(Int(r[1])) touches", Q.dn) }
        for s in lv.sup ?? [] where s.count > 1 { add(s[0], "Support · \(Int(s[1])) touches", Q.up) }
        let near = L.filter { p > 0 && abs($0.0 / p - 1) <= 0.08 }.sorted { $0.0 > $1.0 }
        let above = near.filter { $0.0 >= p }, below = near.filter { $0.0 < p }
        return VStack(alignment: .leading, spacing: 4) {
            HStack { Text(i.symbol).font(.subheadline.weight(.bold)); Spacer(); Text(Fmt.price(p)).font(.subheadline.monospaced()) }
            ForEach(Array(above.enumerated()), id: \.offset) { _, l in lvRow(l, p) }
            HStack {
                Rectangle().fill(Q.acc).frame(height: 1)
                Text("Now " + Fmt.price(p)).font(.caption2.weight(.bold)).foregroundStyle(Q.acc)
                Rectangle().fill(Q.acc).frame(height: 1)
            }
            ForEach(Array(below.enumerated()), id: \.offset) { _, l in lvRow(l, p) }
        }
    }
    func lvRow(_ l: (Double, String, Color), _ p: Double) -> some View {
        HStack {
            Circle().fill(l.2).frame(width: 6, height: 6)
            Text(l.1).font(.caption).foregroundStyle(Q.ink)
            Spacer()
            Text(Fmt.price(l.0)).font(.caption.monospaced())
            Text(Fmt.pct(l.0 / p - 1)).font(.caption2.monospaced()).foregroundStyle(Q.muted).frame(width: 54, alignment: .trailing)
        }
    }

    // ---------- tu lista ----------
    var watchlist: some View {
        let wl = store.watch.compactMap { store.asset($0) }
        return VStack(alignment: .leading, spacing: 8) {
            SectionTitle(text: "Your watchlist")
            if wl.isEmpty { Text("Your watchlist is empty. Open any asset and tap ☆ to add it.").font(.footnote).foregroundStyle(Q.muted) }
            ForEach(wl) { a in NavigationLink(value: a.id) { AssetRow(a: a) }.buttonStyle(.plain) }
        }
        .card()
    }
}
