// Últimas noticias de una acción (Nasdaq): /api/noticias?s=NVDA → {rows: [{t, src, ago, url}]}
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const NQ = {'user-agent': UA, accept: 'application/json, text/plain, */*', origin: 'https://www.nasdaq.com', referer: 'https://www.nasdaq.com/'};

export default async (req) => {
  const s = (new URL(req.url).searchParams.get('s') || '').toUpperCase();
  if (!/^[A-Z0-9.\-]{1,10}$/.test(s)) return new Response('{"error":"parámetros"}', {status: 400});
  const cls = ['SPY', 'QQQ', 'DIA', 'IWM'].includes(s) ? 'etf' : 'stocks';
  try {
    const r = await fetch(`https://api.nasdaq.com/api/news/topic/articlebysymbol?q=${encodeURIComponent(s.replace('-', '.').toLowerCase())}|${cls}&offset=0&limit=6&fallback=true`, {headers: NQ});
    const js = await r.json();
    const rows = (js?.data?.rows || []).map(x => ({t: x.title, src: x.publisher, ago: x.ago, fecha: x.created,
      url: /^https?:/.test(x.url) ? x.url : 'https://www.nasdaq.com' + x.url}));
    return new Response(JSON.stringify({rows}), {headers: {'content-type': 'application/json; charset=utf-8',
      'cache-control': 'public, max-age=300', 'netlify-cdn-cache-control': 'public, max-age=900, stale-while-revalidate=300'}});
  } catch (e) {
    return new Response(JSON.stringify({error: String(e.message || e)}), {status: 502, headers: {'content-type': 'application/json'}});
  }
};

export const config = {path: '/api/noticias'};
