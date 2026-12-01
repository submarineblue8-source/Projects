import { getStore } from '@netlify/blobs';
import webpush from 'web-push';

export const store = () => getStore({ name: 'cripto-alertas', consistency: 'strong' });

const env = (k) => globalThis.Netlify?.env?.get?.(k) ?? process.env[k];

// Claves VAPID: se crean solas la primera vez y se guardan en Netlify Blobs.
// (Opcional: puedes fijarlas con las variables VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY.)
export async function vapid() {
  const pub = env('VAPID_PUBLIC_KEY'), priv = env('VAPID_PRIVATE_KEY');
  if (pub && priv) return { publicKey: pub, privateKey: priv };
  const s = store();
  let k = await s.get('config/vapid', { type: 'json' });
  if (!k) {
    k = webpush.generateVAPIDKeys();
    await s.setJSON('config/vapid', k);
  }
  return k;
}

export async function push(sub, payload) {
  const k = await vapid();
  const site = env('URL');
  const subject = site && site.startsWith('https://') ? site : 'mailto:alertas@example.com';
  return webpush.sendNotification(sub, JSON.stringify(payload), {
    vapidDetails: { subject, publicKey: k.publicKey, privateKey: k.privateKey },
    TTL: 3600,
    urgency: 'high'
  });
}

export const fmt = (v, cur) => new Intl.NumberFormat('es-ES', {
  style: 'currency', currency: cur.toUpperCase(),
  minimumFractionDigits: v < 1 ? 3 : 2,
  maximumFractionDigits: v < 1 ? 6 : 2
}).format(v);

export function cleanAlerts(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 50).filter((a) => a && /^[a-z0-9]{6,24}$/.test(a.id) && /^[a-z0-9-]{1,80}$/.test(a.coin)
    && (a.dir === 'above' || a.dir === 'below') && (a.cur === 'eur' || a.cur === 'usd')
    && Number(a.target) > 0).map((a) => ({
    id: a.id, coin: a.coin, name: String(a.name || a.coin).slice(0, 60), sym: String(a.sym || '').slice(0, 15),
    image: /^https:\/\//.test(a.image || '') ? String(a.image).slice(0, 300) : '',
    dir: a.dir, cur: a.cur, target: Number(a.target), done: !!a.done,
    ts: Number(a.ts) || 0, hitPrice: Number(a.hitPrice) || null, hitAt: Number(a.hitAt) || null,
    src: ['Kraken', 'Binance', 'CoinGecko'].includes(a.src) ? a.src : null, wick: !!a.wick
  }));
}

// La lista de quién manda (qué alertas existen) es `base`; para cada alerta gana la versión más reciente.
export function mergeAlerts(base, other) {
  const m = new Map((other || []).map((a) => [a.id, a]));
  return base.map((a) => { const o = m.get(a.id); return o && (o.ts || 0) > (a.ts || 0) ? o : a; });
}

async function cg(path) {
  const key = env('COINGECKO_API_KEY');
  const r = await fetch('https://api.coingecko.com/api/v3' + path, {
    headers: { accept: 'application/json', 'user-agent': 'cripto-alertas/1.0', ...(key ? { 'x-cg-demo-api-key': key } : {}) }
  });
  if (!r.ok) throw new Error('CoinGecko ' + r.status);
  return r.json();
}

export async function fetchPrices(ids) {
  return cg(`/simple/price?ids=${encodeURIComponent(ids.join(','))}&vs_currencies=eur,usd`);
}

// ---------- Kraken: precio de la última operación, casi en tiempo real (sin clave) ----------
const KR_ALIAS = { XBT: 'BTC', XDG: 'DOGE' };
let krPairs = null, krPairsAt = 0;
async function krakenPairs() {
  if (krPairs && Date.now() - krPairsAt < 3_600_000) return krPairs;
  const r = await fetch('https://api.kraken.com/0/public/AssetPairs');
  const j = await r.json();
  if (j.error?.length) throw new Error('Kraken ' + j.error.join(','));
  const map = {};
  for (const [key, v] of Object.entries(j.result || {})) {
    if (!v.wsname || key.endsWith('.d')) continue;
    let [b, q] = v.wsname.split('/');
    b = KR_ALIAS[b] || b; q = KR_ALIAS[q] || q;
    map[b + '/' + q] = key;
  }
  krPairs = map; krPairsAt = Date.now();
  return map;
}

async function krakenJSON(url) {
  const r = await fetch(url);
  const j = await r.json();
  if (j.error?.length) throw new Error('Kraken ' + j.error.join(','));
  return j.result || {};
}

// Velas de 1 minuto desde hace ~2,5 min: máximo y mínimo para no perder mechas entre revisiones.
async function krakenOHLC(key) {
  const since = Math.floor(Date.now() / 1000) - 150;
  const res = await krakenJSON(`https://api.kraken.com/0/public/OHLC?pair=${key}&interval=1&since=${since}`);
  const rows = Object.entries(res).find(([k]) => k !== 'last')?.[1] || [];
  if (!rows.length) return null;
  return {
    high: Math.max(...rows.map((r) => +r[2])),
    low: Math.min(...rows.map((r) => +r[3])),
    last: +rows[rows.length - 1][4]
  };
}

// wants: [{ sym: 'eth', cur: 'eur' }] → { ETH: { eur: { last, high, low } } }
export async function krakenQuotes(wants) {
  const map = await krakenPairs();
  const ask = {};
  for (const { sym, cur } of wants) {
    const S = String(sym || '').toUpperCase(), C = cur.toUpperCase();
    const key = map[S + '/' + C] || (C === 'USD' ? map[S + '/USDT'] : null);
    if (key) ask[key] = { S, cur };
  }
  const keys = Object.keys(ask);
  const out = {};
  const put = (key, q) => { const w = ask[key]; if (w && q && q.last > 0) (out[w.S] ||= {})[w.cur] = q; };
  // Hasta 15 pares con velas (mechas); el resto, y los que fallen, con el último precio.
  const ohlc = await Promise.all(keys.slice(0, 15).map(async (k) => [k, await krakenOHLC(k).catch(() => null)]));
  for (const [k, q] of ohlc) put(k, q);
  const rest = keys.filter((k) => !out[ask[k].S]?.[ask[k].cur]);
  if (rest.length) {
    const res = await krakenJSON('https://api.kraken.com/0/public/Ticker?pair=' + rest.join(','));
    for (const [k, v] of Object.entries(res)) { const p = parseFloat(v?.c?.[0]); put(k, { last: p, high: p, low: p }); }
  }
  return out;
}

// Datos de mercado reducidos a lo que usa la web (gráfico de 7 días con un punto por hora, para el RSI).
const slim = (m) => ({
  id: m.id, symbol: m.symbol, name: m.name, image: m.image,
  current_price: m.current_price, market_cap_rank: m.market_cap_rank,
  market_cap: m.market_cap, total_volume: m.total_volume,
  high_24h: m.high_24h, low_24h: m.low_24h, ath: m.ath, ath_change_percentage: m.ath_change_percentage,
  price_change_percentage_24h_in_currency: m.price_change_percentage_24h_in_currency,
  price_change_percentage_7d_in_currency: m.price_change_percentage_7d_in_currency,
  sparkline_in_7d: { price: (m.sparkline_in_7d?.price || []).map((v) => +(+v).toPrecision(6)) }
});

// Monedas fuera del top 100 (búsqueda / favoritas). La CDN de Netlify guarda la respuesta 30 s.
export async function getCoins(ids, cur) {
  const raw = await cg(`/coins/markets?vs_currency=${cur}&ids=${encodeURIComponent(ids.join(','))}&sparkline=true&price_change_percentage=24h,7d`);
  return { at: Date.now(), cur, data: raw.map(slim) };
}

export async function searchCoins(q) {
  const r = await cg('/search?query=' + encodeURIComponent(q));
  return (r.coins || []).slice(0, 12).map((c) => ({ id: c.id, name: c.name, symbol: c.symbol, thumb: c.large || c.thumb, rank: c.market_cap_rank }));
}

// Top 100 guardado en Netlify Blobs: como mucho una petición a CoinGecko cada 30 s por moneda,
// la compartan cuantos móviles y comprobaciones quieran. Si CoinGecko falla, se sirve la última copia.
const TTL = 20_000, STALE = 30 * 60_000;
export async function getMarkets(cur) {
  const s = store();
  const key = 'cache/markets-' + cur;
  const cached = await s.get(key, { type: 'json' }).catch(() => null);
  if (cached && Date.now() - cached.at < TTL) return cached;
  try {
    const raw = await cg(`/coins/markets?vs_currency=${cur}&order=market_cap_desc&per_page=100&page=1&sparkline=true&price_change_percentage=24h,7d`);
    const data = raw.map(slim);
    const fresh = { at: Date.now(), cur, data };
    await s.setJSON(key, fresh);
    return fresh;
  } catch (e) {
    if (cached && Date.now() - cached.at < STALE) return { ...cached, stale: true };
    throw e;
  }
}

export async function runCheck() {
  const s = store();
  const { blobs } = await s.list({ prefix: 'dev/' });
  const all = await Promise.all(blobs.map(async (b) => [b.key, await s.get(b.key, { type: 'json' })]));
  const devs = all.filter(([, d]) => d && d.sub && (d.alerts || []).some((a) => !a.done));
  if (!devs.length) return -1;

  const active = devs.flatMap(([, d]) => d.alerts.filter((a) => !a.done));
  const curs = [...new Set(active.map((a) => a.cur))];

  // Precio de referencia de CoinGecko (también sirve para descartar un símbolo de Kraken que sea otra moneda).
  const ref = {};
  for (const cur of curs) {
    try { for (const c of (await getMarkets(cur)).data) (ref[c.id] ||= {})[cur] = c.current_price; }
    catch (e) { console.error('markets', cur, e.message); }
  }
  const quotes = {};
  const setQ = (coin, cur, q) => { (quotes[coin] ||= {})[cur] = q; };
  try {
    const kq = await krakenQuotes(active.map((a) => ({ sym: a.sym, cur: a.cur })));
    for (const a of active) {
      const q = kq[String(a.sym || '').toUpperCase()]?.[a.cur];
      const r = ref[a.coin]?.[a.cur];
      if (q && (!r || Math.abs(q.last / r - 1) < 0.1)) setQ(a.coin, a.cur, { ...q, src: 'Kraken' });
    }
  } catch (e) { console.error('kraken', e.message); }
  for (const a of active) {
    const r = ref[a.coin]?.[a.cur];
    if (!quotes[a.coin]?.[a.cur] && r != null) setQ(a.coin, a.cur, { last: r, high: r, low: r, src: 'CoinGecko' });
  }
  const missing = [...new Set(active.filter((a) => !quotes[a.coin]?.[a.cur]).map((a) => a.coin))];
  if (missing.length) {
    try {
      const extra = await fetchPrices(missing);
      for (const [id, v] of Object.entries(extra)) for (const cur of ['eur', 'usd']) {
        if (v[cur] != null && !quotes[id]?.[cur]) setQ(id, cur, { last: v[cur], high: v[cur], low: v[cur], src: 'CoinGecko' });
      }
    } catch (e) { console.error('simple/price', e.message); }
  }
  let sent = 0;

  for (const [key, d] of devs) {
    const hits = [];
    let dropSub = false;
    for (const a of d.alerts) {
      if (a.done) continue;
      const q = quotes[a.coin]?.[a.cur];
      if (!q) continue;
      const up = a.dir === 'above';
      if ((up && q.high >= a.target) || (!up && q.low <= a.target)) {
        const stillThere = up ? q.last >= a.target : q.last <= a.target;
        const v = stillThere ? q.last : a.target;
        hits.push({ ...a, done: true, ts: Date.now(), hitPrice: v, hitAt: Date.now(), src: q.src, wick: !stillThere });
        try {
          await push(d.sub, {
            title: stillThere
              ? `${a.name} ${up ? '↑ ha subido' : '↓ ha bajado'} a ${fmt(q.last, a.cur)}`
              : `${a.name} ha tocado ${fmt(a.target, a.cur)} (ahora ${fmt(q.last, a.cur)})`,
            body: `Tu alerta: ${up ? 'sube a' : 'baja a'} ${fmt(a.target, a.cur)} · precio de ${q.src}`,
            tag: a.id, url: '/'
          });
          sent++;
        } catch (e) {
          console.error('push', e.statusCode, e.body || e.message);
          if (e.statusCode === 404 || e.statusCode === 410) dropSub = true;
        }
      }
    }
    if (hits.length || dropSub) {
      const latest = (await s.get(key, { type: 'json' })) || d;
      latest.alerts = mergeAlerts(latest.alerts || [], hits);
      if (dropSub) latest.sub = null;
      await s.setJSON(key, latest);
    }
  }
  return sent;
}
