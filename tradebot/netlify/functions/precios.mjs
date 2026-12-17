// Precios en directo para la web (se piden cada minuto).
// - Cripto: CoinGecko /simple/price (una sola petición para todas las monedas).
// - Acciones: Nasdaq (precio con preapertura y after-hours); Yahoo solo si Nasdaq falla para un valor.
// - Futuros de índices (S&P 500, Nasdaq 100, Dow Jones, Russell 2000): cotizan casi 24 horas,
//   así que dan el pulso del mercado cuando la bolsa está cerrada.
// La CDN de Netlify guarda la respuesta 25 s: aunque haya muchas personas mirando, cada combinación
// de activos se consulta a las fuentes como mucho unas dos veces por minuto.

const FUT = [['ES=F', 'S&P 500'], ['NQ=F', 'Nasdaq 100'], ['YM=F', 'Dow Jones'], ['RTY=F', 'Russell 2000']];
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

const clean = (list, max, re) => [...new Set((list || '').split(',').map(x => x.trim()).filter(x => re.test(x)))].slice(0, max);

async function crypto(ids) {
  if (!ids.length) return {};
  const key = (globalThis.Netlify?.env?.get?.('COINGECKO_API_KEY')) || process.env.COINGECKO_API_KEY || '';
  const url = 'https://api.coingecko.com/api/v3/simple/price?vs_currencies=usd&include_24hr_change=true&include_last_updated_at=true&precision=full&ids=' + encodeURIComponent(ids.join(','));
  const r = await fetch(url, {headers: {accept: 'application/json', ...(key ? {'x-cg-demo-api-key': key} : {})}, signal: AbortSignal.timeout(5000)});
  if (!r.ok) throw new Error('CoinGecko ' + r.status);
  const js = await r.json(), out = {};
  for (const [id, v] of Object.entries(js)) if (v && v.usd != null) out[id] = {p: v.usd, ch: v.usd_24h_change != null ? v.usd_24h_change / 100 : null, t: (v.last_updated_at || 0) * 1000};
  return out;
}

// Binance: precio y variación 24 h de muchas monedas en una sola petición. Respaldo de CoinGecko,
// que sin clave limita mucho las peticiones desde servidores compartidos.
async function binance(syms) {
  if (!syms.length) return {};
  const pairs = JSON.stringify(syms.map(x => x + 'USDT'));
  const r = await fetch('https://data-api.binance.vision/api/v3/ticker/24hr?type=MINI&symbols=' + encodeURIComponent(pairs), {signal: AbortSignal.timeout(4000)});
  if (!r.ok) throw new Error('Binance ' + r.status);
  const out = {};
  for (const x of await r.json()) {
    const p = +x.lastPrice, o = +x.openPrice;
    if (p > 0) out[x.symbol.replace(/USDT$/, '')] = {p, ch: o > 0 ? p / o - 1 : null, t: +x.closeTime || Date.now()};
  }
  return out;
}

function session(meta, nowS) {
  const p = meta.currentTradingPeriod || {};
  const inP = x => x && nowS >= x.start && nowS < x.end;
  return inP(p.regular) ? 'abierto' : inP(p.pre) ? 'pre' : inP(p.post) ? 'post' : 'cerrado';
}

async function yahoo(sym) {
  const path = `/v8/finance/chart/${encodeURIComponent(sym)}?interval=1m&range=1d&includePrePost=true`;
  let r;
  for (const host of ['https://query1.finance.yahoo.com', 'https://query2.finance.yahoo.com']) {
    r = await fetch(host + path, {headers: {'user-agent': UA, accept: 'application/json'}, signal: AbortSignal.timeout(2500)});
    if (r.ok) break;
  }
  if (!r.ok) throw new Error('Yahoo ' + r.status);
  const res = (await r.json())?.chart?.result?.[0];
  if (!res) throw new Error('Yahoo vacío');
  const m = res.meta || {}, ts = res.timestamp || [], cl = res.indicators?.quote?.[0]?.close || [];
  let i = cl.length - 1;
  while (i >= 0 && cl[i] == null) i--;
  const last = i >= 0 ? cl[i] : m.regularMarketPrice, lastT = i >= 0 ? ts[i] : m.regularMarketTime;
  const reg = m.regularMarketPrice, prev = m.chartPreviousClose ?? m.previousClose;
  const st = session(m, Math.floor(Date.now() / 1000));
  return {p: last, reg, prev, ch: prev ? last / prev - 1 : null, chReg: prev && reg ? reg / prev - 1 : null,
    ext: reg && last && Math.abs(last / reg - 1) > 1e-9 ? last / reg - 1 : 0, st, t: (lastT || 0) * 1000};
}

const NQ = {'user-agent': UA, accept: 'application/json, text/plain, */*', origin: 'https://www.nasdaq.com', referer: 'https://www.nasdaq.com/'};
const num = x => x == null ? null : +String(x).replace(/[$,%+]/g, '').trim();
const ST = s => { s = (s || '').toLowerCase(); return s.includes('pre') ? 'pre' : s.includes('after') ? 'post' : s.includes('open') && !s.includes('closed') ? 'abierto' : 'cerrado'; };
async function nasdaq(sym) {
  const r = await fetch(`https://api.nasdaq.com/api/quote/${encodeURIComponent(sym.replace('-', '.'))}/info?assetclass=${['SPY', 'QQQ', 'DIA', 'IWM'].includes(sym) ? 'etf' : 'stocks'}`, {headers: NQ, signal: AbortSignal.timeout(3000)});
  if (!r.ok) throw new Error('Nasdaq ' + r.status);
  const d = (await r.json())?.data;
  const p1 = d?.primaryData, p2 = d?.secondaryData;
  if (!p1 || num(p1.lastSalePrice) == null) throw new Error('Nasdaq vacío');
  const st = ST(d.marketStatus);
  const reg = num(p1.lastSalePrice), prev = reg - (num(p1.netChange) || 0);
  // fuera de horario, Nasdaq pone el precio de preapertura/after-hours en primaryData y el cierre en secondaryData
  const last = reg, regClose = p2 && num(p2.lastSalePrice) != null && st !== 'abierto' ? num(p2.lastSalePrice) : reg;
  const prevClose = p2 && st !== 'abierto' ? regClose - (num(p2.netChange) || 0) : prev;
  return {p: last, reg: regClose, prev: prevClose, ch: prevClose ? last / prevClose - 1 : null, chReg: prevClose ? regClose / prevClose - 1 : null,
    ext: regClose ? last / regClose - 1 : 0, st, t: Date.now(), src: 'Nasdaq'};
}
// Nasdaq y Yahoo a la vez: gana el primero que responda (Nasdaq a veces se cuelga desde los servidores de Netlify).
const stock = sym => Promise.any([nasdaq(sym), yahoo(sym).then(x => ({...x, src: 'Yahoo'}))]);

// Nunca dejamos que una fuente lenta tumbe toda la respuesta: a los 8 s se devuelve lo que haya.
const deadline = (p, ms, fallback) => Promise.race([p, new Promise(r => setTimeout(() => r(fallback), ms))]);

async function pool(items, n, fn, out = {}) {
  let k = 0;
  await Promise.all(Array.from({length: Math.min(n, items.length)}, async () => {
    while (k < items.length) {
      const it = items[k++];
      try { out[it] = await fn(it); } catch { /* sin dato para este símbolo */ }
    }
  }));
  return out;
}

export default async (req) => {
  const u = new URL(req.url);
  const ids = clean(u.searchParams.get('c'), 260, /^[a-z0-9-]{1,80}$/);
  const syms = clean(u.searchParams.get('s'), 160, /^[A-Z0-9.^=-]{1,15}$/);
  const bsyms = clean(u.searchParams.get('b'), 200, /^[A-Z0-9]{1,15}$/);
  const sOut = {}, fOut = {};
  const [c, b] = await Promise.all([
    deadline(crypto(ids).catch(() => null), 7000, null),
    deadline(binance(bsyms).catch(() => null), 6000, null),
    deadline(pool(syms, 10, stock, sOut), 8000, null),
    u.searchParams.get('f') === '0' ? null : deadline(pool(FUT.map(x => x[0]), 4, yahoo, fOut), 8000, null),
  ]);
  const s = sOut, f = fOut;
  const fut = FUT.filter(([k]) => f[k]).map(([k, name]) => ({k, name, ...f[k]}));
  const body = {t: Date.now(), cripto: c, binance: b, acciones: s, futuros: fut,
    estado: Object.values(s)[0]?.st || fut[0]?.st || null};
  return new Response(JSON.stringify(body), {headers: {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'public, max-age=20',
    'netlify-cdn-cache-control': 'public, max-age=25, stale-while-revalidate=30',
  }});
};

export const config = {path: '/api/precios'};
