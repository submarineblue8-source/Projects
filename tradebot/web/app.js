{
const RAW = 'https://raw.githubusercontent.com/submarineblue8-source/Projects/main/tradebot/web/data/latest.json';
const FILE = itv => itv === '1d' ? 'latest.json' : `latest_${itv}.json`;
const VIVO = 'https://raw.githubusercontent.com/submarineblue8-source/Projects/vivo/';
const MERC = 'https://raw.githubusercontent.com/submarineblue8-source/Projects/mercado/';  // todo el mercado, cada hora (rama «mercado»)  // cada 15 min (rama «vivo»)
const SOURCES = itv => [VIVO + FILE(itv), RAW.replace('latest.json', FILE(itv)), 'data/' + FILE(itv)];
const CACHE = {};
/* ---------- idioma (es / en) ---------- */
let LANG = 'en';  // la web es solo en inglés (el texto fuente sigue en español y se traduce con i18n-en.js)
const LOC = () => 'es-ES';  // la página se genera en español; el traductor convierte números y fechas
// Traducción: el texto se escribe en español y, en inglés, cada texto visible se traduce con EN (i18n-en.js).
// Las frases se reconocen aunque cambien los números, los símbolos o los nombres de los activos.
const NUM_RE = /[+\-−]?\d(?:[\d.,]*\d)?(?:\s?%)?/g;
const MES = {enero: 'January', febrero: 'February', marzo: 'March', abril: 'April', mayo: 'May', junio: 'June', julio: 'July', agosto: 'August', septiembre: 'September', octubre: 'October', noviembre: 'November', diciembre: 'December',
  ene: 'Jan', feb: 'Feb', mar: 'Mar', abr: 'Apr', may: 'May', jun: 'Jun', jul: 'Jul', ago: 'Aug', sept: 'Sep', sep: 'Sep', oct: 'Oct', nov: 'Nov', dic: 'Dec'};
const MES_RE = /(?<![\p{L}])(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|ene|feb|mar|abr|may|jun|jul|ago|sept|sep|oct|nov|dic)(?![\p{L}])\.?/gu;
// número en formato español -> inglés: 4,9 % -> 4.9% · 24.311 -> 24,311 · 29/11/2026 -> 11/29/2026 (en fechas se reordena aparte)
const enNum = v => v.replace(/[.,]/g, c => c === ',' ? '.' : ',').replace(/\s%/, '%');
let SYM_RE = null;
function setSyms(list) {
  const toks = [...new Set(list.filter(x => x && x.length >= 2))].sort((a, b) => b.length - a.length).map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  TR_MEMO && TR_MEMO.clear && TR_MEMO.clear();
  SYM_RE = toks.length ? new RegExp('(?<![\\p{L}\\d])(' + toks.join('|') + ')(?![\\p{L}\\d])', 'gu') : null;
}
const WD = {lun: 'Mon', mar: 'Tue', 'mié': 'Wed', jue: 'Thu', vie: 'Fri', 'sáb': 'Sat', dom: 'Sun'};
const SDATE_RE = /(?<![\p{L}])(lun|mar|mié|jue|vie|sáb|dom)\.?, (\d{1,2}) (ene|feb|mar|abr|may|jun|jul|ago|sept?|oct|nov|dic)\.?/gu;
// reglas para frases con nombres propios (empresas, fuentes) que no son símbolos
const EN_RE = [
  [/^en ([^:]{1,40}): (.+)$/, (m, a, b) => `in ${a}: ${tr(b)}`],
  [/^datos de (.+)$/, (m, a) => `data from ${a}`],
  [/^(.+) \(cierre de (.+)\)$/, (m, a, b) => `${tr(a)} (close ${tr(b)})`],
];
function tKey(t) {
  const vals = [];
  let k = t.replace(SDATE_RE, (m, w, d, mo) => { vals.push(['s', `${WD[w]}, ${MES[mo] || mo} ${d}`]); return '\u0001'; });
  if (SYM_RE) k = k.replace(SYM_RE, m => { vals.push(['s', m]); return '\u0001'; });
  const M_ = [];
  k = k.replace(MES_RE, (m, w) => { M_.push(MES[w.toLowerCase()] || m); return '\u0003'; });
  k = k.replace(NUM_RE, m => { vals.push(['n', m]); return '\u0002'; });
  // los valores se guardan en orden de aparición
  const order = [];
  k.replace(/[\u0001\u0002]/g, m => { order.push(m); return m; });
  let si = 0, ni = 0;
  const S_ = vals.filter(v => v[0] === 's').map(v => v[1]), N_ = vals.filter(v => v[0] === 'n').map(v => v[1]);
  return {key: k.replace(/\u0001/g, '{s}').replace(/\u0002/g, '{n}').replace(/\u0003/g, '{m}'), S_, N_, M_};
}
const TR_MEMO = new Map();
window.__trKey = t => tKey(t).key;  // para comprobar traducciones que faltan
function tr(text) {
  if (LANG !== 'en' || !text || !window.EN) return text;
  const hit = TR_MEMO.get(text);
  if (hit !== undefined) return hit;
  const res = tr0(text);
  if (TR_MEMO.size > 20000) TR_MEMO.clear();
  TR_MEMO.set(text, res);
  return res;
}
function tr0(text) {
  const lead = text.match(/^\s*/)[0], trail = text.match(/\s*$/)[0], core = text.trim();
  if (!core) return text;
  if (!/[a-záéíóúñ]/i.test(core)) return /\d[.,]\d|\d\s%/.test(core) ? lead + core.replace(NUM_RE, enNum) + trail : text;
  if (EN[core] != null) return lead + EN[core] + trail;
  const {key, S_, N_, M_} = tKey(core);
  let out = EN[key];
  if (out == null) for (const [re, fn] of EN_RE) { if (re.test(core)) return lead + core.replace(re, fn) + trail; }
  if (out == null && core.startsWith('· ')) return lead + '· ' + tr(core.slice(2)) + trail;
  if (out == null && core.includes(' · ')) return lead + core.split(' · ').map(x => tr(x)).join(' · ') + trail;
  if (out == null && /^Fuente: /.test(core)) return lead + 'Source: ' + tr(core.slice(8)).replace(/ y /g, ' and ') + trail;
  if (out == null) {
    if (!/[a-záéíóúñ]{3,}/i.test(core.replace(SYM_RE || /$^/, '').replace(MES_RE, ''))) out = key;  // solo números, símbolos o fechas
    else return text;
  }
  let si = 0, ni = 0, mi = 0;
  return lead + out.replace(/\{s(\d*)\}|\{n(\d*)\}|\{m(\d*)\}/g, (m, a, b, c) => m[1] === 's' ? (S_[a !== '' ? +a : si++] ?? '')
    : m[1] === 'n' ? enNum(N_[b !== '' ? +b : ni++] ?? '') : (M_[c !== '' ? +c : mi++] ?? '')) + trail;
}
const ATTRS = ['title', 'aria-label', 'placeholder'];
const TR_DONE = new WeakMap();
function trNode(root) {
  if (LANG !== 'en' || !root) return;
  if (root.closest && root.closest('[data-en]')) return;  // ya está en inglés
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, n => n.nodeType === 1 ? (n.hasAttribute('data-en') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP) : NodeFilter.FILTER_ACCEPT);
  const nodes = [];
  while (w.nextNode()) nodes.push(w.currentNode);
  // cada texto se traduce una sola vez: si ya es el resultado de una traducción, no se toca
  for (const n of nodes) { if (TR_DONE.get(n) === n.nodeValue) continue; const v = tr(n.nodeValue); if (v !== n.nodeValue) n.nodeValue = v; TR_DONE.set(n, v); }
  if (root.querySelectorAll) for (const el of [root, ...root.querySelectorAll('[title],[aria-label],[placeholder]')]) for (const a of ATTRS) if (el.getAttribute && el.hasAttribute(a)) {
    const cur = el.getAttribute(a), done = TR_DONE.get(el) || {};
    if (done[a] === cur) continue;
    const v = tr(cur); if (v !== cur) el.setAttribute(a, v); done[a] = v; TR_DONE.set(el, done); }
}
let TR_BUSY = false;
const trObs = typeof MutationObserver !== 'undefined' ? new MutationObserver(ms => {
  if (LANG !== 'en' || TR_BUSY) return;
  TR_BUSY = true;
  try { for (const m of ms) { if (m.type === 'characterData') trNode(m.target.parentNode); else m.addedNodes.forEach(n => n.nodeType === 1 ? trNode(n) : n.nodeType === 3 && n.parentNode && trNode(n.parentNode)); } }
  finally { TR_BUSY = false; }
}) : null;
function setLang(l) {
  LANG = l; try { localStorage.setItem('radar-lang', l); } catch (e) {}
  document.documentElement.lang = l;
  document.title = 'Quantignus · Market indicators';
  render();
  const lb = document.getElementById('lang'); if (lb) lb.textContent = l === 'en' ? 'ES' : 'EN';
  if (window.RadarCuenta) window.RadarCuenta.paint();
}
if (trObs && typeof document !== 'undefined' && document.body) trObs.observe(document.body, {childList: true, subtree: true, characterData: true});

const TRKS = {};
async function loadTrack(m) {
  const f = m === '1h' ? 'seguimiento_1h.json' : 'seguimiento.json';
  TRKS[m] = 'loading';
  const urls = [RAW.replace('latest.json', f), 'data/' + f];
  const got = await Promise.all(urls.map(u => fetch(u, {cache: 'no-store'}).then(r => r.ok ? r.json() : null).catch(() => null)));
  TRKS[m] = got.filter(Boolean).sort((a, b) => (b.actualizado > a.actualizado) - (b.actualizado < a.actualizado))[0] || null;
  render();
}
let LOADING = false;
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pct = (x, s = false, d = 1) => x == null || isNaN(x) ? '–' : (s && x > 0 ? '+' : '') + (x * 100).toFixed(d).replace('.', ',') + ' %';
const price = x => x == null ? '–' : x === 0 ? '0' : x >= 1000 ? x.toLocaleString(LOC(), {maximumFractionDigits: 0, useGrouping: 'always'}) : x >= 1 ? x.toLocaleString(LOC(), {minimumFractionDigits: 2, maximumFractionDigits: 2}) : x.toLocaleString(LOC(), {maximumSignificantDigits: 4});
const cls = x => x == null ? '' : x > 0 ? 'up' : x < 0 ? 'dn' : '';
const CLS = {acciones: 'Acciones', cripto: 'Cripto'};
// [clave, nombre, 1 = solo admin, 2 = no sale en la barra (se entra desde «Extras»)]
const TABS_ALL = [['market', 'Mercado'], ['pre', 'Apertura'], ['opps', 'Señales'], ['macro', 'Macro'], ['more', 'Extras'],
  ['rank', 'Ranking', 2], ['rules', 'Signal library', 2], ['track', 'Seguimiento', 1], ['streaks', 'Rachas', 1]];
// Pestañas internas (solo cuentas con app_metadata.role = "admin"): datos para aprender, no aportan al usuario.
const isAdmin = () => { try { return (window.RadarCuenta?.user()?.app_metadata || {}).role === 'admin'; } catch (e) { return false; } };
const TABS = new Proxy([], {get: (t, k) => { const v = TABS_ALL.filter(x => !x[2] || isAdmin()); const r = v[k]; return typeof r === 'function' ? r.bind(v) : r; }});
const I = {
  sun: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  moon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>',
  search: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/></svg>',
  x: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>'
};

let D = null;
const H0 = decodeURIComponent(location.hash.slice(1));
const S = {tab: (H0 && !H0.startsWith('a=') ? H0 : 'market'), cls: 'all', q: '', sort: 'cap', rmode: 'best', side: 'both', plazo: 'all', itv: '1d', tm: 'd', mh: '6 meses', grade: 'all', lib: 'ev', asset: H0.startsWith('a=') ? H0.slice(2) : null};
if (!TABS.some(t => t[0] === S.tab)) S.tab = 'opps';

const dark = () => true;
const themeBtn = () => { if (!$('#theme')) return; $('#theme').innerHTML = dark() ? I.sun : I.moon; $('#theme').setAttribute('aria-label', dark() ? 'Modo día' : 'Modo noche'); };

// Top 1000: se carga después del top 100 (archivo aparte) y se une a la lista de velas diarias
let EXT, RESTO, MSUM;
const getJ = u => fetch(u, {cache: 'no-store'}).then(r => r.ok ? r.json() : null).catch(() => null);
getJ(MERC + 'resumen.json').then(j => { if (j) { MSUM = j; render(); } });
async function loadExt() {
  if (EXT) return;
  EXT = 'loading';
  EXT = (await getJ(MERC + 'ampliado.json')) || (await getJ(VIVO + 'ampliado.json')) || null;
  mergeExt();
}
// Resto del mercado (acciones del puesto 1001 en adelante): datos de la lista; la ficha completa se pide al abrirla
async function loadResto() {
  if (RESTO) return;
  RESTO = 'loading';
  if (!EXT) loadExt();
  RESTO = (await getJ(MERC + 'resto.json')) || null;
  if (RESTO) RESTO.assets.forEach(a => { a.ext = true; a.resto = true; });
  mergeExt();
}
const DET = {};
// ---------- Buscador de todo el mercado (cualquier plan): índice ligero con símbolo, nombre, clase y puesto ----------
let IDX;
const CL = {a: 'acciones', c: 'cripto'};
function loadIdx() { IDX ||= getJ(MERC + 'buscar.json').then(j => j ? j.a : []); return IDX; }
function searchIdx(list, q) {
  q = q.trim().toLowerCase(); if (!q) return [];
  const out = [];
  for (const r of list) {
    const sym = r[1].toLowerCase(), name = r[2].toLowerCase();
    let sc = sym === q ? 0 : sym.startsWith(q) ? 1 : (' ' + name).includes(' ' + q) ? 2 : name.includes(q) ? 3 : sym.includes(q) ? 4 : -1;
    if (sc >= 0) out.push([sc, r[3] || 9999, r]);
  }
  out.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  return out.slice(0, 40).map(x => x[2]);
}
const SR = {open: false, q: '', res: []};
function openSearch(q = '') {
  SR.open = true; SR.q = q; loadIdx().then(() => { runSearch(); });
  paintSearch(); setTimeout(() => { const n = $('#srchq'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 30);
}
async function runSearch() {
  const list = await loadIdx();
  // también lo ya cargado (por si el índice aún no existe o va con retraso)
  const extra = D && D.assets ? D.assets.map(a => [a.clase[0], a.symbol, a.name || a.symbol, a.rank]) : [];
  const seen = new Set(); const all = [];
  for (const r of [...extra, ...list]) { const k = r[0] + '|' + r[1]; if (!seen.has(k)) { seen.add(k); all.push(r); } }
  SR.res = searchIdx(all, SR.q); paintSearch(true);
}
function paintSearch(onlyList) {
  let box = $('#srch');
  if (!SR.open) { if (box) box.remove(); return; }
  if (!box) { box = document.createElement('div'); box.id = 'srch'; document.body.appendChild(box); onlyList = false; }
  const lockOf = r => { const rk = r[3] || 9999; return rk > LIM().top ? (rk > 100 ? 'Elite' : 'Pro') : ''; };
  const rows = SR.res.map(r => { const lk2 = lockOf(r); return `<button class="sr" data-sr="${CL[r[0]]}|${esc(r[1])}|${r[3] || 9999}|${esc(r[2])}"><b class="sym">${esc(r[1])}</b><span class="nm">${esc(r[2])}</span><span class="xs muted">${r[0] === 'c' ? 'Crypto' : 'Stock'} · #${(r[3] || 0).toLocaleString('en-US')}</span>${lk2 ? `<span class="tag">${lk2}</span>` : ''}</button>`; }).join('');
  const list = SR.q.trim() ? (rows || `<p class="sm muted pad">No stock or cryptocurrency matches “${esc(SR.q)}”. Try the ticker (e.g. AAPL, BTC) or part of the name.</p>`) : `<p class="sm muted pad">Type a ticker or a company name. Every US-listed stock and ~600 cryptocurrencies.</p>`;
  if (onlyList && $('#srchl')) { $('#srchl').innerHTML = list; return; }
  box.innerHTML = `<div class="scrim" data-srclose></div><div class="srbox" role="dialog" aria-modal="true" aria-label="Search"><label class="search">${I.search}<input id="srchq" type="search" placeholder="Search ticker or name" value="${esc(SR.q)}" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="Search ticker or name"></label><button class="icon" data-srclose aria-label="Close">${I.x}</button><div id="srchl" class="srl">${list}</div></div>`;
}
async function openFromSearch(c, s, rank, name) {
  SR.open = false; paintSearch();
  if (S.itv !== '1d' && !asset(c, s)) { S.itv = '1d'; }
  let a = asset(c, s);
  const ok = rank <= LIM().top || LIM().top >= 1000;
  if (!a && ok && LIM().top >= 1000) {
    if (c === 'acciones' && rank > 1000) { if (!RESTO) loadResto(); }
    else { await loadExt(); a = asset(c, s); }
  }
  if (!a) { a = {clase: c, symbol: s, name, rank, ext: rank > 100, resto: c === 'acciones' && rank > 1000, signals: [], spark: [], stub: true}; D.assets.push(a); }
  S.asset = c + '|' + s; render();
}
async function loadFull(a) {
  if (!a || !a.resto || a._full) return;
  const k = /^[A-Za-z]/.test(a.symbol) ? a.symbol[0].toUpperCase() : '_';
  DET[k] ||= getJ(MERC + 'det/acciones/' + k + '.json');
  const js = await DET[k];
  const f = js && js.assets.find(x => x.symbol === a.symbol);
  if (f) { const rank = a.rank; Object.assign(a, f, {ext: true, resto: true, _full: true, rank}); if (S.asset === a.clase + '|' + a.symbol) render(); }
}
function mergeExt() {
  const X = CACHE['1d'];
  const ext = EXT && EXT !== 'loading' ? EXT : null, rest = RESTO && RESTO !== 'loading' ? RESTO : null;
  if (!(ext || rest) || !X || X === 'loading' || (X._ext === ext && X._rest === rest)) return;
  const have = new Set(X.assets.filter(a => !a.ext).map(a => a.clase + '|' + a.symbol));
  const more = [...(ext ? ext.assets : []), ...(rest ? rest.assets : [])].filter(a => !have.has(a.clase + '|' + a.symbol) && !(have.add(a.clase + '|' + a.symbol), false));
  X.assets = X.assets.filter(a => !a.ext).concat(more);
  X.opportunities = (X.opportunities || []).filter(o => !o.ext).concat([...(ext ? ext.opportunities || [] : []), ...(rest ? rest.opportunities || [] : [])].map(o => ({...o, ext: true})));
  for (const c of ['acciones', 'cripto']) {
    const list = X.assets.filter(a => a.clase === c);
    list.sort((a, b) => (b.cap || 0) - (a.cap || 0)).forEach((a, k) => a.rank = k + 1);
  }
  X._ext = ext; X._rest = rest;
  setSyms([...X.assets.map(a => a.symbol), ...(SYM_LIST || [])]);
  if (D === X) render();
}
async function fetchItv(itv) {
  const got = await Promise.all(SOURCES(itv).map(u => fetch(u, {cache: 'no-store'}).then(r => r.ok ? r.json() : null).catch(() => null)));
  const ok = got.filter(Boolean).sort((a, b) => (b.meta.generated > a.meta.generated) - (b.meta.generated < a.meta.generated) || (a.meta.demo - b.meta.demo));
  const X = ok[0] || null;
  if (X) {
    X.info = Object.fromEntries(X.ruleInfo.map(r => [r.id, r]));
    X.byRule = {};
    for (const r of X.rules) (X.byRule[r.clase + '|' + r.regla] ||= []).push(r);
    for (const c of ['acciones', 'cripto']) {
      const list = X.assets.filter(a => a.clase === c);
      if (list.some(a => a.cap > 0)) list.sort((a, b) => (b.cap || 0) - (a.cap || 0));
      list.forEach((a, k) => a.rank = k + 1);
    }
  }
  if (X) setSyms([...X.assets.map(a => a.symbol), ...X.assets.map(a => a.name), ...(SYM_LIST || [])]);
  if (X && itv === '1d') setTimeout(() => { if (EXT && EXT !== 'loading') { X._ext = null; mergeExt(); } else loadExt(); }, 0);
  return X;
}
let SYM_LIST = [];
async function ensureItv(itv) {
  if (CACHE[itv] !== undefined) return;
  CACHE[itv] = 'loading';
  CACHE[itv] = await fetchItv(itv);
  render();
}
// Cada 5 minutos: si hay indicadores nuevos (se recalculan cada 15 min), se cargan sin recargar la página
async function refreshData() {
  if (document.hidden) return;
  if (AP !== undefined) loadAP();
  for (const itv of ['1d', '1h']) {
    const old = CACHE[itv];
    if (!old || old === 'loading') continue;
    const X = await fetchItv(itv);
    if (X && X.meta.generated > old.meta.generated) {
      CACHE[itv] = X;
      if (S.itv === itv) D = X;
      if (!(CH && CH.drag)) render();
    }
  }
}
setInterval(refreshData, 5 * 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshData(); });

async function load() {
  if (CACHE[S.itv] !== undefined && CACHE[S.itv] !== 'loading') { D = CACHE[S.itv]; return render(); }
  LOADING = true; render();
  D = await fetchItv(S.itv);
  CACHE[S.itv] = D;
  LOADING = false;
  if (MAC === undefined) loadMacro();
  if (AP === undefined) loadAP();
  ensureItv('1d'); ensureItv('1h');
  render();
  if (!LIVE) pollLive();
}

const HL = (c, h) => (D && D.meta.hlabels && D.meta.hlabels[c] && D.meta.hlabels[c][h]) || `${h} vela${h > 1 ? 's' : ''}`;
const PL = () => D && D.meta.hlabels ? [...new Set(Object.values(D.meta.hlabels).flatMap(o => Object.values(o)))] : [];
const plazoChips = () => `<div class="chips" role="group" aria-label="Plazo"><span class="sm muted" style="align-self:center">⏱ Plazo:</span>${[['all', 'Todos'], ...PL().map(l => [l, l])].map(([k, n]) => `<button class="chip" data-plazo="${esc(k)}" aria-pressed="${S.plazo === k}">${esc(n)}</button>`).join('')}</div>`;
const U = () => S.itv === '1h' ? {r1: 'última hora', r5: '5 h', r20: '20 h', unit: 'horas'} : {r1: 'último día', r5: '5 días', r20: '20 días', unit: 'días'};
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
    <div style="position:absolute;left:${X(v[0])};right:calc(100% - ${X(v[4])});top:14px;height:10px;border-radius:99px;background:${isAbs ? 'var(--pinkbg)' : v[2] >= 0 ? 'var(--upbg)' : 'var(--dnbg)'}"></div>
    <div style="position:absolute;left:${X(v[1])};right:calc(100% - ${X(v[3])});top:12px;height:14px;border-radius:99px;background:${isAbs ? 'var(--pink)' : v[2] >= 0 ? 'var(--up)' : 'var(--dn)'};opacity:.85"></div>
    ${isAbs ? '' : `<div style="position:absolute;left:${X(0)};top:4px;bottom:4px;width:1.5px;background:var(--dn);opacity:.7"></div>`}
    <div style="position:absolute;left:${X(v[2])};top:9px;width:4px;height:20px;margin-left:-2px;border-radius:2px;background:var(--bg);box-shadow:0 0 0 1.5px var(--ink)"></div>
  </div><div class="row between mono sm muted"><span>${pct(v[0], !isAbs)}</span><span>${pct(v[1], !isAbs)} a ${pct(v[3], !isAbs)}</span><span>${pct(v[4], !isAbs)}</span></div></div>`;
}
const pbar = (lab, v, base, c = '') => `<div class="pb"><span class="muted">${lab}</span><div class="t"><i class="${base ? 'base' : c}" style="width:${(v || 0) * 100}%"></i></div><span class="v mono">${pct(v, false, 0)}</span></div>`;
const asset = (c, s) => D.assets.find(a => a.clase === c && a.symbol === s);
const nf = (x, d = 1) => x == null || isNaN(x) ? '–' : Number(x).toLocaleString(LOC(), {maximumFractionDigits: d, useGrouping: 'always'});
const pos = (i, k = 'sma200') => i.close == null || i[k] == null ? '' : ` · precio ${i.close > i[k] ? 'sobre' : 'bajo'} la ${k.toUpperCase()}`;
const streakTxt = i => i.streak == null ? '–' : i.streak === 0 ? 'Última vela sin cambio' : `Racha actual: ${Math.abs(i.streak)} vela${Math.abs(i.streak) > 1 ? 's' : ''} ${i.streak > 0 ? 'verde' : 'roja'}${Math.abs(i.streak) > 1 ? 's' : ''} seguida${Math.abs(i.streak) > 1 ? 's' : ''}`;
const NOW = {
  rsi2_sobreventa_tendencia: i => `RSI(2) = ${nf(i.rsi2)} · se activa por debajo de 10${pos(i)}`,
  rsi2_sobrecompra_bajista: i => `RSI(2) = ${nf(i.rsi2)} · se activa por encima de 90${pos(i)}`,
  rsi14_bajo_30: i => `RSI(14) = ${nf(i.rsi14)} · se activa por debajo de 30`,
  rsi14_alto_70: i => `RSI(14) = ${nf(i.rsi14)} · se activa por encima de 70`,
  bajo_banda_bollinger: i => `Precio ${price(i.close)} · banda inferior ${price(i.bb_dn)}${pos(i)}`,
  caida_10_en_5: i => `Últimas 5 velas: ${pct(i.ret5, true)} · se activa por debajo de −10 %`,
  subida_10_en_5: i => `Últimas 5 velas: ${pct(i.ret5, true)} · se activa por encima de +10 %`,
  mes_muy_malo: i => `Últimas 20 velas: ${pct(i.ret20, true)} · se activa por debajo de −15 %`,
  racha_roja_3: streakTxt, racha_roja_5: streakTxt, racha_verde_5: streakTxt, racha_roja_3_tendencia: i => streakTxt(i) + pos(i),
  cerca_maximo_52: i => `A ${pct(i.near_hi == null ? null : 1 - i.near_hi)} del máximo anual (${price(i.hi_52)}) · se activa a menos del 2 %`,
  minimo_52: i => `Mínimo anual ${price(i.lo_52)} · precio ${price(i.close)}`,
  momentum_12_1: i => `Rentabilidad 12-1 meses: ${pct(i.mom_12_1, true)} · se activa por encima de +10 %${pos(i)}`,
  cruce_dorado: i => `SMA50 ${price(i.sma50)} · SMA200 ${price(i.sma200)} · solo el día del cruce`,
  cruce_muerte: i => `SMA50 ${price(i.sma50)} · SMA200 ${price(i.sma200)} · solo el día del cruce`,
  rotura_banda_superior: i => `Precio ${price(i.close)} · banda superior ${price(i.bb_up)}`,
  volumen_alto_subida: i => `Volumen: ${nf(i.vol_z)} desviaciones sobre lo normal · se activa por encima de 2,5`,
  volumen_alto_caida: i => `Volumen: ${nf(i.vol_z)} desviaciones sobre lo normal · se activa por encima de 2,5`,
  hueco_bajista_tendencia: i => `Hueco de apertura: ${pct(i.gap, true)} · se activa por debajo de −3 %${pos(i)}`,
  movimiento_extremo: i => `Última vela: ${nf(i.move_atr)} veces el ATR · se activa por encima de 3`,
  compresion_volatilidad: i => `Volatilidad en el percentil ${nf(i.atr_pct_rank == null ? null : i.atr_pct_rank * 100, 0)} de 6 meses · se activa por debajo de 10`,
  tsmom_12m_pos: i => `Últimos 12 meses: ${pct(i.mom_12m, true)}`,
  tsmom_12m_neg: i => `Últimos 12 meses: ${pct(i.mom_12m, true)}`,
  tsmom_3m_pos: i => `Últimos 3 meses: ${pct(i.mom_3m, true)}${pos(i)}`,
  donchian20_rotura: i => `Cierre ${price(i.close)} · máximo de las 20 velas anteriores ${price(i.dc20_hi)}`,
  donchian55_rotura: i => `Cierre ${price(i.close)} · máximo de las 55 velas anteriores ${price(i.dc55_hi)}`,
  donchian20_perdida: i => `Cierre ${price(i.close)} · mínimo de las 20 velas anteriores ${price(i.dc20_lo)}`,
  adx_alcista: i => `ADX ${nf(i.adx, 0)} · +DI ${nf(i.pdi, 0)} / −DI ${nf(i.mdi, 0)} · se activa con ADX > 25`,
  adx_bajista: i => `ADX ${nf(i.adx, 0)} · +DI ${nf(i.pdi, 0)} / −DI ${nf(i.mdi, 0)} · se activa con ADX > 25`,
  macd_cruce_alcista: i => `MACD ${nf(i.macd, 3)} · señal ${nf(i.macd_sig, 3)} · solo el día del cruce`,
  macd_cruce_bajista: i => `MACD ${nf(i.macd, 3)} · señal ${nf(i.macd_sig, 3)} · solo el día del cruce`,
  medias_alineadas_alcistas: i => `EMA20 ${en(price(i.ema20))}, EMA50 ${en(price(i.ema50))}, EMA200 ${en(price(i.ema200))}`,
  medias_alineadas_bajistas: i => `EMA20 ${en(price(i.ema20))}, EMA50 ${en(price(i.ema50))}, EMA200 ${en(price(i.ema200))}`,
  supertrend_alcista: i => `SuperTrend ahora ${i.st_dir > 0 ? 'alcista' : 'bajista'} · solo el día del giro`,
  supertrend_bajista: i => `SuperTrend ahora ${i.st_dir > 0 ? 'alcista' : 'bajista'} · solo el día del giro`,
  ichimoku_sobre_nube: i => `Nube entre ${price(Math.min(i.ichi_a, i.ichi_b))} y ${price(Math.max(i.ichi_a, i.ichi_b))} · Tenkan ${price(i.tenkan)} / Kijun ${price(i.kijun)}`,
  ichimoku_bajo_nube: i => `Nube entre ${price(Math.min(i.ichi_a, i.ichi_b))} y ${price(Math.max(i.ichi_a, i.ichi_b))} · Tenkan ${price(i.tenkan)} / Kijun ${price(i.kijun)}`,
  aroon_alcista: i => `Aroon arriba ${nf(i.aroon_up, 0)} / abajo ${nf(i.aroon_dn, 0)}`,
  maximos_crecientes: i => i.hh_hl ? 'Máximos y mínimos de 20 velas crecientes' : i.lh_ll ? 'Máximos y mínimos decrecientes' : 'Sin patrón claro de máximos y mínimos',
  minimos_decrecientes: i => i.lh_ll ? 'Máximos y mínimos de 20 velas decrecientes' : i.hh_hl ? 'Máximos y mínimos crecientes' : 'Sin patrón claro de máximos y mínimos',
  swing_largo: i => `Precio ${i.close > i.sma200 ? 'sobre' : 'bajo'} la SMA200 · 3 meses ${pct(i.mom_3m, true)} · 12 meses ${pct(i.mom_12m, true)} · RSI(2) ${nf(i.rsi2, 0)} · ${streakTxt(i).toLowerCase()}`,
  swing_corto: i => `Precio ${i.close > i.sma200 ? 'sobre' : 'bajo'} la SMA200 · 3 meses ${pct(i.mom_3m, true)} · 12 meses ${pct(i.mom_12m, true)} · RSI(2) ${nf(i.rsi2, 0)} · ${streakTxt(i).toLowerCase()}`,
  rotura_con_volumen: i => `Máximo de 20 velas ${price(i.dc20_hi)} · volumen ${nf(i.vol_z)} σ · OBV ${i.obv > i.obv_ma ? 'sobre' : 'bajo'} su media`,
};

const FAMC = {Divergencias: 'violet', Macro: 'teal', Sentimiento: 'pink', Swing: 'green', Tendencia: 'blue', Impulso: 'violet', 'Reversión': 'orange', Rachas: 'amber', Volumen: 'teal', Volatilidad: 'amber'};
const famTag = f => `<span class="tag c-${FAMC[f] || 'blue'}">${esc(f)}</span>`;
const mix = (v, p) => `color-mix(in srgb,var(--${v}) ${p}%,transparent)`;
function meter(o) {
  const P = x => Math.max(0, Math.min(100, (x - o.min) / (o.max - o.min) * 100));
  let prev = o.min;
  const segs = o.zones.map(([to, c]) => { const w = P(to) - P(prev); prev = to; return `<i style="width:${w}%;background:${c}"></i>`; }).join('');
  return `<div class="meter"><div class="mh"><span class="ml">${o.label}</span><b class="mv" style="color:${o.color || 'var(--ink)'}">${o.valTxt}</b></div>
  <div class="mt" role="img" aria-label="${esc(o.label)}: ${esc(String(o.valTxt))}">${segs}${o.val == null || isNaN(o.val) ? '' : `<u style="left:${P(o.val)}%"></u>`}</div>
  <div class="mk" aria-hidden="true">${o.ticks.map(t => `<span style="left:${P(t[0])}%">${t[1]}</span>`).join('')}</div>
  ${o.extra || ''}<p class="me">${o.explain}</p></div>`;
}
function keyMeters(a) {
  const i = a.ind || {}, out = [];
  if (i.rsi14 != null) { const r = i.rsi14;
    out.push(meter({label: 'RSI (14) · fuerza reciente', min: 0, max: 100, val: r, valTxt: nf(r, 0), color: r < 30 ? 'var(--up)' : r > 70 ? 'var(--dn)' : 'var(--ink)',
      zones: [[30, mix('up', 55)], [70, 'var(--sub)'], [100, mix('dn', 55)]], ticks: [[0, '0'], [30, '30'], [70, '70'], [100, '100']],
      explain: r < 30 ? '<b>Sobreventa.</b> Ha caído mucho en poco tiempo; a veces anticipa un rebote.' : r > 70 ? '<b>Sobrecompra.</b> Ha subido mucho; puede ser fuerza o agotamiento.' : '<b>Zona neutral.</b> Ni ha caído ni ha subido en exceso.'})); }
  if (i.adx != null) { const d = i.pdi + i.mdi || 1;
    out.push(meter({label: 'ADX · fuerza de la tendencia', min: 0, max: 60, val: i.adx, valTxt: nf(i.adx, 0), color: i.adx > 25 ? 'var(--blue)' : 'var(--muted)',
      zones: [[20, 'var(--sub)'], [25, mix('amber', 45)], [60, mix('blue', 55)]], ticks: [[0, '0'], [20, '20'], [25, '25'], [60, '60']],
      extra: `<div class="split" title="+DI frente a −DI"><i style="width:${i.pdi / d * 100}%"></i><i style="width:${i.mdi / d * 100}%"></i></div><div class="row between xs"><span class="up">Compradores +DI ${nf(i.pdi, 0)}</span><span class="dn">Vendedores −DI ${nf(i.mdi, 0)}</span></div>`,
      explain: (i.adx > 25 ? '<b>Tendencia fuerte</b>' : i.adx < 20 ? '<b>Sin tendencia clara</b> (mercado lateral)' : '<b>Tendencia formándose</b>') + `, dominan ${i.pdi > i.mdi ? 'los compradores' : 'los vendedores'}.`})); }
  if (i.macd != null && i.close) { const h = (i.macd - i.macd_sig) / i.close * 100, m = Math.max(Math.abs(h) * 1.6, .5);
    out.push(meter({label: 'MACD · impulso', min: -m, max: m, val: h, valTxt: (h > 0 ? '+' : '') + nf(h, 2) + ' %', color: h > 0 ? 'var(--up)' : 'var(--dn)',
      zones: [[0, mix('dn', 45)], [m, mix('up', 45)]], ticks: [[-m, 'bajista'], [0, '0'], [m, 'alcista']],
      explain: h > 0 ? '<b>Impulso al alza:</b> la media rápida va por delante de la lenta.' : '<b>Impulso a la baja:</b> la media rápida va por detrás de la lenta.'})); }
  if (i.bb_up != null && i.bb_dn != null) { const b = (i.close - i.bb_dn) / ((i.bb_up - i.bb_dn) || 1);
    out.push(meter({label: 'Bandas de Bollinger · posición', min: -.25, max: 1.25, val: b, valTxt: b < 0 ? 'Bajo la banda' : b > 1 ? 'Sobre la banda' : nf(b * 100, 0) + ' %', color: b < 0 ? 'var(--up)' : b > 1 ? 'var(--dn)' : 'var(--ink)',
      zones: [[0, mix('up', 50)], [.5, mix('up', 15)], [1, mix('dn', 15)], [1.25, mix('dn', 50)]], ticks: [[-.25, 'muy bajo'], [.5, 'media'], [1.25, 'muy alto']],
      explain: b < 0 ? '<b>Precio por debajo de lo habitual</b> (más de 2 desviaciones bajo su media).' : b > 1 ? '<b>Precio por encima de lo habitual</b>: estirado respecto a su media de 20 velas.' : `<b>Dentro de su rango normal</b>, en la ${b > .5 ? 'mitad alta' : 'mitad baja'}.`})); }
  if (i.hi_52 != null && i.lo_52 != null && i.hi_52 > i.lo_52) { const r = (i.close - i.lo_52) / (i.hi_52 - i.lo_52);
    out.push(meter({label: 'Rango del último año', min: 0, max: 1, val: r, valTxt: `${pct(i.close / i.hi_52 - 1, true, 0)} del máx.`, color: r > .8 ? 'var(--up)' : r < .2 ? 'var(--dn)' : 'var(--ink)',
      zones: [[.2, mix('dn', 45)], [.5, mix('dn', 15)], [.8, mix('up', 15)], [1, mix('up', 45)]], ticks: [[0, price(i.lo_52)], [1, price(i.hi_52)]],
      explain: r > .9 ? '<b>Cerca del máximo anual:</b> históricamente, señal de fuerza.' : r < .1 ? '<b>Cerca del mínimo anual:</b> debilidad persistente.' : `A <b>${nf(r * 100, 0)} %</b> del camino entre el mínimo y el máximo del año.`})); }
  for (const [k, lab, lim] of [['mom_3m', 'Rentabilidad 3 meses', .5], ['mom_12m', 'Rentabilidad 12 meses', 1]]) if (i[k] != null) { const v = i[k];
    out.push(meter({label: lab, min: -lim, max: lim, val: v, valTxt: pct(v, true, 1), color: v > 0 ? 'var(--up)' : 'var(--dn)',
      zones: [[0, mix('dn', 40)], [lim, mix('up', 40)]], ticks: [[-lim, pct(-lim, false, 0)], [0, '0'], [lim, '+' + pct(lim, false, 0)]],
      explain: v > 0 ? 'Ha subido en este periodo: <b>momentum positivo</b>, que suele persistir.' : 'Ha bajado en este periodo: <b>momentum negativo</b>.'})); }
  if (i.atr_pct_rank != null) { const v = i.atr_pct_rank * 100;
    out.push(meter({label: 'Volatilidad frente a 6 meses', min: 0, max: 100, val: v, valTxt: 'percentil ' + nf(v, 0), color: v < 10 || v > 90 ? 'var(--pink)' : 'var(--ink)',
      zones: [[10, mix('pink', 45)], [90, 'var(--sub)'], [100, mix('pink', 45)]], ticks: [[0, 'calma'], [50, 'normal'], [100, 'agitado']],
      explain: v < 10 ? '<b>Muy tranquila:</b> los periodos de calma suelen seguir tranquilos a corto plazo.' : v > 90 ? '<b>Muy agitada:</b> tras grandes movimientos suelen venir más.' : 'Volatilidad <b>normal</b> para este activo.'})); }
  if (i.vol_z != null) { const v = i.vol_z;
    out.push(meter({label: 'Volumen de la última vela', min: -3, max: 4, val: v, valTxt: (v > 0 ? '+' : '') + nf(v, 1) + ' σ', color: v > 2.5 ? 'var(--teal)' : 'var(--ink)',
      zones: [[-1, mix('teal', 10)], [2.5, 'var(--sub)'], [4, mix('teal', 55)]], ticks: [[-3, 'bajo'], [0, 'normal'], [4, 'muy alto']],
      explain: v > 2.5 ? '<b>Volumen muy alto:</b> hay mucho interés; da más peso al movimiento.' : v < -1 ? '<b>Volumen bajo:</b> poco interés en esta vela.' : 'Volumen <b>normal</b>.'})); }
  return out.join('');
}
function trendGauge(t) {
  const r = 80, cx = 100, cy = 96, P = a => [cx + r * Math.cos(Math.PI * a / 180), cy - r * Math.sin(Math.PI * a / 180)];
  const arc = (a0, a1, c) => { const [x0, y0] = P(a0), [x1, y1] = P(a1); return `<path d="M${x0.toFixed(1)} ${y0.toFixed(1)} A${r} ${r} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}" stroke="${c}" stroke-width="16" fill="none"/>`; };
  const cols = ['var(--dn)', 'color-mix(in srgb,var(--dn) 50%,var(--amber))', 'var(--amber)', 'color-mix(in srgb,var(--up) 50%,var(--amber))', 'var(--up)'];
  const segs = cols.map((c, k) => arc(180 - k * 36 - (k ? 1.5 : 0), 180 - (k + 1) * 36 + (k < 4 ? 1.5 : 0), c)).join('');
  const a = 180 - ((t.score + t.n) / (2 * t.n || 1)) * 180, [nx, ny] = [cx + (r - 24) * Math.cos(Math.PI * a / 180), cy - (r - 24) * Math.sin(Math.PI * a / 180)];
  const col = t.score > 0 ? 'var(--up)' : t.score < 0 ? 'var(--dn)' : 'var(--amber)';
  return `<div class="gauge"><svg viewBox="0 0 200 112" role="img" aria-label="Tendencia ${esc(t.label)}">${segs}<line x1="${cx}" y1="${cy}" x2="${nx.toFixed(1)}" y2="${ny.toFixed(1)}" stroke="var(--ink)" stroke-width="4" stroke-linecap="round"/><circle cx="${cx}" cy="${cy}" r="7" fill="var(--ink)"/>
  <text x="14" y="110" font-size="10" fill="var(--muted)">Bajista</text><text x="186" y="110" font-size="10" fill="var(--muted)" text-anchor="end">Alcista</text></svg>
  <div class="glab" style="color:${col}">${esc(t.label)}</div></div>`;
}
function bigChart(v, i) {
  if (!v || v.length < 2) return '';
  const w = 300, h = 120, mn = Math.min(...v, i && i.sma200 && i.sma200 < Math.min(...v) * .85 ? Infinity : (i && i.sma200) || Infinity), mx = Math.max(...v, i && i.sma200 && i.sma200 > Math.max(...v) * 1.15 ? -Infinity : (i && i.sma200) || -Infinity), r = mx - mn || 1;
  const Y = y => (h - (y - mn) / r * h).toFixed(2), pts = v.map((y, k) => `${(k / (v.length - 1) * w).toFixed(2)},${Y(y)}`);
  const up = v.at(-1) >= v[0], col = up ? 'var(--up)' : 'var(--dn)', id = 'g' + Math.random().toString(36).slice(2, 7);
  const sma = i && i.sma200 && i.sma200 >= mn && i.sma200 <= mx ? `<line x1="0" x2="${w}" y1="${Y(i.sma200)}" y2="${Y(i.sma200)}" stroke="var(--blue)" stroke-width="1.2" stroke-dasharray="4 4" vector-effect="non-scaling-stroke"/>` : '';
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true" style="width:100%;height:100%;display:block"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".28"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>
  <polygon points="0,${h} ${pts.join(' ')} ${w},${h}" fill="url(#${id})"/>${sma}<polyline points="${pts.join(' ')}" fill="none" stroke="${col}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>`;
}
const ORDER = {Validada: 0, Prometedora: 1, 'Sin evidencia': 2, 'Pocos datos': 3};
const bestRow = (c, id, pl = 'all') => (D.byRule[c + '|' + id] || []).filter(r => pl === 'all' || HL(c, r.h) === pl).slice().sort((x, y) => ORDER[x.nota] - ORDER[y.nota] || Math.abs(y.edge_OOS || 0) - Math.abs(x.edge_OOS || 0))[0];
const FAMS = ['Régimen BTC', 'Divergencias', 'Macro', 'Sentimiento', 'Swing', 'Tendencia', 'Impulso', 'Reversión', 'Rachas', 'Volumen', 'Volatilidad'];
function trendCard(t, v) {
  if (!t) return '';
  const up = t.items.filter(x => x.state > 0).length, dn = t.items.filter(x => x.state < 0).length;
  const opp = v && v.d !== 'W' && ((v.d === 'L' && t.score < 0) || (v.d === 'S' && t.score > 0));
  return `<div class="card" style="gap:14px"><div class="row between"><h2>Tendencia</h2><span class="sm muted">${up} alcistas · ${dn} bajistas · ${t.n - up - dn} neutral${t.n - up - dn === 1 ? '' : 'es'}</span></div>
  ${trendGauge(t)}
  <p class="sm muted" style="text-align:center">Resumen de ${t.n} indicadores de tendencia. Describe la situación actual; no es una predicción.</p>
  ${opp ? `<div class="banner" style="background:var(--bluebg);color:var(--ink)"><p><b>¿Por qué ${v.d === 'L' ? 'sesgo alcista con tendencia bajista' : 'sesgo bajista con tendencia alcista'}?</b> La tendencia describe lo que ha pasado; el sesgo, lo que pasó después en situaciones parecidas. En estos activos, ${v.d === 'L' ? 'tras caídas así el precio tendió a rebotar' : 'tras subidas así el precio tendió a corregir'} (la idea clásica de ir contra el miedo o la euforia). Es una lectura a contracorriente: ${v.d === 'L' ? 'si la caída continúa, la señal falla' : 'si la subida continúa, la señal falla'}.</p></div>` : ''}
  <div class="tgrid">${t.items.map(x => `<div class="tli"><span class="ic ${x.state > 0 ? 'up' : x.state < 0 ? 'dn' : 'nt'}" aria-label="${x.state > 0 ? 'alcista' : x.state < 0 ? 'bajista' : 'neutral'}">${x.state > 0 ? '↑' : x.state < 0 ? '↓' : '–'}</span><span><b>${esc(x.label)}</b><br><span class="sm muted">${esc(x.detail)}</span></span></div>`).join('')}</div></div>`;
}
function ruleRow(c, a, info) {
  const on = a.signals.includes(info.id), b = bestRow(c, info.id), st = a.rs && a.rs[info.id], isAbs = info.metric === 'abs';
  const now = NOW[info.id] ? NOW[info.id](a.ind || {}) : '';
  return `<div class="rr ${on ? 'on' : ''}"><div class="row between wrapr" style="align-items:flex-start"><b>${esc(info.name)}</b><span class="tag ${on ? 'act' : ''}">${on ? 'Activa' : 'No activa'}</span></div>
  ${now ? `<p class="sm mono-ish">${esc(now)}</p>` : ''}
  <p class="sm muted">${esc(info.why)}</p>
  ${b ? `<div class="row wrapr sm" style="gap:6px 10px"><span class="tag ${esc(b.nota)}">${esc(b.nota)}</span><span class="muted">${isAbs ? `Movimiento medio en ${HL(c, b.h)}: ${pct(b.mean_OOS)}` : `Tras la señal, subió el ${pct(b.win_OOS, false, 0)} de las veces en ${HL(c, b.h)} (normal ${pct(b.base_win_OOS, false, 0)})`}</span></div>` : ''}
  ${st && !isAbs ? `<p class="sm muted">En ${esc(a.symbol)}: subió el ${pct(st[1], false, 0)} de ${st[0]} veces, media ${pct(st[2], true)}</p>` : ''}
  <p class="xs muted">Fuente: ${esc(info.source)}</p></div>`;
}


function concBanner() {
  const out = [];
  for (const c of ['acciones', 'cripto']) {
    if (!inCls(c)) continue;
    const L = D.assets.filter(a => a.clase === c && !a.bad), cnt = {};
    for (const a of L) { const v = verdict(a); if (v.d === 'W') continue; const k = v.d + '|' + HL(c, v.b.h); cnt[k] = (cnt[k] || 0) + 1; }
    const top = Object.entries(cnt).sort((x, y) => y[1] - x[1])[0];
    if (top && top[1] >= 10 && top[1] / L.length >= .3) {
      const [d, pl] = top[0].split('|');
      out.push(`${top[1].toLocaleString('en-US')} of ${L.length.toLocaleString('en-US')} ${c === 'cripto' ? 'cryptocurrencies' : 'stocks'} lean ${d === 'L' ? 'bullish' : 'bearish'} over ${tr(pl)}`);
    }
  }
  if (!out.length) return '';
  return `<div class="warnbox" data-en><b>${out.join(', and ')}.</b> They mostly react to the same market move, so several of them together behave like one position, not many.</div>`;
}
const fgCol = v => v == null ? 'var(--muted)' : v < 25 ? 'var(--dn)' : v < 45 ? 'var(--orange)' : v <= 55 ? 'var(--amber)' : v <= 75 ? 'var(--teal)' : 'var(--up)';
function sentCard() {
  const M = D.meta.sentimiento; if (!M) return '';
  const cell = (title, val, sub, col, pctv, src) => `<div class="kpi" style="gap:6px"><span class="muted xs">${title}</span><b style="color:${col}">${val}</b>${pctv != null ? `<div class="fgbar"><i style="left:${Math.max(0, Math.min(100, pctv))}%"></i></div>` : ''}<span class="xs muted">${sub}</span>${src ? `<span class="xs muted" style="opacity:.75">${src}</span>` : ''}</div>`;
  const cells = [];
  const fc = M.fng_cripto, fa = M.fng_acciones, vx = M.vix, am = M.amplitud || {};
  if (inCls('cripto') && fc) cells.push(cell('Miedo y codicia · cripto', Math.round(fc.valor), fc.etiqueta, fgCol(fc.valor), fc.valor, `alternative.me · ${new Date(fc.fecha).toLocaleDateString(LOC())}`));
  if (inCls('acciones') && fa) cells.push(cell('Miedo y codicia · bolsa', Math.round(fa.valor), fa.etiqueta, fgCol(fa.valor), fa.valor, `CNN · ${new Date(fa.fecha).toLocaleDateString(LOC())}`));
  if (vx) cells.push(cell('VIX · miedo en la bolsa', nf(vx.valor, 1), vx.valor > 30 ? 'Pánico' : vx.valor > 20 ? 'Nervios' : vx.valor < 13 ? 'Complacencia' : 'Calma', vx.valor > 30 ? 'var(--dn)' : vx.valor > 20 ? 'var(--orange)' : 'var(--up)', Math.min(100, vx.valor / 50 * 100), 'Cboe vía Yahoo'));
  for (const c of ['acciones', 'cripto']) { const b = am[c]; if (inCls(c) && b && b.valor != null) cells.push(cell(`Sobre su media de 200 · ${CLS[c].toLowerCase()}`, pct(b.valor, false, 0), b.valor < .15 ? 'Capitulación' : b.valor < .35 ? 'Mayoría bajista' : b.valor > .9 ? 'Euforia' : b.valor > .65 ? 'Mayoría alcista' : 'Mixto', fgCol(b.valor * 100), b.valor * 100, 'del top 100')); }
  if (!cells.length) return '';
  const notes = [];
  for (const [rid, c] of [['fng_miedo_extremo', 'cripto'], ['fng_miedo_extremo', 'acciones'], ['vix_panico', 'acciones'], ['vix_panico', 'cripto'], ['amplitud_capitulacion', 'acciones'], ['amplitud_capitulacion', 'cripto'], ['fng_codicia_extrema', 'cripto'], ['amplitud_euforia', 'acciones']]) {
    if (!inCls(c)) continue;
    const on = D.assets.some(a => a.clase === c && a.signals.includes(rid)); if (!on) continue;
    const b = bestRow(c, rid); const info = D.info[rid]; if (!b || !info) continue;
    const ok = ['Validada', 'Prometedora'].includes(b.nota);
    notes.push(`<li><b>${esc(info.name)}</b> en ${CLS[c].toLowerCase()} está activo. ${b.nota === 'Pocos datos' ? 'Aún hay pocos casos para medirlo.' : `Históricamente el precio subió el ${pct(b.win_OOS, false, 0)} de las veces en ${HL(c, b.h)} (normal ${pct(b.base_win_OOS, false, 0)}, ${Math.round(b.nef_ALL || 0)} periodos independientes): ${ok ? `<span class="tag ${esc(b.nota)}">${esc(b.nota)}</span>` : 'sin ventaja demostrada tras costes.'}`}</li>`);
  }
  return `<div class="card" style="gap:12px"><div class="row between wrapr"><h2>Sentimiento del mercado</h2><span class="sm muted">0 = miedo extremo · 100 = codicia extrema</span></div><div class="g2 g4">${cells.join('')}</div>
  ${notes.length ? `<ul class="sm" style="margin:0;padding-left:18px;display:flex;flex-direction:column;gap:6px">${notes.join('')}</ul>` : ''}
  <p class="xs muted">«Compra cuando hay miedo» es una idea muy popular, pero no siempre se cumple: el miedo puede durar semanas y el precio seguir cayendo antes de girar. Arriba tienes lo que pasó de verdad en el historial, medido con los mismos filtros que el resto de señales.</p></div>`;
}

/* ---------- precios en directo (cada 30 segundos) ---------- */
// Cripto: CoinGecko. Acciones y futuros: Yahoo (incluye preapertura y after-hours).
// Los sirve la función de Netlify /api/precios; donde no existe (copia sin servidor), no se muestra.
let LIVE = null, LIVE_ERR = 0;
const lvKey = a => a.clase + '|' + a.symbol;
const onBinance = a => a.clase === 'cripto' && /Binance/.test(a.fuente || '');
// Cripto: el dato más reciente entre Binance y CoinGecko (si una fuente falla, sigue la otra).
const lv = a => {
  if (!LIVE) return null;
  if (a.clase !== 'cripto') return a.live ? (LIVE.acciones || {})[a.live] || null : null;
  const g = a.live ? (LIVE.cripto || {})[a.live] : null, b = onBinance(a) ? (LIVE.binance || {})[a.symbol] : null;
  if (g && b) return (b.t || 0) >= (g.t || 0) ? b : g;
  return b || g || null;
};
const WSP = {};  // precio al segundo desde Binance (activo abierto y lista de seguimiento)
const curPrice = a => { const w = WSP[a.clase + '|' + a.symbol]; if (w && Date.now() - w.t < 30000) return w.p; const l = lv(a); return l && l.p != null ? l.p : a.price; };
// RSI(14) en directo: estado de Wilder al cierre de la última vela terminada (rw = [subida media, bajada media, cierre]) + precio actual.
function liveRsi(x, live) {
  if (!x) return null;
  const base = x.ind && x.ind.rsi14 != null ? x.ind.rsi14 : x.rsi;
  const rw = x.rw, p = curPrice(live || x);
  if (!rw || rw[0] == null || rw[1] == null || rw[2] == null || p == null) return base;
  const ch = p - rw[2], ag = (rw[0] * 13 + Math.max(ch, 0)) / 14, al = (rw[1] * 13 + Math.max(-ch, 0)) / 14;
  return al === 0 ? 100 : 100 - 100 / (1 + ag / al);
}
const lr = (x, itv, live) => { const v = liveRsi(x, live); return `<span data-lr="${esc(x.clase + '|' + x.symbol + '|' + itv)}">${v == null ? '–' : Math.round(v)}</span>`; };
let WS = null, WSK = '', WST = 0;
function wsSync() {
  if (!D || document.hidden || !canF('rt')) { if (WS) { WS.close(); WS = null; WSK = ''; } return; }
  const keys = [...new Set([S.asset, ...WL].filter(Boolean))].map(k => assetIn(D, ...k.split('|')) || assetIn(CACHE['1d'], ...k.split('|')))
    .filter(a => a && a.clase === 'cripto' && /Binance/.test(a.fuente || '')).slice(0, 40);
  const want = keys.map(a => a.symbol.toLowerCase() + 'usdt@miniTicker').sort().join('/');
  if (want === WSK) return;
  if (WS) { WS.onclose = null; WS.close(); WS = null; }
  WSK = want; if (!want) return;
  try {
    const map = Object.fromEntries(keys.map(a => [a.symbol.toUpperCase() + 'USDT', 'cripto|' + a.symbol]));
    WS = new WebSocket('wss://data-stream.binance.vision/stream?streams=' + want);
    WS.onmessage = ev => { try { const m = JSON.parse(ev.data).data; const k = map[m.s]; if (k) { WSP[k] = {p: +m.c, t: Date.now()}; if (Date.now() - WST > 1000) { WST = Date.now(); patchLive(); } } } catch (e) {} };
    WS.onclose = () => { WS = null; const k = WSK; WSK = ''; setTimeout(() => { if (!WSK && k) wsSync(); }, 5000); };
  } catch (e) { WS = null; }
}
document.addEventListener('visibilitychange', () => wsSync());
const ST = {abierto: 'en directo', pre: 'preapertura', post: 'after-hours', cerrado: 'mercado cerrado'};
const lp = a => `<span data-lp="${esc(lvKey(a))}">${price(curPrice(a))}</span>`;
function lcTxt(a, long) {
  const l = lv(a);
  if (!l || l.ch == null) return {t: pct(a.r1, true) + (long ? ' ' + U().r1 : ''), c: cls(a.r1)};
  const lab = a.clase === 'cripto' ? '24 h' : l.st === 'abierto' ? 'hoy' : l.st === 'pre' ? 'preapertura' : l.st === 'post' ? 'con after-hours' : 'último cierre';
  return {t: pct(l.ch, true) + (long ? ' ' + lab : ''), c: cls(l.ch)};
}
const chgNow = a => { const l = lv(a); return l && l.ch != null ? l.ch : a.r1; };
const lc = (a, long) => { const x = lcTxt(a, long); return `<span data-lc="${esc(lvKey(a))}" data-long="${long ? 1 : 0}" class="${x.c}">${x.t}</span>`; };
function liveStrip() {
  if (!LIVE) return '';
  const ago = Math.max(0, Math.round((Date.now() - LIVE.t) / 1000));
  const st = LIVE.estado, closed = st && st !== 'abierto';
  const fut = (LIVE.futuros || []).map(f => `<span class="lf"><span class="muted">${esc(f.name)}</span> <b class="mono">${price(f.p)}</b> <span class="mono ${cls(f.ch)}">${pct(f.ch, true, 2)}</span></span>`).join('');
  return `<div class="livebar compact" title="Cripto de CoinGecko · bolsa de Nasdaq"><span class="ldot ${LIVE_ERR ? 'off' : ''}"></span><span class="xs"><b>${LIVE_ERR ? 'Sin conexión' : 'En directo'}</b> <span class="muted">· bolsa: ${esc(ST[st] || '–')} · hace ${ago < 60 ? ago + ' s' : Math.round(ago / 60) + ' min'}</span></span>
  ${fut ? `<span class="sm lfut"><span class="muted">${closed ? 'Futuros (bolsa cerrada):' : 'Futuros:'}</span> ${fut}</span>` : ''}</div>`;
}
function patchLive() {
  const el = $('#live'); if (el) el.innerHTML = liveStrip();
  if (!D) return;
  if (!document.querySelectorAll) return;
  const byKey = new Map(D.assets.map(a => [lvKey(a), a]));
  document.querySelectorAll('[data-lp]').forEach(n => { const a = byKey.get(n.dataset.lp); if (a) n.textContent = price(curPrice(a)); });
  document.querySelectorAll('[data-wsb]').forEach(n => { const w = WSP[n.dataset.wsb]; n.hidden = !(w && Date.now() - w.t < 15000); });
  document.querySelectorAll('[data-lr]').forEach(n => { const [c, s, itv] = n.dataset.lr.split('|'), x = assetIn(itv === '1h' ? CACHE['1h'] : (CACHE['1d'] || D), c, s), v = liveRsi(x, byKey.get(c + '|' + s)); if (v != null) n.textContent = Math.round(v); });
  document.querySelectorAll('[data-lc]').forEach(n => { const a = byKey.get(n.dataset.lc); if (!a) return; const x = lcTxt(a, n.dataset.long === '1'); n.textContent = x.t; n.className = x.c; });
}
let POLLN = 0;
async function pollLive() {
  if (!D || document.hidden) return;
  const want = new Set([S.asset, ...WL, ...POS.map(x => x.k)].filter(Boolean));
  const vis = D.assets.filter(a => a.live && (!a.ext || want.has(a.clase + '|' + a.symbol) || (S.tab === 'market' && (S.top === '1000' || S.top === 'all') && a.rank <= 300)));
  const c = [...new Set(vis.filter(a => a.clase === 'cripto').map(a => a.live))];
  const bn = [...new Set(vis.filter(onBinance).map(a => a.symbol))];
  const stk = vis.filter(a => a.clase === 'acciones');
  // Prioridad: el activo abierto, tu lista y tus posiciones van en su propia petición pequeña (rápida, cada 30 s).
  const prio = [...new Set(stk.filter(a => want.has(a.clase + '|' + a.symbol)).map(a => a.live))].concat(S.tab === 'pre' ? ['SPY', 'QQQ', 'DIA', 'IWM'] : []);
  const rest = [...new Set(stk.map(a => a.live))].filter(x => !prio.includes(x));
  const get = q => fetch('/api/precios?' + q, {cache: 'no-store', signal: AbortSignal.timeout ? AbortSignal.timeout(12000) : undefined}).then(r => r.ok ? r.json() : null).catch(() => null);
  const calls = [get(`c=${encodeURIComponent(c.join(','))}&b=${encodeURIComponent(bn.join(','))}&s=${encodeURIComponent(prio.join(','))}`)];
  // El resto de acciones, en grupos de 25 y cada 60 s: una fuente lenta ya no bloquea las demás.
  if (POLLN++ % 2 === 0) for (let k = 0; k < rest.length; k += 25) calls.push(get(`f=0&s=${encodeURIComponent(rest.slice(k, k + 25).join(','))}`));
  const res = await Promise.all(calls), main = res[0];
  if (main && main.t) {
    const acc = Object.assign({}, LIVE && LIVE.acciones, ...res.slice(1).map(x => (x && x.acciones) || {}), main.acciones || {});
    // Lo que no llega en esta vuelta conserva el último valor: nunca se vacía un precio por un fallo puntual.
    LIVE = {...main, acciones: acc, cripto: Object.assign({}, LIVE && LIVE.cripto, main.cripto || {}),
      binance: Object.assign({}, LIVE && LIVE.binance, main.binance || {}),
      futuros: (main.futuros && main.futuros.length) ? main.futuros : (LIVE && LIVE.futuros) || []};
    LIVE_ERR = 0;
  } else if (LIVE) LIVE_ERR = 1;
  patchLive();
}
setInterval(pollLive, 30000);  // precios en directo cada 30 s
setInterval(() => { if (LIVE) { const el = $('#live'); if (el) el.innerHTML = liveStrip(); } }, 15000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) pollLive(); });

/* ---------- macro ---------- */
let MAC;
async function loadMacro() {
  MAC = 'loading';
  const got = await Promise.all([RAW.replace('latest.json', 'macro.json'), 'data/macro.json'].map(u => fetch(u, {cache: 'no-store'}).then(r => r.ok ? r.json() : null).catch(() => null)));
  MAC = got.filter(Boolean).sort((a, b) => (b.actualizado > a.actualizado) - (b.actualizado < a.actualizado))[0] || null;
  render();
}
function macroLine(L) {
  if (!MAC || MAC === 'loading' || !MAC.regimen) return '';
  const r = MAC.regimen, sc = MAC.puntuacion, s = `${sc > 0 ? '+' : ''}${sc}`;
  const txt = r === 'neutral' ? 'neutral: ni empuja ni frena' : (r === 'a favor') === L ? `${r}: acompaña a este sesgo` : `${r}: la macro empuja en sentido contrario a este sesgo`;
  return `<p class="xs" style="opacity:.92">🌐 <b>Macro ${s}</b> · ${txt}. <a href="#macro" data-tab="macro" style="color:inherit">Ver Macro</a></p>`;
}
const ptsTag = p => `<span class="mpt ${p > 0 ? 'up' : p < 0 ? 'dn' : 'nt'}">${p > 0 ? '+1 a favor' : p < 0 ? '−1 en contra' : '0 neutral'}</span>`;
const regCol = r => r === 'a favor' ? 'var(--up)' : r === 'en contra' ? 'var(--dn)' : 'var(--amber)';
const fmtV = (v, u, d = 2) => v == null ? '–' : u === '%' ? pct(v, true, 1) : nf(v, d) + (u ? ' ' + u : '');
const bn = v => v == null ? '–' : (Math.abs(v) >= 1000 ? nf(v / 1000, 2) + ' bill. $' : nf(v, 0) + ' mil M$');
const fdate = d => d ? new Date(d).toLocaleDateString(LOC(), {day: 'numeric', month: 'short', year: 'numeric'}) : '';
const mv = n => { const a = Math.abs(n), w = a === 1 ? (n > 0 ? 'subida' : 'bajada') : (n > 0 ? 'subidas' : 'bajadas'); return n === 0 ? 'sin cambios' : `${nf(a, 1)} ${w}`; };
function scoreGauge(sc, max) {
  const t = Math.max(-1, Math.min(1, sc / Math.max(4, max * .6))), ang = Math.PI * (1 - (t + 1) / 2);
  const cx = 110, cy = 100, r = 80, x = cx + r * .82 * Math.cos(ang), y = cy - r * .82 * Math.sin(ang);
  const seg = (a0, a1, col) => { const p = a => [cx + r * Math.cos(Math.PI * (1 - a)), cy - r * Math.sin(Math.PI * (1 - a))]; const [x0, y0] = p(a0), [x1, y1] = p(a1); return `<path d="M${x0},${y0} A${r},${r} 0 0 1 ${x1},${y1}" stroke="var(--${col})" stroke-width="14" fill="none" stroke-linecap="butt"/>`; };
  return `<svg viewBox="0 0 220 112" style="width:220px;max-width:100%" role="img" aria-label="Puntuación macro ${sc}">${seg(0, .33, 'dn')}${seg(.335, .665, 'amber')}${seg(.67, 1, 'up')}<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="var(--ink)" stroke-width="3" stroke-linecap="round"/><circle cx="${cx}" cy="${cy}" r="6" fill="var(--ink)"/></svg>`;
}
function bars(rows, fmt) {
  if (!rows || !rows.length) return '';
  const mx = Math.max(...rows.map(r => Math.abs(r[1]))) || 1;
  return `<div class="mbars">${rows.map(([d, v]) => `<div title="${esc(fdate(d))}: ${esc(fmt(v))}"><i class="${v >= 0 ? 'up' : 'dn'}" style="height:${Math.max(3, Math.abs(v) / mx * 100)}%"></i></div>`).join('')}</div>`;
}
function vMacro() {
  if (MAC === undefined) loadMacro();
  if (MAC === undefined || MAC === 'loading') return `<div class="empty">Loading…</div>`;
  let h = `<div class="head"><h1>Macro</h1><p data-en>Whether money, interest rates and the economy are helping or hurting stocks and crypto right now.</p></div>`;
  if (!MAC) return h + `<div class="empty">Macro data could not be loaded. Try again shortly.</div>`;
  const M = MAC, F = M.fed || {}, sc = M.puntuacion, reg = M.regimen, comps = M.componentes || [], SN = c => MACN[c.nombre] || tr(c.nombre);
  const fav = comps.filter(c => c.puntos > 0), con = comps.filter(c => c.puntos < 0);
  const has = x => x && x.valor != null, kv = (lab, val, sub, col) => val == null ? '' : `<div class="kvr"><span>${lab}${sub ? `<span class="xs muted sl" data-en>${sub}</span>` : ''}</span><b class="num ${col || ''}" data-en>${/K$/.test(val) ? val : en(val).replace(/^-/, '−')}</b></div>`;
  const sect = (id, t, sum, body) => `<details class="sect mc" data-mc="${id}"${(S.mco || {})[id] ? ' open' : ''}><summary><span><b>${t}</b><span class="xs muted sl" data-en>${sum}</span></span><span class="chev">›</span></summary><div class="sectb">${body}</div></details>`;
  // resumen
  const ph = reg === 'a favor' ? ['Tailwind', 'up', 'Macro conditions are supportive of risk assets.'] : reg === 'en contra' ? ['Headwind', 'dn', 'Macro conditions are working against risk assets.'] : ['Neutral', '', 'Macro conditions are neither helping nor hurting much.'];
  h += `<div class="card mverd2"><div class="mvg">${scoreGauge(sc ?? 0, M.puntuacion_max || 10)}</div><div class="mvt"><h2 class="${ph[1]}">${ph[0]}</h2><p class="sm" data-en>${ph[2]} Score ${sc > 0 ? '+' : ''}${sc} on a scale from −${M.puntuacion_max} to +${M.puntuacion_max}.</p>
  ${fav.length ? `<p class="sm" data-en><span class="up">Helping:</span> ${esc(fav.map(SN).join(', '))}.</p>` : ''}${con.length ? `<p class="sm" data-en><span class="dn">Hurting:</span> ${esc(con.map(SN).join(', '))}.</p>` : ''}</div></div>`;
  // próxima Fed
  const nextM = (F.reuniones || []).find(d => new Date(d + 'T23:59:00') >= new Date()), path = F.camino || [], n0 = path.find(p => p.fecha === nextM) || path[0], last = path.at(-1);
  const act = k => +k === 0 ? 'Hold' : (+k > 0 ? 'Hike ' : 'Cut ') + (Math.abs(+k) / 100).toFixed(2) + ' pts';
  const mvE = n => { const a = Math.round(Math.abs(n) * 2) / 2; return a === 0 ? 'no change' : `${a} ${n > 0 ? 'hike' : 'cut'}${a === 1 ? '' : 's'}`; };
  if (F.suelo != null || nextM) h += `<section class="card" style="gap:12px"><div class="row between wrapr"><h2>Next Fed decision</h2>${nextM ? `<span class="sm muted" data-en>${dayEn(nextM)}, ${daysTo(nextM)}</span>` : ''}</div>
  ${F.suelo != null ? `<p class="sm" data-en>The rate is at ${F.suelo.toFixed(2)}–${F.techo.toFixed(2)}% today.${last ? ` By ${dayEn(last.fecha, true, true)}, markets expect ${mvE(last.acumulado_movimientos)} in total.` : ''}</p>` : ''}
  ${n0 ? `<div class="pbs" data-en>${Object.entries(n0.probs).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<div class="pbx"><span>${act(k)}</span><div class="t"><i style="width:${v * 100}%"></i></div><b class="num">${ep(v, false, 0)}</b></div>`).join('')}</div><p class="xs muted" data-en>Probabilities implied by Fed funds futures. Prices usually react to the surprise, not to what is already expected.</p>` : ''}
  ${path.length ? `<details class="sub"><summary>Expected path, meeting by meeting</summary><table class="mini" data-en><tr><th>Meeting</th><th>Expected rate</th><th>Total change</th></tr>${path.map(p => `<tr><td>${dayEn(p.fecha, true, true)}</td><td>${p.tipo_esperado.toFixed(2)}%</td><td>${mvE(p.acumulado_movimientos)}</td></tr>`).join('')}</table></details>` : ''}</section>`;
  // los indicadores del modelo, en filas
  h += `<section class="sec"><h2>What's behind the score</h2><p class="sm muted" data-en>Each reading adds one point if it favours risk assets, subtracts one if it doesn't. Fixed rules, no opinions. Tap one to see why it matters.</p><div class="list">${comps.map((c, i) => `<details class="mcr"><summary><span class="mpt ${c.puntos > 0 ? 'up' : c.puntos < 0 ? 'dn' : 'nt'}">${c.puntos > 0 ? '+1' : c.puntos < 0 ? '−1' : '0'}</span><span>${esc(SN(c))}</span><span class="mspk">${spark((c.hist || []).map(x => x[1]), 64, 22)}</span><b class="num" data-en>${en(fmtV(c.valor, c.unidad === 'p. p.' ? '' : c.unidad)).replace(/^-/, '−')}${c.unidad === 'p. p.' ? ' pts' : ''}</b></summary><p class="sm muted">${esc(c.porque)}</p></details>`).join('')}</div></section>`;
  // detalle por bloques
  const I = M.inflacion || {}, E = M.empleo || {}, L = M.liquidez || {}, MK = M.mercados || {}, MT = M.materias || {}, p1 = x => x == null ? null : pct(x, false, 1), v2 = (x, u = '%', d = 2) => has(x) ? x.valor.toFixed(d).replace('.', ',') + (u === '%' ? ' %' : u) : null;
  const acc = I.ipc_sub_3m != null && I.ipc_sub != null ? I.ipc_sub_3m > I.ipc_sub : null;
  if (I.ipc != null) h += sect('inf', 'Inflation', `CPI ${ep(I.ipc)}, core ${ep(I.ipc_sub)}${acc == null ? '' : acc ? ', picking up lately' : ', cooling lately'}`,
    kv('CPI, last 12 months', p1(I.ipc)) + kv('Core CPI, last 12 months', p1(I.ipc_sub), 'without food and energy') + kv('Core CPI, last 3 months annualised', p1(I.ipc_sub_3m), acc == null ? '' : acc ? 'above the 12-month pace: inflation is accelerating' : 'below the 12-month pace: inflation is slowing', acc == null ? '' : acc ? 'dn' : 'up') + kv('Core PCE, the Fed’s favourite', p1(I.pce_sub)) + kv('Expected inflation, next 5 years', v2(I.esperada_5a)) + `<p class="xs muted" data-en>The Fed's target is 2%.</p>`);
  if (has(E.paro)) { const nm = (E.nominas || []).at(-1);
    h += sect('emp', 'Jobs and growth', `Unemployment ${E.paro.valor.toFixed(1)}%${nm ? `, ${nm[1] > 0 ? '+' : '−'}${Math.abs(nm[1])}K jobs last month` : ''}`,
    kv('Unemployment rate', v2(E.paro, '%', 1)) + kv('Recession alarm (Sahm rule)', v2(E.sahm, ''), 'from 0.5 it has marked the start of recessions', has(E.sahm) ? (E.sahm.valor >= .5 ? 'dn' : 'up') : '') + (has(E.peticiones) ? kv('Weekly jobless claims', Math.round(E.peticiones.valor / 1000) + 'K', `week to ${dayEn(E.peticiones.fecha, true)}`) : '') + kv('GDP growth, last quarter', v2(E.pib, '%', 1), has(E.pib) ? `annual rate, ${qEn(E.pib.fecha)}` : '', has(E.pib) && E.pib.valor < 0 ? 'dn' : '') + kv('Recession probability, next 12 months', v2(E.recesion, '%', 0), 'Fed model based on corporate borrowing costs', has(E.recesion) && E.recesion.valor >= 40 ? 'dn' : '') + kv('Consumer confidence', v2(E.consumidor, '', 1), '100 is the long-term average') + (E.nominas && E.nominas.length ? `<span class="xs muted">Jobs added each month, last year</span>${bars(E.nominas, v => v + 'K')}` : '')); }
  if (L.neta != null) h += sect('liq', 'Liquidity', `$${(L.neta / 1000).toFixed(2)}T, ${ep(L.cambio_13s, true)} in 13 weeks`,
    `<div style="height:50px">${spark((L.hist || []).map(x => x[1]), 300, 50)}</div>` + [['Fed balance sheet', has(L.balance) && L.balance.valor / 1000], ['Minus Treasury cash account', has(L.tga) && L.tga.valor / 1000], ['Minus reverse repos', has(L.rrp) && L.rrp.valor], ['Bank reserves', has(L.reservas) && L.reservas.valor / 1000]].map(([a, b]) => b === false ? '' : `<div class="kvr" data-en><span>${a}</span><b class="num">$${b >= 1000 ? (b / 1000).toFixed(2) + 'T' : b.toFixed(b < 10 ? 1 : 0) + 'B'}</b></div>`).join('') + kv('M2 money supply, last year', L.m2_anual == null ? null : pct(L.m2_anual, true, 1)) + `<p class="xs muted" data-en>Net liquidity is the money actually circulating through markets. When it grows, stocks and crypto have tended to do better.</p>`);
  const mk = (k, lab, u) => has(MK[k]) ? kv(lab, v2(MK[k], u)) : '';
  h += sect('bon', 'Bonds, credit and the dollar', `10-year yield ${has(MK.DGS10) ? MK.DGS10.valor.toFixed(2) + '%' : '–'}${has(MK.T10Y2Y) ? `, curve ${MK.T10Y2Y.valor >= 0 ? 'normal' : 'inverted'}` : ''}`,
    mk('DGS2', '2-year yield') + mk('DGS10', '10-year yield') + mk('DFII10', '10-year yield after inflation') + mk('T10Y2Y', '10-year minus 2-year', ' pts') + mk('T10Y3M', '10-year minus 3-month', ' pts') + mk('GZSPREAD', 'Corporate bond spread', ' pts') + mk('OFRFSI', 'Financial stress (0 is normal)', '') + mk('DTWEXBGS', 'US dollar index', ''));
  const mts = Object.values(MT).filter(x => x.valor != null);
  if (mts.length) h += sect('mat', 'Commodities and volatility', mts.filter(x => /WTI|Oro|VIX/.test(x.nombre) && !/\//.test(x.nombre)).map(x => `${esc(tr(x.nombre).replace(/ \(.*/, ''))} ${ep(x.cambio_3m, true, 0)}`).join(', ') + ' in 3 months', mts.map(x => `<div class="kvr"><span>${esc(x.nombre)}</span><span class="mspk">${spark(x.hist.map(y => y[1]), 80, 24)}</span><b class="num">${nf(x.valor, 2)}</b><span class="num ${cls(x.cambio_3m)}">${pct(x.cambio_3m, true, 1)}</span></div>`).join(''));
  // historial
  const H = M.historia || {}, hz = [['1 mes', '1 month'], ['3 meses', '3 months'], ['6 meses', '6 months'], ['12 meses', '12 months']], hn = (hz.find(x => x[0] === S.mh) || hz[2])[1];
  const GR = {'Todos los meses': 'All months', 'Macro a favor': 'Tailwind', 'Macro neutral': 'Neutral', 'Macro en contra': 'Headwind', 'Caída de más del 10 % + macro a favor': 'Down 10%+, tailwind', 'Caída de más del 10 % + macro neutral': 'Down 10%+, neutral', 'Caída de más del 10 % + macro en contra': 'Down 10%+, headwind'};
  const now = reg === 'a favor' ? 'Macro a favor' : reg === 'en contra' ? 'Macro en contra' : 'Macro neutral';
  h += sect('his', 'What happened in similar conditions', 'S&amp;P 500 and Bitcoin after each macro setting', `<div class="chips">${hz.map(([k, n]) => `<button class="chip sm" data-mh="${k}" aria-pressed="${S.mh === k}">${n}</button>`).join('')}</div>
  ${['SP500', 'BTC-USD'].filter(a => H[a]).map(a => `<div data-en><h3>${a === 'SP500' ? 'S&amp;P 500' : 'Bitcoin'}, next ${hn}</h3><table class="mini"><tr><th>Setting</th><th>Rose</th><th>Average</th><th>Worst</th><th>Cases</th></tr>${H[a].filas.filter(r => r.plazo === S.mh).map(r => `<tr${r.grupo === now ? ' class="now"' : ''}><td>${GR[r.grupo] || esc(tr(r.grupo))}${r.grupo === now ? ' (now)' : ''}</td><td>${ep(r.sube, false, 0)}</td><td class="${cls(r.media)}">${ep(r.media, true)}</td><td>${ep(r.peor, true, 0)}</td><td>${r.independientes}</td></tr>`).join('')}</table></div>`).join('')}
  <p class="xs muted" data-en>Monthly data since ${H.SP500 ? new Date(H.SP500.desde).getFullYear() : '2003'}. “Down 10%+” means more than 10% below its 1-year high. “Cases” counts periods that don't overlap: with few of them, a high percentage can be luck.</p>`);
  return h + `<p class="xs muted" data-en>Sources: Federal Reserve, US Treasury, BLS, BEA, OFR, OECD, Yahoo Finance, CME futures. Updated ${new Date(M.actualizado).toLocaleString('en-US', {dateStyle: 'medium', timeStyle: 'short'})}.</p>`;
}

/* ---------- divergencias por temporalidad ---------- */
const DIVTF = {bull: [['1h', '1h', ['div_alcista_rsi', 'div_alcista_macd']], ['4h', '1h', ['div_alcista_4h']], ['12h', '1h', ['div_alcista_12h']], ['1d', '1d', ['div_alcista_rsi', 'div_alcista_macd']]],
  bear: [['1h', '1h', ['div_bajista_rsi', 'div_bajista_macd']], ['4h', '1h', ['div_bajista_4h']], ['12h', '1h', ['div_bajista_12h']], ['1d', '1d', ['div_bajista_rsi', 'div_bajista_macd']]]};
function divStat(X, c, ids) {
  if (!X || X === 'loading') return null;
  const rows = ids.flatMap(id => (X.byRule[c + '|' + id] || []).map(r => ({...r, _x: X}))).filter(r => r.n_ALL > 0);
  return rows.sort((a, b) => ORDER[a.nota] - ORDER[b.nota] || Math.abs(b.edge_OOS || 0) - Math.abs(a.edge_OOS || 0))[0] || null;
}
function vDiv(head) {
  ensureItv('1d'); ensureItv('1h');
  const X1 = CACHE['1d'], XH = CACHE['1h'];
  if (!X1 || X1 === 'loading' || !XH || XH === 'loading') return head + `<div class="empty">Cargando velas diarias y de 1 hora…</div>`;
  const side = S.dv || 'bull', TF = DIVTF[side], src = {'1d': X1, '1h': XH};
  const hasTF = tf => (XH.ruleInfo || []).some(r => r.id === 'div_alcista_4h');
  const rows = new Map();
  for (const [lab, itv, ids] of TF) for (const a of src[itv].assets) {
    if (!inCls(a.clase) || a.bad || !allowed(asset(a.clase, a.symbol) || a)) continue;
    const k = a.clase + '|' + a.symbol, on = ids.some(id => a.signals.includes(id));
    const form = side === 'bull' && (lab === '4h' || lab === '12h') && a.signals.includes('div_formacion_' + lab);
    if (!rows.has(k)) rows.set(k, {a, tf: {}, fm: {}});
    if (on) rows.get(k).tf[lab] = true; else if (form) rows.get(k).fm[lab] = true;
  }
  const list = [...rows.values()].map(r => ({...r, n: Object.keys(r.tf).length, nf: Object.keys(r.fm).length})).filter(r => r.n > 0 || r.nf > 0).sort((x, y) => y.n - x.n || y.nf - x.nf || (x.a.clase > y.a.clase) - (x.a.clase < y.a.clase) || x.a.rank - y.a.rank);
  const chip = (v, n) => `<button class="chip" data-dv="${v}" aria-pressed="${side === v}">${n}</button>`;
  const L = side === 'bull';
  let h = head + `<div class="chips">${chip('bull', '↑ Divergencia alcista')}${chip('bear', '↓ Divergencia bajista')}</div>`;
  if (!hasTF()) h += `<div class="banner" style="background:var(--bluebg);color:var(--ink)"><p>Las columnas de 1 h, 4 h y 12 h se llenan en la próxima pasada de velas de 1 hora del bot (cada 2 horas).</p></div>`;
  // estadística histórica por temporalidad
  const stat = ['acciones', 'cripto'].filter(inCls).map(c => `<div class="card" style="gap:6px"><h2 style="font-size:15px">Qué pasó después · ${CLS[c]}</h2>${TF.map(([lab, itv, ids]) => { const b = divStat(src[itv], c, ids);
    if (!b) return '';
    const p = L ? b.win_OOS : 1 - b.win_OOS, base = L ? b.base_win_OOS : 1 - b.base_win_OOS;
    return `<div class="row between sm" style="gap:8px"><b style="width:36px">${lab}</b><span style="flex:1" class="muted">${L ? 'subió' : 'bajó'} <b style="color:${p > base ? 'var(--up)' : 'var(--dn)'}">${pct(p, false, 0)}</b> en ${esc(b._x.meta.hlabels[c][b.h] || b.h)} (normal ${pct(base, false, 0)})</span><span class="tag ${esc(b.nota)}">${esc(b.nota)}</span></div>`; }).join('')}</div>`).join('');
  h += `<div class="grid">${stat}</div>`;
  if (!list.length) return h + `<div class="empty">Ahora mismo ningún activo tiene una divergencia ${L ? 'alcista' : 'bajista'} reciente.</div>`;
  const cell = (on, fm) => `<span class="dvc ${on ? (L ? 'on-up' : 'on-dn') : fm ? 'fm' : ''}" title="${on ? 'Confirmada' : fm ? 'En formación' : ''}">${on ? (L ? '↑' : '↓') : fm ? '◌' : '·'}</span>`;
  h += `<div class="list"><div class="li h dvrow" aria-hidden="true"><span>Activo</span>${TF.map(t => `<span class="num">${t[0]}</span>`).join('')}<span class="num">Total</span></div>
  ${list.slice(0, S.rlim ? S.rlim + 30 : 40).map(({a, tf, fm, n}) => `<button class="li dvrow" data-asset="${esc(a.clase)}|${esc(a.symbol)}"><span><span class="rk">#${a.rank}</span><b>${esc(a.symbol)}</b><br><span class="nm">${esc(nameOf(a))}</span></span>${TF.map(t => `<span class="num">${cell(tf[t[0]], fm[t[0]])}</span>`).join('')}<span class="num"><b style="color:${n >= 2 ? (L ? 'var(--up)' : 'var(--dn)') : 'inherit'}">${n}/4</b></span></button>`).join('')}</div>`;
  if (list.length > (S.rlim ? S.rlim + 30 : 40)) h += `<button class="chip" data-rmore style="align-self:center">Show more</button>`;
  if (L) h += `<p class="sm"><span class="dvc on-up">↑</span> confirmada · <span class="dvc fm">◌</span> en formación: el precio ya está por debajo del mínimo anterior pero el RSI más alto; aún puede deshacerse.</p>`;
  return h + `<p class="sm muted">Divergencia ${L ? 'alcista: el precio marca un mínimo más bajo y el RSI o el MACD uno más alto' : 'bajista: el precio marca un máximo más alto y el RSI o el MACD uno más bajo'}. 1 h = señal en las últimas 6 horas; 4 h = en las últimas 20 horas; 12 h = en los últimos 2 días; 1 d = en la última vela diaria. Las velas de 4 y 12 horas se construyen con las de 1 hora y solo cuentan cuando han cerrado. Datos de 1 hora del ${new Date(XH.meta.generated).toLocaleString(LOC(), {dateStyle: 'short', timeStyle: 'short'})}.</p>`;
}

/* ---------- resumen por plazos (1–7 días, 7–30 días, 1–6 meses) ---------- */
// Cada plazo usa primero las señales con ventaja demostrada para ese horizonte (probabilidad medida);
// si no hay ninguna activa, describe la tendencia actual con los indicadores propios de ese plazo.
const HZ = [
  {k: 'c', lab: '1–7 días', d: {acciones: [1, 5], cripto: [1, 7]}, h: {acciones: [7, 14], cripto: [24, 72]}},
  {k: 'm', lab: '7–30 días', d: {acciones: [10, 20], cripto: [14, 30]}, h: null},
  {k: 'l', lab: '1–6 meses', d: null, h: null},
];
const assetIn = (X, c, sym) => X && X !== 'loading' ? X.assets.find(a => a.clase === c && a.symbol === sym) : null;
function edgeVote(X, a, hs) {
  if (!X || X === 'loading' || !a || a.bad || !hs) return null;
  const L = [], Sh = [];
  for (const id of a.signals) {
    const info = X.info[id]; if (!info || info.metric !== 'ret') continue;
    const rows = (X.byRule[a.clase + '|' + id] || []).filter(r => hs.includes(r.h) && ['Validada', 'Prometedora'].includes(r.nota) && r.neto_oos > 0);
    const b = rows.sort((x, y) => ORDER[x.nota] - ORDER[y.nota] || Math.abs(y.edge_OOS || 0) - Math.abs(x.edge_OOS || 0))[0];
    if (!b) continue;
    const w = (b.nota === 'Validada' ? 1 : .5) * Math.abs(b.mean_OOS || 0) / Math.sqrt(b.h);
    (b.direccion === 'alcista' ? L : Sh).push({w, b, info, X});
  }
  const sL = L.reduce((x, i) => x + i.w, 0), sS = Sh.reduce((x, i) => x + i.w, 0);
  if (!sL && !sS) return null;
  const up = sL >= sS, top = (up ? L : Sh).sort((x, y) => y.w - x.w)[0];
  const p = up ? top.b.win_OOS : 1 - top.b.win_OOS, base = up ? top.b.base_win_OOS : 1 - top.b.base_win_OOS;
  return {dir: up ? 1 : -1, n: (up ? L : Sh).length, against: (up ? Sh : L).length, p, base, plazo: top.X.meta.hlabels[a.clase][top.b.h] || top.b.h, name: top.info.name};
}
function trendVote(i, k) {
  if (!i || i.close == null) return null;
  const v = [], add = (cond, ok = true) => { if (ok) v.push(cond ? 1 : -1); };
  if (k === 'c') {
    add(i.close > i.ema20, i.ema20 != null); add(i.st_dir > 0, i.st_dir != null); add(i.macd > i.macd_sig, i.macd != null && i.macd_sig != null);
    add(i.rsi14 > 50, i.rsi14 != null); add(i.streak > 0, i.streak != null && i.streak !== 0);
  } else if (k === 'm') {
    add(i.close > i.sma50, i.sma50 != null); add(i.ema20 > i.ema50, i.ema20 != null && i.ema50 != null);
    add(i.pdi > i.mdi, i.pdi != null && i.mdi != null); add(i.aroon_up > i.aroon_dn, i.aroon_up != null && i.aroon_dn != null);
  } else {
    add(i.close > i.sma200, i.sma200 != null); add(i.sma50 > i.sma200, i.sma50 != null && i.sma200 != null);
    add(i.mom_3m > 0, i.mom_3m != null); add(i.mom_12m > 0, i.mom_12m != null);
    if (i.ichi_a != null && i.ichi_b != null) { const hi = Math.max(i.ichi_a, i.ichi_b), lo = Math.min(i.ichi_a, i.ichi_b); if (i.close > hi) v.push(1); else if (i.close < lo) v.push(-1); }
  }
  if (!v.length) return null;
  const up = v.filter(x => x > 0).length;
  return {score: v.reduce((a, b) => a + b, 0) / v.length, up, n: v.length};
}
function horizons(c, sym) {
  const a1 = assetIn(CACHE['1d'], c, sym) || (D && D.meta.interval === '1d' ? assetIn(D, c, sym) : null);
  const ah = assetIn(CACHE['1h'], c, sym);
  const base = a1 || ah;
  if (!base || base.bad) return null;
  return HZ.map(z => {
    const votes = [edgeVote(CACHE['1d'], a1, z.d && z.d[c]), edgeVote(CACHE['1h'], ah, z.h && z.h[c])].filter(Boolean);
    const ev = votes.sort((x, y) => (y.p - y.base) - (x.p - x.base))[0] || null;
    const tv = trendVote((a1 || ah).ind, z.k);
    let dir, src;
    if (ev) { dir = ev.dir; src = 'edge'; }
    else if (tv) { dir = tv.score > .2 ? 1 : tv.score < -.2 ? -1 : 0; src = 'trend'; }
    else { dir = 0; src = 'none'; }
    const strong = src === 'trend' && Math.abs(tv.score) >= .8;
    return {...z, dir, src, ev, tv, strong};
  });
}
const hzWord = h => h.dir > 0 ? (h.strong ? 'Alcista fuerte' : 'Alcista') : h.dir < 0 ? (h.strong ? 'Bajista fuerte' : 'Bajista') : 'Neutral';
const hzArrow = h => h.dir > 0 ? '↑' : h.dir < 0 ? '↓' : '→';
const hzCls = h => h.dir > 0 ? 'up' : h.dir < 0 ? 'dn' : 'nt';
function hzMini(c, sym) {
  const H = horizons(c, sym);
  if (!H) return '<span class="hzm muted">–</span>';
  return `<span class="hzm">${H.map(h => `<i class="${hzCls(h)} ${h.src === 'edge' ? 'ed' : ''}" title="${esc(h.lab)}: ${esc(hzWord(h))}">${hzArrow(h)}</i>`).join('')}</span>`;
}
function hzCard(c, sym) {
  const H = horizons(c, sym);
  if (!H) return '';
  const ups = H.filter(h => h.dir > 0).length, dns = H.filter(h => h.dir < 0).length;
  const glob = ups === 3 ? 'Bullish on every horizon' : dns === 3 ? 'Bearish on every horizon' : ups >= 2 && !dns ? 'Mostly bullish' : dns >= 2 && !ups ? 'Mostly bearish' : !ups && !dns ? 'No clear direction' : 'Mixed by horizon';
  const row = h => `<div class="hzr"><span class="hzl">${esc(h.lab)}</span><span class="hzp ${hzCls(h)}">${hzArrow(h)} ${esc(hzWord(h))}</span><span class="hzw xs muted" data-en>${h.src === 'edge' ? `Signal: ${h.dir > 0 ? 'rose' : 'fell'} ${ep(h.ev.p, false, 0)} of the time over ${esc(tr(h.ev.plazo))}, normally ${ep(h.ev.base, false, 0)}` : h.src === 'trend' ? `Trend: ${h.tv.up} of ${h.tv.n} indicators point up` : 'Not enough data'}</span></div>`;
  return `<div class="card hzc"><div class="row between wrapr"><h2 style="font-size:16px">Outlook by horizon</h2><span class="sm muted">${glob}</span></div>${H.map(row).join('')}
  <p class="xs muted" data-en>“Signal” is a pattern that had a measured effect in past data. Without one, you see the current trend, which describes but doesn't predict.</p></div>`;
}

function capBanner() {
  const B = D && D.meta && D.meta.btc;
  if (!B || B.r20 == null || B.r20 > -0.25 || S.cls === 'acciones') return '';
  const R = (D.rules || []).filter(r => r.clase === 'cripto' && r.regla === 'btc_capitulacion' && r.win_OOS != null).sort((x, y) => y.h - x.h);
  const r = R.find(x => x.nef_ALL >= 8) || R[0];
  return `<details class="card ctx" data-en style="gap:6px;border-color:rgba(245,185,70,.45)"><summary><b>Watching: BTC capitulation</b> <span class="sm muted">· tap for details</span></summary><p class="sm">BTC is ${ep(B.r20, true, 0)} over 20 days. In the past, after BTC fell more than 25%, crypto ${r ? `rose <b>${ep(r.win_OOS, false, 0)}</b> of the time over ${tr(HL('cripto', r.h))} (normal ${ep(r.base_win_OOS, false, 0)})` : 'tended to rebound'}.</p><p class="xs muted">Only ${r ? Math.round(r.nef_ALL) : 'a few'} independent episodes: not enough to count as a proven signal, so it doesn't count toward the bias. Shown so you can keep it in mind.</p></details>`;
}
function btcBanner() {
  const B = D && D.meta && D.meta.btc;
  if (!B || !B.bajista || S.cls === 'acciones') return '';
  return `<div class="warnbox" data-en>↓ <b>BTC in a downtrend</b>${B.r20 != null ? ` (${ep(B.r20, true, 0)} over 20 days)` : ''}. In this regime, crypto rebound signals (oversold, sharp drops, extreme fear) have historically failed more often, so they don't count toward the bias, and any bullish bias is capped at ${S.itv === '1h' ? '4 hours' : '1 day'}.</div>`;
}
function sentLine() {
  const M = D && D.meta.sentimiento; const parts = [];
  if (M) {
    if (inCls('cripto') && M.fng_cripto) parts.push(`<span>Miedo y codicia cripto <b style="color:${fgCol(M.fng_cripto.valor)}">${Math.round(M.fng_cripto.valor)}</b></span>`);
    if (inCls('acciones') && M.fng_acciones) parts.push(`<span>Bolsa <b style="color:${fgCol(M.fng_acciones.valor)}">${Math.round(M.fng_acciones.valor)}</b></span>`);
    if (M.vix) parts.push(`<span>VIX <b>${nf(M.vix.valor, 1)}</b></span>`);
  }
  if (MAC && MAC !== 'loading' && MAC.regimen) parts.push(`<span>Macro <b style="color:${regCol(MAC.regimen)}">${MAC.puntuacion > 0 ? '+' : ''}${MAC.puntuacion} · ${esc(MAC.regimen)}</b></span>`);
  if (!parts.length) return '';
  return `<button class="sline" data-tab="macro">${parts.join('<span class="muted">·</span>')}<span class="muted">›</span></button>`;
}

/* ---------- gráfica de velas (tiempo real, hasta 5 años) ---------- */
const CTF = [['15m', '15 min'], ['1h', '1 h'], ['1d', 'Diario'], ['1w', 'Semanal'], ['1M', 'Mensual']];
const CDEF = {'15m': 96, '1h': 120, '1d': 180, '1w': 156, '1M': 60};
const startBars = () => Math.min(CDEF[CH.tf], Math.max(30, Math.floor(((document.getElementById('cwrap') || {}).clientWidth || 360) - 62) / 5));
const CH = {tf: '1d', key: null, bars: null, n: 180, off: 0, cross: null, err: false, src: ''};
let OV = (() => { try { return Object.assign({ema: true, lv: true, rsi: true}, JSON.parse(localStorage.getItem('radar-ov') || '{}')); } catch (e) { return {ema: true, lv: true, rsi: true}; } })();
const CCACHE = new Map();
// los colores del tema usan light-dark(); el lienzo necesita el color ya resuelto (rgb)
function cssv(n, alpha) {
  let el = document.getElementById('cprobe');
  if (!el) { el = document.createElement('span'); el.id = 'cprobe'; el.style.display = 'none'; document.body.appendChild(el); }
  el.style.color = `var(${n})`;
  const m = getComputedStyle(el).color.match(/[\d.]+/g) || [128, 128, 128];
  return alpha == null ? `rgb(${m[0]},${m[1]},${m[2]})` : `rgba(${m[0]},${m[1]},${m[2]},${alpha})`;
}
function chartShell(c, sym, a) {
  return `<div class="pchart" data-k="${esc(c)}|${esc(sym)}"><div class="row between wrapr" style="gap:8px"><div class="chips ctf" role="group" aria-label="Temporalidad">${CTF.map(([k, n]) => `<button class="chip" data-ctf="${k}" aria-pressed="${CH.tf === k}">${n}</button>`).join('')}</div></div>
  <div class="chips ovs" role="group" aria-label="Capas de la gráfica">${[['ema', 'Medias 20 y 50'], ['lv', 'Soportes y resistencias'], ['rsi', 'RSI']].map(([k, n]) => `<button class="chip sm" data-ov="${k}" aria-pressed="${!!OV[k]}">${n}</button>`).join('')}</div>
  <div class="chead mono xs" id="chead">&nbsp;</div>
  <div class="cwrap" id="cwrap"><div class="chart">${bigChart(a.spark, a.ind)}</div></div>
  <p class="xs muted" id="cfoot">Últimas 90 ${U().unit} · <span style="color:var(--blue)">- - -</span> media de 200</p></div>`;
}
function apiSym(a) { return a.clase === 'cripto' ? a.symbol : (a.live || a.symbol); }
async function loadBars(a, tf, n) {
  const k = a.clase + '|' + a.symbol + '|' + tf;
  const hit = CCACHE.get(k);
  const ttl = tf === '15m' || tf === '1h' ? 60e3 : 600e3;
  if (!n && hit && Date.now() - hit.t < ttl) return hit;
  const ref = a.clase === 'cripto' ? curPrice(a) : null;  // para descartar otra moneda con el mismo código o un par retirado
  const r = await fetch(`/api/velas?c=${a.clase}&s=${encodeURIComponent(apiSym(a))}&tf=${tf}${n ? '&n=' + n : ''}${ref > 0 ? '&p=' + (+ref).toPrecision(3) : ''}`, {cache: 'no-store'});
  if (!r.ok) throw new Error('velas');
  const js = await r.json();
  if (!js.bars || !js.bars.length) throw new Error('vacío');
  if (n && hit) { const m = new Map(hit.bars.map(b => [b[0], b])); js.bars.forEach(b => m.set(b[0], b)); hit.bars = [...m.values()].sort((x, y) => x[0] - y[0]); hit.t = Date.now(); return hit; }
  const out = {bars: js.bars, src: js.src, t: Date.now()};
  CCACHE.set(k, out);
  return out;
}
async function mountChart() {
  const box = document.querySelector('.pchart');
  if (!box) return;
  const [c, sym] = box.dataset.k.split('|'), a = asset(c, sym) || assetIn(CACHE['1d'], c, sym);
  if (!a) return;
  const key = box.dataset.k;
  if (CH.key !== key) { CH.key = key; CH.cross = null; CH.off = 0; CH.n = startBars(); }
  try {
    const d = await loadBars(a, CH.tf);
    if (!document.querySelector('.pchart') || document.querySelector('.pchart').dataset.k !== key) return;
    CH.bars = d.bars; CH.src = d.src; CH.err = false;
    const w = document.getElementById('cwrap');
    if (!w.querySelector('canvas')) { w.innerHTML = '<canvas id="cv" aria-label="Gráfica de velas"></canvas>'; bindChart(); }
    drawChart(); paintTfInd();
    const f = document.getElementById('cfoot');
    if (f) f.innerHTML = `${esc(CTF.find(x => x[0] === CH.tf)[1])} · datos de ${esc(CH.src)} · se actualiza solo · <span style="color:var(--blue)">- - -</span> media de 200 · arrastra para moverte, pellizca o usa la rueda para acercar`;
  } catch (e) { CH.err = true; }
}
function paintTfInd() {
  const box = document.getElementById('tfind'); if (!box) return;
  if (!CH.bars || CH.err) { box.innerHTML = ''; return; }
  const x = tfIndicators(CH.bars), tfn = {'15m': '15-minute', '1h': '1-hour', '4h': '4-hour', '1d': 'daily', '1w': 'weekly', '1M': 'monthly'}[CH.tf] || CH.tf;
  const unit = {'15m': 'candles', '1h': 'hours', '1d': 'days', '1w': 'weeks', '1M': 'months'}[CH.tf] || 'candles';
  if (!x) { box.innerHTML = `<div class="card"><p class="sm muted">Not enough ${tfn} candles yet to compute the indicators.</p></div>`; return; }
  const cell = (lab, val, sub, tone) => `<div class="gl ${tone || ''}"><span class="xs muted">${lab}</span><b class="num">${val}</b>${sub ? `<span class="xs">${sub}</span>` : ''}</div>`;
  const es = t => String(t).replace('.', ',');  // el traductor de la página convierte el formato español al inglés
  const f = (v, d = 0) => v == null ? '–' : es((+v).toFixed(d)), pc = v => v == null ? '–' : (v >= 0 ? '+' : '') + es((v * 100).toFixed(1)) + '%';
  const rs = x.rsi, rsT = rs == null ? ['', ''] : rs < 30 ? ['Oversold', 'up'] : rs > 70 ? ['Overbought', 'dn'] : [rs < 45 ? 'Weak' : rs > 55 ? 'Strong' : 'Neutral', ''];
  const st = x.stoch, stT = st == null ? ['', ''] : st < 20 ? ['Oversold', 'up'] : st > 80 ? ['Overbought', 'dn'] : ['Mid range', ''];
  const mUp = x.macd == null ? null : x.macd > x.msig, mSub = mUp == null ? '' : `${mUp ? 'Above' : 'Below'} signal · momentum ${Math.abs(x.hist) > Math.abs(x.histPrev) ? 'growing' : 'fading'}`;
  const bbT = x.bb == null ? ['', ''] : x.bb < 0 ? ['Below lower band', 'up'] : x.bb > 1 ? ['Above upper band', 'dn'] : [x.bb < .5 ? 'Lower half' : 'Upper half', ''];
  const adxT = x.adx == null ? ['', ''] : x.adx < 20 ? ['No clear trend', ''] : [`${x.adx < 25 ? 'Weak' : 'Strong'} trend ${x.pdi > x.mdi ? '↑' : '↓'}`, x.adx >= 25 ? (x.pdi > x.mdi ? 'up' : 'dn') : ''];
  const vs = (m, lab) => m == null ? cell(lab, '–', `needs more ${unit}`) : cell(lab, pc(x.p / m - 1), x.p >= m ? 'Above' : 'Below', x.p >= m ? 'up' : 'dn');
  // Lectura de conjunto: cuántos indicadores apuntan arriba o abajo
  const votes = [x.e20 && (x.p > x.e20 ? 1 : -1), x.e50 && (x.p > x.e50 ? 1 : -1), x.s200 && (x.p > x.s200 ? 1 : -1), mUp == null ? 0 : mUp ? 1 : -1, x.adx >= 20 ? (x.pdi > x.mdi ? 1 : -1) : 0, rs == null ? 0 : rs > 55 ? 1 : rs < 45 ? -1 : 0].filter(v => v);
  const sc = votes.length ? votes.reduce((a2, b2) => a2 + b2) / votes.length : 0;
  const verdictTxt = sc > .5 ? ['Bullish', 'up'] : sc > .15 ? ['Leaning bullish', 'up'] : sc < -.5 ? ['Bearish', 'dn'] : sc < -.15 ? ['Leaning bearish', 'dn'] : ['Mixed', ''];
  const ext = [rs != null && rs < 30 && 'RSI oversold', rs != null && rs > 70 && 'RSI overbought', st != null && st < 20 && 'stochastic oversold', st != null && st > 80 && 'stochastic overbought', x.bb != null && x.bb < 0 && 'below the lower Bollinger band', x.bb != null && x.bb > 1 && 'above the upper Bollinger band'].filter(Boolean);
  box.innerHTML = `<div class="card" style="gap:10px"><div class="row between wrapr"><b>Indicators · ${tfn} chart</b><span class="tag ${verdictTxt[1]}">${verdictTxt[0]}</span></div>
  <p class="xs muted">Computed from the ${x.n} ${tfn} candles on the chart${CH.tf === '1d' ? '' : '. Change the timeframe above to recalculate'}.${ext.length ? ` <b class="${rs != null && rs < 30 || (st != null && st < 20) || (x.bb != null && x.bb < 0) ? 'up' : 'dn'}">Now: ${ext.join(', ')}.</b>` : ''}</p>
  <div class="glg">
  ${cell('RSI 14', f(rs), rsT[0], rsT[1])}${cell('Stochastic 14', f(st), stT[0], stT[1])}
  ${cell('MACD', mUp == null ? '–' : mUp ? '↑' : '↓', mSub, mUp == null ? '' : mUp ? 'up' : 'dn')}${cell('ADX 14', f(x.adx), adxT[0], adxT[1])}
  ${cell('Bollinger %B', x.bb == null ? '–' : Math.round(x.bb * 100) + '%', bbT[0], bbT[1])}
  ${vs(x.e20, 'vs EMA 20')}${vs(x.e50, 'vs EMA 50')}${vs(x.s200, 'vs 200 MA')}
  ${cell('Divergence', x.div ? (x.div[0] === 'up' ? '↑ Bullish' : '↓ Bearish') : '–', x.div ? (x.div[1] === 0 ? 'on the last candle' : `${x.div[1]} ${unit} back`) : 'none in the last 10 candles', x.div ? x.div[0] : '')}
  ${cell('Volatility (ATR)', x.atr == null ? '–' : es((x.atr * 100).toFixed(1)) + '%', 'average range per candle')}
  ${cell('Volume', x.vol == null ? '–' : es(x.vol.toFixed(1)) + '×', x.vol == null ? '' : x.vol > 2 ? 'Unusually high' : x.vol < .5 ? 'Low' : 'vs 20-candle avg', x.vol > 2 ? 'up' : '')}
  </div></div>`;
}
const cpx = v => LANG === 'en' ? enNum(price(v)) : price(v);  // la gráfica (canvas) no pasa por el traductor
function fmtT(t, L_ = LOC()) {
  const d = new Date(t), intr = CH.tf === '15m' || CH.tf === '1h';
  return intr ? d.toLocaleString(L_, {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'})
    : CH.tf === '1M' ? d.toLocaleDateString(L_, {month: 'short', year: 'numeric'}) : d.toLocaleDateString(L_, {day: 'numeric', month: 'short', year: 'numeric'});
}
function drawChart() {
  const cv = document.getElementById('cv'); if (!cv || !CH.bars) return;
  const rsiH = OV.rsi ? 78 : 0, W = cv.clientWidth || 340, H = 300 + rsiH, dpr = window.devicePixelRatio || 1;
  if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  cv.style.height = H + 'px';
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const B = CH.bars, N = B.length, axR = 62, axB = 20, pw = W - axR, ph = H - axB - rsiH, volH = ph * .16;
  CH.n = Math.max(15, Math.min(CH.n, N)); CH.off = Math.max(0, Math.min(CH.off, N - CH.n));
  const end = N - CH.off, st = Math.max(0, end - CH.n), vis = B.slice(st, end), closes = B.map(b => b[4]), m200 = sma(closes, 200).slice(st, end);
  if (CH._rk !== B) { CH._rk = B; CH._rsi = rsiArr(closes); CH._e20 = ema(closes, 20); CH._e50 = ema(closes, 50); }
  const [kc, ks] = (CH.key || '|').split('|'), A = asset(kc, ks) || assetIn(CACHE['1d'], kc, ks);
  let hi = Math.max(...vis.map(b => b[2])), lo = Math.min(...vis.map(b => b[3]));
  const pad = (hi - lo) * .08 || hi * .01; hi += pad; lo -= pad;
  const y = v => (ph - volH) * (1 - (v - lo) / (hi - lo)), bw = pw / vis.length, x = i => i * bw + bw / 2;
  const up = cssv('--up'), dn = cssv('--dn'), ink = cssv('--muted'), line = cssv('--line'), upA = cssv('--up', .28), dnA = cssv('--dn', .28);
  g.font = '11px "Geist Mono", ui-monospace, monospace'; g.textBaseline = 'middle';
  // rejilla y eje de precios
  const steps = 5, lyTag = y(B[N - 1][4]);
  for (let k = 0; k <= steps; k++) { const v = lo + (hi - lo) * k / steps, yy = y(v);
    g.strokeStyle = line; g.lineWidth = 1; g.beginPath(); g.moveTo(0, yy); g.lineTo(pw, yy); g.stroke();
    if (yy > 8 && yy < ph - volH - 4 && Math.abs(yy - lyTag) > 16) { g.fillStyle = ink; g.textAlign = 'left'; g.fillText(cpx(v), pw + 6, yy); } }
  // volumen
  const vmax = Math.max(...vis.map(b => b[5] || 0)) || 1;
  vis.forEach((b, i) => { const h = (b[5] || 0) / vmax * volH; g.fillStyle = b[4] >= b[1] ? upA : dnA; g.fillRect(x(i) - Math.max(1, bw * .35), ph - h, Math.max(1, bw * .7), h); });
  // velas (o línea si hay muchísimas)
  if (bw < 2.2) { g.strokeStyle = vis.at(-1)[4] >= vis[0][4] ? up : dn; g.lineWidth = 1.5; g.beginPath(); vis.forEach((b, i) => i ? g.lineTo(x(i), y(b[4])) : g.moveTo(x(i), y(b[4]))); g.stroke(); }
  else vis.forEach((b, i) => { const col = b[4] >= b[1] ? up : dn; g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 1;
    g.beginPath(); g.moveTo(x(i), y(b[2])); g.lineTo(x(i), y(b[3])); g.stroke();
    const top = y(Math.max(b[1], b[4])), bot = y(Math.min(b[1], b[4])); g.fillRect(x(i) - bw * .36, top, Math.max(1, bw * .72), Math.max(1, bot - top)); });
  // media de 200
  g.strokeStyle = cssv('--blue'); g.setLineDash([4, 4]); g.lineWidth = 1.2; g.beginPath(); let started = false;
  m200.forEach((v, i) => { if (v == null || v < lo || v > hi) { started = false; return; } started ? g.lineTo(x(i), y(v)) : (g.moveTo(x(i), y(v)), started = true); }); g.stroke(); g.setLineDash([]);
  const pline = (arr, col, w) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); let st2 = false;
    arr.forEach((v, i) => { if (v == null || v < lo || v > hi) { st2 = false; return; } st2 ? g.lineTo(x(i), y(v)) : (g.moveTo(x(i), y(v)), st2 = true); }); g.stroke(); };
  if (OV.ema) { pline(CH._e20.slice(st, end), '#f59e0b', 1.3); pline(CH._e50.slice(st, end), '#8b5cf6', 1.3); }
  if (OV.lv && A && A.lv) {
    const L = [];
    (A.lv.sup || []).forEach(([v]) => L.push([v, up, 'S'])); (A.lv.res || []).forEach(([v]) => L.push([v, dn, 'R']));
    if (A.lv.pdh) L.push([A.lv.pdh, ink, LANG === 'en' ? 'PDH' : 'Máx. ayer']); if (A.lv.pdl) L.push([A.lv.pdl, ink, LANG === 'en' ? 'PDL' : 'Mín. ayer']);
    g.font = '10px "Geist Mono", ui-monospace, monospace'; g.textAlign = 'left';
    L.forEach(([v, col, lab]) => { if (v < lo || v > hi) return; const yy = y(v); g.strokeStyle = col; g.globalAlpha = .55; g.setLineDash([6, 4]); g.lineWidth = 1;
      g.beginPath(); g.moveTo(0, yy); g.lineTo(pw, yy); g.stroke(); g.setLineDash([]); g.globalAlpha = 1; g.fillStyle = col; g.fillText(lab, 3, yy - 7); });
    g.font = '11px "Geist Mono", ui-monospace, monospace';
  }
  // último precio
  const last = B[N - 1], ly = y(last[4]);
  if (ly >= 0 && ly <= ph - volH) { const col = last[4] >= last[1] ? up : dn; g.strokeStyle = col; g.setLineDash([2, 3]); g.beginPath(); g.moveTo(0, ly); g.lineTo(pw, ly); g.stroke(); g.setLineDash([]);
    g.fillStyle = col; g.fillRect(pw + 1, ly - 9, axR - 2, 18); g.fillStyle = '#fff'; g.fillText(cpx(last[4]), pw + 6, ly); }
  // RSI(14)
  if (OV.rsi) { const top = ph + 8, rh = rsiH - 12, ry = v => top + rh * (1 - v / 100), R = CH._rsi.slice(st, end);
    g.fillStyle = cssv('--line'); g.globalAlpha = .5; g.fillRect(0, ry(70), pw, ry(30) - ry(70)); g.globalAlpha = 1;
    g.strokeStyle = line; [30, 70].forEach(v => { g.beginPath(); g.moveTo(0, ry(v)); g.lineTo(pw, ry(v)); g.stroke(); });
    g.strokeStyle = cssv('--blue'); g.lineWidth = 1.4; g.beginPath(); let s3 = false;
    R.forEach((v, i) => { if (v == null) { s3 = false; return; } s3 ? g.lineTo(x(i), ry(v)) : (g.moveTo(x(i), ry(v)), s3 = true); }); g.stroke();
    const rv = R.at(-1); g.fillStyle = ink; g.textAlign = 'left'; g.fillText('70', pw + 6, ry(70)); g.fillText('30', pw + 6, ry(30));
    g.fillStyle = cssv('--blue'); g.font = 'bold 11px "Geist Mono", ui-monospace, monospace'; g.fillText('RSI 14 · ' + (rv == null ? '–' : Math.round(rv)), 4, top + 2); g.font = '11px "Geist Mono", ui-monospace, monospace'; }
  // fechas
  g.fillStyle = ink; g.textAlign = 'center';
  const nl = Math.max(2, Math.floor(pw / 90));
  for (let k = 0; k < nl; k++) { const i = Math.round((vis.length - 1) * (k + .5) / nl); g.fillText(fmtT(vis[i][0], LANG === 'en' ? 'en-US' : LOC()).replace(/,? \d{1,2}:\d{2}.*$/, m => CH.tf === '15m' ? m : ''), x(i), H - 8); }
  // cruz
  const hd = document.getElementById('chead');
  const ci = CH.cross != null ? Math.max(0, Math.min(vis.length - 1, Math.floor(CH.cross / bw))) : null;
  const b = ci != null ? vis[ci] : vis.at(-1), prev = ci != null ? (vis[ci - 1] || b) : vis.at(-2) || b;
  if (ci != null) { g.strokeStyle = ink; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(x(ci), 0); g.lineTo(x(ci), ph); g.moveTo(0, y(b[4])); g.lineTo(pw, y(b[4])); g.stroke(); g.setLineDash([]); }
  if (hd) { const ch = b[4] / prev[4] - 1;
    const bi = st + (ci != null ? ci : vis.length - 1), rv = CH._rsi[bi];
    hd.innerHTML = `<span class="muted">${esc(fmtT(b[0]))}</span> O <b>${price(b[1])}</b> H <b>${price(b[2])}</b> L <b>${price(b[3])}</b> C <b class="${cls(ch)}">${price(b[4])}</b> <span class="${cls(ch)}">${pct(ch, true, 2)}</span>${rv != null ? ` · RSI <b>${Math.round(rv)}</b>` : ''}${OV.ema && CH._e20[bi] ? ` · <span style="color:#f59e0b">EMA20 ${price(CH._e20[bi])}</span>` : ''}${OV.ema && CH._e50[bi] ? ` · <span style="color:#8b5cf6">EMA50 ${price(CH._e50[bi])}</span>` : ''}`; }
}
function bindChart() {
  const cv = document.getElementById('cv'); if (!cv) return;
  const pts = new Map(); let lastX = null, pinch = null, moved = false;
  const bwNow = () => (cv.clientWidth - 62) / CH.n;
  cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, e.clientX); lastX = e.clientX; moved = false;
    if (pts.size === 2) { const v = [...pts.values()]; pinch = {d: Math.abs(v[0] - v[1]), n: CH.n}; } });
  cv.addEventListener('pointermove', e => {
    const r = cv.getBoundingClientRect();
    if (pts.has(e.pointerId)) {
      pts.set(e.pointerId, e.clientX);
      if (pts.size === 2 && pinch) { const v = [...pts.values()], d = Math.abs(v[0] - v[1]) || 1; CH.n = Math.round(pinch.n * pinch.d / d); moved = true; drawChart(); return; }
      const dx = e.clientX - lastX; if (Math.abs(dx) > 2) { moved = true; const bars = Math.round(dx / bwNow()); if (bars) { CH.off += bars; lastX = e.clientX; CH.cross = null; drawChart(); } }
    } else if (e.pointerType === 'mouse') { CH.cross = e.clientX - r.left; drawChart(); }
  });
  const upH = e => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (!moved && e.pointerType !== 'mouse') { const r = cv.getBoundingClientRect(); CH.cross = CH.cross == null ? e.clientX - r.left : null; drawChart(); } };
  cv.addEventListener('pointerup', upH); cv.addEventListener('pointercancel', upH);
  cv.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') { CH.cross = null; drawChart(); } });
  cv.addEventListener('wheel', e => { e.preventDefault(); CH.n = Math.round(CH.n * (e.deltaY > 0 ? 1.15 : 0.87)); drawChart(); }, {passive: false});
}
// tiempo real: cada 20 s se piden las últimas velas (cripto y acciones en horario) y se redibuja
setInterval(async () => {
  const box = document.querySelector('.pchart'); if (!box || document.hidden || CH.err || !CH.bars) return;
  const [c, sym] = box.dataset.k.split('|'), a = asset(c, sym); if (!a) return;
  try { const d = await loadBars(a, CH.tf, 3); CH.bars = d.bars; } catch (e) { return; }
  const l = lv(a); if (l && l.p && CH.bars.length) { const b = CH.bars[CH.bars.length - 1]; b[4] = l.p; b[2] = Math.max(b[2], l.p); b[3] = Math.min(b[3], l.p); }
  drawChart(); paintTfInd();
}, 20000);
window.addEventListener('resize', () => drawChart());

/* ---------- views ---------- */
function sigByRule(all) {
  const G = new Map();
  for (const o of all) { const k = o.clase + '|' + o.regla; if (!G.has(k)) G.set(k, []); G.get(k).push(o); }
  const nt = {Validada: 0, Prometedora: 1}, edge = o => Math.abs((o.prob_subida || 0) - (o.prob_normal || 0));
  const gs = [...G.entries()];
  // primero lo que afecta a activos grandes; dentro, por solidez de la evidencia y por efecto
  const big = os => os.some(o => !asset(o.clase, o.activo).ext) ? 0 : 1;
  gs.sort(([, p], [, q]) => (p[0].metrica === 'abs') - (q[0].metrica === 'abs') || big(p) - big(q) || nt[p[0].nota] - nt[q[0].nota] || edge(q[0]) - edge(p[0]));
  return `<div class="sgs">${gs.map(([k, os]) => {
    const o = os.find(x => !asset(x.clase, x.activo).ext) || os[0], isAbs = o.metrica === 'abs', up = o.direccion === 'alcista', R = (D.byRule[o.clase + '|' + o.regla] || []).find(x => x.h === o.horizonte) || {};
    const pl = tr(HL(o.clase, o.horizonte)), info = D.info[o.regla] || {}, open = (S.sopen || {})[k];
    os.sort(sigOrder); const list = open ? os.slice(0, 150) : os.slice(0, 4);
    const same = !isAbs && Math.abs((o.prob_subida || 0) - (o.prob_normal || 0)) < .02;
    const contra = !isAbs && info.expect && info.expect !== 'vol' && (info.expect === 'sube') !== up;
    const line = isAbs ? `Over the next ${nx(pl)}, moves averaged <b>${ep(o.rend_medio, false, 1)}</b> in either direction. Useful for sizing and stops, not for direction.`
      : same ? `The price rose about as often as usual (${ep(o.prob_subida, false, 0)}, normally ${ep(o.prob_normal, false, 0)}), but the average result over the next ${nx(pl)} was ${up ? 'better' : 'worse'} than normal: <b class="${up ? 'up' : 'dn'}">${ep(o.rend_medio, true, 1)}</b>.`
      : `Price rose <b class="${up ? 'up' : 'dn'}">${ep(o.prob_subida, false, 0)}</b> of the time over the next ${nx(pl)}, versus ${ep(o.prob_normal, false, 0)} normally. Half of the results landed between ${ep(o.rango_bajo, true, 1)} and ${ep(o.rango_alto, true, 1)}.`;
    return `<section class="card sg"><div class="row between" style="align-items:flex-start"><div><h2>${esc(tr(o.senal))}</h2><span class="xs muted" data-en>${o.clase === 'cripto' ? 'Crypto' : 'Stocks'}, ${esc(tr(info.family || o.familia || ''))}, ${pl}</span></div>${isAbs ? `<span class="tag c-pink">${esc(tr(o.direccion))}</span>` : `<span class="vp ${up ? 'l' : 's'}">${up ? '↑ Bullish' : '↓ Bearish'}</span>`}</div>
      ${isAbs || same ? '' : `<div class="cmp" role="img" aria-label="After the signal ${ep(o.prob_subida, false, 0)}, normally ${ep(o.prob_normal, false, 0)}"><i class="${up ? 'up' : 'dn'}" style="width:${(o.prob_subida || 0) * 100}%"></i><u style="left:${(o.prob_normal || 0) * 100}%"></u></div>`}
      <p class="sm" data-en>${line}</p>
      <p class="xs muted" data-en>${evTxt(o.nota)}${R.nef_ALL ? `, ${Math.round(R.nef_ALL).toLocaleString('en-US')} independent periods` : ''}.${contra ? ` Textbooks read this pattern as ${up ? 'bearish' : 'bullish'}; the data shows the opposite.` : ''}</p>
      <div class="sgl">${list.map(x => { const a = asset(x.clase, x.activo); return `<button class="sgr" data-asset="${esc(x.clase)}|${esc(x.activo)}"><span><b>${esc(x.activo)}</b><span class="nm">${esc(nameOf(a))}</span></span><span class="num">${lp(a)}</span><span class="num">${lc(a, false)}</span></button>`; }).join('')}</div>
      ${os.length > 4 ? `<button class="more" data-sgo="${esc(k)}">${open ? 'Show fewer' : `Show all ${os.length}`}</button>` : ''}</section>`;
  }).join('')}</div>`;
}
function sigByAsset(all) {
  const seen = new Map();
  for (const o of all) { const k = o.clase + '|' + o.activo; if (!seen.has(k)) seen.set(k, []); seen.get(k).push(o); }
  const soloVol = os => os.every(o => o.metrica === 'abs') ? 1 : 0, rows = [...seen.values()].sort((p, q) => soloVol(p) - soloVol(q) || sigOrder(p[0], q[0])), lim = S.slim || 40;
  return `<div class="list">${rows.slice(0, lim).map(os => {
    os.sort((x, y) => (x.metrica === 'abs') - (y.metrica === 'abs') || y.score - x.score);
    const o = os[0], a = asset(o.clase, o.activo), abs = o.metrica === 'abs', up = o.direccion === 'alcista', n = Math.max(o.confluencia || 1, os.length);
    return `<button class="li sa" data-asset="${esc(o.clase)}|${esc(o.activo)}"><span><b>${esc(o.activo)}</b> <span class="nm">${esc(nameOf(a))}</span><span class="xs muted sl" data-en>${esc(tr(o.senal))}${n > 1 ? ` and ${n - 1} more` : ''}</span></span><span class="num">${lp(a)}<br>${lc(a, false)}</span><span class="num">${abs ? '<span class="vp w">± Vol</span>' : `<span class="vp ${up ? 'l' : 's'}">${up ? '↑' : '↓'} ${esc(tr(HL(o.clase, o.horizonte)))}</span>`}</span></button>`;
  }).join('')}</div>${rows.length > lim ? `<button class="chip" data-smore style="align-self:center">Show more (${rows.length - lim} left)</button>` : ''}`;
}
/* ---------- ayudas de las vistas nuevas (texto ya en inglés: el contenedor lleva data-en y el traductor no lo toca) ---------- */
const en = t => enNum(String(t));
const ep = (x, s = false, d = 1) => enNum(pct(x, s, d)).replace(/^-/, '−');
const nameOf = a => a && a.name && a.name !== a.symbol ? a.name.replace(/,? (Halifax Pfd|each representing|Limited each|Subordinate|Unsponsored|Registered|Ordinary Shares|Common Stock).*$/i, '').replace(/,? (Company )?(Ltd\.?|plc|S\.A\.|Inc\.?|Limited)$/i, '') : '';
const nx = pl => String(pl).replace(/^1 /, '');
const evTxt = n => n === 'Validada' ? 'Validated: it held up after testing many ideas at once' : n === 'Prometedora' ? 'Promising: it held up on unseen data, but could still be chance' : 'No reliable effect';
const itvSeg = () => `<div class="seg sm" role="group" aria-label="Time frame"><button data-itv="1d" aria-pressed="${S.itv === '1d'}" title="Daily candles: horizons from 1 day to 1 month">Days</button><button data-itv="1h" aria-pressed="${S.itv === '1h'}" title="1-hour candles: horizons from 1 hour to 3 days">Hours${lk('corto')}</button></div>`;
const plazoSel = () => `<select class="sel" id="plz" aria-label="Horizon"><option value="all">Any horizon</option>${PL().map(l => `<option value="${esc(l)}"${S.plazo === l ? ' selected' : ''}>${esc(tr(l))}</option>`).join('')}</select>`;
const nyDay = (k = 0) => new Date(Date.now() + k * 864e5).toLocaleDateString('en-CA', {timeZone: 'America/New_York'});
const daysN = iso => Math.round((new Date(iso + 'T12:00:00Z') - new Date(nyDay() + 'T12:00:00Z')) / 864e5);
const daysTo = iso => { const n = daysN(iso); return n <= 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`; };
const dayEn = (iso, short, year) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', year ? {month: 'short', day: 'numeric', year: 'numeric'} : short ? {month: 'short', day: 'numeric'} : {weekday: 'short', month: 'short', day: 'numeric'});
const nextEarn = s => { if (!AP || AP === 'loading') return null; const r = earnOf(s), x = (AP.proximos || {})[s]; return r || (x && x.fecha && x.fecha >= nyDay() ? x : null); };
const qEn = iso => { const d = new Date(iso + 'T12:00:00Z'); return `Q${Math.floor(d.getUTCMonth() / 3) + 1} ${d.getUTCFullYear()}`; };
const MACN = {'Diferencial de crédito de empresas': 'Corporate credit', 'Estrés financiero': 'Financial stress', 'Liquidez neta de la Fed': 'Net liquidity', 'Lo que espera el mercado de la Fed (12 meses)': 'Expected Fed moves', 'Inflación subyacente (IPC)': 'Core inflation', 'Regla de Sahm (empleo)': 'Job market', 'Curva de tipos 10 años − 3 meses': 'Yield curve', 'Condiciones financieras (Fed de Chicago)': 'Financial conditions', 'Dólar (3 meses)': 'US dollar, 3 months', 'Tipo real a 10 años (3 meses)': 'Real yields, 3 months'};
const sigOrder = (x, y) => (x.clase === y.clase ? 0 : x.clase === 'acciones' ? -1 : 1) || (asset(x.clase, x.activo).rank || 9e3) - (asset(y.clase, y.activo).rank || 9e3);
// soporte o resistencia donde el precio giró al menos dos veces, a menos de un cuarto del rango diario
const tested = (a, k) => { const l = a.lv, p = curPrice(a); if (!l || !p || !l.atr) return null; const x = (k === 's' ? l.sup : l.res) || []; const h = x.find(([v, t]) => t >= 2 && Math.abs(p - v) < .25 * l.atr); return h ? h[0] : null; };
const fcapE = x => x >= 1e12 ? `$${(x / 1e12).toFixed(2)}T` : x >= 1e9 ? `$${(x / 1e9).toFixed(1)}B` : `$${Math.round(x / 1e6)}M`;
function vOpps() {
  const plz = o => S.plazo === 'all' || HL(o.clase, o.horizonte) === S.plazo;
  const dirOk = o => { const d = S.sdir || 'all'; return d === 'all' || (d === 'vol' ? o.metrica === 'abs' : o.metrica !== 'abs' && (o.direccion === 'alcista') === (d === 'L')); };
  const all0 = D.opportunities.filter(o => inCls(o.clase) && plz(o) && dirOk(o) && asset(o.clase, o.activo));
  const uniq = new Set(all0.map(o => o.clase + '|' + o.activo));
  const all = all0.filter(o => allowed(asset(o.clase, o.activo)));
  const mine = new Set(all.map(o => o.clase + '|' + o.activo)), hiddenSig = uniq.size - mine.size;
  const view = S.sview || 'sig', b = (attr, v, cur, n) => `<button class="chip sm" data-${attr}="${v}" aria-pressed="${cur === v}">${n}</button>`;
  let h = `<div class="head"><div class="row between"><h1>Signals</h1>${itvSeg()}</div><p data-en>Technical patterns active right now, with what the price did after each one in the past. Use them to know what to look at, not as a buy or sell order.</p></div>
  <div class="fbar"><div class="seg" role="group" aria-label="View"><button data-sview="sig" aria-pressed="${view === 'sig'}">By signal</button><button data-sview="asset" aria-pressed="${view === 'asset'}">By asset</button></div>${plazoSel()}</div>
  <div class="chips scan" role="group" aria-label="Direction">${b('sdir', 'all', S.sdir || 'all', 'All')}${b('sdir', 'L', S.sdir, '↑ Bullish')}${b('sdir', 'S', S.sdir, '↓ Bearish')}${b('sdir', 'vol', S.sdir, 'Volatility')}</div>${concBanner()}`;
  if (hiddenSig) h += `<button class="card upg slim" data-lock="${LIM().top < 100 ? 'top100' : 'top1000'}"><span data-en>🔒 <b>${hiddenSig} more assets</b> have signals right now, outside your top ${LIM().top}.</span><span class="chev">›</span></button>`;
  if (!all.length) return h + `<div class="empty" data-en>No signals match these filters right now. That happens: most days most assets do nothing unusual.${S.plazo !== 'all' || (S.sdir && S.sdir !== 'all') ? ' <button class="lnk" data-sreset><b>Clear filters</b></button>' : ''}</div>`;
  return h + (view === 'asset' ? sigByAsset(all) : sigByRule(all)) + `<p class="xs muted" data-en>“Normally” is how often the price rises over the same period with no signal at all. Results come from history the test had never seen, after costs. Past behaviour doesn't guarantee future results.</p>`;
}


const tcls = (t, n) => !t ? n : t.label.startsWith('Alcista') ? 'up' : t.label.startsWith('Bajista') ? 'dn' : n;
const fcap = x => !x ? '' : x >= 1e12 ? nf(x / 1e12, 2) + ' bill. $' : x >= 1e9 ? nf(x / 1e9, x >= 1e11 ? 0 : 1) + ' mil M$' : nf(x / 1e6, 0) + ' M$';
const rankTxt = a => a ? `· Nº ${a.rank} por capitalización${a.cap ? ' (' + fcap(a.cap) + ')' : ''}` : '';
function tradeScore(a, mode) {
  const L = [], Sh = [];
  for (const id of a.signals) {
    const info = D.info[id];
    if (!info || info.metric !== 'ret') continue;
    if (mode === 'rev' && !['Reversión', 'Rachas'].includes(info.family)) continue;
    if (a.clase === 'cripto' && D.meta.btc && D.meta.btc.bajista && (D.meta.contra_btc || []).includes(id)) continue;  // BTC bajista: sin señales de rebote
    const b = bestRow(a.clase, id, S.plazo);
    if (!b || !['Validada', 'Prometedora'].includes(b.nota) || !(b.neto_oos > 0)) continue;
    if (a.clase === 'cripto' && D.meta.btc && D.meta.btc.bajista && b.direccion === 'alcista' && D.meta.bear_max_h && b.h > D.meta.bear_max_h) continue;  // BTC bajista: rebotes solo a corto plazo
    const w = (b.nota === 'Validada' ? 1 : .5) * Math.abs(b.mean_OOS || 0) / Math.sqrt(b.h);
    (b.direccion === 'alcista' ? L : Sh).push({id, info, b, w, st: a.rs && a.rs[id]});
  }
  const sL = L.reduce((x, i) => x + i.w, 0), sS = Sh.reduce((x, i) => x + i.w, 0), dir = sL >= sS ? 'L' : 'S';
  const fav = (dir === 'L' ? L : Sh).sort((x, y) => y.w - x.w), con = dir === 'L' ? Sh : L;
  return {score: Math.abs(sL - sS), dir, fav, con, top: fav[0]};
}

function swingSetup(a) {
  const i = a.ind || {};
  if (i.close == null || i.sma200 == null || i.mom_3m == null) return null;
  const upT = i.close > i.sma200 && i.mom_3m > 0 && (i.mom_12m == null || i.mom_12m > 0);
  const dnT = i.close < i.sma200 && i.mom_3m < 0 && (i.mom_12m == null || i.mom_12m < 0);
  const pb = [];
  if (upT) {
    if (i.rsi2 < 20) pb.push(`RSI(2) en ${nf(i.rsi2, 0)} (sobreventa de pocos días)`);
    if (i.rsi14 < 45) pb.push(`RSI(14) en ${nf(i.rsi14, 0)}`);
    if (i.streak <= -2) pb.push(`${-i.streak} velas rojas seguidas`);
    if (i.ema20 && i.close < i.ema20) pb.push(`por debajo de su media de 20 (${pct(i.close / i.ema20 - 1, true)})`);
    return pb.length ? {dir: 'L', pb, rule: 'swing_largo'} : null;
  }
  if (dnT) {
    if (i.rsi2 > 80) pb.push(`RSI(2) en ${nf(i.rsi2, 0)} (sobrecompra de pocos días)`);
    if (i.rsi14 > 55) pb.push(`RSI(14) en ${nf(i.rsi14, 0)}`);
    if (i.streak >= 2) pb.push(`${i.streak} velas verdes seguidas`);
    if (i.ema20 && i.close > i.ema20) pb.push(`por encima de su media de 20 (${pct(i.close / i.ema20 - 1, true)})`);
    return pb.length ? {dir: 'S', pb, rule: 'swing_corto'} : null;
  }
  return null;
}
function vSwing(head) {
  if (S.itv !== '1d') return head + `<div class="empty" data-en>This scanner uses daily candles. <button class="lnk" data-itv="1d"><b>Switch to Days</b></button></div>`;
  const all = D.assets.filter(a => inCls(a.clase) && allowed(a)).map(a => ({a, s: swingSetup(a)})).filter(x => x.s && (S.side === 'both' || S.side === x.s.dir))
    .map(x => ({...x, on: x.a.signals.includes(x.s.rule)})).sort((p, q) => q.on - p.on || q.s.pb.length - p.s.pb.length || sigOrder({clase: p.a.clase, activo: p.a.symbol}, {clase: q.a.clase, activo: q.a.symbol}));
  if (!all.length) return head + `<div class="empty" data-en>No asset is in a long trend and a short pullback at the same time right now. That's normal: it doesn't happen every day.</div>`;
  // una sola vez por clase y dirección, qué pasó en el historial tras el patrón completo
  const st = {}; for (const {a, s} of all) st[a.clase + s.dir] ||= {c: a.clase, L: s.dir === 'L', b: bestRow(a.clase, s.rule, 'all')};
  const note = Object.values(st).filter(x => x.b && x.b.win_OOS != null).map(({c, L, b}) => { const p = L ? b.win_OOS : 1 - b.win_OOS, q = L ? b.base_win_OOS : 1 - b.base_win_OOS; return `<li>${c === 'cripto' ? 'Crypto' : 'Stocks'}, ${L ? 'uptrend with a dip' : 'downtrend with a bounce'}: ${L ? 'rose' : 'fell'} ${ep(p, false, 0)} of the time over the next ${nx(tr(HL(c, b.h)))}, normally ${ep(q, false, 0)}.</li>`; }).join('');
  const rows = all.slice(0, S.rlim || 30);
  return head + (note ? `<div class="card" style="gap:6px" data-en><b>What happened after this pattern</b><ul class="ticks sm">${note}</ul><p class="xs muted">A small gap with “normally” means the pattern on its own adds little: use it to build a shortlist.</p></div>` : '') + `<div class="list">${rows.map(({a, s, on}) => { const L = s.dir === 'L', i = a.ind || {};
    return `<button class="li sa" data-asset="${esc(lvKey(a))}"><span><b>${esc(a.symbol)}</b> <span class="nm">${esc(nameOf(a))}</span><span class="xs sl" data-en><span class="${cls(i.mom_12m)}">${ep(i.mom_12m, true, 0)}</span> <span class="muted">in 12 months,</span> <span class="${cls(a.r5)}">${ep(a.r5, true, 1)}</span> <span class="muted">in 5 days, RSI ${Math.round(a.rsi ?? 50)}</span></span></span><span class="num">${lp(a)}<br>${lc(a, false)}</span><span class="num"><span class="vp ${L ? 'l' : 's'}">${L ? '↑' : '↓'} ${on ? 'Full' : 'Partial'}</span></span></button>`; }).join('')}</div>${all.length > rows.length ? `<button class="chip" data-rmore style="align-self:center">Show more (${all.length - rows.length} left)</button>` : ''}<p class="xs muted" data-en>“Full” means every condition of the pattern is met today; “partial”, only some. The arrow is the direction of the long trend.</p>`;
}

const isContra = x => x.info.expect !== 'vol' && ((x.info.expect === 'sube') !== (x.b.direccion === 'alcista'));
function verdict(a) {
  if (a.bad) return {d: 'W', label: 'Sin datos fiables', t: {fav: [], con: [], score: 0}};
  const t = tradeScore(a, 'best');
  if (!t.top) return {d: 'W', label: 'Sin sesgo claro', t};
  const b = t.top.b, val = t.fav.filter(x => x.b.nota === 'Validada').length;
  const conf = val >= 1 && t.fav.length >= 2 && !t.con.length ? 'Alta' : val >= 1 || t.fav.length >= 2 ? 'Media' : 'Baja';
  if (a.clase === 'cripto' && S.itv === '1h' && conf !== 'Alta') return {d: 'W', label: 'Sin sesgo claro', t};  // cripto en 1 hora: solo evidencia alta
  return {d: t.dir, label: t.dir === 'L' ? 'Alcista' : 'Bajista', t, b, conf};
}
const vpill = v => v.d === 'W' ? '<span class="vp w">–</span>' : `<span class="vp ${v.d === 'L' ? 'l' : 's'}">${v.d === 'L' ? '↑ Alcista' : '↓ Bajista'}</span>`;
function verdictCard(a) {
  const v = verdict(a), c = a.clase;
  if (v.d === 'W') return `<div class="card vd"><h2>No clear bias from signals</h2><p class="sm muted" data-en>None of the patterns active in ${esc(a.symbol)} today had a measured effect in past data. The indicators and levels on this page describe where it stands.</p></div>`;
  const L = v.d === 'L', b = v.b, p = L ? b.win_OOS : 1 - b.win_OOS, base = L ? b.base_win_OOS : 1 - b.base_win_OOS;
  const contra = v.t.fav.some(isContra), names = l => l.slice(0, 3).map(x => esc(tr(x.info.name))).join('; ');
  return `<div class="card vd ${L ? 'l' : 's'}"><div class="row between wrapr"><h2>${L ? '↑ Bullish' : '↓ Bearish'} bias from signals</h2><span class="sm muted" data-en>${esc(tr(HL(c, b.h)))}, ${{Alta: 'strong', Media: 'moderate', Baja: 'weak'}[v.conf]} evidence</span></div>
  <p class="sm" data-en>After its main signal, the price ${L ? 'rose' : 'fell'} <b>${ep(p, false, 0)}</b> of the time over the next ${esc(nx(tr(HL(c, b.h))))}, versus ${ep(base, false, 0)} normally. Half of the results landed between ${ep(b.p25_ALL, true)} and ${ep(b.p75_ALL, true)}${b.nef_ALL ? ` (${Math.round(b.nef_ALL).toLocaleString('en-US')} independent periods)` : ''}.</p>
  <p class="sm" data-en><span class="muted">In favour:</span> ${names(v.t.fav)}${v.t.fav.length > 3 ? ` and ${v.t.fav.length - 3} more` : ''}.${v.t.con.length ? ` <span class="muted">Against:</span> ${names(v.t.con)}.` : ''}</p>
  ${contra ? `<p class="xs muted" data-en>The chart may look ${L ? 'weak' : 'strong'}: in theory this pattern is ${L ? 'bearish' : 'bullish'}, but in the data the price ${L ? 'bounced' : 'pulled back'} more often afterwards.</p>` : ''}
  <p class="xs muted" data-en>Statistics about the past, not a recommendation.</p></div>`;
}

/* ---------- ¿Es rentable? (base de datos) ---------- */
let RENT;
async function loadRent() {
  RENT = 'loading';
  const got = await Promise.all([RAW.replace('latest.json', 'rentabilidad.json'), 'data/rentabilidad.json'].map(u => fetch(u, {cache: 'no-store'}).then(r => r.ok ? r.json() : null).catch(() => null)));
  RENT = got.filter(Boolean).sort((a, b) => (b.generado > a.generado) - (b.generado < a.generado))[0] || null;
  render();
}
function rentCard() {
  if (RENT === undefined) loadRent();
  if (!RENT || RENT === 'loading') return '';
  const ks = Object.keys(RENT.metodos || {}).sort(), M = ks.length && RENT.metodos[ks.at(-1)].global ? RENT.metodos[ks.at(-1)] : RENT.metodos && (RENT.metodos.v2 || Object.values(RENT.metodos).pop());
  if (!M || !M.global) return '';
  const g = M.global, vcol = g.veredicto === 'Rentable' ? 'var(--up)' : g.veredicto === 'Pierde dinero' ? 'var(--dn)' : 'var(--amber)';
  let eq = 0; const pts = (M.curva || []).map(([d, v]) => (eq += v, [d, eq]));
  const curve = pts.length > 1 ? spark(pts.map(p => p[1]), 300, 60) : '';
  const vc = x => x.veredicto === 'Rentable' ? 'var(--up)' : x.veredicto === 'Pierde dinero' ? 'var(--dn)' : 'var(--muted)';
  const row = (k, x) => x ? `<div class="li rtr"><span><b>${esc(k)}</b><br><span class="xs" style="color:${vc(x)}">${esc(x.veredicto)}</span><span class="xs muted"> · ${x.fotos} fotos</span></span><span class="num">${x.n}</span><span class="num">${pct(x.aciertos, false, 0)}</span><span class="num ${cls(x.medio)}">${pct(x.medio, true, 2)}</span></div>` : '';
  const tbl = (title, o, lim) => o ? `<details class="sect"><summary><b>${title}</b><span class="chev">›</span></summary><div class="sectb"><div class="list"><div class="li rtr h"><span></span><span class="num">Nº</span><span class="num">Acierto</span><span class="num">Media</span></div>${Object.entries(o).filter(([, x]) => x).sort((a, b) => b[1].n - a[1].n).slice(0, lim || 50).map(([k, x]) => row(k, x)).join('')}</div></div></details>` : '';
  return `<div class="card" style="gap:10px"><div class="row between"><b style="font-size:18px">¿Es rentable el algoritmo?</b><b style="color:${vcol}">${esc(g.veredicto)}</b></div>
  <p class="sm">Simulación: si cada lectura se hubiese operado con <b>100 $</b> (${g.n.toLocaleString(LOC())} operaciones ya cerradas, costes incluidos), el resultado sería <b class="${cls(g.total)}">${g.total >= 0 ? '+' : '−'}${Math.abs(g.total * 100).toLocaleString(LOC(), {maximumFractionDigits: 0})} $</b>: ${pct(g.medio, true, 2)} de media por operación, ${pct(g.aciertos, false, 0)} de aciertos (el bot esperaba ${pct(g.esperado, false, 0)}).</p>
  ${curve ? `<div>${curve}<div class="xs muted">Ganancia acumulada por día de cierre</div></div>` : ''}
  <p class="xs muted">Solo cuenta lo que la web mostró como sesgo (señales validadas o prometedoras).${M.experimental ? ` Aparte se miden las señales experimentales de 1 hora, que la web no muestra: ${M.experimental.n.toLocaleString(LOC())} operaciones, ${pct(M.experimental.aciertos, false, 0)} de aciertos, ${pct(M.experimental.medio, true, 2)} de media.` : ''}</p>
  <div class="g4 rk"><div class="kpi"><span class="xs muted">Factor de beneficio</span><b class="num">${g.factor != null ? String(g.factor).replace('.', ',') : '–'}</b><span class="xs muted">ganado ÷ perdido</span></div><div class="kpi"><span class="xs muted">Fotos independientes</span><b class="num">${g.fotos}</b><span class="xs muted">hacen falta ≥ 20</span></div><div class="kpi"><span class="xs muted">Mejor / peor</span><b class="num">${pct(g.mejor, true, 1)} / ${pct(g.peor, true, 1)}</b></div><div class="kpi"><span class="xs muted">Estadístico t</span><b class="num">${g.t != null ? String(g.t).replace('.', ',') : '–'}</b><span class="xs muted">&gt; 2 = no es suerte</span></div></div>
  <p class="xs muted">Las predicciones de una misma foto dependen del mismo movimiento del mercado, por eso la prueba cuenta cada foto como un solo caso. «Rentable» exige al menos 20 fotos y un t mayor que 2. Todo se guarda en una base de datos (SQLite) con cada pasada: activos, señales, oportunidades, reglas y predicciones con su resultado. <a href="https://github.com/submarineblue8-source/Projects/raw/datos/radar.db.gz">Descargar la base de datos</a> · <a href="${RAW.replace('latest.json', 'predicciones.csv')}">predicciones en CSV</a></p>
  ${tbl('Por temporalidad', {'Velas diarias': (M.intervalo || {})['1d'], 'Velas de 1 hora': (M.intervalo || {})['1h']})}${tbl('Por plazo', M.plazo)}${tbl('Por nivel de evidencia', M.conf)}${tbl('Por clase', M.clase)}${tbl('Por sesgo', {'Alcista': (M.dir || {}).L, 'Bajista': (M.dir || {}).S})}${tbl('Por señal', M.senal, 40)}</div>`;
}
function vTrack() {
  const m = S.tm, CP = m === '1h';
  const tchip = (v, n) => `<button class="chip" data-tm="${v}" aria-pressed="${m === v}">${n}</button>`;
  const head0 = `<div class="head"><h1>¿Acierta el bot?</h1><p>${CP ? 'Cada 2 horas se guarda una foto de las conclusiones con velas de 1 hora (plazos de 1 hora a 3 días). Como a tan corto plazo casi ninguna señal cubre los costes, aquí se guardan también las <b>experimentales</b>: las que acertaron más de lo normal en el pasado aunque no lleguen a ganar tras comisiones. Mañana ya se sabe si acertaron.' : 'Cada día se guarda una foto de las lecturas (sesgo alcista o bajista, plazo y precio en ese momento). Cuando pasa el plazo, se comprueba si el precio fue en la dirección prevista, ya descontados los costes. Así vemos si las probabilidades del pasado se cumplen en el futuro.'}</p></div>
  <div class="chips" role="group" aria-label="Plazo del seguimiento">${tchip('d', 'Diario · 1 día a 1 mes')}${tchip('1h', 'Corto plazo · 1 hora a 3 días')}</div>`;
  if (TRKS[m] === undefined) loadTrack(m);
  const rc = rentCard(), head = head0 + rc;
  if (TRKS[m] === undefined || TRKS[m] === 'loading') return head + `<div class="empty">Cargando seguimiento…</div>`;
  const TRK = TRKS[m];
  if (!TRK || !TRK.total) return head + `<div class="empty">${CP ? 'Aún no hay predicciones de corto plazo. La primera foto se guarda en la próxima pasada del bot (cada 2 horas) y las de 1 hora se comprueban en la siguiente.' : 'Aún no hay predicciones guardadas. La primera foto se guarda en la próxima ejecución del bot; las de 1 día se comprueban al día siguiente y las de 1 mes, a los 30 días.'}</div>`;
  const MET = TRK.metodo, preds = TRK.predicciones.filter(p => inCls(p.clase) && (!MET || p.metodo === MET));
  const allRes = TRK.predicciones.filter(p => inCls(p.clase) && p.estado === 'resuelta');
  const res = preds.filter(p => p.estado === 'resuelta'), pend = preds.filter(p => p.estado === 'pendiente');
  const hit = res.length ? res.filter(p => p.acierto).length / res.length : null;
  const esp = res.length ? res.reduce((a, p) => a + (p.prob || 0), 0) / res.length : null;
  const rm = res.length ? res.reduce((a, p) => a + p.rend_op, 0) / res.length : null;
  const kpi = (lab, val, sub, col) => `<div class="kpi"><span class="muted xs">${lab}</span><b style="color:${col || 'var(--ink)'}">${val}</b><span class="xs muted">${sub || '&nbsp;'}</span></div>`;
  let h = head + `<div class="g2 g4">${kpi('Predicciones guardadas', preds.length.toLocaleString(LOC()), `${TRK.fotos.length} foto${TRK.fotos.length > 1 ? 's' : ''} desde el ${new Date(TRK.fotos[0].length > 10 ? TRK.fotos[0] + ':00Z' : TRK.fotos[0]).toLocaleDateString(LOC())}`)}
  ${kpi('Ya comprobadas', res.length.toLocaleString(LOC()), `${pend.length} pendientes`)}
  ${kpi('Aciertos reales', hit == null ? '–' : pct(hit, false, 0), esp == null ? 'aún sin comprobar' : `el bot esperaba ${pct(esp, false, 0)}`, hit == null ? '' : hit >= esp ? 'var(--up)' : 'var(--dn)')}
  ${kpi('Resultado medio por operación', rm == null ? '–' : pct(rm, true, 2), 'después de costes', rm == null ? '' : rm >= 0 ? 'var(--up)' : 'var(--dn)')}</div>`;
  if (res.length) {
    const grp = (key, title, src = res) => { const ks = [...new Set(src.map(p => p[key]))].sort();
      return `<div class="card" style="gap:12px"><h2>${title}</h2>${ks.map(k => { const r = src.filter(p => p[key] === k), a = r.filter(p => p.acierto).length / r.length, e = r.reduce((x, p) => x + (p.prob || 0), 0) / r.length;
        return `<div class="col" style="gap:4px"><div class="row between sm"><b>${esc(k === 'L' ? 'Alcistas' : k === 'S' ? 'Bajistas' : k === 'v1' ? 'Método anterior (v1)' : k === 'v2' ? 'Método actual (v2)' : CLS[k] || k)}</b><span class="muted">${r.length} · aciertos <b style="color:${a >= e ? 'var(--up)' : 'var(--dn)'}">${pct(a, false, 0)}</b> (esperado ${pct(e, false, 0)})</span></div><div class="cmp"><i style="width:${a * 100}%;background:${a >= e ? 'var(--up)' : 'var(--dn)'}"></i><u style="left:${e * 100}%"></u></div></div>`; }).join('')}</div>`; };
    h += `<div class="grid">${grp('plazo', 'Por plazo')}${grp('conf', 'Por nivel de evidencia')}${grp('dir', 'Alcistas y bajistas')}${new Set(allRes.map(p => p.metodo)).size > 1 ? grp('metodo', 'Método anterior frente al actual', allRes) : ''}</div>`;
  } else h += `<div class="banner" style="background:var(--bluebg);color:var(--blue)"><p>Todavía no se ha cumplido el plazo de ninguna predicción. ${CP ? 'Las de 1 hora se comprueban en la siguiente pasada del bot.' : 'Las primeras comprobaciones llegan al día siguiente de la primera foto.'}</p></div>`;
  const row = p => { const L = p.dir === 'L', r = p.rend_op;
    return `<button class="li trk" data-asset="${esc(p.clase)}|${esc(p.symbol)}"><span><b>${esc(p.symbol)}</b><br><span class="xs muted">${new Date(p.fecha_vela).toLocaleString(LOC(), CP ? {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'} : {day: 'numeric', month: 'short'})} · ${p.conf === 'Experimental' ? '<span class="tag" style="padding:0 6px">exp.</span> ' : ''}${esc(p.senal)}</span></span>
      <span>${vpill({d: p.dir})}<br><span class="xs muted">⏱ ${esc(p.plazo)}</span></span>
      <span class="num">${p.estado === 'resuelta' ? `<span class="${p.acierto ? 'up' : 'dn'}" style="font-weight:700">${p.acierto ? '✓ Acierto' : '✗ Fallo'}</span>` : `<span class="xs muted">${p.velas_pasadas}/${p.velas_total} velas</span>`}<br><span class="${r >= 0 ? 'up' : 'dn'}">${pct(r, true, 1)}</span></span></button>`; };
  if (pend.length) h += `<div class="sec"><h2>En curso (${pend.length})</h2><p class="sm muted">Resultado provisional si cerraras hoy, ya con costes.</p><div class="list">${pend.slice().sort((a, b) => (b.velas_pasadas / b.velas_total) - (a.velas_pasadas / a.velas_total)).slice(0, 60).map(row).join('')}</div></div>`;
  if (MET && TRK.predicciones.some(p => p.metodo !== MET)) h += `<p class="sm muted">Las predicciones del método anterior (v1, hasta el 29/11/2026 por la noche) se siguen comprobando para compararlas, pero no cuentan en los totales de arriba.</p>`;
  if (res.length) h += `<div class="sec"><h2>Comprobadas (${res.length})</h2><div class="list">${res.slice().reverse().slice(0, 60).map(row).join('')}</div></div>`;
  return h + `<p class="sm muted">Se acierta si el precio se movió en la dirección prevista al cumplirse el plazo. El resultado incluye comisiones (${pct(D.meta.costs.acciones, false, 1)} en acciones y ${pct(D.meta.costs.cripto, false, 1)} en cripto). Con pocas predicciones los porcentajes cambian mucho: hacen falta semanas para sacar conclusiones. Todas las predicciones están en <a href="https://github.com/submarineblue8-source/Projects/blob/main/tradebot/web/data/predicciones.csv" target="_blank" rel="noopener">predicciones.csv</a> (se abre con Excel).</p>`;
}
function vRank() {
  const tools = {best: ['Ranking', 'Assets whose active signals had the strongest results in past data, after costs. Bullish means the price tended to rise afterwards; bearish, to fall.'],
    rev: ['Reversals', 'Assets after a sharp move, where bounces or pullbacks have been more frequent than normal in past data.'],
    swing: ['Pullback scanner', 'Assets in a trend of several months that have moved against it for a few days.'],
    div: ['Divergence scanner', 'Assets where price and momentum disagree on the 1-hour, 4-hour, 12-hour or daily chart, and on how many at once.']};
  const chip = (k, v, n) => `<button class="chip sm" data-${k}="${v}" aria-pressed="${S[k] === v}">${n}</button>`;
  const [ti, de] = tools[S.rmode] || tools.best;
  let h = `<div class="head"><button class="lnk back" data-tab="more">‹ Extras</button><div class="row between"><h1>${ti}</h1>${S.rmode === 'div' || S.rmode === 'swing' ? '' : itvSeg()}</div><p data-en>${de}</p></div>`;
  if (S.rmode === 'div') return vDiv(h);
  h += `${S.rmode === 'swing' ? '' : `<div class="fbar"><div class="seg" role="group" aria-label="Type"><button data-rmode="best" aria-pressed="${S.rmode === 'best'}">All signals</button><button data-rmode="rev" aria-pressed="${S.rmode === 'rev'}">Reversals</button></div>${plazoSel()}</div>`}
  <div class="chips scan" role="group" aria-label="Direction">${chip('side', 'both', 'All')}${chip('side', 'L', '↑ Bullish')}${chip('side', 'S', '↓ Bearish')}</div>`;
  if (S.rmode === 'swing') return vSwing(h);
  const rows = D.assets.filter(a => inCls(a.clase) && allowed(a)).map(a => ({a, t: tradeScore(a, S.rmode)}))
    .filter(x => x.t.score > 0 && x.t.top && (S.side === 'both' || (S.side === 'L') === (x.t.dir === 'L')))
    .sort((x, y) => y.t.score - x.t.score || (x.a.rank || 9e3) - (y.a.rank || 9e3)).slice(0, S.rlim || 30);
  h += concBanner();
  if (!rows.length) return h + `<div class="empty" data-en>No asset has a signal with a measured effect for these filters right now.</div>`;
  return h + `<div class="list">${rows.map(({a, t}, k) => {
    const L = t.dir === 'L', b = t.top.b, c = a.clase, p = L ? b.win_OOS : 1 - b.win_OOS, base = L ? b.base_win_OOS : 1 - b.base_win_OOS;
    return `<button class="li rk2" data-asset="${esc(c)}|${esc(a.symbol)}"><span class="rkn mono">${k + 1}</span><span><b>${esc(a.symbol)}</b> <span class="nm">${esc(nameOf(a))}</span><span class="xs muted sl" data-en>${esc(tr(t.top.info.name))}${t.fav.length > 1 ? ` and ${t.fav.length - 1} more` : ''}${t.con.length ? `, ${t.con.length} against` : ''}</span><span class="xs sl" data-en>${L ? 'Rose' : 'Fell'} <b class="${L ? 'up' : 'dn'}">${ep(p, false, 0)}</b> of the time over ${esc(tr(HL(c, b.h)))} <span class="muted">(normally ${ep(base, false, 0)})</span></span></span><span class="num"><span class="vp ${L ? 'l' : 's'}">${L ? '↑' : '↓'}</span><br>${lc(a, false)}</span></button>`;
  }).join('')}</div>${rows.length === (S.rlim || 30) ? '<button class="chip" data-rmore style="align-self:center">Show more</button>' : ''}<p class="xs muted" data-en>How it's ordered: active signals that passed our historical test add up by the size of their average result, net of costs. It ranks past behaviour, not future returns, and it isn't a recommendation.</p>`;
}
function welcome() {
  let seen = false; try { seen = localStorage.getItem('qg-welcome') === '1'; } catch (e) {}
  if (seen) return '';
  return `<div class="welcome" role="note"><button class="x" data-welcome aria-label="Dismiss">×</button><b>Welcome to Quantignus</b>
  <ol><li><b>Tap any asset</b> to see its indicators, support and resistance levels, and the signals active right now.</li>
  <li><b>Arrows</b> show the bias over 1–7 days, 7–30 days and 1–6 months. Green ↑ bullish, red ↓ bearish, grey → no clear bias.</li>
  <li><b>Signals</b> lists the patterns that showed an effect on history the test had never seen, after costs, with how strong the evidence is. No signal works every time.</li>
  <li><b>🔔</b> on any asset sends you a Telegram alert when something changes.</li></ol>
  <span class="xs muted">Technical information, not investment advice.</span></div>`;
}
// Resumen del momento: cuántos activos de tu lista cumplen cada filtro. Cada cifra es un botón que filtra la lista.
// Contexto del mercado (sentimiento, régimen de BTC, capitulación) en una línea que se despliega: la lista queda a la vista.
function ctxBox() {
  const h = sentLine() + btcBanner() + capBanner(); if (!h.trim()) return '';
  const s = (D.meta && D.meta.sentimiento) || {}, b = D.meta && D.meta.btc, t = [];
  if (b) t.push(b.bajista ? 'BTC in a downtrend' : b.alcista ? 'BTC in an uptrend' : 'BTC sideways');
  if (s.fng_cripto && s.fng_cripto.valor != null) t.push(`crypto mood ${Math.round(s.fng_cripto.valor)}/100`);
  if (s.fng_acciones && s.fng_acciones.valor != null) t.push(`stocks mood ${Math.round(s.fng_acciones.valor)}/100`);
  return `<details class="ctx"${S.ctx ? ' open' : ''}><summary>Market context: <span>${t.join(', ')}</span></summary><div>${h}</div></details>`;
}
function vMarket() {
  const q = S.q.trim().toLowerCase();
  const SC = {
    rsiLow: a => { const r = liveRsi(a); return r != null && r < 30; }, rsiHigh: a => { const r = liveRsi(a); return r != null && r > 70; },
    atS: a => tested(a, 's') != null, atR: a => tested(a, 'r') != null,
    divU: a => (a.dv && a.dv.u != null) || DIVTF.bull.some(([lab, itv, ids]) => { const X = assetIn(CACHE[itv], a.clase, a.symbol); return X && ids.some(id => X.signals.includes(id)); }),
    hi52: a => a.ind && a.ind.hi_52 && curPrice(a) >= a.ind.hi_52 * .97, vol: a => a.ind && a.ind.vol_z > 2,
    edge: a => verdict(a).d !== 'W', earn: a => a.clase === 'acciones' && !!earnOf(a.symbol), wl: a => inWL(lvKey(a))};
  if (S.scan && S.scan !== 'all' && S.scan.startsWith('div')) { ensureItv('1d'); ensureItv('1h'); }
  const top = S.top || '100';
  if (q && LIM().top >= 1000 && S.itv === '1d' && !RESTO) loadResto();
  let list = D.assets.filter(a => inCls(a.clase) && (q || S.scan === 'wl' || top === 'all' || (top === '1000' && !a.resto) || !a.ext) && (!q || a.symbol.toLowerCase().includes(q) || (a.name || '').toLowerCase().includes(q)) && (!S.scan || S.scan === 'all' || (SC[S.scan] && SC[S.scan](a))));
  const vs = a => { const v = verdict(a); return v.d === 'W' ? 0 : v.t.score; };
  const key = {long: a => verdict(a).d === 'L' ? -vs(a) : 1, short: a => verdict(a).d === 'S' ? -vs(a) : 1, signals: a => -a.signals.length, cap: a => (a.clase === 'cripto' ? 1000 : 0) + (a.rank || 999), r1: a => -(chgNow(a) ?? -9), r1a: a => chgNow(a) ?? 9, rsia: a => -(liveRsi(a) ?? a.rsi ?? -9), r5: a => -(a.r5 ?? -9), r5a: a => a.r5 ?? 9, rsi: a => a.rsi ?? 99, tup: a => -((a.trend || {}).score ?? -99), tdn: a => (a.trend || {}).score ?? 99}[S.sort];
  list.sort((a, b) => key(a) - key(b));
  if (q) { const ms = a => { const y = a.symbol.toLowerCase(); return y === q ? 0 : y.startsWith(q) ? 1 : (' ' + (a.name || '').toLowerCase()).includes(' ' + q) ? 2 : 3; }; list.sort((a, b) => ms(a) - ms(b)); }
  const hidden = {acciones: 0, cripto: 0};
  if (!q) list = list.filter(a => allowed(a) || (hidden[a.clase]++, false));
  const scn = [['all', 'All'], ['wl', '☆ Watchlist'], ['rsiLow', 'Oversold'], ['rsiHigh', 'Overbought'], ['divU', '↑ Divergence'], ['hi52', 'Near 1-year high'], ['vol', 'Unusual volume'], ['atS', 'At support'], ['atR', 'At resistance'], ['edge', 'With a signal'], ['earn', 'Earnings this week']];
  const baseL = q ? [] : D.assets.filter(a => inCls(a.clase) && !a.ext && allowed(a)), cnt = k => { try { return baseL.filter(SC[k]).length; } catch (e) { return 0; } };
  return `${welcome()}<div class="head"><div class="row between"><h1>Market</h1>${itvSeg()}</div><p data-en>${LIM().top < 100 ? `Free plan: top ${LIM().top} stocks and top ${LIM().top} cryptos. ` : 'Tap an asset for its chart, levels and signals. '}Arrows show direction over 1–7 days, 7–30 days and 1–6 months; an outlined arrow comes from a signal.</p></div>
  ${ctxBox()}
  <div class="toolbar one"><label class="search">${I.search}<input type="search" id="q" placeholder="Filter this list" value="${esc(S.q)}" aria-label="Filter this list"></label>
  <select id="sort" aria-label="Sort"><option value="cap">Largest first</option><option value="r1">Top gainers</option><option value="r1a">Top losers</option><option value="r5">Up most, 5 candles</option><option value="r5a">Down most, 5 candles</option><option value="rsi">Lowest RSI</option><option value="rsia">Highest RSI</option><option value="tup">Strongest uptrend</option><option value="tdn">Strongest downtrend</option><option value="long">Bullish signals first</option><option value="short">Bearish signals first</option></select></div>
  ${S.itv === '1d' ? `<div class="chips" role="group" aria-label="List size"><button class="chip sm" data-top="100" aria-pressed="${top === '100'}">Top ${Math.min(100, LIM().top)}</button><button class="chip sm" data-top="1000" aria-pressed="${top === '1000'}">Top 1000${EXT === 'loading' && top === '1000' ? ', loading…' : ''}${lk('top1000')}</button><button class="chip sm" data-top="all" aria-pressed="${top === 'all'}">All US stocks${RESTO === 'loading' ? ', loading…' : ''}${lk('top1000')}</button></div>` : ''}
  <div class="chips scan" role="group" aria-label="Quick filters">${scn.map(([k, n]) => { const c = k === 'all' || q ? 0 : k === 'wl' ? WL.length : cnt(k); return k !== 'all' && k !== 'wl' && !q && !c && S.scan !== k ? '' : `<button class="chip sm" data-scan="${k}" aria-pressed="${(S.scan || 'all') === k}">${n}${c ? ` <b class="cn">${c}</b>` : ''}${k === 'all' || k === 'wl' ? '' : lk('filtros')}</button>`; }).join('')}</div>
  ${S.scan && S.scan !== 'all' ? (list.length ? `<p class="xs muted" data-en>${list.length} asset${list.length === 1 ? '' : 's'} match${list.length === 1 ? 'es' : ''} this filter.</p>` : `<div class="empty" data-en>${S.scan === 'wl' ? 'Your watchlist is empty. Open any asset and tap ☆ to add it.' : 'Nothing matches this filter right now.'}</div>`) : ''}
  ${q ? `<button class="chip sm" data-search data-q="${esc(S.q)}">${I.search} Search every US stock and crypto for “${esc(S.q)}”</button>` : ''}
  <div class="list" role="list"><div class="li h mkt" aria-hidden="true"><span>Activo</span><span class="hm">Últimos 90</span><span class="num">Precio</span><span class="num">Variación</span><span class="num hm">RSI</span><span class="num"><span class="hzm hzhd" title="1–7 días · 7–30 días · 1–6 meses"><i>7d</i><i>30d</i><i>6m</i></span></span></div>
  ${list.slice(0, S.mlim || 250).map((a, k) => (S.sort === 'cap' && S.cls === 'all' && (k === 0 || list[k - 1].clase !== a.clase) ? `<div class="li sep" data-en>${a.clase === 'cripto' ? 'Crypto' : 'Stocks'}</div>` : '') + (!allowed(a) ? `<button class="li mkt locked" role="listitem" data-lock="${needFor(a)}"><span><span class="rk">#${a.rank}</span><b>${esc(a.symbol)}</b><br><span class="cap" style="margin-left:0">${esc(a.name || '')}</span></span><span class="hm"></span><span class="num muted">🔒</span><span class="num xs muted">${needFor(a) === 'top100' ? 'Pro' : 'Elite'}</span><span class="num hm"></span><span class="num"></span></button>` : '') + (!allowed(a) ? '' : `<button class="li mkt" role="listitem" data-asset="${esc(a.clase)}|${esc(a.symbol)}"><span><span class="rk">#${a.rank}</span><b>${esc(a.symbol)}</b>${a.bad ? ' <span class="tag" title="Datos poco fiables" style="padding:0 6px">⚠ datos</span>' : ''}<br><span class="nm">${esc(nameOf(a))}</span>${a.cap ? `<span class="xs muted hm" data-en>${fcapE(a.cap)}</span>` : ''}</span><span class="hm" style="height:26px">${spark(a.spark)}</span><span class="num">${lp(a)}</span><span class="num">${lc(a, false)}</span><span class="num hm" style="color:${a.rsi < 30 ? 'var(--up)' : a.rsi > 70 ? 'var(--dn)' : 'inherit'}">${a.rsi == null ? '–' : Math.round(a.rsi)}</span><span class="num">${hzMini(a.clase, a.symbol)}</span></button>`)).join('')}</div>${lockTeaser(hidden)}${list.length > (S.mlim || 250) ? `<button class="chip" data-more style="align-self:center;margin:12px auto;display:block">Ver ${Math.min(250, list.length - (S.mlim || 250))} más de ${list.length}</button>` : ''}`;
}

const Z = (v, b) => Math.max(0, Math.min(100, (v - (b - .12)) / .24 * 100));
function vStreaks() {
  const parts = Object.entries(D.streaks).filter(([c]) => inCls(c));
  return `<div class="head"><h1>${S.itv === '1h' ? '¿Tras varias horas en rojo viene una verde?' : '¿Tras varios días en rojo viene uno verde?'}</h1><p>Probabilidad de que la siguiente vela sea verde según la racha anterior, medida en todos los activos. La línea negra marca la probabilidad normal; verde si la supera y rojo si queda por debajo (escala ampliada ±12 puntos): si la barra no se aleja claramente de ella, la racha no da ventaja.</p></div>
  ${parts.map(([c, t]) => `<div style="display:flex;flex-direction:column;gap:12px"><div class="row between"><h2>${CLS[c]}</h2><span class="sm muted">Normal: <span class="mono">${pct(t.base, false, 1)}</span> verdes</span></div>
  <div class="list">${t.rows.map(r => `<div class="st"><span>${r.n}${r.mas ? ' o más' : ''} ${r.n === 1 && !r.mas ? r.tipo.slice(0, -1) : r.tipo}</span><div class="t" role="img" aria-label="${pct(r.prob)} frente a ${pct(t.base)}"><i class="${r.prob > t.base + .005 ? 'g' : r.prob < t.base - .005 ? 'r' : 'n'}" style="width:${Z(r.prob, t.base)}%"></i><u style="left:${Z(t.base, t.base)}%;background:var(--ink)"></u></div><span class="num">${pct(r.prob, false, 1)}</span><span class="num hm sm muted">${r.casos.toLocaleString(LOC())}</span></div>`).join('')}</div></div>`).join('')}
  <p class="sm muted">Velas ${S.itv === '1h' ? 'de 1 hora: cada vela roja es una hora en negativo (por ejemplo, «1 roja» = los últimos 60 minutos en rojo)' : 'diarias'}. Para velas de 5 minutos usa en tu ordenador: <span class="mono">python main.py rachas BTC-USD --intervalo 5m</span></p>`;
}

function vMore() {
  const T = [['rank', 'best', 'Ranking', 'Assets whose active signals had the strongest results in past data.', 'rank'],
    ['rank', 'swing', 'Pullback scanner', 'Long trends taking a short break: up for months, down for days, and the reverse.', 'rank'],
    ['rank', 'div', 'Divergence scanner', 'Price and momentum disagreeing on the 1h, 4h, 12h and daily charts, side by side.', 'rank'],
    ['rules', '', 'Signal library', 'Every trading idea we tested, how it behaved and whether the evidence holds up.', '']];
  return `<div class="head"><h1>Extras</h1><p data-en>Scanners and background for when you want to dig deeper.</p></div>
  <div class="list">${T.map(([tab, m, n, d, f]) => `<button class="li ext" data-tab="${tab}"${m ? ` data-rm="${m}"` : ''}><span><b>${n}</b>${f ? lk(f) : ''}<span class="sm muted sl">${d}</span></span><span class="chev" aria-hidden="true">›</span></button>`).join('')}</div>`;
}
function vRules() {
  const G = {}, order = {Validada: 0, Prometedora: 1, 'Sin evidencia': 2, 'Pocos datos': 3};
  for (const r of D.rules) if (inCls(r.clase)) (G[r.clase + '|' + r.regla] ||= []).push(r);
  const all = Object.values(G).map(rows => { rows.sort((a, b) => order[a.nota] - order[b.nota] || Math.abs(b.edge_OOS || 0) - Math.abs(a.edge_OOS || 0)); return {rows, best: rows[0]}; });
  const ok = x => S.lib === 'all' || (S.lib === 'ev' ? order[x.best.nota] < 2 : S.lib === 'no' ? order[x.best.nota] >= 2 : x.best.nota === S.lib);
  const n = l => all.filter(x => l === 'ev' ? order[x.best.nota] < 2 : l === 'no' ? order[x.best.nota] >= 2 : true).length;
  const items = all.filter(ok).sort((a, b) => order[a.best.nota] - order[b.best.nota] || (D.info[a.best.regla].metric === 'abs') - (D.info[b.best.regla].metric === 'abs') || a.best.clase.localeCompare(b.best.clase));
  const NT = {Validada: 'Validated', Prometedora: 'Promising', 'Sin evidencia': 'No effect', 'Pocos datos': 'Few cases'};
  return `<div class="head"><button class="lnk back" data-tab="more">‹ Extras</button><div class="row between"><h1>Signal library</h1>${itvSeg()}</div><p data-en>Every trading idea we tested and what the data showed, including the ones that failed. “Validated” means it held up on data the test had never seen, after costs and after allowing for how many ideas we tried.</p></div>
  <div class="chips scan">${[['ev', 'With evidence'], ['no', 'Didn’t hold up'], ['all', 'All']].map(([k, t]) => `<button class="chip sm" data-lib="${k}" aria-pressed="${S.lib === k}">${t} <b class="cn">${n(k)}</b></button>`).join('')}</div>
  <div class="list">${items.map(({rows, best}) => {
    const info = D.info[best.regla], isAbs = info.metric === 'abs', good = order[best.nota] < 2, up = best.direccion === 'alcista', d = (best.win_OOS || 0) - (best.base_win_OOS || 0), pl = nx(tr(HL(best.clase, best.h)));
    const line = isAbs ? `Moves averaged ${ep(best.mean_OOS)} over the next ${pl}${good ? `, ${best.direccion === 'menos movimiento' ? 'smaller' : 'larger'} than usual` : ''}` : best.win_OOS == null ? 'Too few cases to measure' : `Rose ${ep(best.win_OOS, false, 0)} of the time over the next ${pl}, normally ${ep(best.base_win_OOS, false, 0)}`;
    return `<details class="lib"><summary><span><b>${esc(tr(info.name))}</b><span class="xs muted sl" data-en>${best.clase === 'cripto' ? 'Crypto' : 'Stocks'}, ${esc(tr(info.family))}</span><span class="sm sl" data-en>${line}.</span></span><span class="tag ${esc(best.nota)}">${NT[best.nota] || ''}</span></summary>
    <div class="libd"><p class="sm muted">${esc(info.why)}</p>${good && !isAbs && (up ? d < 0 : d > 0) ? `<p class="xs muted" data-en>It ${up ? 'rose' : 'fell'} less often than usual, but the average move was still ${up ? 'positive' : 'negative'} because the moves in that direction were larger.</p>` : ''}
    <table class="mini" data-en><tr><th>Horizon</th><th>${isAbs ? 'Move' : 'Rose'}</th>${isAbs ? '' : '<th>Average</th><th>Net</th>'}<th>Periods</th><th></th></tr>${rows.slice().sort((a, b) => a.h - b.h).map(r => `<tr><td>${esc(tr(HL(r.clase, r.h)))}</td><td>${ep(isAbs ? r.mean_OOS : r.win_OOS, false, isAbs ? 1 : 0)}</td>${isAbs ? '' : `<td>${ep(r.mean_OOS, true)}</td><td>${ep(r.neto_oos, true)}</td>`}<td>${r.nef_ALL == null ? '–' : Math.round(r.nef_ALL).toLocaleString('en-US')}</td><td>${NT[r.nota] || ''}</td></tr>`).join('')}</table>
    <p class="xs muted">Fuente: ${esc(info.source)}</p></div></details>`;
  }).join('')}</div><p class="xs muted" data-en>“Net” is the average result after trading costs. “Periods” counts cases that don't overlap in time.</p>`;
}

function vDrawer() {
  const [c, s] = S.asset.split('|'), a = asset(c, s);
  if (!a) return '';
  if (a.resto && !a._full && allowed(a)) { loadFull(a); return `<div class="panel" role="dialog" aria-modal="true" aria-label="${esc(a.symbol)}"><div class="row between"><div><div class="sym" style="font-size:26px">${esc(a.symbol)}</div><div class="sm muted">${esc(a.name || '')} · #${a.rank}</div></div><button class="icon" data-close aria-label="Close">${I.x}</button></div><div class="empty">Loading…</div></div>`; }
  if (!allowed(a)) return `<div class="panel" role="dialog" aria-modal="true" aria-label="${esc(a.symbol)}"><div class="row between"><div><div class="sym" style="font-size:26px">${esc(a.symbol)}</div><div class="sm muted">${esc(a.name || '')} · #${a.rank}</div></div><button class="icon" data-close aria-label="Close">${I.x}</button></div>
    <div class="card upg" style="gap:12px;margin-top:16px"><b>🔒 ${esc(a.symbol)} is on the ${needFor(a) === 'top100' ? 'Pro' : 'Elite'} plan</b><p class="sm muted">Your plan includes the top ${LIM().top} stocks and cryptocurrencies by market cap. ${needFor(a) === 'top100' ? 'Pro covers the top 100 of each.' : 'Elite covers the full market: every US-listed stock and ~600 cryptocurrencies.'}</p><button class="chip" aria-pressed="true" data-lock="${needFor(a)}">See plans</button></div></div>`;
  const sigs = a.signals.map(id => {
    const info = D.info[id], rows = (D.byRule[c + '|' + id] || []).slice();
    const order = {Validada: 0, Prometedora: 1, 'Sin evidencia': 2, 'Pocos datos': 3};
    rows.sort((x, y) => order[x.nota] - order[y.nota] || Math.abs(y.edge_OOS || 0) - Math.abs(x.edge_OOS || 0));
    const b = rows[0], isAbs = info.metric === 'abs';
    return `<div class="card" style="gap:10px"><div>${famTag(info.family)}</div><div class="row between wrapr"><b>${esc(info.name)}</b>${b ? `<span class="tag ${esc(b.nota)}">${esc(b.nota)}</span>` : ''}</div><p class="sm muted">${esc(info.why)}</p>
    ${b && !isAbs ? `<div style="display:flex;flex-direction:column;gap:6px">${pbar('Subió tras la señal', b.win_OOS)}${pbar('Subida normal', b.base_win_OOS, true)}${b.nef_BEAR >= 10 && b.win_BEAR != null ? `<span class="xs ${b.falla_bajista ? 'dn' : 'muted'}">${b.falla_bajista ? '⚠ No supera la prueba de estrés' : 'Prueba de estrés superada'}: en mercados bajistas ${b.direccion === 'alcista' ? 'subió' : 'bajó'} el ${pct(b.direccion === 'alcista' ? b.win_BEAR : 1 - b.win_BEAR, false, 0)} de las veces (${pct(b.neto_bajista, true, 2)} neto por operación)</span>` : ''}</div><span class="sm muted">En ${HL(c, b.h)} · ${b.nota === 'Validada' || b.nota === 'Prometedora' ? `los datos dicen: <b>${b.direccion === 'alcista' ? '↑ sube' : '↓ baja'}</b>${(info.expect === 'sube') !== (b.direccion === 'alcista') ? ' <span class="ctr">⟲ al revés de la teoría</span>' : ''}` : 'sin una dirección fiable en los datos'}${b.nef_ALL ? ` · ${Math.round(b.nef_ALL).toLocaleString(LOC())} periodos independientes` : ''}</span>${band({p10: b.p10_ALL, p25: b.p25_ALL, med: b.median_ALL, p75: b.p75_ALL, p90: b.p90_ALL}, false)}` : ''}
    ${b && isAbs ? `<span class="sm muted">En ${HL(c, b.h)} · ${esc(b.direccion)} · movimiento medio ${pct(b.mean_OOS)}</span>` : ''}</div>`;
  }).join('');
  return `<div class="scrim" data-close></div><aside class="panel" role="dialog" aria-modal="true" aria-label="${esc(a.symbol)}">
  <div class="row between"><div><div class="sym" style="font-size:26px">${esc(a.symbol)}</div><div class="sm muted">${esc(a.name !== a.symbol ? a.name + ' · ' : '')}${CLS[c]} · ${esc(a.date)}</div><div class="xs muted" data-en style="margin-top:2px">No. ${a.rank} by market cap${a.cap ? ', ' + fcapE(a.cap) : ''}</div></div><div class="row" style="gap:8px"><button class="icon bell${S.alertOpen ? ' on' : ''}" data-bell aria-label="Crear alerta" title="Crear alerta">🔔</button><button class="icon star${inWL(c + '|' + s) ? ' on' : ''}" data-wl="${esc(c + '|' + s)}" aria-label="${inWL(c + '|' + s) ? 'Quitar de tu lista' : 'Añadir a tu lista'}" title="${inWL(c + '|' + s) ? 'Quitar de tu lista' : 'Añadir a tu lista'}">${inWL(c + '|' + s) ? '★' : '☆'}</button><button class="icon" data-close aria-label="Cerrar">${I.x}</button></div></div>
  ${(() => { const e = earnOf(s); return e && c === 'acciones' ? `<div class="warnbox">📅 <b>Presenta resultados el ${fday(e.fecha)}</b>${e.cuando ? (e.cuando === 'antes' ? ', antes de la apertura' : ', tras el cierre') : ''}${e.eps ? ` · BPA previsto ${esc(e.eps)}` : ''}${ivOf(s) ? ` · las opciones descuentan ±${pct(ivOf(s).mov, false, 1)} hasta el ${fday(ivOf(s).vence)}` : ''}. El precio puede abrir con un hueco grande.</div>` : ''; })()}
  <div><div class="big">${lp(a)}<span class="wsb" data-wsb="${esc(lvKey(a))}" hidden>● live</span></div><div class="chg mono sm">${lc(a, true)}<span class="${cls(a.r5)}">${pct(a.r5, true)} ${U().r5}</span><span class="${cls(a.r20)}">${pct(a.r20, true)} ${U().r20}</span></div></div>
  ${a.bad ? `<div class="warnbox">⚠ <b>Datos poco fiables.</b> El precio de ${esc(a.symbol)} vale fracciones de céntimo y la fuente (Yahoo) lo da tan redondeado que el cierre se repite muchos días y luego salta. Las variaciones y señales serían falsas, así que el bot no lo analiza.</div>` : (S.alertOpen ? alertForm(a) : '')}
  ${chartShell(c, s, a)}
  <div id="tfind"></div>
  ${a.bad ? '' : glanceCard(a) + hzCard(c, s) + verdictCard(a) + planCard(a)}
  <details class="sect"><summary><b>Tendencia e indicadores</b><span class="chev">›</span></summary><div class="sectb">
  <div class="kv"><div><span>RSI (14)</span><b>${lr(a, '1d')}</b></div><div><span>Frente a la media de 200</span><b class="${cls(a.vs200)}">${a.vs200 == null ? '–' : pct(a.vs200, true, 0)}</b></div><div><span>Del máx. anual</span><b>${a.nearHi == null ? '–' : pct(a.nearHi - 1, true, 0)}</b></div></div>
  ${trendCard(a.trend, a.bad ? null : verdict(a))}
  <div style="display:flex;flex-direction:column;gap:10px"><h2>Indicadores clave</h2><p class="sm muted">Dónde está cada indicador ahora mismo y qué significa.</p><div class="meters">${keyMeters(a)}</div></div>
  </div></details>
  <details class="sect"><summary><b>Señales activas</b> <span class="tag act">${a.signals.length}</span> <span class="xs muted">${a.signals.filter(id => (D.byRule[c + '|' + id] || []).some(r => r.nota === 'Validada' || r.nota === 'Prometedora')).length} con ventaja</span><span class="chev">›</span></summary><div class="sectb">${sigs || '<div class="empty">Ninguna señal activa en la última vela.</div>'}</div></details>
  ${c === 'acciones' ? `<details class="sect"${NEWS[s] && NEWS[s] !== 'loading' ? ' open' : ''}><summary><b>Noticias</b><span class="chev">›</span></summary><div class="sectb">${NEWS[s] && NEWS[s] !== 'loading' ? `<div class="news">${NEWS[s].rows.length ? NEWS[s].rows.map(x => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.t)} <span class="xs muted">· ${esc(x.src || '')} · ${esc(x.ago || x.fecha || '')}</span></a>`).join('') : '<span class="xs muted">Sin noticias recientes.</span>'}</div>` : `<button class="chip" data-news="${esc(s)}">${NEWS[s] === 'loading' ? 'Cargando…' : 'Cargar las últimas noticias'}</button>`}<p class="xs muted">Fuente: Nasdaq.</p></div></details>` : ''}
  ${a.lv ? `<details class="sect"><summary><b>Niveles clave</b><span class="chev">›</span></summary><div class="sectb">${ladder({symbol: a.symbol, name: a.name, clase: a.clase, precio: curPrice(a), lv: a.lv, _a: a})}</div></details>` : ''}
  <details class="sect"><summary><b>Todas las señales explicadas</b><span class="chev">›</span></summary><div class="sectb"><p class="sm muted">Cada idea que analiza el bot, su valor ahora mismo en ${esc(a.symbol)} y lo que pasó históricamente cuando se activó.</p>
  ${FAMS.map(f => { const rs = D.ruleInfo.filter(r => r.family === f); if (!rs.length) return ''; const act = rs.filter(r => a.signals.includes(r.id)).length;
    return `<details class="fam"><summary><span><span class="fdot" style="background:var(--${FAMC[f]})"></span><b>${esc(f)}</b> <span class="muted sm">· ${rs.length} señales</span></span><span class="row" style="gap:8px">${act ? `<span class="tag act">${act} activa${act > 1 ? 's' : ''}</span>` : ''}<span class="chev">›</span></span></summary>${rs.slice().sort((x, y) => a.signals.includes(y.id) - a.signals.includes(x.id)).map(r => ruleRow(c, a, r)).join('')}</details>`; }).join('')}</div></details>
  <p class="sm muted">Las probabilidades se miden en todos los activos de ${CLS[c].toLowerCase()}, contando como un solo caso las señales que se dieron a la vez en varios activos.</p></aside>`;
}

/* ---------- alertas por Telegram ---------- */
let BOT;
// Si bot.json no llega (p. ej. mientras se reinicia la actualización), se usa el último conocido y, si no, el bot oficial.
const BOT_FALLBACK = 'Radartikbot';
async function loadBot() {
  BOT = 'loading';
  let b = await fetch(VIVO + 'bot.json', {cache: 'no-store'}).then(r => r.ok ? r.json() : null).catch(() => null);
  try { if (b && b.username) localStorage.setItem('qg-bot', b.username); else b = {username: localStorage.getItem('qg-bot') || BOT_FALLBACK}; } catch (e) { b = b && b.username ? b : {username: BOT_FALLBACK}; }
  BOT = b; render();
}
const ALT = [['pb', 'El precio baja de…', 'p'], ['pa', 'El precio sube de…', 'p'], ['rb', 'El RSI diario baja de…', 'r'], ['ra', 'El RSI diario sube de…', 'r'],
  ['so', 'Llega a un soporte', ''], ['re', 'Llega a una resistencia', ''], ['dv', 'Aparece una divergencia alcista', ''], ['db', 'Aparece una divergencia bajista', ''], ['se', 'Aparece una señal con ventaja estadística', '']];
function alertForm(a) {
  if (BOT === undefined) loadBot();
  if (!BOT || BOT === 'loading' || !BOT.username) return `<div class="card" style="gap:6px"><b>🔔 Alertas</b><p class="sm muted">${BOT === 'loading' ? 'Cargando…' : 'Las alertas por Telegram todavía no están activadas en esta web.'}</p></div>`;
  const p = curPrice(a), t = S.alType || 'pb', kind = (ALT.find(x => x[0] === t) || [])[2];
  const def = kind === 'p' ? (p >= 100 ? Math.round(p * (t === 'pb' ? .97 : 1.03)) : +(p * (t === 'pb' ? .97 : 1.03)).toPrecision(4)) : kind === 'r' ? (t === 'rb' ? 30 : 70) : '';
  return `<form class="card alertf" id="alertf" style="gap:10px"><b>🔔 Avisarme por Telegram cuando…</b>
  <label class="sm">${esc(a.symbol)}<select name="t">${ALT.map(([k, n]) => `<option value="${k}"${k === t ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
  ${kind ? `<label class="sm">${kind === 'p' ? 'Precio' : 'RSI'}<input name="v" inputmode="decimal" value="${String(def).replace('.', LANG === 'en' ? '.' : ',')}" required></label>` : ''}
  <button class="chip" type="submit" aria-pressed="true">Crear alerta en Telegram</button>
  <p class="xs muted">Telegram opens with our bot @${esc(BOT.username)}: tap <b>Start</b> and you'll get a “✅ Alert created” message. Price alerts are checked every 2 minutes, indicators every 15, and you're notified once each time it triggers. In the chat, /alerts lists them and /delete removes one.</p></form>`;
}
/* ---------- de un vistazo: lo que un trader mira primero ---------- */
function glanceCard(a) {
  ensureItv('1d'); ensureItv('1h'); if (AP === undefined) loadAP();
  const a1 = assetIn(CACHE['1d'], a.clase, a.symbol) || a, ah = assetIn(CACHE['1h'], a.clase, a.symbol);
  const i = a1.ind || {}, p = curPrice(a1) || i.close, n = nearLv(a1) || {};
  const cell = (lab, val, sub, tone) => `<div class="gl ${tone || ''}"><span class="xs muted">${lab}</span><b class="num">${val}</b>${sub ? `<span class="xs" data-en>${sub}</span>` : ''}</div>`;
  const divs = side => DIVTF[side].map(([lab, itv, ids]) => {
    const X = itv === '1h' ? ah : a1; if (!X) return null;
    if (ids.some(id => (X.signals || []).includes(id))) return [lab, 0];
    const ago = (lab === '1d' || lab === '1h') && X.dv ? X.dv[side === 'bull' ? 'u' : 'd'] : null;
    return ago == null ? null : [lab, ago];
  }).filter(Boolean);
  const dU = divs('bull'), dD = divs('bear'), dS = dU.length ? dU : dD, dTone = dU.length ? 'up' : dD.length ? 'dn' : '';
  const e = a1.clase === 'acciones' ? nextEarn(a1.symbol) : null, iv = ivOf(a1.symbol), dHi = i.hi_52 ? p / i.hi_52 - 1 : null, dLo = i.lo_52 ? p / i.lo_52 - 1 : null;
  const pos = i.hi_52 && i.lo_52 ? Math.max(0, Math.min(1, (p - i.lo_52) / (i.hi_52 - i.lo_52))) : null;
  const cells = [n.s && cell('Nearest support', price(n.s), ep(n.s / p - 1, true) + (n.atS ? ', price is there now' : ' away'), n.atS ? 'up' : ''),
    n.r && cell('Nearest resistance', price(n.r), ep(n.r / p - 1, true) + (n.atR ? ', price is there now' : ' away'), n.atR ? 'dn' : ''),
    iv && iv.mov_dia && cell('Expected daily move', '±' + pct(iv.mov_dia, false, 1), `${en(price(p * (1 - iv.mov_dia)))} to ${en(price(p * (1 + iv.mov_dia)))}, from options`),
    e && cell('Next earnings', `<span data-en>${dayEn(e.fecha)}</span>`, `${daysTo(e.fecha)}${e.est ? ', date not confirmed' : e.cuando === 'antes' ? ', before the open' : e.cuando === 'despues' ? ', after the close' : ''}`, daysN(e.fecha) <= 7 ? 'warn' : ''),
    dHi != null && cell('From 1-year high', pct(dHi, true, 1), `high ${en(price(i.hi_52))}`),
    cell('Divergences', dS.length ? (dU.length ? '↑ ' : '↓ ') + dS.map(x => x[0]).join(', ') : 'None', dS.length ? `${dU.length ? 'bullish' : 'bearish'}${dS.every(x => x[1] > 0) ? `, ${dS[0][1]} candles ago` : ''}` : 'last 10 candles', dTone),
    a1.clase === 'cripto' && CACHE['1d'] && CACHE['1d'].meta && CACHE['1d'].meta.btc && a1.symbol !== 'BTC' && (() => { const B = CACHE['1d'].meta.btc; return cell('Bitcoin trend', B.bajista ? '↓ Down' : B.alcista ? '↑ Up' : '→ Flat', B.r20 != null ? `${ep(B.r20, true, 0)} in 20 days` : '', B.bajista ? 'dn' : B.alcista ? 'up' : ''); })(),
    a1.clase === 'cripto' && i.fng != null && cell('Crypto fear and greed', Math.round(i.fng), i.fng < 25 ? 'extreme fear' : i.fng > 75 ? 'extreme greed' : i.fng < 45 ? 'fear' : i.fng > 55 ? 'greed' : 'neutral')].filter(Boolean);
  const xd = AP && AP !== 'loading' && a1.clase === 'acciones' && ((AP.proximos || {})[a1.symbol] || {}).exdiv;
  return `<div class="card" style="gap:10px"><h2 style="font-size:16px">Levels and key dates</h2><div class="glg">${cells.join('')}</div>
  ${pos != null ? `<div class="yr"><div class="yrb"><u style="left:${pos * 100}%"></u></div><div class="row between xs muted"><span data-en>1-year low ${en(price(i.lo_52))}</span><span data-en>high ${en(price(i.hi_52))}</span></div></div>` : ''}
  ${xd && daysN(xd) <= 30 ? `<p class="xs muted" data-en>Ex-dividend date: ${dayEn(xd)}.</p>` : ''}</div>`;
}
/* ---------- Antes de la apertura ---------- */
let AP;  // apertura.json (undefined = sin pedir, 'loading', null = no disponible)
async function loadAP() {
  if (AP === 'loading') return;
  const first = AP === undefined; if (first) AP = 'loading';
  const js = await fetch(VIVO + 'apertura.json', {cache: 'no-store'}).then(r => r.ok ? r.json() : null).catch(() => null);
  if (js || first) AP = js;
  if (S.tab === 'pre' || first) render();
}
const store = (k, def) => { try { return JSON.parse(localStorage.getItem(k)) ?? def; } catch (e) { return def; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
let WL = store('radar-watch', []);           // ["cripto|BTC", "acciones|NVDA"]
let POS = store('radar-pos', []);            // [{k, side, entry, qty, stop, target, t}]
const inWL = k => WL.includes(k);
const toggleWL = k => { WL = inWL(k) ? WL.filter(x => x !== k) : [...WL, k]; save('radar-watch', WL); render(); };
const NEWS = {};
async function loadNews(sym) {
  if (NEWS[sym]) return;
  NEWS[sym] = 'loading'; render();
  NEWS[sym] = await fetch(`/api/noticias?s=${encodeURIComponent(sym)}`).then(r => r.ok ? r.json() : null).catch(() => null) || {rows: []};
  render();
}
// sesión de Wall Street (9:30–16:00 en Nueva York)
function nySession() {
  const now = new Date();
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23'}).formatToParts(now).map(p => [p.type, p.value]));
  const mins = +parts.hour * 60 + +parts.minute, wd = parts.weekday, we = wd === 'Sat' || wd === 'Sun';
  const open = 570, close = 960;
  const off = (new Date(now.toLocaleString('en-US', {timeZone: 'America/New_York'})) - new Date(now.toLocaleString('en-US', {timeZone: 'UTC'}))) / 6e4;
  const openUTC = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, open - off));
  const loc = openUTC.toLocaleTimeString(LOC(), {hour: '2-digit', minute: '2-digit'});
  const hm = m => `${Math.floor(m / 60)} h ${m % 60} min`;
  if (we) return {st: 'cerrado', txt: `Wall Street cerrado (fin de semana) · abre el lunes a las ${loc}`};
  if (mins < 240) return {st: 'cerrado', txt: `Wall Street cerrado · preapertura desde las 4:00 de Nueva York · abre a las ${loc}`};
  if (mins < open) return {st: 'pre', txt: `Preapertura · abre en ${hm(open - mins)} (a las ${loc})`};
  if (mins < close) return {st: 'abierto', txt: `Sesión abierta · cierra en ${hm(close - mins)}`};
  return {st: 'post', txt: `Sesión cerrada · after-hours hasta las 20:00 de Nueva York · mañana abre a las ${loc}`};
}
const dist = (v, p) => v && p ? (v / p - 1) : null;
const fx = (v, p) => v == null ? '–' : `${price(v)} <span class="xs ${cls(dist(v, p))}">${pct(dist(v, p), true)}</span>`;
const idxPrice = i => { if (i._a) return curPrice(i._a); const l = i.clase === 'cripto' ? (LIVE && (LIVE.cripto || {})[i.symbol === 'BTC' ? 'bitcoin' : 'ethereum']) : (LIVE && (LIVE.acciones || {})[i.symbol]); return l && l.p != null ? l.p : i.precio; };
function ladder(i, bare) {
  const p = idxPrice(i), lv = i.lv; if (!lv) return '';
  const L = [];
  const add = (v, lab, kind) => { if (v != null) L.push({v, lab, kind}); };
  add(lv.pdh, 'Máximo de ayer', 'd'); add(lv.pdl, 'Mínimo de ayer', 'd'); add(lv.pdc, 'Cierre de ayer', 'd');
  add(lv.pwh, 'Máximo semana anterior', 'w'); add(lv.pwl, 'Mínimo semana anterior', 'w');
  add(lv.piv && lv.piv.R1, 'Pivote R1', 'p'); add(lv.piv && lv.piv.S1, 'Pivote S1', 'p'); add(lv.piv && lv.piv.P, 'Pivote', 'p');
  add(lv.sma50, 'Media de 50', 'm'); add(lv.sma200, 'Media de 200', 'm');
  (lv.res || []).forEach(([v, n]) => add(v, `Resistencia (${n} toque${n > 1 ? 's' : ''})`, 'r'));
  (lv.sup || []).forEach(([v, n]) => add(v, `Soporte (${n} toque${n > 1 ? 's' : ''})`, 's'));
  const srt = L.filter(x => Math.abs(x.v / p - 1) < 0.08).sort((a, b) => b.v - a.v), mg = [];
  srt.forEach(x => { const m = mg[mg.length - 1]; if (m && Math.abs(m.v / x.v - 1) < 0.0003) m.lab += ' · ' + x.lab; else mg.push({...x}); });  // mismos niveles juntos
  const ab = mg.filter(x => x.v >= p).slice(-5), be = mg.filter(x => x.v < p).slice(0, 5), near = ab.concat(be);
  const k = ab.length;
  const rows = near.map(x => `<div class="lvr ${x.v > p ? 'ab' : 'be'}"><span>${esc(x.lab)}</span><span class="num">${price(x.v)}</span><span class="num xs ${cls(dist(x.v, p))}">${pct(dist(x.v, p), true)}</span></div>`);
  rows.splice(k < 0 ? rows.length : k, 0, `<div class="lvr now"><span>Precio actual</span><span class="num"><b>${price(p)}</b></span><span></span></div>`);
  return bare ? `<div class="lvl">${rows.join('')}</div>` : `<div class="card" style="gap:6px"><b>${esc(i.symbol)} <span class="muted xs">${esc(i.name)}</span></b><div class="lvl">${rows.join('')}</div></div>`;
}
const earnOf = sym => AP && AP !== 'loading' ? (AP.resultados || []).find(r => r.symbol === sym) : null;
const ivOf = sym => AP && AP !== 'loading' ? (AP.implicito || {})[sym] : null;
const fday = iso => new Date(iso + 'T12:00:00Z').toLocaleDateString(LOC(), {weekday: 'short', day: 'numeric', month: 'short'});
function nearLv(a) {
  const lv = a.lv, p = curPrice(a); if (!lv || !p) return null;
  const s = (lv.sup || []).map(x => x[0]).concat([lv.pdl, lv.pwl].filter(Boolean)).filter(v => v < p).sort((x, y) => y - x)[0];
  const r = (lv.res || []).map(x => x[0]).concat([lv.pdh, lv.pwh].filter(Boolean)).filter(v => v > p).sort((x, y) => x - y)[0];
  const atr = lv.atr || p * 0.02;
  return {s, r, atS: s && (p - s) < 0.25 * atr, atR: r && (r - p) < 0.25 * atr};
}
function planOf(a) {
  // Plan de trader: stop bajo el soporte más cercano (o sobre la resistencia en cortos) con un margen de ¼ de ATR,
  // entre 1 y 2,5 ATR del precio; objetivo en el siguiente nivel con al menos 1,5 veces el riesgo, o 2 veces el riesgo.
  const v = verdict(a); if (v.d === 'W' || !v.b || !a.lv || !a.lv.atr) return null;
  const b = v.b, p = curPrice(a), L = v.d === 'L', atr = a.lv.atr, lv = a.lv;
  const lvls = (lv.sup || []).concat(lv.res || []).map(x => x[0]).concat([lv.pdh, lv.pdl, lv.pwh, lv.pwl].filter(Boolean));
  const sgn = L ? 1 : -1;
  const near = lvls.filter(x => (p - x) * sgn > 0).sort((x, y) => (p - x) * sgn - (p - y) * sgn)[0];
  let stop = near != null ? near - sgn * 0.25 * atr : p - sgn * 1.5 * atr, how = near != null ? (L ? 'bajo el soporte' : 'sobre la resistencia') : '1,5 ATR';
  const d = Math.abs(p - stop);
  if (d < atr) { stop = p - sgn * atr; how = '1 ATR (el soporte está demasiado cerca)'; }
  if (d > 2.5 * atr) { stop = p - sgn * 2.5 * atr; how = '2,5 ATR (el nivel está lejos)'; }
  const risk = Math.abs(p - stop);
  const tl = lvls.filter(x => (x - p) * sgn >= 1.5 * risk).sort((x, y) => (x - p) * sgn - (y - p) * sgn)[0];
  const tgt = tl != null ? tl : p + sgn * 2 * risk;
  const pw = L ? b.win_OOS : 1 - b.win_OOS, base = L ? b.base_win_OOS : 1 - b.base_win_OOS;
  return {L, p, stop, tgt, how, tHow: tl != null ? 'siguiente nivel' : '2 veces la distancia', rr: Math.abs(tgt - p) / risk, h: HL(a.clase, b.h), conf: v.conf, pw, base, atr};
}
function planCard(a) {
  const pl = planOf(a); if (!pl) return '';
  const t = (l, v, d, c) => `<div class="gl"><span class="xs muted">${l}</span><b class="num ${c}">${price(v)}</b><span class="xs muted">${d}</span></div>`;
  return `<div class="card" style="gap:10px"><h2 style="font-size:16px">Levels that matter for this bias</h2><div class="p3x">${t(pl.L ? 'Next level up' : 'Next level down', pl.tgt, pct(pl.tgt / pl.p - 1, true), pl.L ? 'up' : 'dn')}${t('Bias no longer holds', pl.stop, pct(pl.stop / pl.p - 1, true), pl.L ? 'dn' : 'up')}</div>
  <p class="xs muted" data-en>A close ${pl.L ? 'below' : 'above'} ${en(price(pl.stop))} would undo this reading. The next level is ${en(pl.rr.toFixed(1).replace('.', ','))} times as far as that point. Technical reference, not a trade plan.</p></div>`;
}
function posRow(x, i) {
  const [c, s] = x.k.split('|'), a = asset(c, s);
  if (!a) return '';
  const p = curPrice(a), L = x.side === 'L', sg = L ? 1 : -1;
  const pnl = (p - x.entry) * x.qty * sg, pnlp = (p / x.entry - 1) * sg;
  const atr = a.lv && a.lv.atr, prevC = a.lv && a.lv.pdc;
  const warn = [];
  if (x.stop) {
    const dS = Math.abs(p - x.stop);
    if ((L && p <= x.stop) || (!L && p >= x.stop)) warn.push('⚠ El precio ya ha pasado tu stop');
    else if (atr && dS < 0.5 * atr) warn.push(`Tu stop está a ${(dS / atr).toFixed(1).replace('.', ',')} ATR del precio (menos de medio rango diario)`);
    if (prevC && ((L && prevC > x.stop && p < x.stop) || (!L && prevC < x.stop && p > x.stop))) warn.push('El precio ha abierto hoy al otro lado de tu stop (gap)');
  }
  const e = earnOf(s); if (e) warn.push(`Presenta resultados el ${fday(e.fecha)}: puede abrir con un hueco grande`);
  const risk = x.stop ? Math.abs(x.entry - x.stop) * x.qty : null;
  return `<div class="card" style="gap:6px"><div class="row between"><button class="lnk" data-asset="${esc(x.k)}"><b>${esc(s)}</b> <span class="vp ${L ? 'l' : 's'}">${L ? '↑ Compra' : '↓ Venta'}</span></button><b class="num ${cls(pnl)}">${pnl >= 0 ? '+' : '−'}${price(Math.abs(pnl))} $ <span class="xs">${pct(pnlp, true)}</span></b></div>
  <div class="xs muted">Entrada ${price(x.entry)} · ahora ${price(p)} · cantidad ${String(x.qty).replace('.', ',')}${x.stop ? ` · stop ${price(x.stop)} (${pct(x.stop / p - 1, true)}${atr ? `, ${(Math.abs(p - x.stop) / atr).toFixed(1).replace('.', ',')} ATR` : ''})` : ' · sin stop'}${x.target ? ` · objetivo ${price(x.target)}` : ''}${risk ? ` · riesgo ${price(risk)} $` : ''}${prevC ? ` · desde el cierre de ayer ${pct((p / prevC - 1), true)}` : ''}</div>
  ${warn.map(w => `<div class="xs" style="color:var(--amber)">${esc(w)}</div>`).join('')}
  <button class="xs muted lnk" data-delpos="${i}" style="align-self:flex-end">Cerrar / borrar</button></div>`;
}
function posForm() {
  const opts = D.assets.slice().sort((a, b) => a.symbol.localeCompare(b.symbol)).map(a => `<option value="${esc(lvKey(a))}">${esc(a.symbol)} · ${esc(a.name)}</option>`).join('');
  return `<details class="sect"><summary><b>Añadir posición</b><span class="chev">›</span></summary><div class="sectb"><form id="posf" class="pform">
  <label>Activo<select name="k">${opts}</select></label>
  <label>Dirección<select name="side"><option value="L">Compra</option><option value="S">Venta (corto)</option></select></label>
  <label>Precio de entrada<input name="entry" inputmode="decimal" required></label>
  <label>Cantidad<input name="qty" inputmode="decimal" required value="1"></label>
  <label>Stop (opcional)<input name="stop" inputmode="decimal"></label>
  <label>Objetivo (opcional)<input name="target" inputmode="decimal"></label>
  <button class="chip" type="submit" aria-pressed="true">Guardar</button>
  <p class="xs muted" style="grid-column:1/-1">Se guarda solo en este dispositivo. No se envía a ningún sitio.</p></form></div></details>`;
}
function vPre() {
  if (AP === undefined) loadAP();
  const ses = nySession();
  let h = `<div class="head"><h1>Pre-market</h1><p>${esc(ses.txt)}</p></div>`;
  if (!AP || AP === 'loading') return h + `<div class="empty">${AP === null ? 'The opening data could not be loaded. It refreshes every 15 minutes: try again shortly.' : 'Loading…'}</div>`;
  const today = nyDay(), open = S.pro || {};
  // 1. mercado ahora
  const idx = (AP.indices || []).filter(i => inCls(i.clase === 'cripto' ? 'cripto' : 'acciones'));
  if (idx.length) h += `<section class="sec"><div class="row between"><h2>Market now</h2><span class="xs muted">vs previous close</span></div><div class="list">${idx.map(i => {
    const p = idxPrice(i), l = i.lv || {}, f = i.futuro || {}, g = dist(p, l.pdc), iv = ivOf(i.symbol), rng = i.clase === 'cripto' ? i.noche || {} : f, fch = f.ultimo && f.cierre_ref ? f.ultimo / f.cierre_ref - 1 : null;
    const where = p == null || l.pdh == null ? '' : p > l.pdh ? '<span class="up">Above yesterday’s high</span>' : p < l.pdl ? '<span class="dn">Below yesterday’s low</span>' : 'Inside yesterday’s range';
    const on = open[i.symbol];
    return `<button class="li ix" data-pro="${esc(i.symbol)}" aria-expanded="${!!on}"><span><b>${esc(i.symbol)}</b> <span class="nm">${esc(i.name)}</span><span class="xs muted sl" data-en>${where}${fch != null ? `, futures ${ep(fch, true, 2)}` : ''}</span></span><span class="num"><b>${price(p)}</b><br><span class="${cls(g)}">${pct(g, true, 2)}</span></span><span class="chev${on ? ' on' : ''}" aria-hidden="true">›</span></button>
    ${on ? `<div class="ixd"><div class="glg">${[[ 'Yesterday’s range', l.pdl && `${price(l.pdl)} – ${price(l.pdh)}`], [i.clase === 'cripto' ? 'Last 24 hours' : 'Futures overnight', rng.alto && `${price(rng.bajo)} – ${price(rng.alto)}`], ['Expected range today', iv && iv.mov_dia && `${price(p * (1 - iv.mov_dia))} – ${price(p * (1 + iv.mov_dia))}`], ['Average daily range', l.atr && pct(l.atr / p, false, 1)]].filter(x => x[1]).map(([a, b]) => `<div class="gl"><span class="xs muted">${a}</span><b class="num sm2">${b}</b></div>`).join('')}</div>${ladder(i, true)}</div>` : ''}`;
  }).join('')}</div></section>`;
  if (!canF('pre')) return h + `<div class="card upg" style="gap:12px;cursor:default"><h2>The rest of your morning check is on Pro</h2><ul class="ticks" data-en><li>Today's key events, with forecast and previous figures</li><li>Your watchlist with levels, earnings and signals</li><li>Large assets sitting on a tested support or resistance</li><li>How far options expect each stock to move</li></ul><button class="chip" aria-pressed="true" data-lock="pre" style="align-self:flex-start">See plans</button></div>`;
  // 2. agenda
  const byDay = {}, put = (f, k, x) => { if (f >= today) (byDay[f] ||= {m: [], e: []})[k].push(x); };
  (AP.agenda || []).filter(x => S.agAll || x.alto).forEach(x => put(x.fecha, 'm', x));
  const lim = nyDay(8);
  (AP.fomc || []).filter(f => f <= lim).forEach(f => put(f, 'm', {ts: `${f}T${[3, 4, 5, 6, 7, 8, 9, 10].includes(+f.slice(5, 7)) ? '18' : '19'}:00:00Z`, evento: 'Fed rate decision and press conference', alto: true}));
  (AP.resultados || []).forEach(x => put(x.fecha, 'e', x));
  const hloc = x => x.ts ? new Date(x.ts).toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'}) : 'All day';
  const days = Object.keys(byDay).sort();
  h += `<section class="sec"><div class="row between"><h2>Calendar</h2><div class="seg sm" role="group" aria-label="Events"><button data-agall="0" aria-pressed="${!S.agAll}">Key events</button><button data-agall="1" aria-pressed="${!!S.agAll}">All</button></div></div>
  <div class="list cal" data-en>${days.map(d => `<div class="cald">${d === today ? 'Today' : dayEn(d)}</div>${byDay[d].m.sort((a, b) => (a.ts || '') < (b.ts || '') ? -1 : 1).map(x => `<div class="calr${x.alto && S.agAll ? ' hi' : ''}"><span class="num">${hloc(x)}</span><span>${esc(tr(x.evento))}</span><span class="xs muted">${[x.real && `Actual <b>${esc(x.real)}</b>`, x.previsto && `Forecast ${esc(x.previsto)}`, x.anterior && `Previous ${esc(x.anterior)}`].filter(Boolean).join(', ')}</span></div>`).join('')}${byDay[d].e.length ? `<div class="calr"><span class="num">Earnings</span><span class="chips">${byDay[d].e.map(x => `<button class="chip sm" data-asset="acciones|${esc(x.symbol)}">${esc(x.symbol)}${x.cuando === 'antes' ? ', pre' : x.cuando === 'despues' ? ', post' : ''}</button>`).join('')}</span></div>` : ''}`).join('') || '<div class="calr"><span></span><span>No key events in the next few days.</span></div>'}</div>
  ${(() => { if ((AP.resultados || []).length) return ''; const nx = Object.entries(AP.proximos || {}).filter(([s, o]) => o.fecha && allowed(asset('acciones', s))).sort((p, q) => p[1].fecha < q[1].fecha ? -1 : 1).slice(0, 5); return nx.length ? `<p class="sm muted" data-en>No large-cap earnings in the next 8 days. Next up: ${nx.map(([s, o]) => `<button class="lnk" data-asset="acciones|${esc(s)}"><b>${esc(s)}</b></button> ${dayEn(o.fecha, true)}`).join(', ')}.</p>` : ''; })()}
  <p class="xs muted">Times in your time zone.</p></section>`;
  // 3. tu lista
  const wl = WL.map(k => { const [c, s] = k.split('|'); return asset(c, s); }).filter(a => a && inCls(a.clase));
  const auto = D.assets.filter(a => inCls(a.clase) && allowed(a) && !inWL(lvKey(a)) && (a.clase === 'cripto' ? a.rank <= 30 : a.rank <= 100) && (tested(a, 's') || tested(a, 'r')));
  const lvRow = a => { const ts = tested(a, 's'), tr2 = tested(a, 'r'), n0 = nearLv(a) || {}, n = {...n0, atS: !!ts, atR: !ts && !!tr2, s: ts || n0.s, r: tr2 || n0.r}, p = curPrice(a), e = nextEarn(a.symbol); return `<button class="li sa" data-asset="${esc(lvKey(a))}"><span><b>${esc(a.symbol)}</b> <span class="nm">${esc(nameOf(a))}</span><span class="xs muted sl" data-en>${n.atS ? `<span class="up">At support ${en(price(n.s))}</span>` : n.atR ? `<span class="dn">At resistance ${en(price(n.r))}</span>` : `Support ${n.s ? en(price(n.s)) : '–'}, resistance ${n.r ? en(price(n.r)) : '–'}`}${e && daysN(e.fecha) <= 7 ? `, <span style="color:var(--amber)">earnings ${dayEn(e.fecha, true)}</span>` : ''}</span></span><span class="num">${lp(a)}<br>${lc(a, false)}</span><span class="num">${hzMini(a.clase, a.symbol)}</span></button>`; };
  h += `<section class="sec"><h2>Your watchlist</h2>${wl.length ? `<div class="list">${wl.map(lvRow).join('')}</div>` : `<div class="empty" data-en>Open any asset and tap ☆ to follow it here, with its levels, earnings and signals before the open.</div>`}</section>`;
  // 4. lo que más se mueve
  const chg = a => { const l = lv(a); return l && l.ch != null ? l.ch : a.r1; };
  const mv = D.assets.filter(a => !a.ext && !a.bad && a.clase === (S.cls === 'cripto' ? 'cripto' : 'acciones') && allowed(a) && chg(a) != null).sort((p, q) => chg(q) - chg(p));
  if (mv.length > 9) { const mr = a => `<button class="mvr" data-asset="${esc(lvKey(a))}"><b>${esc(a.symbol)}</b>${lc(a, false)}</button>`;
    h += `<section class="sec"><h2>Biggest movers</h2><div class="g2"><div class="card mvc"><span class="xs muted">Up</span>${mv.slice(0, 5).map(mr).join('')}</div><div class="card mvc"><span class="xs muted">Down</span>${mv.slice(-5).reverse().map(mr).join('')}</div></div></section>`; }
  if (auto.length) h += `<section class="sec"><h2>At a key level now</h2><p class="sm muted" data-en>Large assets sitting on a support or resistance where the price has turned at least twice.</p><div class="list">${auto.slice(0, S.auAll ? 60 : 6).map(lvRow).join('')}</div>${auto.length > 6 && !S.auAll ? `<button class="chip" data-auall style="align-self:center">Show all ${auto.length}</button>` : ''}</section>`;
  // 5. movimiento que descuentan las opciones
  const iv = AP.implicito || {}, ivl = D.assets.filter(a => a.clase === 'acciones' && allowed(a) && iv[a.symbol]).map(a => ({a, x: iv[a.symbol]})).sort((p, q) => q.x.mov_dia - p.x.mov_dia);
  if (ivl.length) h += `<details class="sect"><summary><b>Expected moves from options</b><span class="chev">›</span></summary><div class="sectb"><p class="xs muted" data-en>How far the options market expects each stock to move per day, up or down. Largest first.</p><div class="list">${ivl.slice(0, 20).map(({a, x}) => `<button class="li ivr" data-asset="${esc(lvKey(a))}"><span><b>${esc(a.symbol)}</b> <span class="nm">${esc(nameOf(a))}</span></span><span class="num">±${pct(x.mov_dia, false, 1)}</span></button>`).join('')}</div></div></details>`;
  h += `<details class="sect"${POS.length ? ' open' : ''}><summary><b>Your positions</b>${POS.length ? ` <span class="tag act">${POS.length}</span>` : ''}<span class="chev">›</span></summary><div class="sectb">${POS.map(posRow).join('')}<p class="xs muted" data-en>Track an open trade against its stop, its target and upcoming events. Saved only on this device.</p>${posForm()}</div></details>`;
  return h;
}

function render() {
  themeBtn();
  $('#cls').innerHTML = [['all', 'Todo'], ['acciones', 'Acciones'], ['cripto', 'Cripto']].map(([k, n]) => `<button data-cls="${k}" aria-pressed="${S.cls === k}">${n}</button>`).join('');
  const curTab = TABS_ALL.find(x => x[0] === S.tab)?.[2] === 2 ? 'more' : S.tab;
  $('#tabs').innerHTML = TABS.filter(x => x[2] !== 2).map(([k, n, adm]) => `<button data-tab="${k}" ${curTab === k ? 'aria-current="page"' : ''}>${n}${adm ? ' <span class="lock">Admin</span>' : ''}</button>`).join('');
  const bar = `<div class="itv"><span class="sm muted">Plazos de</span><div class="seg" role="group" aria-label="Tipo de velas"><button data-itv="1d" aria-pressed="${S.itv === '1d'}">1 día a 1 mes</button><button data-itv="1h" aria-pressed="${S.itv === '1h'}">1 hora a 3 días${lk('corto')}</button></div></div>`;
  if (!D) { $('#app').innerHTML = bar + `<div class="empty pad">${LOADING ? 'Cargando datos…' : S.itv === '1h' ? 'Aún no hay datos con velas de 1 hora. Se generan en la próxima ejecución diaria del bot.' : 'No se han podido cargar los datos. Comprueba la conexión y recarga.'}</div>`; return; }
  const demo = D.meta.demo ? `<div class="banner"><span>●</span><span><b>Datos de demostración.</b> Son precios simulados para enseñar la interfaz. Se sustituyen solos cuando el bot se ejecute con datos reales en GitHub.</span></div>` : '';
  $('#app').innerHTML = (S.tab === 'streaks' ? bar : '') + demo + ({pre: vPre, opps: vOpps, rank: () => canF('rank') ? vRank() : lockedView('rank'), track: vTrack, macro: vMacro, market: vMarket, streaks: vStreaks, rules: vRules, more: vMore}[S.tab] || vOpps)();
  const so = $('#sort'); if (so) so.value = S.sort;
  $('#drawer').innerHTML = S.asset ? vDrawer() : '';
  if (S.asset) setTimeout(mountChart, 0);
  const lvEl = $('#live'); if (lvEl) lvEl.innerHTML = liveStrip();
  if (LANG === 'en' && !trObs) trNode(document.body);
  document.body.style.overflow = S.asset ? 'hidden' : '';
  const g = new Date(D.meta.generated);
  $('#stamp').textContent = `Actualizado el ${g.toLocaleString(LOC(), {dateStyle: 'long', timeStyle: 'short'})} · velas ${D.meta.interval === '1h' ? 'de 1 hora' : 'diarias'} · validación con el ${Math.round(D.meta.oos * 100)} % final del historial · costes incluidos` + (D.meta.vivo ? ` · indicadores y señales recalculados cada 15 minutos` + (typeof D.meta.vivo === 'string' ? `; reglas validadas el ${new Date(D.meta.vivo).toLocaleString(LOC(), {day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit'})}` : '') : '');
  try { wsSync(); } catch (e) {}
}

document.addEventListener('change', e => { if (e.target.closest('#alertf') && e.target.name === 't') { S.alType = e.target.value; render(); } });
document.addEventListener('submit', e => {
  if (e.target.id === 'alertf') {
    e.preventDefault();
    const [c, sym] = S.asset.split('|'), f = new FormData(e.target), t = f.get('t');
    let v = String(f.get('v') || '').trim().replace(/\s/g, '');
    if (v) { v = LANG === 'en' ? v.replace(/,/g, '') : v.replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'); if (!(+v > 0)) return; v = String(+v).replace('.', 'p'); }
    const code = `${c === 'cripto' ? 'c' : 's'}_${sym.replace(/[^A-Za-z0-9-]/g, '-')}__${t}${v ? '_' + v : ''}`;
    const url = `https://t.me/${BOT.username}?start=${code}`, w = window.open(url, '_blank');
    if (!w) location.href = url;  // si el navegador bloquea la ventana nueva, abrimos Telegram en esta
    return;
  }
  if (e.target.id !== 'posf') return;
  e.preventDefault();
  const f = new FormData(e.target), n = k => { const v = parseFloat(String(f.get(k) || '').replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')); return isFinite(v) && v > 0 ? v : null; };
  const x = {k: f.get('k'), side: f.get('side'), entry: n('entry'), qty: n('qty'), stop: n('stop'), target: n('target'), t: Date.now()};
  if (!x.entry || !x.qty) return;
  POS.push(x); save('radar-pos', POS); render();
});
const canF = f => !window.RadarCuenta || window.RadarCuenta.can(f);
// ---------- límites de cada plan ----------
const LIM = () => window.RadarCuenta ? window.RadarCuenta.limits() : {top: 1000, alerts: 100, wl: 500};
const allowed = a => !!a && (a.ext ? LIM().top >= 1000 : (a.rank || 999) <= LIM().top);
const needFor = a => !a || a.ext || (a.rank || 999) > 100 ? 'top1000' : 'top100';
const PLANS_TXT = {pre: ['Pre-market', 'Everything a trader checks before the US open: futures, gaps, earnings today and the macro calendar.'],
  rank: ['Ranking', 'The assets with the strongest bullish or bearish reading right now, ranked by the quality of their signals.']};
function lockedView(f) {
  const [t, d] = PLANS_TXT[f] || ['', ''];
  return `<div class="head"><h1>${t}</h1><p>${d}</p></div><div class="card upg" style="gap:12px;align-items:flex-start"><b>🔒 Available on Pro</b><p class="sm muted">Upgrade to unlock ${t.toLowerCase()} and the top 100 stocks and cryptos, short-term signals, quick filters and second-by-second prices.</p><button class="chip" aria-pressed="true" data-lock="${f}">See plans</button></div>`;
}
function lockTeaser(hidden) {
  const n = Object.entries(hidden).filter(([, v]) => v > 0);
  if (!n.length) return '';
  const top = LIM().top, need = top < 100 ? 'top100' : 'top1000';
  return `<button class="card upg" data-lock="${need}" style="text-align:left;gap:6px;margin-top:12px"><b>🔒 ${n.map(([c, v]) => `${v.toLocaleString('en-US')} more ${c === 'cripto' ? 'cryptocurrencies' : 'stocks'}`).join(' and ')}</b><span class="sm muted">Your plan shows the top ${top}. ${need === 'top100' ? 'Pro unlocks the top 100; Elite, the full market.' : 'Elite unlocks the full market: every US-listed stock and ~600 cryptos.'} Tap to see plans.</span></button>`;
}
const lk = f => canF(f) ? '' : `<span class="lock">${['top1000', 'datos', 'estudios'].includes(f) ? 'Elite' : 'Pro'}</span>`;
window.addEventListener('radar-cuenta', () => {
  if (!TABS.some(t => t[0] === S.tab)) S.tab = 'market';
  if (!canF('top1000') && (S.top === '1000' || S.top === 'all')) S.top = '100';
  if (!canF('filtros') && S.scan && S.scan !== 'all') S.scan = 'all';
  if (!canF('corto') && S.itv === '1h') { S.itv = '1d'; D = (CACHE['1d'] && CACHE['1d'] !== 'loading') ? CACHE['1d'] : D; }
  try { if (D) render(); } catch (e) {}
});
document.addEventListener('click', e => {
  if (e.target.closest('#lang')) return setLang(LANG === 'en' ? 'es' : 'en');
  const wlb = e.target.closest('[data-wl]'); if (wlb) { e.preventDefault(); if (!WL.includes(wlb.dataset.wl) && WL.length >= LIM().wl) return window.RadarCuenta.upsell('wl'); return toggleWL(wlb.dataset.wl); }
  const nb = e.target.closest('[data-news]'); if (nb) { e.preventDefault(); return loadNews(nb.dataset.news); }
  const dp = e.target.closest('[data-delpos]'); if (dp) { e.preventDefault(); POS.splice(+dp.dataset.delpos, 1); save('radar-pos', POS); return render(); }
  if (e.target.closest('[data-bell]')) { e.preventDefault(); S.alertOpen = !S.alertOpen; render();
    if (S.alertOpen) setTimeout(() => { const f = document.getElementById('alertf') || document.querySelector('.panel .card'); if (f) { f.scrollIntoView({behavior: 'smooth', block: 'center'}); const s = f.querySelector('select'); if (s) s.focus({preventScroll: true}); } }, 60);
    return; }
  const lockB = e.target.closest('[data-lock]'); if (lockB) { e.preventDefault(); return window.RadarCuenta && window.RadarCuenta.upsell(lockB.dataset.lock); }
  if (e.target.closest('[data-welcome]')) { try { localStorage.setItem('qg-welcome', '1'); } catch (x) {} return render(); }
  if (e.target.closest('[data-more]')) { S.mlim = (S.mlim || 250) + 250; return render(); }
  const tb = e.target.closest('[data-top]'); if (tb && tb.dataset.top !== '100' && !canF('top1000')) return window.RadarCuenta.upsell('top1000');
  if (tb) { S.top = tb.dataset.top; S.mlim = 250; if (S.top === '1000') loadExt(); if (S.top === 'all') loadResto(); pollLive(); return render(); }
  const scb = e.target.closest('[data-scan]'); if (scb && !['all', 'wl'].includes(scb.dataset.scan) && !canF('filtros')) return window.RadarCuenta.upsell('filtros');
  if (scb) { S.scan = scb.dataset.scan; return render(); }
  const hit = k => e.target.closest('[' + k + ']');
  let hb = hit('data-sview'); if (hb) { S.sview = hb.dataset.sview; return render(); }
  hb = hit('data-sdir'); if (hb) { S.sdir = hb.dataset.sdir; return render(); }
  hb = hit('data-sgo'); if (hb) { S.sopen = {...S.sopen, [hb.dataset.sgo]: !(S.sopen || {})[hb.dataset.sgo]}; return render(); }
  hb = hit('data-pro'); if (hb) { S.pro = {...S.pro, [hb.dataset.pro]: !(S.pro || {})[hb.dataset.pro]}; return render(); }
  if (hit('data-smore')) { S.slim = (S.slim || 40) + 60; return render(); }
  if (hit('data-rmore')) { S.rlim = (S.rlim || 30) + 30; return render(); }
  if (hit('data-auall')) { S.auAll = true; return render(); }
  if (hit('data-sreset')) { S.sdir = 'all'; S.plazo = 'all'; return render(); }
  const ag = e.target.closest('[data-agall]'); if (ag) { S.agAll = ag.dataset.agall === '1'; return render(); }
  const ctf = e.target.closest('[data-ctf]');
  const ovb = e.target.closest('[data-ov]');
  if (ovb) { OV[ovb.dataset.ov] = !OV[ovb.dataset.ov]; try { localStorage.setItem('radar-ov', JSON.stringify(OV)); } catch (x) {} ovb.setAttribute('aria-pressed', !!OV[ovb.dataset.ov]); return drawChart(); }
  if (ctf) { CH.tf = ctf.dataset.ctf; CH.n = startBars(); CH.off = 0; CH.cross = null; document.querySelectorAll('[data-ctf]').forEach(b => b.setAttribute('aria-pressed', b.dataset.ctf === CH.tf)); return mountChart(); }
  const t = e.target.closest('[data-tab],[data-cls],[data-grade],[data-lib],[data-rmode],[data-side],[data-plazo],[data-itv],[data-tm],[data-mh],[data-dv],[data-asset],[data-close],#theme');
  if (!t) return;
  if (t.id === 'theme') { const n = dark() ? 'light' : 'dark'; document.documentElement.dataset.theme = n; try { localStorage.setItem('radar-theme', n) } catch (x) {} return themeBtn(); }
  if (t.dataset.tab) { e.preventDefault(); S.tab = t.dataset.tab; if (t.dataset.rm) S.rmode = t.dataset.rm; S.asset = null; history.replaceState(null, '', '#' + S.tab); scrollTo(0, 0); }
  else if (t.dataset.cls) S.cls = t.dataset.cls;
  else if (t.dataset.grade) S.grade = t.dataset.grade;
  else if (t.dataset.lib) S.lib = t.dataset.lib;
  else if (t.dataset.rmode) S.rmode = t.dataset.rmode;
  else if (t.dataset.tm) S.tm = t.dataset.tm;
  else if (t.dataset.mh) S.mh = t.dataset.mh;
  else if (t.dataset.dv) S.dv = t.dataset.dv;
  else if (t.dataset.side) S.side = t.dataset.side;
  else if (t.dataset.plazo) S.plazo = t.dataset.plazo;
  else if (t.dataset.itv) { if (t.dataset.itv === '1h' && !canF('corto')) return window.RadarCuenta.upsell('corto'); if (S.itv !== t.dataset.itv) { S.itv = t.dataset.itv; S.plazo = 'all'; S.asset = null; D = (CACHE[S.itv] && CACHE[S.itv] !== 'loading') ? CACHE[S.itv] : null; render(); return load(); } }
  else if (t.dataset.asset) { S.asset = t.dataset.asset; S.alertOpen = false; history.replaceState(null, '', '#a=' + encodeURIComponent(S.asset)); }
  else if (t.hasAttribute('data-close')) { S.asset = null; history.replaceState(null, '', '#' + S.tab); }
  render();
});
document.addEventListener('input', e => { if (e.target.id === 'q') { S.q = e.target.value; const p = e.target.selectionStart; render(); const n = $('#q'); n.focus(); try { n.setSelectionRange(p, p) } catch (x) {} } });
document.addEventListener('change', e => { if (e.target.id === 'sort') { S.sort = e.target.value; render(); } if (e.target.id === 'plz') { S.plazo = e.target.value; render(); } });
document.addEventListener('toggle', e => { if (e.target.classList && e.target.classList.contains('ctx')) S.ctx = e.target.open; if (e.target.dataset && e.target.dataset.mc) (S.mco ||= {})[e.target.dataset.mc] = e.target.open; }, true);
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && SR.open) { SR.open = false; paintSearch(); return; }
  if (e.key === 'Escape' && S.asset) { S.asset = null; render(); }
  if ((e.key === '/' || (e.key === 'k' && (e.metaKey || e.ctrlKey))) && !SR.open && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) { e.preventDefault(); openSearch(); }
  if (e.key === 'Enter' && SR.open && e.target.id === 'srchq') { const b = $('#srchl [data-sr]'); if (b) b.click(); }
});
document.addEventListener('click', e => {
  const sb = e.target.closest('[data-search]'); if (sb) { e.preventDefault(); return openSearch(sb.dataset.q || ''); }
  if (e.target.closest('[data-srclose]')) { SR.open = false; return paintSearch(); }
  const r = e.target.closest('[data-sr]');
  if (r) { const [c, sy, rk, ...nm] = r.dataset.sr.split('|'); openFromSearch(c, sy, +rk, nm.join('|')); }
}, true);
let srT; document.addEventListener('input', e => { if (e.target.id === 'srchq') { SR.q = e.target.value; clearTimeout(srT); srT = setTimeout(runSearch, 80); } });
addEventListener('hashchange', () => { const t = decodeURIComponent(location.hash.slice(1));
  if (t.startsWith('a=')) { if (S.asset !== t.slice(2)) { S.asset = t.slice(2); render(); } return; }
  if (TABS.some(x => x[0] === t) && t !== S.tab) { S.tab = t; S.asset = null; render(); } });
try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', themeBtn) } catch (x) {}
render();
load();
}

/* ---------- app para iPhone/Android: instalación en la pantalla de inicio ---------- */
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
(function installHint() {
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let seen = 0; try { seen = +localStorage.getItem('qg-inst') || 0; } catch (e) {}
  if (standalone || Date.now() - seen < 7 * 864e5) return;
  let deferred = null;
  const show = (txt, btn) => {
    const d = document.createElement('div'); d.className = 'inst'; d.setAttribute('role', 'note');
    d.innerHTML = `<img src="/img/apple-touch-icon.png" alt=""><span><b>Get the Quantignus app</b>${txt}</span>${btn || ''}<button class="x" aria-label="Dismiss">×</button>`;
    d.querySelector('.x').onclick = () => { try { localStorage.setItem('qg-inst', Date.now()); } catch (e) {} d.remove(); };
    const ib = d.querySelector('[data-inst]'); if (ib) ib.onclick = async () => { d.remove(); deferred && deferred.prompt(); };
    setTimeout(() => document.body.appendChild(d), 4000);
  };
  const share = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3v13M7 8l5-5 5 5M5 12v8h14v-8"/></svg>';
  if (ios) show(`<span class="sm muted">Tap ${share} Share, then <b style="display:inline">Add to Home Screen</b>. Full screen, one tap away.</span>`);
  else window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; show('<span class="sm muted">Install it on your home screen: full screen, one tap away.</span>', '<button class="chip" aria-pressed="true" data-inst>Install</button>'); });
})();
