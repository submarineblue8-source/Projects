// Velas para la gráfica de cada activo: /api/velas?c=cripto|acciones&s=SIMBOLO&tf=15m|1h|1d|1w|1M[&n=3]
// - Cripto: Binance (data-api.binance.vision, sin clave) y, si no tiene la moneda, Coinbase Exchange.
// - Acciones: Nasdaq para diario (5 años), semanal y mensual; Yahoo para 15 min y 1 hora.
// n = solo las últimas n velas (para actualizar en tiempo real sin volver a bajar todo).
// Respuesta: {tf, src, bars: [[tiempo_ms, apertura, máximo, mínimo, cierre, volumen], ...]}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const NQ = {'user-agent': UA, accept: 'application/json, text/plain, */*', origin: 'https://www.nasdaq.com', referer: 'https://www.nasdaq.com/'};
const LIMIT = {'15m': 1000, '1h': 1500, '1d': 1830, '1w': 270, '1M': 72};
const num = x => x == null ? NaN : +String(x).replace(/[$,]/g, '');

async function j(url, opt = {}) {
  const r = await fetch(url, {headers: {'user-agent': UA, accept: 'application/json'}, ...opt});
  if (!r.ok) throw new Error(url.split('?')[0] + ' ' + r.status);
  return r.json();
}

async function binance(sym, tf, n) {
  const want = n || LIMIT[tf];
  let end = Date.now(), out = [];
  for (let i = 0; i < 4 && out.length < want; i++) {
    const lim = Math.min(1000, want - out.length);
    const js = await j(`https://data-api.binance.vision/api/v3/klines?symbol=${sym}USDT&interval=${tf}&limit=${lim}&endTime=${end}`);
    if (!js.length) break;
    out = js.map(k => [k[0], +k[1], +k[2], +k[3], +k[4], +k[5]]).concat(out);
    end = js[0][0] - 1;
    if (js.length < lim) break;
  }
  if (!out.length) throw new Error('Binance sin datos');
  return out;
}

async function coinbase(sym, tf, n) {
  const gran = tf === '15m' ? 900 : tf === '1h' ? 3600 : 86400;
  const want = n || (tf === '1w' || tf === '1M' ? 1830 : LIMIT[tf]);
  let end = Math.floor(Date.now() / 1000), out = [];
  for (let i = 0; i < 8 && out.length < want; i++) {
    const start = end - gran * 299;
    const js = await j(`https://api.exchange.coinbase.com/products/${sym}-USD/candles?granularity=${gran}&start=${new Date(start * 1000).toISOString()}&end=${new Date(end * 1000).toISOString()}`);
    if (!js.length) break;
    out = js.map(k => [k[0] * 1000, k[3], k[2], k[1], k[4], k[5]]).reverse().concat(out);
    end = start;
  }
  if (!out.length) throw new Error('Coinbase sin datos');
  out = dedupe(out);
  return tf === '1w' || tf === '1M' ? aggregate(out, tf) : out;
}

async function nasdaqDaily(sym) {
  const to = new Date(), from = new Date(Date.now() - 5.05 * 365 * 864e5);
  const js = await j(`https://api.nasdaq.com/api/quote/${encodeURIComponent(sym.replace('-', '.'))}/historical?assetclass=stocks&fromdate=${from.toISOString().slice(0, 10)}&todate=${to.toISOString().slice(0, 10)}&limit=9999`, {headers: NQ});
  const rows = js?.data?.tradesTable?.rows || [];
  if (!rows.length) throw new Error('Nasdaq sin datos');
  const bars = rows.map(r => { const [m, d, y] = r.date.split('/'); return [Date.UTC(+y, +m - 1, +d), num(r.open), num(r.high), num(r.low), num(r.close), num(r.volume)]; })
    .filter(b => b.slice(1, 5).every(x => x > 0)).sort((a, b) => a[0] - b[0]);
  // el historial de Nasdaq va unos días por detrás: los días que faltan (y la vela de hoy, con su apertura,
  // máximo y mínimo reales) se completan con el diario reciente de Yahoo; si no, con el último precio de Nasdaq
  try {
    let js;
    for (const host of ['query1', 'query2']) {
      try { js = await j(`https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=1d&range=1mo`); break; } catch (e) { /* siguiente */ }
    }
    const r = js?.chart?.result?.[0], q = r?.indicators?.quote?.[0];
    if (r && q) {
      const last = bars.at(-1)[0];
      r.timestamp.forEach((t, i) => {
        const d = new Date(t * 1000), day = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
        if (day > last && q.close[i] > 0 && q.open[i] > 0) bars.push([day, q.open[i], q.high[i], q.low[i], q.close[i], q.volume[i] || 0]);
      });
    }
  } catch (e) { /* sin Yahoo */ }
  try {
    const q = (await j(`https://api.nasdaq.com/api/quote/${encodeURIComponent(sym.replace('-', '.'))}/info?assetclass=stocks`, {headers: NQ}))?.data || {};
    for (const x of [q.secondaryData, q.primaryData]) {
      const m = String(x?.lastTradeTimestamp || '').match(/([A-Z][a-z]{2}) (\d{1,2}), (\d{4})/);
      if (!m || /after|pre/i.test(x.lastTradeTimestamp)) continue;
      const t = Date.UTC(+m[3], 'JanFebMarAprMayJunJulAugSepOctNovDec'.indexOf(m[1]) / 3, +m[2]), p = num(x.lastSalePrice);
      if (p > 0 && t > bars.at(-1)[0]) bars.push([t, bars.at(-1)[4], Math.max(p, bars.at(-1)[4]), Math.min(p, bars.at(-1)[4]), p, 0]);
      break;
    }
  } catch (e) { /* sin último cierre */ }
  return bars;
}

async function yahooIntraday(sym, tf) {
  const range = tf === '15m' ? '5d' : '3mo', iv = tf === '15m' ? '15m' : '60m';
  let js;
  for (const host of ['query1', 'query2']) {
    try { js = await j(`https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=${iv}&range=${range}`); break; } catch (e) { /* siguiente */ }
  }
  const r = js?.chart?.result?.[0];
  if (!r) throw new Error('Yahoo sin datos');
  const q = r.indicators.quote[0];
  return r.timestamp.map((t, i) => [t * 1000, q.open[i], q.high[i], q.low[i], q.close[i], q.volume[i] || 0]).filter(b => b[4] != null && b[1] != null);
}

function dedupe(b) {
  const m = new Map(); for (const x of b) m.set(x[0], x);
  return [...m.values()].sort((a, c) => a[0] - c[0]);
}

function aggregate(bars, tf) {
  const key = t => { const d = new Date(t); if (tf === '1M') return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
    const day = (d.getUTCDay() + 6) % 7; return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day); };
  const out = new Map();
  for (const [t, o, h, l, c, v] of bars) {
    const k = key(t), x = out.get(k);
    if (!x) out.set(k, [k, o, h, l, c, v]); else { x[2] = Math.max(x[2], h); x[3] = Math.min(x[3], l); x[4] = c; x[5] += v; }
  }
  return [...out.values()];
}

export default async (req) => {
  const u = new URL(req.url);
  const c = u.searchParams.get('c'), tf = u.searchParams.get('tf') || '1d', n = Math.min(+u.searchParams.get('n') || 0, 1000);
  const s = (u.searchParams.get('s') || '').toUpperCase();
  if (!/^[A-Z0-9.\-]{1,15}$/.test(s) || !LIMIT[tf] || !['cripto', 'acciones'].includes(c)) return new Response('{"error":"parámetros"}', {status: 400});
  let bars, src;
  try {
    if (c === 'cripto') {
      try { bars = await binance(s, tf, n); src = 'Binance'; }
      catch (e) { bars = await coinbase(s, tf, n); src = 'Coinbase'; }
    } else if (tf === '15m' || tf === '1h') {
      bars = await yahooIntraday(s, tf); src = 'Yahoo';
      if (n) bars = bars.slice(-n);
    } else {
      bars = await nasdaqDaily(s); src = 'Nasdaq';
      if (tf !== '1d') bars = aggregate(bars, tf);
      if (n) bars = bars.slice(-n);
    }
  } catch (e) {
    return new Response(JSON.stringify({error: String(e.message || e)}), {status: 502, headers: {'content-type': 'application/json'}});
  }
  const fast = n || tf === '15m' || tf === '1h';
  return new Response(JSON.stringify({tf, src, bars}), {headers: {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': `public, max-age=${fast ? 10 : 300}`,
    'netlify-cdn-cache-control': `public, max-age=${fast ? 15 : 900}, stale-while-revalidate=60`,
  }});
};

export const config = {path: '/api/velas'};
