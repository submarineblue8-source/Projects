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
  minimumFractionDigits: v < 1 ? 3 : v >= 1000 ? 0 : 2,
  maximumFractionDigits: v < 1 ? 6 : v >= 1000 ? 0 : 2
}).format(v);

export function cleanAlerts(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 50).filter((a) => a && /^[a-z0-9]{6,24}$/.test(a.id) && /^[a-z0-9-]{1,80}$/.test(a.coin)
    && (a.dir === 'above' || a.dir === 'below') && (a.cur === 'eur' || a.cur === 'usd')
    && Number(a.target) > 0).map((a) => ({
    id: a.id, coin: a.coin, name: String(a.name || a.coin).slice(0, 60), sym: String(a.sym || '').slice(0, 15),
    image: /^https:\/\//.test(a.image || '') ? String(a.image).slice(0, 300) : '',
    dir: a.dir, cur: a.cur, target: Number(a.target), done: !!a.done,
    ts: Number(a.ts) || 0, hitPrice: Number(a.hitPrice) || null, hitAt: Number(a.hitAt) || null
  }));
}

// La lista de quién manda (qué alertas existen) es `base`; para cada alerta gana la versión más reciente.
export function mergeAlerts(base, other) {
  const m = new Map((other || []).map((a) => [a.id, a]));
  return base.map((a) => { const o = m.get(a.id); return o && (o.ts || 0) > (a.ts || 0) ? o : a; });
}

export async function fetchPrices(ids) {
  const key = env('COINGECKO_API_KEY');
  const url = `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(ids.join(','))}&vs_currencies=eur,usd`;
  const r = await fetch(url, { headers: key ? { 'x-cg-demo-api-key': key } : {} });
  if (!r.ok) throw new Error('CoinGecko ' + r.status);
  return r.json();
}

export async function runCheck() {
  const s = store();
  const { blobs } = await s.list({ prefix: 'dev/' });
  const all = await Promise.all(blobs.map(async (b) => [b.key, await s.get(b.key, { type: 'json' })]));
  const devs = all.filter(([, d]) => d && d.sub && (d.alerts || []).some((a) => !a.done));
  if (!devs.length) return 0;

  const ids = [...new Set(devs.flatMap(([, d]) => d.alerts.filter((a) => !a.done).map((a) => a.coin)))];
  const prices = await fetchPrices(ids);
  let sent = 0;

  for (const [key, d] of devs) {
    const hits = [];
    let dropSub = false;
    for (const a of d.alerts) {
      if (a.done) continue;
      const v = prices[a.coin]?.[a.cur];
      if (v == null) continue;
      if ((a.dir === 'above' && v >= a.target) || (a.dir === 'below' && v <= a.target)) {
        hits.push({ ...a, done: true, ts: Date.now(), hitPrice: v, hitAt: Date.now() });
        try {
          await push(d.sub, {
            title: `${a.name} ${a.dir === 'above' ? '↑ ha subido' : '↓ ha bajado'} a ${fmt(v, a.cur)}`,
            body: `Tu alerta: ${a.dir === 'above' ? 'sube a' : 'baja a'} ${fmt(a.target, a.cur)}`,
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
