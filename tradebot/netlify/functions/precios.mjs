// Precios en directo para la web (se piden cada minuto).
// - Cripto: CoinGecko /simple/price (una sola petición para todas las monedas).
// - Acciones: Yahoo Finance, gráfico de 1 minuto con preapertura y after-hours.
// - Futuros de índices (S&P 500, Nasdaq 100, Dow Jones, Russell 2000): cotizan casi 24 horas,
//   así que dan el pulso del mercado cuando la bolsa está cerrada.
// La CDN de Netlify guarda la respuesta 60 s: aunque haya muchas personas mirando, se consulta
// a las fuentes como mucho una vez por minuto.

const FUT = [['ES=F', 'S&P 500'], ['NQ=F', 'Nasdaq 100'], ['YM=F', 'Dow Jones'], ['RTY=F', 'Russell 2000']];
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

const clean = (list, max, re) => [...new Set((list || '').split(',').map(x => x.trim()).filter(x => re.test(x)))].slice(0, max);

async function crypto(ids) {
  if (!ids.length) return {};
  const key = (globalThis.Netlify?.env?.get?.('COINGECKO_API_KEY')) || process.env.COINGECKO_API_KEY || '';
  const url = 'https://api.coingecko.com/api/v3/simple/price?vs_currencies=usd&include_24hr_change=true&include_last_updated_at=true&precision=full&ids=' + encodeURIComponent(ids.join(','));
  const r = await fetch(url, {headers: {accept: 'application/json', ...(key ? {'x-cg-demo-api-key': key} : {})}});
  if (!r.ok) throw new Error('CoinGecko ' + r.status);
  const js = await r.json(), out = {};
  for (const [id, v] of Object.entries(js)) if (v && v.usd != null) out[id] = {p: v.usd, ch: v.usd_24h_change != null ? v.usd_24h_change / 100 : null, t: (v.last_updated_at || 0) * 1000};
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
    r = await fetch(host + path, {headers: {'user-agent': UA, accept: 'application/json'}});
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

async function pool(items, n, fn) {
  const out = {};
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
  const [c, s, f] = await Promise.all([
    crypto(ids).catch(() => null),
    pool(syms, 16, yahoo),
    pool(FUT.map(x => x[0]), 4, yahoo),
  ]);
  const fut = FUT.filter(([k]) => f[k]).map(([k, name]) => ({k, name, ...f[k]}));
  const body = {t: Date.now(), cripto: c, acciones: s, futuros: fut,
    estado: Object.values(s)[0]?.st || fut[0]?.st || null};
  return new Response(JSON.stringify(body), {headers: {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'public, max-age=30',
    'netlify-cdn-cache-control': 'public, max-age=60, stale-while-revalidate=60',
  }});
};

export const config = {path: '/api/precios'};
