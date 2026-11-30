// Prueba la función de velas de Netlify desde GitHub: node tools/diag_velas.mjs XMR:380,LEO:9.1 ...
const {default: h} = await import('../netlify/functions/velas.mjs');
for (const item of process.argv[2].split(',')) {
  const [s, p] = item.split(':');
  for (const tf of ['1h', '1d', '1w']) {
    const r = await h(new Request(`https://x/api/velas?c=cripto&s=${s}&tf=${tf}&p=${p}`));
    const js = await r.json();
    const b = js.bars || [];
    console.log(s, tf, r.status, js.src || js.error, b.length, b.length ? new Date(b.at(-1)[0]).toISOString().slice(0, 13) + ' ' + b.at(-1)[4] : '');
  }
}
