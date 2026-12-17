import SwiftUI

struct MacroView: View {
    @EnvironmentObject var store: Store

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 14) {
                    if let s = store.daily?.meta.sentimiento {
                        HStack(spacing: 10) {
                            gauge("Crypto mood", s.fng_cripto)
                            gauge("Stocks mood", s.fng_acciones)
                        }
                        if let v = s.vix?.valor {
                            VStack(alignment: .leading, spacing: 6) {
                                SectionTitle(text: "Volatility (VIX)")
                                HStack(alignment: .firstTextBaseline) {
                                    Text(String(format: "%.1f", v)).font(.system(size: 32, weight: .bold, design: .rounded))
                                        .foregroundStyle(v > 25 ? Q.dn : v < 15 ? Q.up : Q.amber)
                                    Text(v > 25 ? "Stressed market" : v < 15 ? "Calm market" : "Normal").foregroundStyle(Q.muted)
                                }
                            }
                            .card()
                        }
                    }
                    if let b = store.daily?.meta.btc {
                        VStack(alignment: .leading, spacing: 6) {
                            SectionTitle(text: "Bitcoin regime")
                            Text(b.bajista == true ? "Downtrend" : b.alcista == true ? "Uptrend" : "Sideways")
                                .font(.title2.bold()).foregroundStyle(b.bajista == true ? Q.dn : b.alcista == true ? Q.up : Q.amber)
                            if let r = b.r20 { Text("Last 20 days: " + Fmt.pct(r)).font(.footnote).foregroundStyle(Q.muted) }
                            Text("Most coins follow Bitcoin. Bullish crypto signals are weaker when it's falling.")
                                .font(.caption).foregroundStyle(Q.muted)
                        }
                        .card()
                    }
                    breadth
                    if store.daily == nil { ProgressView().padding(.top, 60) }
                }
                .padding(16)
            }
            .background(Q.bg)
            .refreshable { await store.load() }
            .navigationTitle("Macro").navigationBarTitleDisplayMode(.inline)
        }
    }

    func gauge(_ title: String, _ g: Gauge?) -> some View {
        let v = g?.valor ?? 50
        let c = v < 25 ? Q.dn : v < 45 ? Q.amber : v > 75 ? Q.up : v > 55 ? Q.acc : Q.muted
        return VStack(spacing: 8) {
            Text(title).font(.caption).foregroundStyle(Q.muted)
            ZStack {
                Circle().trim(from: 0, to: 0.75).stroke(Q.line, style: StrokeStyle(lineWidth: 9, lineCap: .round)).rotationEffect(.degrees(135))
                Circle().trim(from: 0, to: 0.75 * v / 100).stroke(c, style: StrokeStyle(lineWidth: 9, lineCap: .round)).rotationEffect(.degrees(135))
                Text(g?.valor.map { String(format: "%.0f", $0) } ?? "–").font(.system(size: 26, weight: .bold, design: .rounded)).foregroundStyle(Q.ink)
            }
            .frame(width: 96, height: 96)
            Text(TR.t(g?.etiqueta ?? "")).font(.caption.weight(.semibold)).foregroundStyle(c)
        }
        .card()
    }

    var breadth: some View {
        let groups: [(String, [Asset])] = [("Stocks", store.daily?.assets.filter { !$0.isCrypto } ?? []), ("Crypto", store.daily?.assets.filter(\.isCrypto) ?? [])]
        return VStack(alignment: .leading, spacing: 10) {
            SectionTitle(text: "Market breadth")
            ForEach(groups, id: \.0) { name, list in
                let n = list.filter { $0.vs200 != nil }
                let up = n.filter { ($0.vs200 ?? 0) > 0 }.count
                let f = n.isEmpty ? 0 : Double(up) / Double(n.count)
                VStack(alignment: .leading, spacing: 4) {
                    HStack { Text(name).font(.footnote); Spacer(); Text("\(Int(f * 100))% above 200-day avg").font(.caption.monospaced()).foregroundStyle(Q.muted) }
                    GeometryReader { g in
                        ZStack(alignment: .leading) {
                            Capsule().fill(Q.sub)
                            Capsule().fill(f >= 0.5 ? Q.up : Q.dn).frame(width: g.size.width * f)
                        }
                    }
                    .frame(height: 8)
                }
            }
        }
        .card()
    }
}
