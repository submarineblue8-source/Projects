import SwiftUI

struct Sparkline: View {
    let values: [Double]
    var body: some View {
        GeometryReader { g in
            if values.count > 1, let lo = values.min(), let hi = values.max() {
                let span = max(hi - lo, 1e-9)
                let up = (values.last ?? 0) >= (values.first ?? 0)
                Path { p in
                    for (i, v) in values.enumerated() {
                        let pt = CGPoint(x: g.size.width * CGFloat(i) / CGFloat(values.count - 1),
                                         y: g.size.height * (1 - CGFloat((v - lo) / span)))
                        i == 0 ? p.move(to: pt) : p.addLine(to: pt)
                    }
                }
                .stroke(up ? Q.up : Q.dn, style: StrokeStyle(lineWidth: 1.5, lineJoin: .round))
            }
        }
    }
}

struct HorizonArrows: View {
    let hz: [Store.Horizon]
    var body: some View {
        HStack(spacing: 4) {
            ForEach(Array(hz.enumerated()), id: \.offset) { _, h in
                Text(h.dir == .up ? "↑" : h.dir == .down ? "↓" : "→")
                    .font(.system(size: 13, weight: .bold))
                    .frame(width: 24, height: 24)
                    .foregroundStyle(h.dir == .up ? Q.up : h.dir == .down ? Q.dn : Q.muted)
                    .background((h.dir == .up ? Q.up : h.dir == .down ? Q.dn : Q.muted).opacity(0.14), in: RoundedRectangle(cornerRadius: 7))
            }
        }
    }
}

struct Pill: View {
    let text: String
    var color: Color = Q.muted
    var body: some View {
        Text(text).font(.caption.weight(.semibold)).padding(.horizontal, 9).padding(.vertical, 4)
            .foregroundStyle(color).background(color.opacity(0.14), in: Capsule())
    }
}

struct LockCard: View {
    let title: String
    let detail: String
    var plan = "Pro"
    @Environment(\.openURL) private var openURL
    var body: some View {
        Button { openURL(URL(string: Account.site + "/#pricing")!) } label: {
            VStack(alignment: .leading, spacing: 6) {
                Text("🔒 " + title).font(.subheadline.weight(.semibold)).foregroundStyle(Q.ink)
                Text(detail).font(.footnote).foregroundStyle(Q.muted).multilineTextAlignment(.leading)
                Text("See \(plan) plans").font(.footnote.weight(.semibold)).foregroundStyle(Q.acc)
            }
            .card(highlight: true)
        }
        .buttonStyle(.plain)
    }
}

struct SectionTitle: View {
    let text: String
    var body: some View { Text(text).font(.headline).foregroundStyle(Q.ink).frame(maxWidth: .infinity, alignment: .leading) }
}

struct LogoMark: View {
    var size: CGFloat = 26
    var body: some View { Image("Logo").resizable().scaledToFit().frame(width: size, height: size) }
}
