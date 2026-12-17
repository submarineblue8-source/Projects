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
