import SwiftUI

struct MarketView: View {
    @EnvironmentObject var store: Store
    @EnvironmentObject var account: Account
    @State private var cls = "acciones"
    @State private var query = ""
    @State private var watchOnly = false
    @State private var sort = "cap"
    @State private var filter = "all"
    @State private var allUS = false
    @State private var path: [String] = []

    var rows: [Asset] {
        let q0 = query.trimmingCharacters(in: .whitespaces)
        var list = store.assets.filter { $0.clase == cls && $0.bad != true && (!$0.resto || allUS || !q0.isEmpty) }
        if watchOnly { list = list.filter { store.watch.contains($0.id) } }
        let q = query.trimmingCharacters(in: .whitespaces).lowercased()
        if !q.isEmpty { list = list.filter { $0.symbol.lowercased().contains(q) || ($0.name ?? "").lowercased().contains(q) } }
        if filter != "all" && account.can("filtros") {
            list = list.filter { a in
                switch filter {
                case "sig": return !a.signals.isEmpty
                case "rsiLo": return (store.liveRsi(a, priceOf: a) ?? 50) < 30
                case "rsiHi": return (store.liveRsi(a, priceOf: a) ?? 50) > 70
                case "atS": return store.near(a)?.atS == true
                case "atR": return store.near(a)?.atR == true
                case "divU": return !store.divergences(a, bull: true).isEmpty
                case "divD": return !store.divergences(a, bull: false).isEmpty
                case "hi52": return (a.i("near_hi") ?? 0) >= 0.97
                default: return true
                }
            }
        }
        switch sort {
        case "up": list.sort { (store.change($0) ?? -9) > (store.change($1) ?? -9) }
        case "down": list.sort { (store.change($0) ?? 9) < (store.change($1) ?? 9) }
        case "rsi": list.sort { ($0.rsi ?? 50) < ($1.rsi ?? 50) }
        default: list.sort { $0.rank < $1.rank }
        }
        return list
    }
    func allowed(_ a: Asset) -> Bool { a.rank <= account.limits.top && (!a.ext || account.limits.top >= 1000) }

    var body: some View {
        NavigationStack(path: $path) {
            ScrollView {
                LazyVStack(spacing: 10) {
                    header
                    if let e = store.error, store.daily == nil { Text(e).foregroundStyle(Q.muted).padding(.top, 40) }
                    if store.daily == nil && store.error == nil { ProgressView().padding(.top, 60) }
                    let list = rows
                    let open = list.filter(allowed)
                    let locked = list.count - open.count
                    ForEach(open.prefix(400)) { a in
                        NavigationLink(value: a.id) { AssetRow(a: a) }.buttonStyle(.plain)
                    }
                    if locked > 0 && !watchOnly {
                        LockCard(title: "\(locked) more \(cls == "cripto" ? "coins" : "stocks") on paid plans",
                                 detail: "Your plan shows the top \(account.limits.top) by market cap. Pro unlocks the top 100, Elite the full market.",
                                 plan: account.limits.top >= 100 ? "Elite" : "Pro")
                    }
                    if !query.trimmingCharacters(in: .whitespaces).isEmpty {
                        let have = Set(list.map(\.id))
                        let more = store.search(query).filter { !have.contains($0.id) && (cls == $0.clase) }
                        if !more.isEmpty {
                            Text("More across the US market").font(.caption.weight(.semibold)).foregroundStyle(Q.muted)
                                .frame(maxWidth: .infinity, alignment: .leading).padding(.top, 6)
                            ForEach(more) { x in
                                NavigationLink(value: "idx|\(x.clase)|\(x.symbol)|\(x.rank)|\(x.name)") { IndexRow(x: x, locked: x.rank > account.limits.top) }.buttonStyle(.plain)
                            }
                        }
                    }
                    if watchOnly && list.isEmpty {
                        Text("Your watchlist is empty. Open any asset and tap the star to add it.")
                            .font(.footnote).foregroundStyle(Q.muted).padding(.top, 30).multilineTextAlignment(.center)
                    }
                }
                .padding(.horizontal, 16).padding(.bottom, 24)
            }
            .background(Q.bg)
            .refreshable { await store.load() }
            .navigationTitle("Market")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) { HStack(spacing: 8) { LogoMark(size: 22); Text("Quantignus").font(.headline) } }
                ToolbarItem(placement: .topBarTrailing) { LiveDot() }
            }
            .navigationDestination(for: String.self) { id in
                if id.hasPrefix("idx|") { IndexAssetView(key: id) } else { AssetView(id: id) }
            }
            .task { await store.loadIndex() }
            .task(id: account.limits.top) { if account.limits.top >= 1000 { await store.loadExt() } }
            .onChange(of: query) { _, q in if !q.isEmpty && account.limits.top >= 1000 { Task { await store.loadResto() } } }
            .onAppear {
                if let s = ProcessInfo.processInfo.environment["QG_OPEN"], !s.isEmpty, path.isEmpty, store.asset(s) != nil { path = [s] }
            }
            .onChange(of: store.daily?.meta.generated) { _, _ in
                if let s = ProcessInfo.processInfo.environment["QG_OPEN"], !s.isEmpty, path.isEmpty { path = [s] }
            }
        }
    }

    static let filters: [(String, String)] = [("all", "All"), ("sig", "With signal"), ("rsiLo", "RSI < 30"), ("rsiHi", "RSI > 70"),
        ("atS", "At support"), ("atR", "At resistance"), ("divU", "↑ Divergence"), ("divD", "↓ Divergence"), ("hi52", "Near 1-year high")]

    var header: some View {
        VStack(spacing: 10) {
            Picker("", selection: $cls) { Text("Stocks").tag("acciones"); Text("Crypto").tag("cripto") }
                .pickerStyle(.segmented)
            HStack(spacing: 8) {
                HStack {
                    Image(systemName: "magnifyingglass").foregroundStyle(Q.muted)
                    TextField("Search symbol or name", text: $query).textInputAutocapitalization(.never).autocorrectionDisabled()
                }
                .padding(.horizontal, 12).frame(height: 38)
                .background(Q.sub, in: RoundedRectangle(cornerRadius: 10))
                Button { watchOnly.toggle() } label: {
                    Image(systemName: watchOnly ? "star.fill" : "star").frame(width: 38, height: 38)
                        .background(Q.sub, in: RoundedRectangle(cornerRadius: 10))
                }
                Menu {
                    Picker("Sort", selection: $sort) {
                        Text("Market cap").tag("cap"); Text("Top gainers").tag("up"); Text("Top losers").tag("down"); Text("Most oversold").tag("rsi")
                    }
                } label: {
                    Image(systemName: "arrow.up.arrow.down").frame(width: 38, height: 38).background(Q.sub, in: RoundedRectangle(cornerRadius: 10))
                }
            }
            if account.limits.top >= 1000 && cls == "acciones" {
                Toggle(isOn: $allUS) {
                    Text(store.restoLoading ? "All US stocks · loading…" : "All US stocks").font(.footnote.weight(.semibold))
                }
                .tint(Q.acc)
                .onChange(of: allUS) { _, on in if on { Task { await store.loadResto() } } }
            }
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    ForEach(Self.filters, id: \.0) { f in
                        Button { filter = f.0 } label: {
                            Text(f.1 + (f.0 != "all" && !account.can("filtros") ? " 🔒" : ""))
                                .font(.caption.weight(.semibold)).padding(.horizontal, 10).padding(.vertical, 6)
                                .foregroundStyle(filter == f.0 ? Q.bg : Q.ink)
                                .background(filter == f.0 ? Q.acc : Q.sub, in: Capsule())
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            if filter != "all" && !account.can("filtros") {
                LockCard(title: "Filters are a Pro feature", detail: "Find oversold assets, assets at support or resistance, fresh divergences and more in one tap.")
            }
            HStack {
                Text("Short · Mid · Long").font(.caption2).foregroundStyle(Q.muted)
                Spacer()
                if let d = store.daily?.meta.generated { Text("Data " + shortDate(d)).font(.caption2).foregroundStyle(Q.muted) }
            }
            .padding(.horizontal, 4)
        }
        .padding(.top, 8)
    }
}

func shortDate(_ iso: String) -> String {
    let g = DateFormatter()
    g.locale = Locale(identifier: "en_US_POSIX")
    g.timeZone = TimeZone(identifier: "UTC")
    g.dateFormat = "yyyy-MM-dd'T'HH:mm:ss"
    guard let d = g.date(from: String(iso.prefix(19))) else { return String(iso.prefix(16)) }
    let o = DateFormatter()
    o.dateFormat = "MMM d, HH:mm"
    o.locale = Locale(identifier: "en_US")
    return o.string(from: d)
}

struct LiveDot: View {
    @EnvironmentObject var store: Store
    var body: some View {
        HStack(spacing: 5) {
            Circle().fill(store.lastLive.map { Date().timeIntervalSince($0) < 90 } == true ? Q.up : Q.amber).frame(width: 7, height: 7)
            Text("Live").font(.caption.weight(.semibold)).foregroundStyle(Q.muted)
        }
    }
}

struct AssetRow: View {
    @EnvironmentObject var store: Store
    let a: Asset
    var body: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    Text(a.symbol).font(.system(.subheadline, design: .rounded).weight(.bold)).foregroundStyle(Q.ink)
                    if store.watch.contains(a.id) { Image(systemName: "star.fill").font(.system(size: 9)).foregroundStyle(Q.acc) }
                    if !a.signals.isEmpty { Circle().fill(Q.acc).frame(width: 6, height: 6) }
                }
                Text(a.name ?? "").font(.caption).foregroundStyle(Q.muted).lineLimit(1)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Sparkline(values: Array(a.spark.suffix(30))).frame(width: 54, height: 24)
            VStack(alignment: .trailing, spacing: 3) {
                Text(Fmt.price(store.price(a))).font(.system(.subheadline, design: .monospaced).weight(.semibold)).foregroundStyle(Q.ink)
                    .contentTransition(.numericText())
                Text(Fmt.pct(store.change(a), digits: 2)).font(.caption.monospaced()).foregroundStyle(Q.tone(store.change(a)))
            }
            .frame(width: 92, alignment: .trailing)
            HorizonArrows(hz: store.horizons(a))
        }
        .padding(.vertical, 12).padding(.horizontal, 14)
        .background(Q.card, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(Q.line))
        .contentShape(Rectangle())
    }
}


struct IndexRow: View {
    let x: Store.IndexItem
    let locked: Bool
    var body: some View {
        HStack(spacing: 10) {
            Text(x.symbol).font(.system(.subheadline, design: .rounded).weight(.bold)).foregroundStyle(Q.ink)
            Text(x.name).font(.caption).foregroundStyle(Q.muted).lineLimit(1)
            Spacer()
            Text("#\(x.rank)").font(.caption2.monospaced()).foregroundStyle(Q.muted)
            if locked { Pill(text: x.rank > 100 ? "Elite" : "Pro") }
        }
        .padding(.vertical, 12).padding(.horizontal, 14)
        .background(Q.card, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(Q.line))
    }
}

// Un activo encontrado en el índice que aún no está cargado: se carga (si el plan lo incluye) y se abre su ficha.
struct IndexAssetView: View {
    @EnvironmentObject var store: Store
    @EnvironmentObject var account: Account
    let key: String
    var parts: [String] { key.components(separatedBy: "|") }
    var id: String { parts[1] + "|" + parts[2] }
    var rank: Int { Int(parts[3]) ?? 9999 }
    var body: some View {
        Group {
            if rank > account.limits.top {
                ScrollView {
                    LockCard(title: "\(parts[2]) is on the \(rank > 100 ? "Elite" : "Pro") plan",
                             detail: "\(parts.count > 4 ? parts[4] : parts[2]) ranks #\(rank) by market cap. Your plan covers the top \(account.limits.top).",
                             plan: rank > 100 ? "Elite" : "Pro").padding(16)
                }
                .background(Q.bg)
            } else if store.asset(id) != nil {
                AssetView(id: id)
            } else {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity).background(Q.bg)
            }
        }
        .task {
            guard rank <= account.limits.top else { return }
            await store.loadExt()
            if store.asset(id) == nil { await store.loadResto() }
        }
    }
}
