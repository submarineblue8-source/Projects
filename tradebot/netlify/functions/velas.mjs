// Velas para la gráfica de cada activo: /api/velas?c=cripto|acciones&s=SIMBOLO&tf=15m|1h|1d|1w|1M[&n=3]
// - Cripto: Binance (data-api.binance.vision, sin clave), Coinbase y, para las monedas que no están en ellos
//   (XMR, LEO, OKB, KCS, GT, BGB, KAS…), OKX, Kraken, KuCoin, Gate, MEXC, Bitfinex, HTX o Bitget.
//   Se descarta una fuente con velas antiguas (par retirado) o con un precio distinto al de CoinGecko (p=).
// - Acciones: Nasdaq para diario (5 años), semanal y mensual; Yahoo para 15 min y 1 hora.
// n = solo las últimas n velas (para actualizar en tiempo real sin volver a bajar todo).
// Respuesta: {tf, src, bars: [[tiempo_ms, apertura, máximo, mínimo, cierre, volumen], ...]}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const NQ = {'user-agent': UA, accept: 'application/json, text/plain, */*', origin: 'https://www.nasdaq.com', referer: 'https://www.nasdaq.com/'};
const LIMIT = {'15m': 1000, '1h': 1500, '1d': 1830, '1w': 270, '1M': 72};
const num = x => x == null ? NaN : +String(x).replace(/[$,]/g, '');

async function j(url, opt = {}, ms = 8000) {
  const r = await fetch(url, {headers: {'user-agent': UA, accept: 'application/json'}, signal: AbortSignal.timeout(ms), ...opt});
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

async function nasdaqDaily(sym, noYahoo = false) {
  const to = new Date(), from = new Date(Date.now() - 5.05 * 365 * 864e5);
  const js = await j(`https://api.nasdaq.com/api/quote/${encodeURIComponent(sym.replace('-', '.'))}/historical?assetclass=stocks&fromdate=${from.toISOString().slice(0, 10)}&todate=${to.toISOString().slice(0, 10)}&limit=9999`, {headers: NQ}, 17000);
  const rows = js?.data?.tradesTable?.rows || [];
  if (!rows.length) throw new Error('Nasdaq sin datos');
  const bars = rows.map(r => { const [m, d, y] = r.date.split('/'); return [Date.UTC(+y, +m - 1, +d), num(r.open), num(r.high), num(r.low), num(r.close), num(r.volume)]; })
    .filter(b => b.slice(1, 5).every(x => x > 0)).sort((a, b) => a[0] - b[0]);
  // el historial de Nasdaq va unos días por detrás: los días que faltan (y la vela de hoy, con su apertura,
  // máximo y mínimo reales) se completan con el diario reciente de Yahoo; si no, con el último precio de Nasdaq
  if (!noYahoo) try {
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
    const q = (await j(`https://api.nasdaq.com/api/quote/${encodeURIComponent(sym.replace('-', '.'))}/info?assetclass=stocks`, {headers: NQ}, 4000))?.data || {};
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

// Diario, semanal y mensual de acciones: Yahoo responde en ~1 s; el historial de Nasdaq tarda 20–30 s
// (y a veces más de los 30 s que permite Netlify), así que solo se usa si Yahoo falla.
async function yahooDaily(sym, tf, n) {
  const iv = tf === '1w' ? '1wk' : tf === '1M' ? '1mo' : '1d';
  const range = n ? (tf === '1d' ? '5d' : tf === '1w' ? '1mo' : '6mo') : tf === '1M' ? 'max' : tf === '1w' ? '10y' : '5y';
  let js, err;
  for (const host of ['query1', 'query2']) {
    try { js = await j(`https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=${iv}&range=${range}`, {}, 4000); break; } catch (e) { err = e; }
  }
  const r = js?.chart?.result?.[0], q = r?.indicators?.quote?.[0];
  if (!r || !q || !r.timestamp) throw err || new Error('Yahoo sin datos');
  const off = (r.meta?.gmtoffset || 0) * 1000;
  const day = t => { const d = new Date(t * 1000 + off); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); };
  const bars = dedupe(r.timestamp.map((t, i) => [day(t), q.open[i], q.high[i], q.low[i], q.close[i], q.volume[i] || 0])
    .filter(b => b.slice(1, 5).every(x => x > 0)));
  if (bars.length < (n ? 1 : 20)) throw new Error('Yahoo sin datos');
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

// ---------- exchanges de respaldo (velas ascendentes [ms, o, h, l, c, v]) ----------
const asc = rows => dedupe(rows.map(r => r.map(Number)).filter(r => r.slice(1, 5).every(x => x > 0)));
const X = {
  async OKX(s, tf) {
    const bar = {'15m': '15m', '1h': '1H', '1d': '1Dutc'}[tf];
    let after = '', out = [];
    for (let i = 0; i < 10 && out.length < LIMIT[tf]; i++) {
      const js = await j(`https://www.okx.com/api/v5/market/history-candles?instId=${s}-USDT&bar=${bar}&limit=100${after ? '&after=' + after : ''}`);
      const d = js?.data || []; if (!d.length) break;
      out = out.concat(d.map(r => r.slice(0, 6))); after = d.at(-1)[0];
      if (d.length < 100) break;
    }
    return asc(out);
  },
  async Kraken(s, tf) {
    const iv = {'15m': 15, '1h': 60, '1d': 1440}[tf];
    for (const pair of [`${s}USD`, `X${s}ZUSD`]) {
      try {
        const res = (await j(`https://api.kraken.com/0/public/OHLC?pair=${pair}&interval=${iv}`))?.result || {};
        const k = Object.keys(res).find(x => x !== 'last');
        if (k) return asc(res[k].map(r => [r[0] * 1000, r[1], r[2], r[3], r[4], r[6]]));
      } catch (e) { /* siguiente */ }
    }
    return [];
  },
  async KuCoin(s, tf) {
    const typ = {'15m': '15min', '1h': '1hour', '1d': '1day'}[tf];
    const d = (await j(`https://api.kucoin.com/api/v1/market/candles?type=${typ}&symbol=${s}-USDT`))?.data || [];
    return asc(d.map(r => [r[0] * 1000, r[1], r[3], r[4], r[2], r[5]]));
  },
  async Gate(s, tf) {
    const d = await j(`https://api.gateio.ws/api/v4/spot/candlesticks?currency_pair=${s}_USDT&interval=${tf}&limit=1000`);
    return Array.isArray(d) ? asc(d.map(r => [r[0] * 1000, r[5], r[3], r[4], r[2], r[6]])) : [];
  },
  async MEXC(s, tf) {
    const d = await j(`https://api.mexc.com/api/v3/klines?symbol=${s}USDT&interval=${{'15m': '15m', '1h': '60m', '1d': '1d'}[tf]}&limit=1000`);
    return Array.isArray(d) ? asc(d.map(r => r.slice(0, 6))) : [];
  },
  async Bitfinex(s, tf) {
    for (const pair of [`t${s}USD`, `t${s}:USD`]) {
      try {
        const d = await j(`https://api-pub.bitfinex.com/v2/candles/trade:${{'15m': '15m', '1h': '1h', '1d': '1D'}[tf]}:${pair}/hist?limit=${LIMIT[tf]}&sort=1`);
        if (Array.isArray(d) && d.length && Array.isArray(d[0])) return asc(d.map(r => [r[0], r[1], r[3], r[4], r[2], r[5]]));
      } catch (e) { /* siguiente */ }
    }
    return [];
  },
  async HTX(s, tf) {
    const d = (await j(`https://api.huobi.pro/market/history/kline?symbol=${s.toLowerCase()}usdt&period=${{'15m': '15min', '1h': '60min', '1d': '1day'}[tf]}&size=2000`))?.data || [];
    return asc(d.map(r => [r.id * 1000, r.open, r.high, r.low, r.close, r.amount || 0]));
  },
  async Bitget(s, tf) {
    const d = (await j(`https://api.bitget.com/api/v2/spot/market/candles?symbol=${s}USDT&granularity=${{'15m': '15min', '1h': '1h', '1d': '1day'}[tf]}&limit=1000`))?.data || [];
    return asc(d.map(r => r.slice(0, 6)));
  },
};
const STEP = {'15m': 9e5, '1h': 36e5, '1d': 864e5, '1w': 7 * 864e5, '1M': 31 * 864e5};
const okBars = (b, tf, ref) => b && b.length && Date.now() - b.at(-1)[0] <= 3 * STEP[tf] + (tf === '1d' || tf === '1w' || tf === '1M' ? 864e5 : 0)
  && !(ref > 0 && Math.abs(b.at(-1)[4] / ref - 1) > 0.08);

async function crypto(s, tf, n, ref) {
  const base = tf === '1w' || tf === '1M' ? '1d' : tf;
  const tries = [['Binance', () => binance(s, tf, n)], ['Coinbase', () => coinbase(s, tf, n)],
    ...Object.entries(X).map(([k, fn]) => [k, async () => {
      let b = await fn(s, base);
      if (base === '1d') b = dedupe(b.map(r => [r[0] - r[0] % 864e5, ...r.slice(1)]));  // día UTC (HTX y Bitget cierran a las 16:00)
      return base !== tf ? aggregate(b, tf) : b; }])];
  for (const [name, fn] of tries) {
    try {
      const b = await fn();
      if (okBars(b, tf, ref)) return [n ? b.slice(-n) : b, name];
    } catch (e) { /* siguiente fuente */ }
  }
  throw new Error('Ningún exchange tiene velas al día de ' + s);
}

export default async (req) => {
  const u = new URL(req.url);
  const c = u.searchParams.get('c'), tf = u.searchParams.get('tf') || '1d', n = Math.min(+u.searchParams.get('n') || 0, 1000);
  const s = (u.searchParams.get('s') || '').toUpperCase();
  if (!/^[A-Z0-9.\-]{1,15}$/.test(s) || !LIMIT[tf] || !['cripto', 'acciones'].includes(c)) return new Response('{"error":"parámetros"}', {status: 400});
  let bars, src;
  try {
    if (c === 'cripto') {
      [bars, src] = await crypto(s, tf, n, +u.searchParams.get('p') || 0);
    } else if (tf === '15m' || tf === '1h') {
      bars = await yahooIntraday(s, tf); src = 'Yahoo';
      if (n) bars = bars.slice(-n);
    } else {
      try { bars = await yahooDaily(s, tf, n); src = 'Yahoo'; }
      catch (e) {
        bars = await nasdaqDaily(s, true); src = 'Nasdaq';
        if (tf !== '1d') bars = aggregate(bars, tf);
      }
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
