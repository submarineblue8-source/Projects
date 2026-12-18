import SwiftUI

// Gráfica de velas como la de la web: velas + volumen, EMA 20/50, media de 200, soportes y resistencias,
// línea del precio actual y panel de RSI. Arrastra el dedo para ver cada vela.
struct ChartOptions: Equatable {
    var ema = true
    var levels = true
    var rsi = true
    var ma200 = true
}

struct ProChart: View {
    let bars: [[Double]]          // [t_ms, o, h, l, c, v]
    let livePrice: Double?
    let levels: Levels?
    let tf: String
    let opts: ChartOptions
    @State private var visible = 90
    @State private var pinchBase = 90
    @State private var cross: Int?

    private struct Calc {
        let b: [[Double]]
        let ema20: [Double?], ema50: [Double?], sma200: [Double?], rsi: [Double?]
    }

    private var calc: Calc {
        var b = bars
        if let p = livePrice, var last = b.last, p > 0 {   // la última vela se mueve con el precio en directo
            last[4] = p; last[2] = max(last[2], p); last[3] = min(last[3], p)
            b[b.count - 1] = last
        }
        let c = b.map { $0[4] }
        return Calc(b: b, ema20: Ind.ema(c, 20), ema50: Ind.ema(c, 50), sma200: Ind.sma(c, 200), rsi: Ind.rsi(c))
    }

    var body: some View {
        let k = calc
        let n = max(15, min(visible, k.b.count))
        let start = max(0, k.b.count - n)
        let vis = Array(k.b[start...])
        GeometryReader { geo in
            let W = geo.size.width, axis: CGFloat = 58, pw = W - axis
            let rsiH: CGFloat = opts.rsi ? 64 : 0
            let H = geo.size.height, ph = H - rsiH - (opts.rsi ? 8 : 0), volH = ph * 0.16
            let rng = range(vis, k, start)
            let lo = rng.0, hi = rng.1
            let y: (Double) -> CGFloat = { v in (ph - volH) * (1 - CGFloat((v - lo) / max(hi - lo, 1e-12))) }
            let bw = pw / CGFloat(vis.count)
            let x: (Int) -> CGFloat = { i in CGFloat(i) * bw + bw / 2 }
            ZStack(alignment: .topLeading) {
                Canvas { g, _ in
                    // rejilla y eje de precios
                    for s in 0...4 {
                        let v = lo + (hi - lo) * Double(s) / 4, yy = y(v)
                        g.stroke(Path { $0.move(to: CGPoint(x: 0, y: yy)); $0.addLine(to: CGPoint(x: pw, y: yy)) }, with: .color(Q.line), lineWidth: 0.6)
                        if yy > 8 && yy < ph - volH - 6 {
                            g.draw(Text(Fmt.price(v)).font(.system(size: 10, design: .monospaced)).foregroundColor(Q.muted), at: CGPoint(x: pw + 4, y: yy), anchor: .leading)
                        }
                    }
                    // volumen
                    let vmax = vis.map { $0.count > 5 ? $0[5] : 0 }.max() ?? 1
                    if vmax > 0 {
                        for (i, b) in vis.enumerated() where b.count > 5 {
                            let h = CGFloat(b[5] / vmax) * volH
                            g.fill(Path(CGRect(x: x(i) - max(0.5, bw * 0.35), y: ph - h, width: max(1, bw * 0.7), height: h)),
                                   with: .color((b[4] >= b[1] ? Q.up : Q.dn).opacity(0.25)))
                        }
                    }
                    // soportes y resistencias (niveles diarios)
                    if opts.levels, let lv = levels {
                        var lines: [(Double, Color, String)] = []
                        for r in lv.res ?? [] where r.count > 0 { lines.append((r[0], Q.dn, "R")) }
                        for s in lv.sup ?? [] where s.count > 0 { lines.append((s[0], Q.up, "S")) }
                        if let v = lv.pdh { lines.append((v, Q.muted, "PDH")) }
                        if let v = lv.pdl { lines.append((v, Q.muted, "PDL")) }
                        for (v, col, lab) in lines where v > lo && v < hi {
                            let yy = y(v)
                            g.stroke(Path { $0.move(to: CGPoint(x: 0, y: yy)); $0.addLine(to: CGPoint(x: pw, y: yy)) },
                                     with: .color(col.opacity(0.7)), style: StrokeStyle(lineWidth: 1, dash: [4, 4]))
                            g.draw(Text(lab).font(.system(size: 9, weight: .bold)).foregroundColor(col), at: CGPoint(x: 4, y: yy - 7), anchor: .leading)
                        }
                    }
                    // velas (o línea si hay demasiadas)
                    if bw < 2.2 {
                        var p = Path()
                        for (i, b) in vis.enumerated() { let pt = CGPoint(x: x(i), y: y(b[4])); i == 0 ? p.move(to: pt) : p.addLine(to: pt) }
                        g.stroke(p, with: .color((vis.last?[4] ?? 0) >= (vis.first?[4] ?? 0) ? Q.up : Q.dn), lineWidth: 1.5)
                    } else {
                        for (i, b) in vis.enumerated() {
                            let col: Color = b[4] >= b[1] ? Q.up : Q.dn
                            g.stroke(Path { $0.move(to: CGPoint(x: x(i), y: y(b[2]))); $0.addLine(to: CGPoint(x: x(i), y: y(b[3]))) }, with: .color(col), lineWidth: 1)
                            let top = y(max(b[1], b[4])), bot = y(min(b[1], b[4]))
                            g.fill(Path(CGRect(x: x(i) - bw * 0.36, y: top, width: max(1, bw * 0.72), height: max(1, bot - top))), with: .color(col))
                        }
                    }
                    // medias
                    func line(_ s: [Double?], _ col: Color, dash: [CGFloat] = []) {
                        var p = Path(), started = false
                        for i in 0..<vis.count { if let v = s[start + i] { let pt = CGPoint(x: x(i), y: y(v)); started ? p.addLine(to: pt) : p.move(to: pt); started = true } }
                        g.stroke(p, with: .color(col), style: StrokeStyle(lineWidth: 1.2, dash: dash))
                    }
                    if opts.ema { line(k.ema20, Q.acc.opacity(0.9)); line(k.ema50, Q.amber.opacity(0.85)) }
                    if opts.ma200 { line(k.sma200, Color(hex: 0x7FA8FF), dash: [5, 3]) }
                    // precio actual
                    if let last = vis.last?[4] {
                        let yy = y(last), col: Color = (vis.last?[4] ?? 0) >= (vis.last?[1] ?? 0) ? Q.up : Q.dn
                        g.stroke(Path { $0.move(to: CGPoint(x: 0, y: yy)); $0.addLine(to: CGPoint(x: pw, y: yy)) }, with: .color(col.opacity(0.6)), style: StrokeStyle(lineWidth: 0.8, dash: [2, 3]))
                        let r = CGRect(x: pw + 1, y: yy - 9, width: axis - 2, height: 18)
                        g.fill(Path(roundedRect: r, cornerRadius: 4), with: .color(col))
                        g.draw(Text(Fmt.price(last)).font(.system(size: 10, weight: .bold, design: .monospaced)).foregroundColor(Q.bg), at: CGPoint(x: r.midX, y: r.midY))
                    }
                    // RSI
                    if opts.rsi {
                        let top = ph + 8
                        let ry: (Double) -> CGFloat = { v in top + rsiH * (1 - CGFloat(v / 100)) }
                        g.fill(Path(CGRect(x: 0, y: ry(70), width: pw, height: ry(30) - ry(70))), with: .color(Q.acc.opacity(0.06)))
                        for v in [30.0, 70.0] {
                            g.stroke(Path { $0.move(to: CGPoint(x: 0, y: ry(v))); $0.addLine(to: CGPoint(x: pw, y: ry(v))) }, with: .color(Q.line), style: StrokeStyle(lineWidth: 0.6, dash: [3, 3]))
                            g.draw(Text(String(Int(v))).font(.system(size: 9, design: .monospaced)).foregroundColor(Q.muted), at: CGPoint(x: pw + 4, y: ry(v)), anchor: .leading)
                        }
                        var p = Path(), started = false
                        for i in 0..<vis.count { if let v = k.rsi[start + i] { let pt = CGPoint(x: x(i), y: ry(v)); started ? p.addLine(to: pt) : p.move(to: pt); started = true } }
                        g.stroke(p, with: .color(Color(hex: 0xC9A7FF)), lineWidth: 1.2)
                        if let v = k.rsi.last ?? nil {
                            g.draw(Text("RSI \(Int(v.rounded()))").font(.system(size: 9, weight: .semibold)).foregroundColor(Q.muted), at: CGPoint(x: 4, y: top + 6), anchor: .leading)
                        }
                    }
                    // cruz
                    if let c = cross, c < vis.count {
                        g.stroke(Path { $0.move(to: CGPoint(x: x(c), y: 0)); $0.addLine(to: CGPoint(x: x(c), y: H)) }, with: .color(Q.ink.opacity(0.35)), lineWidth: 0.8)
                    }
                }
                if let c = cross, c < vis.count { crossLabel(vis[c], k.rsi[start + c]) }
            }
            .contentShape(Rectangle())
            .gesture(LongPressGesture(minimumDuration: 0.15).sequenced(before: DragGesture(minimumDistance: 0))
                .onChanged { v in
                    if case .second(true, let d?) = v { cross = max(0, min(vis.count - 1, Int(d.location.x / bw))) }
                    else if case .second(true, nil) = v, cross == nil { cross = vis.count - 1 }
                }
                .onEnded { _ in cross = nil })
            .simultaneousGesture(MagnificationGesture()
                .onChanged { m in visible = max(20, min(k.b.count, Int(Double(pinchBase) / Double(m)))) }
                .onEnded { _ in pinchBase = visible })
        }
        .onChange(of: tf) { _, _ in visible = 90; pinchBase = 90; cross = nil }
    }

    private func range(_ vis: [[Double]], _ k: Calc, _ start: Int) -> (Double, Double) {
        var hi = vis.map { $0[2] }.max() ?? 1, lo = vis.map { $0[3] }.min() ?? 0
        let pad = (hi - lo) * 0.08
        hi += pad; lo -= pad
        return (lo, hi)
    }

    private func crossLabel(_ b: [Double], _ rsi: Double?) -> some View {
        let d = Date(timeIntervalSince1970: b[0] / 1000)
        let f = DateFormatter(); f.locale = Locale(identifier: "en_US")
        f.dateFormat = (tf == "15m" || tf == "1h" || tf == "4h") ? "MMM d, HH:mm" : "MMM d, yyyy"
        let ch = b[1] > 0 ? b[4] / b[1] - 1 : 0
        return HStack(spacing: 8) {
            Text(f.string(from: d)).foregroundStyle(Q.ink)
            Text("O \(Fmt.price(b[1]))"); Text("H \(Fmt.price(b[2]))"); Text("L \(Fmt.price(b[3]))")
            Text("C \(Fmt.price(b[4]))").foregroundStyle(Q.tone(ch))
            if let rsi { Text("RSI \(Int(rsi))") }
        }
        .font(.system(size: 9.5, design: .monospaced)).foregroundStyle(Q.muted).lineLimit(1).minimumScaleFactor(0.7)
        .padding(.horizontal, 6).padding(.vertical, 3)
        .background(Q.sub.opacity(0.95), in: RoundedRectangle(cornerRadius: 6))
    }
}

enum Ind {
    static func ema(_ v: [Double], _ n: Int) -> [Double?] {
        let k = 2 / Double(n + 1); var e: Double?; var out: [Double?] = []
        for (i, x) in v.enumerated() { e = e.map { x * k + $0 * (1 - k) } ?? x; out.append(i >= n - 1 ? e : nil) }
        return out
    }
    static func sma(_ v: [Double], _ n: Int) -> [Double?] {
        var s = 0.0; var out: [Double?] = []
        for (i, x) in v.enumerated() { s += x; if i >= n { s -= v[i - n] }; out.append(i >= n - 1 ? s / Double(n) : nil) }
        return out
    }
    static func rsi(_ v: [Double], _ n: Int = 14) -> [Double?] {
        var out: [Double?] = [nil]; var ag = 0.0, al = 0.0
        guard v.count > 1 else { return v.map { _ in nil } }
        for i in 1..<v.count {
            let d = v[i] - v[i - 1], gn = max(d, 0), ls = max(-d, 0)
            if i <= n { ag += gn / Double(n); al += ls / Double(n); out.append(i == n ? (al == 0 ? 100 : 100 - 100 / (1 + ag / al)) : nil) }
            else { ag = (ag * Double(n - 1) + gn) / Double(n); al = (al * Double(n - 1) + ls) / Double(n); out.append(al == 0 ? 100 : 100 - 100 / (1 + ag / al)) }
        }
        return out
    }
}

// Indicadores de la temporalidad elegida en la gráfica (se recalculan al cambiar 1D → 1W → 1MO…)
struct TfInd {
    var n = 0, p = 0.0
    var rsi: Double?, stoch: Double?, macdUp: Bool?, momentumGrowing = false, adx: Double?, adxUp = true
    var bb: Double?, e20: Double?, e50: Double?, s200: Double?, atr: Double?, vol: Double?
    var div: (bull: Bool, ago: Int)?

    init?(_ bars: [[Double]], live: Double?) {
        var b = bars
        if let lp = live, lp > 0, var l = b.last { l[4] = lp; l[2] = max(l[2], lp); l[3] = min(l[3], lp); b[b.count - 1] = l }
        let C = b.map { $0[4] }, H = b.map { $0[2] }, L = b.map { $0[3] }, V = b.map { $0.count > 5 ? $0[5] : 0 }
        n = C.count
        guard n >= 15 else { return nil }
        p = C[n - 1]
        let R = Ind.rsi(C)
        rsi = R.last ?? nil
        let e12 = Ind.ema(C, 12), e26 = Ind.ema(C, 26)
        let mac = zip(e12, e26).compactMap { a, b -> Double? in if let a, let b { return a - b }; return nil }
        if mac.count >= 10 {
            let sig = Ind.ema(mac, 9)
            if let s1 = sig[mac.count - 1], let s0 = sig[mac.count - 2] {
                macdUp = mac[mac.count - 1] > s1
                momentumGrowing = abs(mac[mac.count - 1] - s1) > abs(mac[mac.count - 2] - s0)
            }
        }
        let hh = H.suffix(14).max() ?? p, ll = L.suffix(14).min() ?? p
        stoch = hh > ll ? (p - ll) / (hh - ll) * 100 : 50
        if n >= 20 {
            let w = Array(C.suffix(20)), m = w.reduce(0, +) / 20
            let sd = (w.reduce(0) { $0 + ($1 - m) * ($1 - m) } / 20).squareRoot()
            bb = sd > 0 ? (p - (m - 2 * sd)) / (4 * sd) : 0.5
        }
        e20 = Ind.ema(C, 20).last ?? nil
        e50 = n >= 50 ? Ind.ema(C, 50).last ?? nil : nil
        s200 = n >= 200 ? Ind.sma(C, 200).last ?? nil : nil
        if n >= 30 {
            var tr = 0.0, pd = 0.0, md = 0.0, dx: [Double] = [], pdi = 0.0, mdi = 0.0
            for i in 1..<n {
                let t = max(H[i] - L[i], abs(H[i] - C[i - 1]), abs(L[i] - C[i - 1])), up = H[i] - H[i - 1], dn = L[i - 1] - L[i]
                let p1 = up > dn && up > 0 ? up : 0, m1 = dn > up && dn > 0 ? dn : 0
                if i <= 14 { tr += t; pd += p1; md += m1 } else { tr = tr - tr / 14 + t; pd = pd - pd / 14 + p1; md = md - md / 14 + m1 }
                if i >= 14 && tr > 0 { pdi = 100 * pd / tr; mdi = 100 * md / tr; dx.append(pdi + mdi > 0 ? 100 * abs(pdi - mdi) / (pdi + mdi) : 0) }
            }
            if dx.count >= 14 { var a = dx.prefix(14).reduce(0, +) / 14; for v in dx.dropFirst(14) { a = (a * 13 + v) / 14 }; adx = a; adxUp = pdi > mdi }
            var s = 0.0
            for i in (n - 14)..<n { s += max(H[i] - L[i], abs(H[i] - C[i - 1]), abs(L[i] - C[i - 1])) }
            atr = s / 14 / p
        }
        if n >= 21 { let av = V[(n - 21)..<(n - 1)].reduce(0, +) / 20; vol = av > 0 ? V[n - 1] / av : nil }
        func piv(_ a: [Double], low: Bool) -> [Int] {
            var o: [Int] = []
            guard n - 2 > max(16, n - 40) else { return o }
            for i in max(16, n - 40)..<(n - 2) {
                let w = a[(i - 2)...(i + 2)]
                if low ? a[i] == w.min() : a[i] == w.max() { o.append(i) }
            }
            return o
        }
        let pl = piv(L, low: true), ph = piv(H, low: false)
        if pl.count >= 2, let ri = R[pl[pl.count - 2]], let rj = R[pl[pl.count - 1]],
           L[pl[pl.count - 1]] < L[pl[pl.count - 2]], rj > ri, ri < 45 { div = (true, n - 1 - pl[pl.count - 1]) }
        if div == nil, ph.count >= 2, let ri = R[ph[ph.count - 2]], let rj = R[ph[ph.count - 1]],
           H[ph[ph.count - 1]] > H[ph[ph.count - 2]], rj < ri, ri > 55 { div = (false, n - 1 - ph[ph.count - 1]) }
    }

    var verdict: (String, Color) {
        var v: [Double] = []
        for m in [e20, e50, s200] { if let m { v.append(p > m ? 1 : -1) } }
        if let u = macdUp { v.append(u ? 1 : -1) }
        if let a = adx, a >= 20 { v.append(adxUp ? 1 : -1) }
        if let r = rsi, r > 55 || r < 45 { v.append(r > 55 ? 1 : -1) }
        let s = v.isEmpty ? 0 : v.reduce(0, +) / Double(v.count)
        return s > 0.5 ? ("Bullish", Q.up) : s > 0.15 ? ("Leaning bullish", Q.up) : s < -0.5 ? ("Bearish", Q.dn) : s < -0.15 ? ("Leaning bearish", Q.dn) : ("Mixed", Q.muted)
    }
}
