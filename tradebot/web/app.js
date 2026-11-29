{
const RAW = 'https://raw.githubusercontent.com/submarineblue8-source/Projects/main/tradebot/web/data/latest.json';
const SOURCES = [RAW, 'data/latest.json'];
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pct = (x, s = false, d = 1) => x == null || isNaN(x) ? '–' : (s && x > 0 ? '+' : '') + (x * 100).toFixed(d).replace('.', ',') + ' %';
const price = x => x == null ? '–' : x === 0 ? '0' : x >= 1000 ? x.toLocaleString('es-ES', {maximumFractionDigits: 0}) : x >= 1 ? x.toLocaleString('es-ES', {maximumFractionDigits: 2}) : x.toLocaleString('es-ES', {maximumSignificantDigits: 4});
const cls = x => x == null ? '' : x > 0 ? 'up' : x < 0 ? 'dn' : '';
const CLS = {acciones: 'Acciones', cripto: 'Cripto'};
const TABS = [['opps', 'Oportunidades'], ['market', 'Mercado'], ['streaks', 'Rachas'], ['rules', 'Conocimiento']];
const I = {
  sun: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  moon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>',
  search: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/></svg>',
  x: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>'
};

let D = null;
const S = {tab: (location.hash.slice(1) || 'opps'), cls: 'all', q: '', sort: 'signals', grade: 'all', asset: null};
if (!TABS.some(t => t[0] === S.tab)) S.tab = 'opps';

const dark = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
const themeBtn = () => { $('#theme').innerHTML = dark() ? I.sun : I.moon; $('#theme').setAttribute('aria-label', dark() ? 'Modo día' : 'Modo noche'); };

async function load() {
  const got = await Promise.all(SOURCES.map(u => fetch(u, {cache: 'no-store'}).then(r => r.ok ? r.json() : null).catch(() => null)));
  const ok = got.filter(Boolean).sort((a, b) => (b.meta.generated > a.meta.generated) - (b.meta.generated < a.meta.generated) || (a.meta.demo - b.meta.demo));
  D = ok[0] || null;
  if (D) {
    D.info = Object.fromEntries(D.ruleInfo.map(r => [r.id, r]));
    D.byRule = {};
    for (const r of D.rules) (D.byRule[r.clase + '|' + r.regla] ||= []).push(r);
  }
  render();
}

const inCls = c => S.cls === 'all' || S.cls === c;
function spark(v, w = 100, h = 32) {
  if (!v || v.length < 2) return '';
  const mn = Math.min(...v), mx = Math.max(...v), r = mx - mn || 1;
  const pts = v.map((y, i) => `${(i / (v.length - 1) * w).toFixed(2)},${(h - (y - mn) / r * h).toFixed(2)}`).join(' ');
  const col = v.at(-1) >= v[0] ? 'var(--up)' : 'var(--dn)';
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true" style="width:100%;height:100%;display:block"><polyline points="${pts}" fill="none" stroke="${col}" stroke-width="1.6" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>`;
}
function band(o, isAbs) {
  const v = [o.p10, o.p25, o.med, o.p75, o.p90];
  if (v.some(x => x == null)) return '';
  const lo = isAbs ? 0 : Math.min(v[0], -Math.abs(v[4]) * .3, -0.005), hi = Math.max(v[4], isAbs ? 0.01 : Math.abs(v[0]) * .3, 0.005);
  const span = hi - lo, X = x => ((x - lo) / span * 100).toFixed(2) + '%';
  return `<div class="col-band"><div class="band" role="img" aria-label="Rango probable: del ${pct(v[1], !isAbs)} al ${pct(v[3], !isAbs)}">
    <div style="position:absolute;left:${X(v[0])};right:calc(100% - ${X(v[4])});top:14px;height:10px;border-radius:99px;background:var(--sub)"></div>
    <div style="position:absolute;left:${X(v[1])};right:calc(100% - ${X(v[3])});top:12px;height:14px;border-radius:99px;background:color-mix(in srgb,var(--ink) 78%,transparent)"></div>
    ${isAbs ? '' : `<div style="position:absolute;left:${X(0)};top:4px;bottom:4px;width:1.5px;background:var(--dn);opacity:.7"></div>`}
    <div style="position:absolute;left:${X(v[2])};top:9px;width:4px;height:20px;margin-left:-2px;border-radius:2px;background:var(--bg);box-shadow:0 0 0 1.5px var(--ink)"></div>
  </div><div class="row between mono sm muted"><span>${pct(v[0], !isAbs)}</span><span>${pct(v[1], !isAbs)} a ${pct(v[3], !isAbs)}</span><span>${pct(v[4], !isAbs)}</span></div></div>`;
}
const pbar = (lab, v, base) => `<div class="pb"><span class="muted">${lab}</span><div class="t"><i class="${base ? 'base' : ''}" style="width:${(v || 0) * 100}%"></i></div><span class="v mono">${pct(v, false, 0)}</span></div>`;
const asset = (c, s) => D.assets.find(a => a.clase === c && a.symbol === s);

/* ---------- views ---------- */
function vOpps() {
  const list = D.opportunities.filter(o => inCls(o.clase) && (S.grade === 'all' || S.grade === 'vol' || o.nota === S.grade) && (S.grade === 'vol' ? o.metrica === 'abs' : S.grade === 'all' ? true : o.metrica === 'ret'))
    .sort((a, b) => (a.metrica === 'abs') - (b.metrica === 'abs') || b.score - a.score);
  let h = `<div class="head"><h1>Oportunidades de hoy</h1><p>Señales activas en la última vela que han demostrado ventaja en el historial. Para cada una: la probabilidad medida en datos que el bot no usó para aprender y el rango en el que acabó el precio.</p></div>
  <div class="chips" role="group" aria-label="Filtrar por nota">${[['all', 'Todas'], ['Validada', 'Validadas'], ['Prometedora', 'Prometedoras'], ['vol', 'Volatilidad']].map(([k, n]) => `<button class="chip" data-grade="${k}" aria-pressed="${S.grade === k}">${n}</button>`).join('')}</div>`;
  if (!list.length) return h + `<div class="empty">Hoy no hay señales con ventaja demostrada${S.cls !== 'all' ? ' en ' + CLS[S.cls].toLowerCase() : ''}. Que el bot no fuerce operaciones también es una señal.</div>`;
  return h + `<div class="grid">${list.map(o => {
    const a = asset(o.clase, o.activo), isAbs = o.metrica === 'abs', up = o.direccion === 'alcista';
    const dirTag = isAbs ? `<span class="tag">${esc(o.direccion)}</span>` : `<span class="tag ${up ? 'up' : 'dn'}">${up ? '↑ Alcista' : '↓ Bajista'}</span>`;
    return `<button class="card" data-asset="${esc(o.clase)}|${esc(o.activo)}">
      <div class="row between"><div><div class="sym">${esc(o.activo)}</div><div class="sm muted">${esc(a?.name && a.name !== o.activo ? a.name : CLS[o.clase])} · <span class="mono">${price(o.precio)}</span></div></div><div style="width:92px;height:34px">${spark(a?.spark)}</div></div>
      <div class="row wrapr">${dirTag}<span class="tag ${esc(o.nota)}">${esc(o.nota)}</span><span class="tag">${o.horizonte} vela${o.horizonte > 1 ? 's' : ''}</span>${o.confluencia > 1 ? `<span class="tag">${o.confluencia} señales coinciden</span>` : ''}</div>
      <p class="sig">${esc(o.senal)}</p>
      ${isAbs ? '' : `<div style="display:flex;flex-direction:column;gap:6px">${pbar('Esta señal', o.prob_subida)}${pbar('Normal', o.prob_normal, true)}</div>`}
      <div style="display:flex;flex-direction:column;gap:6px"><span class="sm muted">${isAbs ? 'Tamaño del movimiento' : 'Resultado'} a ${o.horizonte} vela${o.horizonte > 1 ? 's' : ''} · el 50 % central</span>${band({p10: o.extremo_bajo, p25: o.rango_bajo, med: (o.rango_bajo + o.rango_alto) / 2, p75: o.rango_alto, p90: o.extremo_alto}, isAbs)}</div>
      <p class="sm muted">${o.casos.toLocaleString('es-ES')} casos históricos${o.prob_activo != null && !isAbs ? ` · en ${esc(o.activo)}: ${pct(o.prob_activo, false, 0)} (${o.casos_activo})` : ''}</p>
    </button>`;
  }).join('')}</div>`;
}

function vMarket() {
  const q = S.q.trim().toLowerCase();
  let list = D.assets.filter(a => inCls(a.clase) && (!q || a.symbol.toLowerCase().includes(q) || (a.name || '').toLowerCase().includes(q)));
  const key = {signals: a => -a.signals.length, cap: a => -(a.cap || 0), r1: a => -(a.r1 ?? -9), r5: a => -(a.r5 ?? -9), r5a: a => a.r5 ?? 9, rsi: a => a.rsi ?? 99}[S.sort];
  list.sort((a, b) => key(a) - key(b));
  return `<div class="head"><h1>Mercado</h1><p>${D.assets.length} activos analizados. Pulsa uno para ver sus señales y qué significan.</p></div>
  <div class="toolbar"><label class="search">${I.search}<input type="search" id="q" placeholder="Buscar activo" value="${esc(S.q)}" aria-label="Buscar activo"></label>
  <select id="sort" aria-label="Ordenar"><option value="signals">Más señales</option><option value="cap">Más valiosos</option><option value="r1">Más suben hoy</option><option value="r5">Más suben en 5 velas</option><option value="r5a">Más caen en 5 velas</option><option value="rsi">RSI más bajo</option></select></div>
  <div class="list" role="list"><div class="li h" aria-hidden="true"><span>Activo</span><span>Últimos 90</span><span class="num">Precio</span><span class="num">Hoy</span><span class="num hm">5 velas</span><span class="num hm">RSI</span><span class="num" title="Señales activas">Señ.</span></div>
  ${list.slice(0, 250).map(a => `<button class="li" role="listitem" data-asset="${esc(a.clase)}|${esc(a.symbol)}"><span><b>${esc(a.symbol)}</b> <span class="sm muted">${esc(CLS[a.clase])}</span></span><span style="height:26px">${spark(a.spark)}</span><span class="num">${price(a.price)}</span><span class="num ${cls(a.r1)}">${pct(a.r1, true)}</span><span class="num hm ${cls(a.r5)}">${pct(a.r5, true)}</span><span class="num hm">${a.rsi == null ? '–' : Math.round(a.rsi)}</span><span class="num"><span class="count ${a.signals.length ? 'on' : ''}">${a.signals.length}</span></span></button>`).join('')}</div>`;
}

const Z = (v, b) => Math.max(0, Math.min(100, (v - (b - .12)) / .24 * 100));
function vStreaks() {
  const parts = Object.entries(D.streaks).filter(([c]) => inCls(c));
  return `<div class="head"><h1>¿Tras varias velas rojas viene una verde?</h1><p>Probabilidad de que la siguiente vela sea verde según la racha anterior, medida en todos los activos. La línea roja marca la probabilidad normal (escala ampliada ±12 puntos): si la barra no se aleja claramente de ella, la racha no da ventaja.</p></div>
  ${parts.map(([c, t]) => `<div style="display:flex;flex-direction:column;gap:12px"><div class="row between"><h2>${CLS[c]}</h2><span class="sm muted">Normal: <span class="mono">${pct(t.base, false, 1)}</span> verdes</span></div>
  <div class="list">${t.rows.map(r => `<div class="st"><span>${r.n}${r.mas ? ' o más' : ''} ${r.n === 1 && !r.mas ? r.tipo.slice(0, -1) : r.tipo}</span><div class="t" role="img" aria-label="${pct(r.prob)} frente a ${pct(t.base)}"><i style="width:${Z(r.prob, t.base)}%"></i><u style="left:${Z(t.base, t.base)}%"></u></div><span class="num">${pct(r.prob, false, 1)}</span><span class="num hm sm muted">${r.casos.toLocaleString('es-ES')}</span></div>`).join('')}</div></div>`).join('')}
  <p class="sm muted">Velas ${esc(D.meta.interval === '1d' ? 'diarias' : D.meta.interval)}. Para velas de 5 minutos o de 1 hora usa en tu ordenador: <span class="mono">python main.py rachas BTC-USD --intervalo 5m</span></p>`;
}

function vRules() {
  const groups = {};
  for (const r of D.rules) if (inCls(r.clase)) (groups[r.clase + '|' + r.regla] ||= []).push(r);
  const order = {Validada: 0, Prometedora: 1, 'Sin evidencia': 2, 'Pocos datos': 3};
  let items = Object.entries(groups).map(([k, rows]) => {
    rows.sort((a, b) => order[a.nota] - order[b.nota] || Math.abs(b.edge_OOS || 0) - Math.abs(a.edge_OOS || 0));
    return {k, rows, best: rows[0]};
  }).filter(x => S.grade === 'all' || x.best.nota === S.grade);
  items.sort((a, b) => order[a.best.nota] - order[b.best.nota]);
  return `<div class="head"><h1>Lo que ha aprendido el bot</h1><p>Cada idea clásica de trading puesta a prueba. Solo es «Validada» si gana fuera de muestra, después de costes y tras corregir por haber probado muchas reglas.</p></div>
  <div class="chips">${[['all', 'Todas'], ['Validada', 'Validadas'], ['Prometedora', 'Prometedoras']].map(([k, n]) => `<button class="chip" data-grade="${k}" aria-pressed="${S.grade === k}">${n}</button>`).join('')}</div>
  <div class="grid">${items.map(({rows, best}) => {
    const info = D.info[best.regla], isAbs = info.metric === 'abs';
    return `<div class="card rule"><div class="row between wrapr"><span class="tag">${esc(info.family)} · ${CLS[best.clase]}</span><span class="tag ${esc(best.nota)}">${esc(best.nota)}</span></div>
    <h2>${esc(info.name)}</h2><p class="sm muted">${esc(info.why)}</p>
    <div class="kv"><div><span>Los datos dicen</span><b style="font-family:Geist,system-ui,sans-serif">${esc(best.direccion)}</b></div><div><span>${isAbs ? 'Movimiento medio' : 'Prob. de subida'}</span><b>${isAbs ? pct(best.mean_OOS) : pct(best.win_OOS, false, 0)}</b></div><div><span>${isAbs ? 'Casos' : 'Normal'}</span><b>${isAbs ? (best.n_ALL || 0).toLocaleString('es-ES') : pct(best.base_win_OOS, false, 0)}</b></div></div>
    <details><summary>Ver por horizonte y fuente ›</summary><table class="mini"><tr><th>Velas</th><th>Nota</th><th>${isAbs ? 'Mov.' : 'Prob.'}</th><th>Medio</th><th>Neto</th><th>Casos</th></tr>
    ${rows.slice().sort((a, b) => a.h - b.h).map(r => `<tr><td>${r.h}</td><td style="font-family:Geist,system-ui,sans-serif">${esc(r.nota)}</td><td>${isAbs ? pct(r.mean_OOS) : pct(r.win_OOS, false, 0)}</td><td>${pct(r.mean_OOS, !isAbs)}</td><td>${isAbs ? '–' : pct(r.neto_oos, true)}</td><td>${(r.n_ALL || 0).toLocaleString('es-ES')}</td></tr>`).join('')}</table>
    <p class="sm muted" style="margin-top:8px">Fuente: ${esc(info.source)}</p></details></div>`;
  }).join('')}</div>`;
}

function vDrawer() {
  const [c, s] = S.asset.split('|'), a = asset(c, s);
  if (!a) return '';
  const sigs = a.signals.map(id => {
    const info = D.info[id], rows = (D.byRule[c + '|' + id] || []).slice();
    const order = {Validada: 0, Prometedora: 1, 'Sin evidencia': 2, 'Pocos datos': 3};
    rows.sort((x, y) => order[x.nota] - order[y.nota] || Math.abs(y.edge_OOS || 0) - Math.abs(x.edge_OOS || 0));
    const b = rows[0], isAbs = info.metric === 'abs';
    return `<div class="card" style="gap:10px"><div class="row between wrapr"><b>${esc(info.name)}</b>${b ? `<span class="tag ${esc(b.nota)}">${esc(b.nota)}</span>` : ''}</div><p class="sm muted">${esc(info.why)}</p>
    ${b && !isAbs ? `<div style="display:flex;flex-direction:column;gap:6px">${pbar('Esta señal', b.win_OOS)}${pbar('Normal', b.base_win_OOS, true)}</div><span class="sm muted">A ${b.h} vela${b.h > 1 ? 's' : ''} · datos: ${esc(b.direccion)}</span>${band({p10: b.p10_ALL, p25: b.p25_ALL, med: b.median_ALL, p75: b.p75_ALL, p90: b.p90_ALL}, false)}` : ''}
    ${b && isAbs ? `<span class="sm muted">A ${b.h} velas · ${esc(b.direccion)} · movimiento medio ${pct(b.mean_OOS)}</span>` : ''}</div>`;
  }).join('');
  return `<div class="scrim" data-close></div><aside class="panel" role="dialog" aria-modal="true" aria-label="${esc(a.symbol)}">
  <div class="row between"><div><div class="sym" style="font-size:26px">${esc(a.symbol)}</div><div class="sm muted">${esc(a.name !== a.symbol ? a.name + ' · ' : '')}${CLS[c]} · ${esc(a.date)}</div></div><button class="icon" data-close aria-label="Cerrar">${I.x}</button></div>
  <div><div class="big">${price(a.price)}</div><div class="chg mono sm"><span class="${cls(a.r1)}">${pct(a.r1, true)} hoy</span><span class="${cls(a.r5)}">${pct(a.r5, true)} 5 velas</span><span class="${cls(a.r20)}">${pct(a.r20, true)} 20 velas</span></div></div>
  <div class="chart">${spark(a.spark, 300, 120)}</div>
  <div class="kv"><div><span>RSI (14)</span><b>${a.rsi == null ? '–' : Math.round(a.rsi)}</b></div><div><span>Tendencia</span><b style="font-family:Geist,system-ui,sans-serif">${a.trend == null ? '–' : a.trend ? 'Alcista' : 'Bajista'}</b></div><div><span>Del máx. anual</span><b>${a.nearHi == null ? '–' : pct(a.nearHi - 1, true, 0)}</b></div></div>
  <div style="display:flex;flex-direction:column;gap:10px"><h2>Señales activas</h2>${sigs || '<div class="empty">Ninguna señal activa en la última vela.</div>'}</div>
  <p class="sm muted">«Tendencia» compara el precio con su media de 200 velas. Las probabilidades se miden en todos los activos de ${CLS[c].toLowerCase()}.</p></aside>`;
}

function render() {
  themeBtn();
  $('#cls').innerHTML = [['all', 'Todo'], ['acciones', 'Acciones'], ['cripto', 'Cripto']].map(([k, n]) => `<button data-cls="${k}" aria-pressed="${S.cls === k}">${n}</button>`).join('');
  $('#tabs').innerHTML = TABS.map(([k, n]) => `<button data-tab="${k}" ${S.tab === k ? 'aria-current="page"' : ''}>${n}</button>`).join('');
  if (!D) { $('#app').innerHTML = `<div class="empty pad">No se han podido cargar los datos. Comprueba la conexión y recarga.</div>`; return; }
  const demo = D.meta.demo ? `<div class="banner"><span>●</span><span><b>Datos de demostración.</b> Son precios simulados para enseñar la interfaz. Se sustituyen solos cuando el bot se ejecute con datos reales en GitHub.</span></div>` : '';
  $('#app').innerHTML = demo + ({opps: vOpps, market: vMarket, streaks: vStreaks, rules: vRules}[S.tab])();
  const so = $('#sort'); if (so) so.value = S.sort;
  $('#drawer').innerHTML = S.asset ? vDrawer() : '';
  document.body.style.overflow = S.asset ? 'hidden' : '';
  const g = new Date(D.meta.generated);
  $('#stamp').textContent = `Actualizado el ${g.toLocaleString('es-ES', {dateStyle: 'long', timeStyle: 'short'})} · velas ${D.meta.interval} · validación con el ${Math.round(D.meta.oos * 100)} % final del historial · costes incluidos`;
}

document.addEventListener('click', e => {
  const t = e.target.closest('[data-tab],[data-cls],[data-grade],[data-asset],[data-close],#theme');
  if (!t) return;
  if (t.id === 'theme') { const n = dark() ? 'light' : 'dark'; document.documentElement.dataset.theme = n; try { localStorage.setItem('radar-theme', n) } catch (x) {} return themeBtn(); }
  if (t.dataset.tab) { e.preventDefault(); S.tab = t.dataset.tab; S.asset = null; history.replaceState(null, '', '#' + S.tab); scrollTo(0, 0); }
  else if (t.dataset.cls) S.cls = t.dataset.cls;
  else if (t.dataset.grade) S.grade = t.dataset.grade;
  else if (t.dataset.asset) S.asset = t.dataset.asset;
  else if (t.hasAttribute('data-close')) S.asset = null;
  render();
});
document.addEventListener('input', e => { if (e.target.id === 'q') { S.q = e.target.value; const p = e.target.selectionStart; render(); const n = $('#q'); n.focus(); try { n.setSelectionRange(p, p) } catch (x) {} } });
document.addEventListener('change', e => { if (e.target.id === 'sort') { S.sort = e.target.value; render(); } });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.asset) { S.asset = null; render(); } });
try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', themeBtn) } catch (x) {}
render();
load();
}
