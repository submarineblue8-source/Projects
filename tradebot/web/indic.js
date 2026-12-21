/* Quantignus · cálculo de indicadores a partir de velas [t, apertura, máximo, mínimo, cierre, volumen]. Lo usan la portada y la app. */
function ema(vals, n) { const k = 2 / (n + 1), out = []; let e = null; vals.forEach((v, i) => { e = e == null ? v : v * k + e * (1 - k); out.push(i >= n - 1 ? e : null); }); return out; }
function rsiArr(vals, n = 14) { const out = [null]; let ag = 0, al = 0;
  for (let i = 1; i < vals.length; i++) { const d = vals[i] - vals[i - 1], gn = Math.max(d, 0), ls = Math.max(-d, 0);
    if (i <= n) { ag += gn / n; al += ls / n; out.push(i === n ? (al ? 100 - 100 / (1 + ag / al) : 100) : null); }
    else { ag = (ag * (n - 1) + gn) / n; al = (al * (n - 1) + ls) / n; out.push(al ? 100 - 100 / (1 + ag / al) : 100); } }
  return out; }
function sma(vals, n) { const out = []; let s2 = 0; vals.forEach((v, i) => { s2 += v; if (i >= n) s2 -= vals[i - n]; out.push(i >= n - 1 ? s2 / n : null); }); return out; }
// ---------- Indicadores de la temporalidad elegida en la gráfica (se recalculan al cambiar 1D → 1W → 1M…) ----------
function tfIndicators(bars) {
  const C = bars.map(b => b[4]), H = bars.map(b => b[2]), L = bars.map(b => b[3]), V = bars.map(b => b[5] || 0), n = C.length, last = x => x[x.length - 1];
  if (n < 15) return null;
  const p = C[n - 1], out = {n, p};
  out.rsi = last(rsiArr(C, 14));
  const e12 = ema(C, 12), e26 = ema(C, 26), mac = C.map((_, i) => e12[i] != null && e26[i] != null ? e12[i] - e26[i] : null);
  const mv = mac.filter(x => x != null), sig = ema(mv, 9);
  if (mv.length >= 9) { out.macd = last(mv); out.msig = last(sig); out.hist = out.macd - out.msig; out.histPrev = mv[mv.length - 2] - sig[sig.length - 2]; }
  const k = 14; if (n >= k) { const hh = Math.max(...H.slice(-k)), ll = Math.min(...L.slice(-k)); out.stoch = hh > ll ? (p - ll) / (hh - ll) * 100 : 50; }
  if (n >= 20) { const w = C.slice(-20), m = w.reduce((x, y) => x + y) / 20, sd = Math.sqrt(w.reduce((x, y) => x + (y - m) ** 2, 0) / 20); out.bb = sd > 0 ? (p - (m - 2 * sd)) / (4 * sd) : .5; }
  out.e20 = last(ema(C, 20)); out.e50 = n >= 50 ? last(ema(C, 50)) : null; out.s200 = n >= 200 ? last(sma(C, 200)) : null;
  if (n >= 30) {  // ADX de Wilder
    let tr = 0, pd = 0, md = 0, adx = null; const dx = [];
    for (let i = 1; i < n; i++) {
      const t = Math.max(H[i] - L[i], Math.abs(H[i] - C[i - 1]), Math.abs(L[i] - C[i - 1])), up = H[i] - H[i - 1], dn = L[i - 1] - L[i];
      const p1 = up > dn && up > 0 ? up : 0, m1 = dn > up && dn > 0 ? dn : 0;
      if (i <= 14) { tr += t; pd += p1; md += m1; } else { tr = tr - tr / 14 + t; pd = pd - pd / 14 + p1; md = md - md / 14 + m1; }
      if (i >= 14 && tr > 0) { const P = 100 * pd / tr, M = 100 * md / tr; dx.push(P + M ? 100 * Math.abs(P - M) / (P + M) : 0); out.pdi = P; out.mdi = M; }
    }
    if (dx.length >= 14) { adx = dx.slice(0, 14).reduce((x, y) => x + y) / 14; for (let i = 14; i < dx.length; i++) adx = (adx * 13 + dx[i]) / 14; out.adx = adx; }
    let atr = 0; for (let i = n - 14; i < n; i++) atr += Math.max(H[i] - L[i], Math.abs(H[i] - C[i - 1]), Math.abs(L[i] - C[i - 1])); out.atr = atr / 14 / p;
  }
  if (n >= 21 && V.some(v => v > 0)) { const av = V.slice(-21, -1).reduce((x, y) => x + y) / 20; out.vol = av > 0 ? V[n - 1] / av : null; }
  out.chg = n >= 2 ? p / C[n - 2] - 1 : null;
  // Divergencias: mismo método que el bot (bot/indicators.py): giros confirmados por 3 velas, a 5–60 velas entre sí,
  // con RSI(14) o con el histograma del MACD. Se muestran las confirmadas en las últimas 10 velas.
  const RS = rsiArr(C, 14), off = mac.findIndex(v => v != null), HS = C.map((_, i) => off >= 0 && i >= off && sig[i - off] != null ? mv[i - off] - sig[i - off] : null);
  const divAge = (pr, bull) => {
    let best = null;
    for (const [iv, lim] of [[RS, bull ? 40 : 60], [HS, 0]]) {
      let pv = null;
      for (let t = 6; t < n; t++) {
        const w = pr.slice(t - 6, t + 1), c = t - 3;
        if (pr[c] !== (bull ? Math.min(...w) : Math.max(...w)) || iv[c] == null) continue;
        if (pv && t - pv[2] >= 5 && t - pv[2] <= 60 && (bull ? pr[c] < pv[0] && iv[c] > pv[1] && iv[c] < lim : pr[c] > pv[0] && iv[c] < pv[1] && iv[c] > lim) && n - 1 - t < 10) best = Math.min(best ?? 99, n - 1 - t);
        pv = [pr[c], iv[c], t];
      }
    }
    return best;
  };
  const dU = divAge(L, true), dD = divAge(H, false);
  if (dU != null && (dD == null || dU <= dD)) out.div = ['up', dU]; else if (dD != null) out.div = ['dn', dD];
  out.divs = [dU, dD];
  return out;
}
