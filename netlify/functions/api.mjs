import { store, vapid, push, cleanAlerts, mergeAlerts, getMarkets, getCoins, searchCoins } from '../../lib/shared.mjs';

const json = (d, status = 200) => Response.json(d, { status, headers: { 'cache-control': 'no-store' } });

export default async (req) => {
  const url = new URL(req.url);
  const route = url.pathname.replace(/^\/api\/?/, '').replace(/\/$/, '');
  const post = req.method === 'POST';
  try {
    if (route === 'vapid') return json({ publicKey: (await vapid()).publicKey });

    if (route === 'markets') {
      const cur = url.searchParams.get('cur') === 'usd' ? 'usd' : 'eur';
      try {
        const m = await getMarkets(cur);
        return Response.json(m, {
          headers: {
            'cache-control': 'public, max-age=0, must-revalidate',
            'netlify-cdn-cache-control': 'public, durable, s-maxage=10, stale-while-revalidate=60'
          }
        });
      } catch (e) {
        return json({ error: 'CoinGecko no responde ahora mismo (' + e.message + ')' }, 503);
      }
    }

    const cdn = (s) => ({ 'cache-control': 'public, max-age=0, must-revalidate', 'netlify-cdn-cache-control': `public, durable, s-maxage=${s}, stale-while-revalidate=120` });

    if (route === 'search') {
      const q = (url.searchParams.get('q') || '').trim().slice(0, 40);
      if (q.length < 2) return json({ coins: [] });
      try { return Response.json({ coins: await searchCoins(q) }, { headers: cdn(300) }); }
      catch (e) { return json({ error: 'La búsqueda no responde ahora mismo (' + e.message + ')' }, 503); }
    }

    if (route === 'coins') {
      const cur = url.searchParams.get('cur') === 'usd' ? 'usd' : 'eur';
      const ids = (url.searchParams.get('ids') || '').split(',').filter((x) => /^[a-z0-9-]{1,80}$/.test(x)).slice(0, 25);
      if (!ids.length) return json({ data: [] });
      try { return Response.json(await getCoins(ids.sort(), cur), { headers: cdn(30) }); }
      catch (e) { return json({ error: 'CoinGecko no responde ahora mismo (' + e.message + ')' }, 503); }
    }

    const body = post ? await req.json().catch(() => ({})) : {};
    const id = body.id || url.searchParams.get('id') || '';
    if (!/^[a-z0-9-]{8,64}$/.test(id)) return json({ error: 'id no válido' }, 400);

    const s = store();
    const key = 'dev/' + id;
    const dev = (await s.get(key, { type: 'json' })) || { sub: null, alerts: [] };

    if (route === 'subscribe' && post) {
      const sub = body.sub;
      if (!sub || typeof sub.endpoint !== 'string' || !sub.endpoint.startsWith('https://') || !sub.keys?.p256dh || !sub.keys?.auth) {
        return json({ error: 'suscripción no válida' }, 400);
      }
      dev.sub = { endpoint: sub.endpoint, keys: { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) } };
      await s.setJSON(key, dev);
      return json({ ok: true });
    }

    if (route === 'alerts') {
      if (post) {
        dev.alerts = mergeAlerts(cleanAlerts(body.alerts), dev.alerts);
        await s.setJSON(key, dev);
      }
      return json({ alerts: dev.alerts || [], hasSub: !!dev.sub });
    }

    if (route === 'test' && post) {
      if (!dev.sub) return json({ error: 'Este móvil aún no tiene las notificaciones activadas' }, 400);
      await push(dev.sub, {
        title: 'Cripto Alertas',
        body: 'Notificación de prueba ✓ Te llegarán aunque cierres Chrome.',
        tag: 'test', url: '/'
      });
      return json({ ok: true });
    }

    return json({ error: 'no encontrado' }, 404);
  } catch (e) {
    console.error(e);
    return json({ error: String(e.message || e) }, 500);
  }
};

export const config = { path: '/api/*' };
