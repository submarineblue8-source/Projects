import SwiftUI

struct SignalsView: View {
    @EnvironmentObject var store: Store
    @EnvironmentObject var account: Account
    @State private var cls = "all"
    @State private var dir = "all"

    var list: [(Opportunity, Asset)] {
        let byId = Dictionary(store.assets.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        return (store.daily?.opportunities ?? []).compactMap { o in
            guard let a = byId[o.clase + "|" + o.activo] else { return nil }
            if cls != "all" && o.clase != cls { return nil }
            if dir == "up" && !o.bullish { return nil }
            if dir == "down" && o.bullish { return nil }
            return (o, a)
        }
        .sorted { ($0.0.score ?? 0) > ($1.0.score ?? 0) }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                LazyVStack(spacing: 10) {
                    VStack(spacing: 8) {
                        Picker("", selection: $cls) { Text("All").tag("all"); Text("Stocks").tag("acciones"); Text("Crypto").tag("cripto") }.pickerStyle(.segmented)
                        Picker("", selection: $dir) { Text("Both").tag("all"); Text("Bullish").tag("up"); Text("Bearish").tag("down") }.pickerStyle(.segmented)
                    }
                    .padding(.top, 8)
                    Text("Signals that historically moved the price more often than normal, checked on data the rules never saw.")
                        .font(.footnote).foregroundStyle(Q.muted).frame(maxWidth: .infinity, alignment: .leading)
                    let all = list
                    let open = all.filter { $0.1.rank <= account.limits.top && (!$0.1.ext || account.limits.top >= 1000) }
                    if store.daily != nil && all.isEmpty {
                        Text("No signals right now. They update every 15 minutes.").foregroundStyle(Q.muted).padding(.top, 40)
                    }
                    ForEach(open.prefix(150), id: \.0.id) { o, a in
                        NavigationLink(value: a.id) { SignalRow(o: o, a: a) }.buttonStyle(.plain)
                    }
                    if open.count < all.count {
                        LockCard(title: "\(all.count - open.count) more signals on paid plans",
                                 detail: "These are on assets outside your plan's top \(account.limits.top).",
                                 plan: account.limits.top >= 100 ? "Elite" : "Pro")
                    }
                }
                .padding(.horizontal, 16).padding(.bottom, 24)
            }
            .background(Q.bg)
            .refreshable { await store.load() }
            .navigationTitle("Signals").navigationBarTitleDisplayMode(.inline)
            .navigationDestination(for: String.self) { id in AssetView(id: id) }
        }
    }
}

struct SignalRow: View {
    @EnvironmentObject var store: Store
    let o: Opportunity
    let a: Asset
    var body: some View {
        let c = o.bullish ? Q.up : Q.dn
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(o.activo).font(.system(.headline, design: .rounded)).foregroundStyle(Q.ink)
                Text(a.name ?? "").font(.caption).foregroundStyle(Q.muted).lineLimit(1)
                Spacer()
                Pill(text: o.bullish ? "↑ Bullish" : "↓ Bearish", color: c)
            }
            Text(TR.t(o.senal)).font(.subheadline).foregroundStyle(Q.ink).lineLimit(2)
            HStack(spacing: 14) {
                if let p = o.prob_subida, let n = o.prob_normal {
                    stat(o.bullish ? "Rose" : "Fell", "\(Int((o.bullish ? p : 1 - p) * 100))%", "vs \(Int((o.bullish ? n : 1 - n) * 100))% normal", c)
                }
                stat("Horizon", "\(o.horizonte) \(o.clase == "cripto" ? "d" : "s")", TR.t(o.nota), Q.ink)
                if let m = o.rend_medio { stat("Avg move", Fmt.pct(m), "", Q.tone(m)) }
            }
        }
        .card()
    }
    func stat(_ t: String, _ v: String, _ s: String, _ c: Color) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(t).font(.caption2).foregroundStyle(Q.muted)
            Text(v).font(.system(.subheadline, design: .monospaced).weight(.semibold)).foregroundStyle(c)
            if !s.isEmpty { Text(s).font(.caption2).foregroundStyle(Q.muted).lineLimit(1) }
        }
    }
}
