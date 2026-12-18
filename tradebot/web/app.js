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
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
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
const price = x => x == null ? '–' : x === 0 ? '0' : x >= 1000 ? x.toLocaleString(LOC(), {maximumFractionDigits: 0}) : x >= 1 ? x.toLocaleString(LOC(), {minimumFractionDigits: 2, maximumFractionDigits: 2}) : x.toLocaleString(LOC(), {maximumSignificantDigits: 4});
const cls = x => x == null ? '' : x > 0 ? 'up' : x < 0 ? 'dn' : '';
const CLS = {acciones: 'Acciones', cripto: 'Cripto'};
// [clave, nombre, 1 = solo admin, 2 = no sale en la barra (se entra desde «Extras»)]
const TABS_ALL = [['market', 'Mercado'], ['pre', 'Apertura'], ['opps', 'Señales'], ['macro', 'Macro'], ['more', 'Extras'],
  ['rank', 'Ranking', 2], ['rules', 'Signal library', 2], ['track', 'Seguimiento', 1], ['streaks', 'Rachas', 1]];
const EXTRAS = [['rank', '🏆', 'Ranking', 'The assets with the strongest bullish or bearish reading right now, ranked by how good their signals have been.'], ['rules', '📚', 'Signal library', 'Every classic trading idea we tested, how often it worked and whether it passed validation. Useful to understand where each signal comes from.']];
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
const nf = (x, d = 1) => x == null || isNaN(x) ? '–' : Number(x).toLocaleString(LOC(), {maximumFractionDigits: d});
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
  medias_alineadas_alcistas: i => `EMA20 ${price(i.ema20)} · EMA50 ${price(i.ema50)} · EMA200 ${price(i.ema200)}`,
  medias_alineadas_bajistas: i => `EMA20 ${price(i.ema20)} · EMA50 ${price(i.ema50)} · EMA200 ${price(i.ema200)}`,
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
      out.push(`<b>${top[1]} de ${L.length} ${c === 'cripto' ? 'criptomonedas' : 'acciones'}</b> muestran <b>${d === 'L' ? '↑ sesgo alcista' : '↓ sesgo bajista'} a ${pl}</b>`);
    }
  }
  if (!out.length) return '';
  return `<div class="warnbox">⚠ ${out.join(' y ')}. No son apuestas independientes: casi todas responden al mismo movimiento de todo el mercado, así que si se equivoca, se equivoca en todas a la vez. Si operas varias, trátalas como <b>una sola posición</b> y reparte ese riesgo entre ellas.</div>`;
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
  if (MAC === undefined || MAC === 'loading') return `<div class="empty">Cargando datos macro…</div>`;
  const head = `<div class="head"><h1>Macro</h1><p>El contexto que mueve a todo el mercado a la vez: cuánto dinero hay en el sistema, qué hará la Fed con los tipos, cómo van la inflación y el empleo, y si el crédito y el dólar acompañan. Si un activo cae y la macro acompaña, la caída tiene más papeletas de ser una oportunidad; si la macro va en contra, de seguir.</p></div>`;
  if (!MAC) return head + `<div class="empty">Aún no hay datos macro. Se generan en la próxima ejecución diaria del bot.</div>`;
  const M = MAC, F = M.fed || {}, sc = M.puntuacion, reg = M.regimen;
  let h = head;
  // veredicto
  const comps = M.componentes || [];
  const fav = comps.filter(c => c.puntos > 0), con = comps.filter(c => c.puntos < 0);
  h += `<div class="card mverd" style="border-color:${regCol(reg)}"><div class="row wrapr" style="gap:18px;align-items:center">${scoreGauge(sc ?? 0, M.puntuacion_max || 10)}
    <div style="flex:1;min-width:220px;display:flex;flex-direction:column;gap:6px"><span class="xs muted" style="font-weight:600;letter-spacing:.03em">VIENTO MACRO HOY</span>
    <span class="vbig" style="color:${regCol(reg)}">${reg === 'a favor' ? '↑ A favor' : reg === 'en contra' ? '↓ En contra' : '→ Neutral'}</span>
    <span class="sm"><b>Puntuación ${sc > 0 ? '+' : ''}${sc ?? '–'}</b> <span class="muted">de −${M.puntuacion_max} a +${M.puntuacion_max} · ${fav.length} a favor · ${con.length} en contra</span></span>
    ${fav.length ? `<span class="sm"><b class="up">A favor:</b> ${esc(fav.map(c => c.nombre).join(' · '))}</span>` : ''}
    ${con.length ? `<span class="sm"><b class="dn">En contra:</b> ${esc(con.map(c => c.nombre).join(' · '))}</span>` : ''}</div>
    <div style="width:220px;max-width:100%"><span class="xs muted">Puntuación histórica (8 indicadores con historial largo), 3 años</span><div style="height:60px">${spark((M.puntuacion_hist || []).map(x => x[1]), 220, 60)}</div></div></div></div>`;
  // ¿caída + macro?
  const H = M.historia || {};
  const pick = (asset, g) => ((H[asset] || {}).filas || []).find(r => r.plazo === S.mh && r.grupo === g);
  const gNow = reg === 'a favor' ? 'Caída de más del 10 % + macro a favor' : reg === 'en contra' ? 'Caída de más del 10 % + macro en contra' : 'Caída de más del 10 % + macro neutral';
  const lines = ['SP500', 'BTC-USD'].map(a => { const r = pick(a, gNow), b = pick(a, 'Todos los meses'); return r ? `<li><b>${esc(H[a].nombre)}:</b> subió en ${S.mh} el <b>${pct(r.sube, false, 0)}</b> de las veces (normal ${pct(b ? b.sube : r.normal_sube, false, 0)}), resultado medio ${pct(r.media, true, 1)} y peor caso ${pct(r.peor, true, 0)} · ${r.n} meses, ~${r.independientes} periodos independientes</li>` : ''; }).join('');
  if (lines) h += `<div class="banner" style="background:var(--bluebg);color:var(--ink);flex-direction:column;align-items:flex-start;gap:6px"><p><b>Tu idea, medida: una caída de más del 10 % con la macro ${reg || 'como hoy'}.</b> Lo que pasó después en el historial:</p><ul class="sm" style="margin:0;padding-left:18px">${lines}</ul><p class="xs muted">Más abajo, la tabla completa. Con pocos periodos independientes, un porcentaje alto puede ser casualidad.</p></div>`;
  // Fed
  const nextM = (F.reuniones || []).find(d => new Date(d + 'T23:59:00') >= new Date());
  const days = nextM ? Math.ceil((new Date(nextM) - new Date()) / 864e5) : null;
  const path = F.camino || [];
  const n0 = path[0];
  const most = n0 ? Object.entries(n0.probs).sort((a, b) => b[1] - a[1])[0] : null;
  const mvTxt = k => +k === 0 ? 'mantener' : (+k > 0 ? 'subir ' : 'bajar ') + Math.abs(+k) + ' pb';
  const last = path.at(-1);
  h += `<div class="sec"><h2>La Fed y los tipos de interés</h2><div class="grid">
  <div class="card" style="gap:10px"><span class="xs muted">TIPO OFICIAL HOY</span><div class="big" style="font-size:30px">${F.suelo != null ? nf(F.suelo, 2) + '–' + nf(F.techo, 2) + ' %' : '–'}</div><span class="sm muted">Tipo efectivo ${F.efectivo != null ? nf(F.efectivo, 2) + ' %' : '–'}</span>
   ${nextM ? `<span class="sm">Próxima decisión: <b>${fdate(nextM)}</b> (${days === 0 ? 'hoy' : days === 1 ? 'mañana' : 'en ' + days + ' días'})</span>` : ''}
   ${most ? `<div class="kpi" style="gap:4px"><span class="xs muted">Lo que descuenta el mercado (futuros de la Fed)</span><b style="font-size:20px;color:${+most[0] > 0 ? 'var(--dn)' : +most[0] < 0 ? 'var(--up)' : 'var(--ink)'}">${pct(most[1], false, 0)} ${esc(mvTxt(most[0]))}</b><span class="xs muted">${Object.entries(n0.probs).map(([k, v]) => `${esc(mvTxt(k))} ${pct(v, false, 0)}`).join(' · ')}</span></div>` : ''}
   ${F.kalshi ? `<div class="kpi" style="gap:4px"><span class="xs muted">Apuestas en ${esc(F.kalshi.fuente)} · ${esc(F.kalshi.evento || '')}</span>${F.kalshi.opciones.slice(0, 4).map(o => `<div class="row between sm"><span>${esc(o.opcion)}</span><b>${pct(o.prob, false, 0)}</b></div>`).join('')}</div>` : ''}
  </div>
  <div class="card" style="gap:10px"><h2 style="font-size:16px">Camino esperado de los tipos</h2>
   ${path.length ? `<p class="sm muted">Calculado como hace la herramienta FedWatch de CME, con los futuros de fondos federales. ${last ? `En total, hasta ${fdate(last.fecha)} el mercado descuenta <b>${esc(mv(Math.round(last.acumulado_movimientos * 2) / 2))}</b> de 0,25 puntos.` : ''}</p>
   <table class="mini"><tr><th>Reunión</th><th>Tipo esperado</th><th>Cambio</th><th>Acumulado</th></tr>${path.map(p => `<tr><td style="font-family:Geist,sans-serif">${fdate(p.fecha)}</td><td>${nf(p.tipo_esperado, 2)} %</td><td class="${p.cambio_pb > 2 ? 'dn' : p.cambio_pb < -2 ? 'up' : ''}">${p.cambio_pb > 0 ? '+' : ''}${nf(p.cambio_pb, 0)} pb</td><td>${esc(mv(Math.round(p.acumulado_movimientos * 2) / 2))}</td></tr>`).join('')}</table>`
   : F.aprox_letras ? `<p class="sm">Sin futuros disponibles hoy. Aproximación con las letras del Tesoro frente al tipo oficial (en movimientos de 0,25):</p>${Object.entries(F.aprox_letras).map(([k, v]) => `<div class="row between sm"><span>${esc(k)}</span><b class="${v > .3 ? 'dn' : v < -.3 ? 'up' : ''}">${esc(mv(Math.round(v * 2) / 2))}</b></div>`).join('')}` : '<p class="sm muted">Sin datos.</p>'}
   ${F.dots && F.dots.length ? `<p class="sm"><b>Previsión de la propia Fed</b> (mediana, fin de año): ${F.dots.map(d => `${d.anio}: ${nf(d.mediana, 2)} %`).join(' · ')}</p>` : ''}
   <p class="xs muted">Subir tipos encarece el dinero y suele pesar sobre bolsa y cripto; bajarlos, lo contrario. Lo que mueve los precios es la sorpresa frente a lo descontado.</p></div>
  </div></div>`;
  // componentes
  h += `<div class="sec"><h2>Los ${comps.length} indicadores del modelo</h2><p class="sm muted">Cada uno suma +1 si favorece comprar activos de riesgo, −1 si va en contra y 0 si es neutral. Reglas fijas y públicas, no opiniones.</p><div class="grid">${comps.map(c => `<div class="card" style="gap:8px"><div class="row between wrapr"><b>${esc(c.nombre)}</b>${ptsTag(c.puntos)}</div>
    <div class="row between" style="align-items:flex-end"><span class="big" style="font-size:24px">${fmtV(c.valor, c.unidad)}</span><div style="width:120px;height:34px">${spark((c.hist || []).map(x => x[1]), 120, 34)}</div></div>
    <p class="sm muted">${esc(c.porque)}</p><p class="xs muted">Fuente: ${esc(c.fuente)}</p></div>`).join('')}</div></div>`;
  // liquidez, inflación, empleo
  const L = M.liquidez || {}, I = M.inflacion || {}, E = M.empleo || {};
  const kv = (lab, val, sub, col) => `<div class="row between sm" style="gap:10px"><span>${lab}${sub ? `<br><span class="xs muted">${sub}</span>` : ''}</span><b style="color:${col || 'inherit'};white-space:nowrap">${val}</b></div>`;
  h += `<div class="sec"><div class="grid">
  <div class="card" style="gap:8px"><h2 style="font-size:16px">Liquidez</h2><div class="row between" style="align-items:flex-end"><span class="big" style="font-size:26px">${bn(L.neta)}</span><span class="${cls(L.cambio_13s)} mono sm">${pct(L.cambio_13s, true, 1)} en 13 semanas</span></div><div style="height:50px">${spark((L.hist || []).map(x => x[1]), 300, 50)}</div>
   ${kv('Balance de la Fed', bn(L.balance && L.balance.valor / 1000), fdate(L.balance && L.balance.fecha))}${kv('− Cuenta del Tesoro (TGA)', bn(L.tga && L.tga.valor / 1000))}${kv('− Repos inversos (RRP)', bn(L.rrp && L.rrp.valor))}${kv('Reservas de los bancos', bn(L.reservas && L.reservas.valor / 1000))}${kv('Masa monetaria M2, último año', pct(L.m2_anual, true, 1), '', L.m2_anual > 0 ? 'var(--up)' : 'var(--dn)')}
   <p class="xs muted">Liquidez neta = balance de la Fed − cuenta del Tesoro − repos inversos: el dinero que de verdad circula por los mercados.</p></div>
  <div class="card" style="gap:8px"><h2 style="font-size:16px">Inflación</h2>${kv('IPC general, último año', pct(I.ipc, false, 1))}${kv('IPC subyacente (sin energía ni alimentos)', pct(I.ipc_sub, false, 1), `últimos 3 meses anualizado: ${pct(I.ipc_sub_3m, false, 1)}`, I.ipc_sub_3m > I.ipc_sub ? 'var(--dn)' : 'var(--up)')}${kv('PCE subyacente (la que mira la Fed)', pct(I.pce_sub, false, 1), `3 meses anualizado: ${pct(I.pce_sub_3m, false, 1)}`)}${kv('Inflación esperada a 5 años', I.esperada_5a && I.esperada_5a.valor != null ? nf(I.esperada_5a.valor, 2) + ' %' : '–')}
   <div style="height:50px">${spark(((I.hist_ipc_sub || {}).hist || []).map(x => x[1]), 300, 50)}</div><p class="xs muted">Objetivo de la Fed: 2 %. Si la de 3 meses va por encima de la anual, la inflación está acelerando.</p></div>
  <div class="card" style="gap:8px"><h2 style="font-size:16px">Empleo y crecimiento</h2>${kv('Tasa de paro', E.paro && E.paro.valor != null ? nf(E.paro.valor, 1) + ' %' : '–', fdate(E.paro && E.paro.fecha))}${kv('Regla de Sahm', E.sahm && E.sahm.valor != null ? nf(E.sahm.valor, 2) : '–', '≥ 0,5 = señal de recesión', E.sahm && E.sahm.valor >= .5 ? 'var(--dn)' : 'var(--up)')}${kv('Peticiones semanales de paro', E.peticiones && E.peticiones.valor != null ? nf(E.peticiones.valor / 1000, 0) + ' mil' : '–')}${kv('PIB del trimestre en tiempo real (GDPNow)', E.gdpnow && E.gdpnow.valor != null ? nf(E.gdpnow.valor, 1) + ' %' : '–')}${kv('Probabilidad de recesión (modelo)', E.recesion && E.recesion.valor != null ? nf(E.recesion.valor, 1) + ' %' : '–')}${kv('Confianza del consumidor', E.consumidor && E.consumidor.valor != null ? nf(E.consumidor.valor, 1) : '–')}
   ${E.nominas && E.nominas.length ? `<span class="xs muted">Empleos creados cada mes (miles), último año</span>${bars(E.nominas, v => nf(v, 0) + ' mil')}` : ''}</div>
  </div></div>`;
  // mercados
  const MK = M.mercados || {}, MT = M.materias || {};
  const mk = (k, lab, u = ' %') => MK[k] && MK[k].valor != null ? kv(lab, nf(MK[k].valor, 2) + u) : '';
  h += `<div class="sec"><div class="grid"><div class="card" style="gap:8px"><h2 style="font-size:16px">Bonos, crédito y dólar</h2>${mk('DGS2', 'Bono a 2 años')}${mk('DGS10', 'Bono a 10 años')}${mk('T10Y2Y', 'Curva 10 años − 2 años', ' p. p.')}${mk('T10Y3M', 'Curva 10 años − 3 meses', ' p. p.')}${mk('DFII10', 'Tipo real a 10 años')}${mk('BAMLH0A0HYM2', 'Diferencial bonos basura', ' p. p.')}${mk('BAMLC0A0CM', 'Diferencial grado de inversión', ' p. p.')}${mk('NFCI', 'Condiciones financieras (NFCI)', '')}${mk('DTWEXBGS', 'Dólar amplio', '')}</div>
  <div class="card" style="gap:8px"><h2 style="font-size:16px">Materias primas y volatilidad</h2>${Object.values(MT).map(x => `<div class="row between sm" style="gap:10px;align-items:center"><span style="flex:1">${esc(x.nombre)}</span><span style="width:80px;height:24px">${spark(x.hist.map(y => y[1]), 80, 24)}</span><b class="mono" style="width:80px;text-align:right">${nf(x.valor, 2)}</b><span class="mono ${cls(x.cambio_3m)}" style="width:70px;text-align:right">${pct(x.cambio_3m, true, 1)}</span></div>`).join('')}<p class="xs muted">Cambio de 3 meses. El cobre sube con el crecimiento y el oro con el miedo: si la relación cobre/oro cae, el mercado espera menos crecimiento.</p></div></div></div>`;
  // historia
  const hz = ['1 mes', '3 meses', '6 meses', '12 meses'];
  h += `<div class="sec"><h2>¿Qué pasó después? Historial por viento macro</h2><p class="sm muted">Cada fila agrupa los cierres de mes con esa situación y mide qué hizo el precio en el plazo elegido. «Caída» = más de un 10 % por debajo del máximo del último año. La puntuación histórica usa los 8 indicadores con datos desde 2003, cada uno con el retraso con el que se publica.</p>
  <div class="chips">${hz.map(k => `<button class="chip" data-mh="${k}" aria-pressed="${S.mh === k}">${k}</button>`).join('')}</div>
  <div class="grid">${['SP500', 'BTC-USD'].filter(a => H[a]).map(a => `<div class="card" style="gap:8px"><h2 style="font-size:16px">${esc(H[a].nombre)} <span class="xs muted">desde ${fdate(H[a].desde)}</span></h2>
    <table class="mini"><tr><th style="text-align:left">Situación</th><th>Sube</th><th>Media</th><th>Peor</th><th title="Meses · periodos independientes aproximados">Casos</th></tr>
    ${H[a].filas.filter(r => r.plazo === S.mh).map(r => `<tr><td style="font-family:Geist,sans-serif;text-align:left">${esc(r.grupo)}</td><td class="${r.sube > r.normal_sube + .05 ? 'up' : r.sube < r.normal_sube - .05 ? 'dn' : ''}">${pct(r.sube, false, 0)}</td><td class="${cls(r.media)}">${pct(r.media, true, 1)}</td><td class="dn">${pct(r.peor, true, 0)}</td><td>${r.n} · ~${r.independientes}</td></tr>`).join('')}</table></div>`).join('')}</div>
  <p class="xs muted">Lo que dicen los estudios: el S&P 500 subió de media en el año siguiente a la primera bajada de tipos, pero cuando hubo recesión cayó (Ned Davis Research, Carson Group, Goldman Sachs). Las correcciones del 10–20 % tardaron de media unos 8 meses en recuperarse (Invesco). Ninguna combinación garantiza no perder: en 2008 la Fed bajaba tipos y la bolsa siguió cayendo meses.</p></div>`;
  return h + `<p class="sm muted">Datos: FRED (Reserva Federal de St. Louis), Yahoo Finance, CME (futuros de fondos federales)${F.kalshi ? ' y Kalshi' : ''}. Actualizado ${new Date(M.actualizado).toLocaleString(LOC(), {dateStyle: 'medium', timeStyle: 'short'})}.</p>`;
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
    if (!inCls(a.clase) || a.bad) continue;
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
    if (!b) return `<div class="row between sm"><b>${lab}</b><span class="muted">sin datos aún</span></div>`;
    const p = L ? b.win_OOS : 1 - b.win_OOS, base = L ? b.base_win_OOS : 1 - b.base_win_OOS;
    return `<div class="row between sm" style="gap:8px"><b style="width:36px">${lab}</b><span style="flex:1" class="muted">${L ? 'subió' : 'bajó'} <b style="color:${p > base ? 'var(--up)' : 'var(--dn)'}">${pct(p, false, 0)}</b> en ${esc(b._x.meta.hlabels[c][b.h] || b.h)} (normal ${pct(base, false, 0)})</span><span class="tag ${esc(b.nota)}">${esc(b.nota)}</span></div>`; }).join('')}</div>`).join('');
  h += `<div class="grid">${stat}</div>`;
  if (!list.length) return h + `<div class="empty">Ahora mismo ningún activo tiene una divergencia ${L ? 'alcista' : 'bajista'} reciente.</div>`;
  const cell = (on, fm) => `<span class="dvc ${on ? (L ? 'on-up' : 'on-dn') : fm ? 'fm' : ''}" title="${on ? 'Confirmada' : fm ? 'En formación' : ''}">${on ? (L ? '↑' : '↓') : fm ? '◌' : '·'}</span>`;
  h += `<div class="list"><div class="li h dvrow" aria-hidden="true"><span>Activo</span>${TF.map(t => `<span class="num">${t[0]}</span>`).join('')}<span class="num">Coinciden</span></div>
  ${list.slice(0, 120).map(({a, tf, fm, n}) => `<button class="li dvrow" data-asset="${esc(a.clase)}|${esc(a.symbol)}"><span><span class="rk">#${a.rank}</span><b>${esc(a.symbol)}</b><br><span class="xs muted">${CLS[a.clase]}</span></span>${TF.map(t => `<span class="num">${cell(tf[t[0]], fm[t[0]])}</span>`).join('')}<span class="num"><b style="color:${n >= 2 ? (L ? 'var(--up)' : 'var(--dn)') : 'inherit'}">${n}/4</b></span></button>`).join('')}</div>`;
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
  const glob = ups === 3 ? 'Alcista en todos los plazos' : dns === 3 ? 'Bajista en todos los plazos' : ups >= 2 && !dns ? 'Mayormente alcista' : dns >= 2 && !ups ? 'Mayormente bajista'
    : !ups && !dns ? 'Sin dirección clara' : 'Mixto según el plazo';
  const row = h => {
    const why = h.src === 'edge' ? `Señal con ventaja: ${h.dir > 0 ? 'subió' : 'bajó'} el ${pct(h.ev.p, false, 0)} de las veces en ${h.ev.plazo} (normal ${pct(h.ev.base, false, 0)})`
      : h.src === 'trend' ? `Tendencia actual: ${h.tv.up} de ${h.tv.n} indicadores al alza` : 'Sin datos suficientes';
    return `<div class="hzr"><span class="hzl">${esc(h.lab)}</span><span class="hzp ${hzCls(h)}">${hzArrow(h)} ${esc(hzWord(h))}</span><span class="hzw xs muted">${h.src === 'edge' ? '<span class="tag Validada" style="padding:0 6px">probabilidad</span> ' : ''}${esc(why)}</span></div>`;
  };
  return `<div class="card hzc"><div class="row between wrapr"><h2 style="font-size:16px">Resumen por plazos</h2><span class="sm"><b>${esc(glob)}</b></span></div>${H.map(row).join('')}
  <p class="xs muted">«Probabilidad» = señal con ventaja demostrada en el historial. Si no hay ninguna para ese plazo, se muestra la tendencia actual (describe, no predice).</p></div>`;
}

function capBanner() {
  const B = D && D.meta && D.meta.btc;
  if (!B || B.r20 == null || B.r20 > -0.25 || S.cls === 'acciones') return '';
  const R = (D.rules || []).filter(r => r.clase === 'cripto' && r.regla === 'btc_capitulacion' && r.win_OOS != null).sort((x, y) => y.h - x.h);
  const r = R.find(x => x.nef_ALL >= 8) || R[0];
  return `<details class="card ctx" style="gap:6px;border-color:rgba(245,185,70,.45)"><summary><b>👁 Watching: BTC capitulation</b> <span class="sm muted">· tap for details</span></summary><p class="sm">BTC is ${pct(B.r20, true, 0)} over 20 days. In the past, after BTC fell more than 25 %, crypto ${r ? `rose <b>${pct(r.win_OOS, false, 0)}</b> of the time over ${tr(HL('cripto', r.h))} (normal ${pct(r.base_win_OOS, false, 0)})` : 'tended to rebound'}.</p><p class="xs muted">Only ${r ? Math.round(r.nef_ALL) : 'a few'} independent episodes: not enough to count as a proven signal, so it doesn't count toward the bias. Shown so you can keep it in mind.</p></details>`;
}
function btcBanner() {
  const B = D && D.meta && D.meta.btc;
  if (!B || !B.bajista || S.cls === 'acciones') return '';
  return `<div class="warnbox">↓ <b>BTC in a downtrend</b>${B.r20 != null ? ` (${pct(B.r20, true, 0)} over 20 days)` : ''}. In this regime, crypto rebound signals (oversold, sharp drops, extreme fear) have historically failed more often, so they don't count toward the bias, and any bullish bias is capped at ${S.itv === '1h' ? '4 hours' : '1 day'}.</div>`;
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
function ema(vals, n) { const k = 2 / (n + 1), out = []; let e = null; vals.forEach((v, i) => { e = e == null ? v : v * k + e * (1 - k); out.push(i >= n - 1 ? e : null); }); return out; }
function rsiArr(vals, n = 14) { const out = [null]; let ag = 0, al = 0;
  for (let i = 1; i < vals.length; i++) { const d = vals[i] - vals[i - 1], gn = Math.max(d, 0), ls = Math.max(-d, 0);
    if (i <= n) { ag += gn / n; al += ls / n; out.push(i === n ? (al ? 100 - 100 / (1 + ag / al) : 100) : null); }
    else { ag = (ag * (n - 1) + gn) / n; al = (al * (n - 1) + ls) / n; out.push(al ? 100 - 100 / (1 + ag / al) : 100); } }
  return out; }
// ---------- Indicadores de la temporalidad elegida en la gráfica (se recalculan al cambiar 1D → 1W → 1M…) ----------
function tfIndicators(bars) {
  const C = bars.map(b => b[4]), H = bars.map(b => b[2]), L = bars.map(b => b[3]), V = bars.map(b => b[5] || 0), n = C.length, last = x => x[x.length - 1];
  if (n < 15) return null;
  const p = C[n - 1], out = {n, p};
  out.rsi = last(rsiArr(C, 14));
  const e12 = ema(C, 12), e26 = ema(C, 26), mac = C.map((_, i) => e12[i] != null && e26[i] != null ? e12[i] - e26[i] : null);
  const mv = mac.filter(x => x != null), sig = ema(mv, 9);
  if (mv.length >= 9) { out.macd = last(mv); out.msig = last(sig); out.hist = out.macd - out.msig; out.histPrev = mv[mv.length - 2] - sig[sig.length - 2]; }
  const k = 14; if (n >= k) { const hh = Math.max(...H.slice(-k)), ll = Math.min(...L.slice(-k)); out.stoch = hh > ll ? (p - ll) / (hh - ll) * 100 : 50; }
  if (n >= 20) { const w = C.slice(-20), m = w.reduce((x, y) => x + y) / 20, sd = Math.sqrt(w.reduce((x, y) => x + (y - m) ** 2, 0) / 20); out.bb = sd > 0 ? (p - (m - 2 * sd)) / (4 * sd) : .5; }
  out.e20 = last(ema(C, 20)); out.e50 = n >= 50 ? last(ema(C, 50)) : null; out.s200 = n >= 200 ? last(sma(C, 200)) : null;
  if (n >= 30) {  // ADX de Wilder
    let tr = 0, pd = 0, md = 0, adx = null; const dx = [];
    for (let i = 1; i < n; i++) {
      const t = Math.max(H[i] - L[i], Math.abs(H[i] - C[i - 1]), Math.abs(L[i] - C[i - 1])), up = H[i] - H[i - 1], dn = L[i - 1] - L[i];
      const p1 = up > dn && up > 0 ? up : 0, m1 = dn > up && dn > 0 ? dn : 0;
      if (i <= 14) { tr += t; pd += p1; md += m1; } else { tr = tr - tr / 14 + t; pd = pd - pd / 14 + p1; md = md - md / 14 + m1; }
      if (i >= 14 && tr > 0) { const P = 100 * pd / tr, M = 100 * md / tr; dx.push(P + M ? 100 * Math.abs(P - M) / (P + M) : 0); out.pdi = P; out.mdi = M; }
    }
    if (dx.length >= 14) { adx = dx.slice(0, 14).reduce((x, y) => x + y) / 14; for (let i = 14; i < dx.length; i++) adx = (adx * 13 + dx[i]) / 14; out.adx = adx; }
    let atr = 0; for (let i = n - 14; i < n; i++) atr += Math.max(H[i] - L[i], Math.abs(H[i] - C[i - 1]), Math.abs(L[i] - C[i - 1])); out.atr = atr / 14 / p;
  }
  if (n >= 21 && V.some(v => v > 0)) { const av = V.slice(-21, -1).reduce((x, y) => x + y) / 20; out.vol = av > 0 ? V[n - 1] / av : null; }
  out.chg = n >= 2 ? p / C[n - 2] - 1 : null;
  // Divergencia RSI: dos mínimos (o máximos) recientes del precio frente al RSI, en las últimas 40 velas
  const R = rsiArr(C, 14), piv = (arr, lo) => { const o = []; for (let i = Math.max(16, n - 40); i < n - 2; i++) { const w = arr.slice(i - 2, i + 3); if (lo ? arr[i] === Math.min(...w) : arr[i] === Math.max(...w)) o.push(i); } return o; };
  const pl = piv(L, true), ph = piv(H, false);
  if (pl.length >= 2) { const [i, j] = pl.slice(-2); if (L[j] < L[i] && R[j] > R[i] && R[i] < 45) out.div = ['up', n - 1 - j]; }
  if (!out.div && ph.length >= 2) { const [i, j] = ph.slice(-2); if (H[j] > H[i] && R[j] < R[i] && R[i] > 55) out.div = ['dn', n - 1 - j]; }
  return out;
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
  ${cell('RSI divergence', x.div ? (x.div[0] === 'up' ? '↑ Bullish' : '↓ Bearish') : '–', x.div ? (x.div[1] === 0 ? 'on the last candle' : `${x.div[1]} ${unit} back`) : 'none in the last 40 candles', x.div ? x.div[0] : '')}
  ${cell('Volatility (ATR)', x.atr == null ? '–' : es((x.atr * 100).toFixed(1)) + '%', 'average range per candle')}
  ${cell('Volume', x.vol == null ? '–' : es(x.vol.toFixed(1)) + '×', x.vol == null ? '' : x.vol > 2 ? 'Unusually high' : x.vol < .5 ? 'Low' : 'vs 20-candle avg', x.vol > 2 ? 'up' : '')}
  </div></div>`;
}
function sma(vals, n) { const out = []; let s2 = 0; vals.forEach((v, i) => { s2 += v; if (i >= n) s2 -= vals[i - n]; out.push(i >= n - 1 ? s2 / n : null); }); return out; }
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
function vOpps() {
  const all0 = D.opportunities.filter(o => (S.plazo === 'all' || HL(o.clase, o.horizonte) === S.plazo) && inCls(o.clase) && (S.grade === 'all' || S.grade === 'vol' || o.nota === S.grade) && (S.grade === 'vol' ? o.metrica === 'abs' : S.grade === 'all' ? true : o.metrica === 'ret'))
    .sort((a, b) => (a.metrica === 'abs') - (b.metrica === 'abs') || b.score - a.score);
  const seen = new Map();
  for (const o of all0) { const k = o.clase + '|' + o.activo; if (!seen.has(k)) seen.set(k, {...o, extra: []}); else seen.get(k).extra.push(o); }
  const list0 = [...seen.values()], list = list0.filter(o => allowed(asset(o.clase, o.activo)));
  const hiddenSig = list0.length - list.length;
  let h = `<div class="head"><h1>Señales con ventaja estadística</h1><p>Activos con señales que han demostrado ventaja en el historial, ordenados por la fuerza de la mejor. Para cada una: la probabilidad medida en datos que el bot no usó para aprender y el rango en el que acabó el precio.</p></div>
  <div class="chips" role="group" aria-label="Filtrar por nota">${[['all', 'Todas'], ['Validada', 'Validadas'], ['Prometedora', 'Prometedoras'], ['vol', 'Volatilidad']].map(([k, n]) => `<button class="chip" data-grade="${k}" aria-pressed="${S.grade === k}">${n}</button>`).join('')}</div>${plazoChips()}${sentLine()}${btcBanner()}${capBanner()}${concBanner()}`;
  if (!list.length) return h + `<div class="empty">Hoy no hay señales con ventaja demostrada${S.cls !== 'all' ? ' en ' + CLS[S.cls].toLowerCase() : ''}. Que no haya señales también es información.</div>`;
  if (hiddenSig) h += `<button class="card upg" data-lock="${LIM().top < 100 ? 'top100' : 'top1000'}" style="text-align:left;gap:4px"><b>🔒 ${hiddenSig} more assets with signals right now</b><span class="sm muted">They're outside the top ${LIM().top} of your plan. Tap to see plans.</span></button>`;
  return h + `<div class="grid">${list.map(o => {
    const a = asset(o.clase, o.activo), isAbs = o.metrica === 'abs', up = o.direccion === 'alcista';
    const dirTag = isAbs ? `<span class="tag c-pink">${esc(o.direccion)}</span>` : `<span class="tag ${up ? 'solid-up' : 'solid-dn'}">${up ? '↑ Alcista' : '↓ Bajista'}</span>`;
    const fam = (D.info[o.regla] || {}).family;
    return `<button class="card ${isAbs ? 'd-vol' : up ? 'd-up' : 'd-dn'}" data-asset="${esc(o.clase)}|${esc(o.activo)}">
      <div class="row between"><div><div class="sym">${esc(o.activo)}</div><div class="sm muted">${esc(a?.name && a.name !== o.activo ? a.name : CLS[o.clase])} · <span class="mono">${a ? lp(a) : price(o.precio)}</span></div><div class="xs muted mono">${rankTxt(a)}</div></div><div style="width:92px;height:34px">${spark(a?.spark)}</div></div>
      <div class="row wrapr">${dirTag}<span class="tag ${esc(o.nota)}">${esc(o.nota)}</span><span class="tag">⏱ ${HL(o.clase, o.horizonte)}</span>${o.confluencia > 1 ? `<span class="tag">${o.confluencia} señales coinciden</span>` : ''}</div>
      <p class="sig">${fam ? famTag(fam) + ' ' : ''}${esc(o.senal)}</p>
      ${!isAbs && a && (() => { const v = verdict(a); return v.d !== 'W' && v.d !== (up ? 'L' : 'S') ? `<p class="sm">Ojo: sumando todas sus señales, la lectura global del activo es ${vpill(v)}. Esta señal sola apunta al otro lado.</p>` : ''; })()}
      ${isAbs ? '' : `<div style="display:flex;flex-direction:column;gap:6px">${pbar('Esta señal', o.prob_subida, false, up ? 'c-up' : 'c-dn')}${pbar('Normal', o.prob_normal, true)}</div>
      <span class="xs muted">Movimiento medio tras la señal <b class="${cls(o.rend_medio)}">${pct(o.rend_medio, true, 2)}</b>${o.neto_oos != null ? ` · ventaja neta de costes <b class="${cls(o.neto_oos)}">${pct(o.neto_oos, true, 2)}</b> por operación` : ''}${Math.abs((o.prob_subida || 0) - (o.prob_normal || 0)) < .02 ? ' · sube casi igual de a menudo que lo normal: la ventaja está en el tamaño de los movimientos' : ''}</span>`}
      <div style="display:flex;flex-direction:column;gap:6px"><span class="sm muted">${isAbs ? 'Tamaño del movimiento' : 'Resultado'} en ${HL(o.clase, o.horizonte)} · el 50 % central</span>${band({p10: o.extremo_bajo, p25: o.rango_bajo, med: (o.rango_bajo + o.rango_alto) / 2, p75: o.rango_alto, p90: o.extremo_alto}, isAbs)}</div>
      ${o.extra.length ? `<p class="sm"><b>+${o.extra.length} señal${o.extra.length > 1 ? 'es' : ''} más:</b> <span class="muted">${esc(o.extra.slice(0, 3).map(x => x.senal).join(' · '))}${o.extra.length > 3 ? '…' : ''}</span></p>` : ''}
      <p class="sm muted">${o.casos.toLocaleString(LOC())} casos históricos${(() => { const r = (D.byRule[o.clase + '|' + o.regla] || []).find(x => x.h === o.horizonte); return r && r.nef_ALL ? ` en ${Math.round(r.nef_ALL).toLocaleString(LOC())} periodos independientes` : ''; })()}${o.prob_activo != null && !isAbs ? ` · en ${esc(o.activo)}: ${pct(o.prob_activo, false, 0)} (${o.casos_activo})` : ''}</p>
    </button>`;
  }).join('')}</div>`;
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
  if (S.itv !== '1d') return head + `<div class="empty">Este enfoque usa la tendencia de meses y entradas diarias. Cambia arriba a «1 día a 1 mes».</div>`;
  const rows = D.assets.filter(a => inCls(a.clase)).map(a => ({a, s: swingSetup(a)})).filter(x => x.s && (S.side === 'both' || S.side === x.s.dir))
    .map(x => { const t = tradeScore(x.a, 'best'), sup = t.dir === x.s.dir ? t.fav : [], on = x.a.signals.includes(x.s.rule), tr = x.a.trend ? Math.abs(x.a.trend.score) / (x.a.trend.n || 1) : 0;
      const bb = bestRow(x.a.clase, x.s.rule, S.plazo), against = bb && ['Validada', 'Prometedora'].includes(bb.nota) && ((x.s.dir === 'L') !== (bb.direccion === 'alcista'));
      return {...x, sup, on, against, sc: (on ? 2 : 0) + x.s.pb.length * .5 + tr + sup.reduce((q, y) => q + y.w * 100, 0) - (against ? 3 : 0)}; })
    .sort((p, q) => q.sc - p.sc).slice(0, 40);
  if (!rows.length) return head + `<div class="empty">Hoy ningún activo está en tendencia y a la vez en un retroceso. Es normal: el patrón aparece pocas veces y conviene esperarlo.</div>`;
  return head + `<div class="rlist">${rows.map(({a, s, sup, on, against}, k) => {
    const L = s.dir === 'L', c = a.clase, i = a.ind, b = bestRow(c, s.rule, S.plazo);
    const p = b ? (L ? b.win_OOS : 1 - b.win_OOS) : null, base = b ? (L ? b.base_win_OOS : 1 - b.base_win_OOS) : null;
    const ok = t => `<div class="tli"><span class="ic ${L ? 'up' : 'dn'}">✓</span><span>${t}</span></div>`;
    return `<button class="card rrow ${L ? 'd-up' : 'd-dn'}" data-asset="${esc(c)}|${esc(a.symbol)}">
      <div class="row" style="gap:14px;align-items:flex-start"><span class="rnum" title="Posición en este ranking">${k + 1}<small>puesto</small></span><div style="flex:1;display:flex;flex-direction:column;gap:8px">
      <div class="row between wrapr" style="align-items:flex-start"><div><div class="sym">${esc(a.symbol)}</div><div class="sm muted">${esc(a.name && a.name !== a.symbol ? a.name + ' · ' : '')}${CLS[c]} ${rankTxt(a)}</div></div>
      <span class="row" style="gap:6px"><span class="tag c-blue" style="font-size:13px;padding:4px 10px">⏱ ${b ? HL(c, b.h) : '1–4 semanas'}</span><span class="tag ${L ? 'solid-up' : 'solid-dn'}" style="font-size:13px;padding:4px 10px">${L ? '↑ Alcista' : '↓ Bajista'}</span></span></div>
      <div>${ok(`<b>Tendencia de fondo ${L ? 'alcista' : 'bajista'}</b> <span class="muted sm">· 3 meses ${pct(i.mom_3m, true)} · 12 meses ${pct(i.mom_12m, true)} · ${pct(i.close / i.sma200 - 1, true)} frente a la media de 200</span>`)}
      ${ok(`<b>${L ? 'Retroceso' : 'Rebote'} para entrar</b> <span class="muted sm">· ${esc(s.pb.join(' · '))}</span>`)}
      ${sup.length ? ok(`<b>${sup.length} señal${sup.length > 1 ? 'es' : ''} con ventaja a favor</b> <span class="muted sm">· ${esc(sup.slice(0, 2).map(x => x.info.name).join(' · '))}</span>`) : ''}</div>
      ${b ? (against ? `<div class="warnbox">⚠ <b>Ojo: en ${CLS[c].toLowerCase()} este patrón ha funcionado al revés.</b> Cuando se dio completo, el precio ${L ? 'subió' : 'bajó'} solo el ${pct(p, false, 0)} de las veces en ${HL(c, b.h)}, por debajo de lo normal (${pct(base, false, 0)}).</div>`
        : `<p class="sm ${on ? '' : 'muted'}">${on ? '<b>Patrón completo activo.</b> ' : 'Patrón parcial. '}Cuando se dio el patrón completo, el precio ${L ? 'subió' : 'bajó'} el <b style="color:var(--${L ? 'up' : 'dn'})">${pct(p, false, 0)}</b> de las veces en ${HL(c, b.h)} (normal ${pct(base, false, 0)})${['Validada', 'Prometedora'].includes(b.nota) ? ` <span class="tag ${esc(b.nota)}">${esc(b.nota)}</span>` : ' · sin ventaja demostrada'}</p>`) : ''}
      </div></div></button>`;
  }).join('')}</div><p class="sm muted">Enfoque swing: la tendencia de meses marca la dirección y el retroceso de pocos días marca el momento en que aparece el patrón. Históricamente, este patrón se resolvió en días o semanas. Son probabilidades del pasado, no recomendaciones.</p>`;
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
  if (v.d === 'W') return `<div class="verdict w"><div class="vtop"><span class="vbig">– Sin sesgo claro</span></div><p>Hoy no hay ninguna señal con ventaja estadística demostrada (después de costes) en ${esc(a.symbol)}, ni alcista ni bajista. Los indicadores de abajo describen su situación actual.</p></div>`;
  const L = v.d === 'L', b = v.b, p = L ? b.win_OOS : 1 - b.win_OOS, base = L ? b.base_win_OOS : 1 - b.base_win_OOS;
  return `<div class="verdict ${L ? 'l' : 's'}"><span class="xs" style="opacity:.85;font-weight:600;letter-spacing:.02em">LECTURA DE LOS INDICADORES</span>
  <div class="vtop"><span class="vbig">${L ? '↑ SESGO ALCISTA' : '↓ SESGO BAJISTA'}</span><span class="vtags"><span class="vt">⏱ ${HL(c, b.h)}</span><span class="vt">Evidencia ${v.conf.toLowerCase()}</span></span></div>
  <p>Históricamente, tras su señal principal el precio ${L ? 'subió' : 'bajó'} el <b>${pct(p, false, 0)}</b> de las veces en ${HL(c, b.h)}, frente al ${pct(base, false, 0)} normal${b.nef_ALL ? ` (${Math.round(b.nef_ALL).toLocaleString(LOC())} periodos independientes)` : ''}. Variación habitual del precio: de ${pct(b.p25_ALL, true)} a ${pct(b.p75_ALL, true)}.</p>
  <div class="vreasons"><b>${v.t.fav.length} a favor:</b> ${v.t.fav.slice(0, 3).map(x => esc(x.info.name) + (isContra(x) ? ' <span class="ctr">⟲ a contracorriente</span>' : '')).join(' · ')}${v.t.con.length ? `<br><b>${v.t.con.length} en contra:</b> ${esc(v.t.con.slice(0, 2).map(x => x.info.name).join(' · '))}` : ''}</div>
  ${v.t.fav.some(isContra) ? `<p class="xs" style="opacity:.92">⟲ <b>A contracorriente:</b> la señal ${L ? 'es bajista' : 'es alcista'} en teoría, pero en los datos el precio hizo lo contrario después (${L ? 'rebotó' : 'corrigió'}). Por eso el sesgo es ${L ? 'alcista aunque el gráfico parezca malo' : 'bajista aunque el gráfico parezca bueno'}.</p>` : ''}
  ${macroLine(L)}
  <p class="xs" style="opacity:.8">Información estadística sobre el pasado, no una recomendación de inversión: no tiene en cuenta tu situación ni tus objetivos.</p></div>`;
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
  const rows = D.assets.filter(a => inCls(a.clase)).map(a => ({a, t: tradeScore(a, S.rmode)}))
    .filter(x => x.t.score > 0 && x.t.top && (S.side === 'both' || (S.side === 'L') === (x.t.dir === 'L')))
    .sort((x, y) => y.t.score - x.t.score).slice(0, 40);
  const mx = rows.length ? rows[0].t.score : 1;
  const chip = (k, v, n) => `<button class="chip" data-${k}="${v}" aria-pressed="${S[k === 'rmode' ? 'rmode' : 'side'] === v}">${n}</button>`;
  let h = `<div class="row" style="gap:10px"><button class="chip" data-tab="more">‹ Extras</button></div><div class="head"><h1>${S.rmode === 'div' ? 'Divergencias por temporalidad' : S.rmode === 'swing' ? 'Tendencia + retroceso' : S.rmode === 'rev' ? 'Mejores reversiones' : 'Mejores señales'}</h1><p>${S.rmode === 'div' ? 'Qué activos tienen ahora una divergencia en el gráfico de 1 hora, 4 horas, 12 horas o diario, y en cuántos a la vez. Cuantas más temporalidades coinciden, más fuerte se considera la señal; abajo ves lo que pasó de verdad después en el historial.' : S.rmode === 'swing' ? 'Activos en tendencia de meses que están retrocediendo unos días: el momento de entrar a favor de la tendencia grande.' : S.rmode === 'rev' ? 'Activos donde las señales de reversión (rebotes tras caídas o correcciones tras subidas) han demostrado más ventaja.' : 'Los 200 activos ordenados por la fuerza de sus señales con ventaja demostrada, una vez descontados los costes.'} <b>Alcista</b>: tras la señal el precio tendió a subir; <b>bajista</b>: tendió a bajar. El número grande de cada tarjeta es su puesto en este ranking, no su capitalización.</p></div>
  <div class="row wrapr" style="gap:8px 18px"><div class="chips" role="group" aria-label="Tipo">${chip('rmode', 'swing', 'Tendencia + retroceso')}${chip('rmode', 'best', 'Mejor señal')}${chip('rmode', 'rev', 'Reversión')}${chip('rmode', 'div', 'Divergencias')}</div>
  <div class="chips" role="group" aria-label="Lado">${chip('side', 'both', 'Ambos')}${chip('side', 'L', '↑ Alcistas')}${chip('side', 'S', '↓ Bajistas')}</div></div>${plazoChips()}`;
  if (S.rmode === 'div') return vDiv(`<div class="row" style="gap:10px"><button class="chip" data-tab="more">‹ Extras</button></div><div class="head"><h1>Divergencias por temporalidad</h1><p>Qué activos tienen ahora una divergencia en el gráfico de 1 hora, 4 horas, 12 horas o diario, y en cuántos a la vez. Cuantas más temporalidades coinciden, más fuerte se considera la señal. Debajo ves lo que pasó de verdad después en el historial.</p></div>
  <div class="chips" role="group" aria-label="Tipo">${chip('rmode', 'swing', 'Tendencia + retroceso')}${chip('rmode', 'best', 'Mejor señal')}${chip('rmode', 'rev', 'Reversión')}${chip('rmode', 'div', 'Divergencias')}</div>`);
  h += concBanner();
  if (S.rmode === 'swing') return vSwing(h);
  if (!rows.length) return h + `<div class="empty">Hoy no hay ${S.rmode === 'rev' ? 'reversiones' : 'señales'} con ventaja demostrada${S.side !== 'both' ? ' en ese lado' : ''}. Que no haya señales también es información.</div>`;
  return h + `<div class="rlist">${rows.map(({a, t}, k) => {
    const L = t.dir === 'L', b = t.top.b, c = a.clase;
    const p = L ? b.win_OOS : 1 - b.win_OOS, base = L ? b.base_win_OOS : 1 - b.base_win_OOS;
    return `<button class="card rrow ${L ? 'd-up' : 'd-dn'}" data-asset="${esc(a.clase)}|${esc(a.symbol)}">
      <div class="row" style="gap:14px;align-items:flex-start"><span class="rnum" title="Posición en este ranking">${k + 1}<small>puesto</small></span>
      <div style="flex:1;display:flex;flex-direction:column;gap:8px">
        <div class="row between wrapr" style="align-items:flex-start"><div><div class="sym">${esc(a.symbol)}</div><div class="sm muted">${esc(a.name && a.name !== a.symbol ? a.name + ' · ' : '')}${CLS[a.clase]} ${rankTxt(a)}</div></div>
        <span class="row" style="gap:6px"><span class="tag c-blue" style="font-size:13px;padding:4px 10px">⏱ ${HL(c, b.h)}</span><span class="tag ${L ? 'solid-up' : 'solid-dn'}" style="font-size:13px;padding:4px 10px">${L ? '↑ Alcista' : '↓ Bajista'}</span></span></div>
        <div class="sbar" role="img" aria-label="Fuerza relativa ${Math.round(t.score / mx * 100)} %"><i class="${L ? 'up' : 'dn'}" style="width:${Math.max(6, t.score / mx * 100)}%"></i></div>
        <p class="sm"><b>${t.fav.length} señal${t.fav.length > 1 ? 'es' : ''} a favor</b>${t.con.length ? ` · <span class="muted">${t.con.length} en contra</span>` : ''} · ${famTag(t.top.info.family)} ${esc(t.top.info.name)}</p>
        <p class="sm muted">Tras esta señal, el precio ${L ? 'subió' : 'bajó'} el <b style="color:var(--${L ? 'up' : 'dn'})">${pct(p, false, 0)}</b> de las veces en ${HL(c, b.h)} (normal ${pct(base, false, 0)}) · rango habitual ${pct(b.p25_ALL, true)} a ${pct(b.p75_ALL, true)}</p>
        ${a.trend ? `<p class="xs muted">Tendencia actual: <span class="tp ${tcls(a.trend, 'nt')}">${esc(a.trend.label)}</span></p>` : ''}
      </div></div></button>`;
  }).join('')}</div><p class="sm muted">Cómo se calcula: cada señal activa que ha superado la validación y gana después de costes suma a favor del largo o del corto según lo que hizo el precio históricamente; pesan más las validadas y las de mayor rendimiento. Es una ordenación de probabilidades del pasado, no una recomendación.</p>`;
}
function welcome() {
  let seen = false; try { seen = localStorage.getItem('qg-welcome') === '1'; } catch (e) {}
  if (seen) return '';
  return `<div class="welcome" role="note"><button class="x" data-welcome aria-label="Dismiss">×</button><b>Welcome to Quantignus</b>
  <ol><li><b>Tap any asset</b> to see its indicators, support and resistance levels, and the signals active right now.</li>
  <li><b>Arrows</b> show the bias over 1–7 days, 7–30 days and 1–6 months. Green ↑ bullish, red ↓ bearish, grey → no clear bias.</li>
  <li><b>Signals</b> lists only patterns that worked better than chance in data the model never saw, after costs.</li>
  <li><b>🔔</b> on any asset sends you a Telegram alert when something changes.</li></ol>
  <span class="xs muted">Technical information, not investment advice.</span></div>`;
}
function vMarket() {
  const q = S.q.trim().toLowerCase();
  const SC = {
    rsiLow: a => { const r = liveRsi(a); return r != null && r < 30; }, rsiHigh: a => { const r = liveRsi(a); return r != null && r > 70; },
    atS: a => { const n = nearLv(a); return n && n.atS; }, atR: a => { const n = nearLv(a); return n && n.atR; },
    divU: a => DIVTF.bull.some(([lab, itv, ids]) => { const X = assetIn(CACHE[itv], a.clase, a.symbol); return X && ids.some(id => X.signals.includes(id)); }),
    hi52: a => a.ind && a.ind.hi_52 && curPrice(a) >= a.ind.hi_52 * .97, vol: a => a.ind && a.ind.vol_z > 2,
    edge: a => verdict(a).d !== 'W', earn: a => !!earnOf(a.symbol)};
  if (S.scan && S.scan !== 'all' && S.scan.startsWith('div')) { ensureItv('1d'); ensureItv('1h'); }
  const top = S.top || '100';
  if (q && LIM().top >= 1000 && S.itv === '1d' && !RESTO) loadResto();
  let list = D.assets.filter(a => inCls(a.clase) && (q || top === 'all' || (top === '1000' && !a.resto) || !a.ext) && (!q || a.symbol.toLowerCase().includes(q) || (a.name || '').toLowerCase().includes(q)) && (!S.scan || S.scan === 'all' || (SC[S.scan] && SC[S.scan](a))));
  const vs = a => { const v = verdict(a); return v.d === 'W' ? 0 : v.t.score; };
  const key = {long: a => verdict(a).d === 'L' ? -vs(a) : 1, short: a => verdict(a).d === 'S' ? -vs(a) : 1, signals: a => -a.signals.length, cap: a => (a.clase === 'cripto' ? 1000 : 0) + (a.rank || 999), r1: a => -(a.r1 ?? -9), r5: a => -(a.r5 ?? -9), r5a: a => a.r5 ?? 9, rsi: a => a.rsi ?? 99, tup: a => -((a.trend || {}).score ?? -99), tdn: a => (a.trend || {}).score ?? 99}[S.sort];
  list.sort((a, b) => key(a) - key(b));
  if (q) { const ms = a => { const y = a.symbol.toLowerCase(); return y === q ? 0 : y.startsWith(q) ? 1 : (' ' + (a.name || '').toLowerCase()).includes(' ' + q) ? 2 : 3; }; list.sort((a, b) => ms(a) - ms(b)); }
  const hidden = {acciones: 0, cripto: 0};
  if (!q) list = list.filter(a => allowed(a) || (hidden[a.clase]++, false));
  const scn = [['all', 'Todos'], ['edge', 'Con señal con ventaja'], ['rsiLow', 'RSI < 30'], ['rsiHigh', 'RSI > 70'], ['atS', 'En soporte'], ['atR', 'En resistencia'], ['divU', '↑ Divergencia alcista'], ['hi52', 'Cerca de máximos'], ['vol', 'Volumen inusual'], ['earn', 'Resultados esta semana']];
  return `${welcome()}<div class="head"><h1>Market</h1><p>${top === 'all' && LIM().top >= 1000 ? `Every US-listed stock${MSUM ? ` (${MSUM.acciones.toLocaleString('en-US')}, ${(MSUM.bolsas || []).filter(b => b !== 'IEX' && b !== 'Cboe BZX').join(', ')})` : ''} and ~600 cryptocurrencies` : top === '1000' && LIM().top >= 1000 ? 'The 1,000 largest US stocks and ~600 cryptocurrencies' : LIM().top < 100 ? `Your free plan: the top ${LIM().top} stocks and top ${LIM().top} cryptocurrencies` : 'Top 100 stocks and top 100 cryptocurrencies'}. Tap any asset for its indicators, levels and signals. The three arrows summarise each asset over 1–7 days, 7–30 days and 1–6 months.</p></div>
  ${sentLine()}${btcBanner()}${capBanner()}
  <div class="toolbar"><label class="search">${I.search}<input type="search" id="q" placeholder="Buscar activo" value="${esc(S.q)}" aria-label="Buscar activo"></label>
  <select id="sort" aria-label="Ordenar"><option value="cap">By market cap</option><option value="long">Primero los alcistas</option><option value="short">Primero los bajistas</option><option value="signals">Más señales</option><option value="r1">Más suben hoy</option><option value="r5">Más suben en 5 velas</option><option value="r5a">Más caen en 5 velas</option><option value="rsi">RSI más bajo</option><option value="tup">Tendencia más alcista</option><option value="tdn">Tendencia más bajista</option></select></div>
  ${S.itv === '1d' ? `<div class="chips" role="group" aria-label="Tamaño de la lista"><button class="chip sm" data-top="100" aria-pressed="${top === '100'}">Top ${Math.min(100, LIM().top)}</button><button class="chip sm" data-top="1000" aria-pressed="${top === '1000'}">Top 1000${EXT === 'loading' && top === '1000' ? ' · cargando…' : ''}${lk('top1000')}</button><button class="chip sm" data-top="all" aria-pressed="${top === 'all'}">All US stocks${RESTO === 'loading' ? ' · loading…' : ''}${lk('top1000')}</button></div>` : ''}
  <div class="chips scan" role="group" aria-label="Filtros rápidos">${scn.map(([k, n]) => `<button class="chip sm" data-scan="${k}" aria-pressed="${(S.scan || 'all') === k}">${n}${k === 'all' ? '' : lk('filtros')}</button>`).join('')}</div>
  ${S.scan && S.scan !== 'all' ? `<p class="xs muted">${list.length} activos cumplen el filtro.</p>` : ''}
  ${q ? `<button class="chip sm" data-search data-q="${esc(S.q)}">${I.search} Search every US stock and crypto for “${esc(S.q)}”</button>` : ''}
  <div class="list" role="list"><div class="li h mkt" aria-hidden="true"><span>Activo</span><span class="hm">Últimos 90</span><span class="num">Precio</span><span class="num">Variación</span><span class="num hm">RSI</span><span class="num"><span class="hzm hzhd" title="1–7 días · 7–30 días · 1–6 meses"><i>7d</i><i>30d</i><i>6m</i></span></span></div>
  ${list.slice(0, S.mlim || 250).map((a, k) => (S.sort === 'cap' && S.cls === 'all' && (k === 0 || list[k - 1].clase !== a.clase) ? `<div class="li sep">${CLS[a.clase]} · top ${D.assets.filter(x => x.clase === a.clase).length}</div>` : '') + (!allowed(a) ? `<button class="li mkt locked" role="listitem" data-lock="${needFor(a)}"><span><span class="rk">#${a.rank}</span><b>${esc(a.symbol)}</b><br><span class="cap" style="margin-left:0">${esc(a.name || '')}</span></span><span class="hm"></span><span class="num muted">🔒</span><span class="num xs muted">${needFor(a) === 'top100' ? 'Pro' : 'Elite'}</span><span class="num hm"></span><span class="num"></span></button>` : '') + (!allowed(a) ? '' : `<button class="li mkt" role="listitem" data-asset="${esc(a.clase)}|${esc(a.symbol)}"><span><span class="rk">#${a.rank}</span><span class="dot ${tcls(a.trend, '')}" style="margin-right:6px;vertical-align:1px" title="${esc(a.trend ? a.trend.label : '')}"></span><b>${esc(a.symbol)}</b>${a.bad ? ' <span class="tag" title="Datos poco fiables" style="padding:0 6px">⚠ datos</span>' : ''}<br>${a.cap ? `<span class="cap" style="margin-left:0">${fcap(a.cap)}</span> ` : ''}<span class="tp hm ${tcls(a.trend, 'nt')}">${esc(a.trend ? a.trend.label : CLS[a.clase])}</span></span><span class="hm" style="height:26px">${spark(a.spark)}</span><span class="num">${lp(a)}</span><span class="num">${lc(a, false)}</span><span class="num hm" style="color:${a.rsi < 30 ? 'var(--up)' : a.rsi > 70 ? 'var(--dn)' : 'inherit'}">${a.rsi == null ? '–' : Math.round(a.rsi)}</span><span class="num">${hzMini(a.clase, a.symbol)}</span></button>`)).join('')}</div>${lockTeaser(hidden)}${list.length > (S.mlim || 250) ? `<button class="chip" data-more style="align-self:center;margin:12px auto;display:block">Ver ${Math.min(250, list.length - (S.mlim || 250))} más de ${list.length}</button>` : ''}`;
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
  return `<div class="head"><h1>Extras</h1><p>Extra tools and background. Not needed day to day, but there if you want to dig deeper.</p></div>
  <div class="grid">${EXTRAS.map(([k, ic, n, d]) => `<button class="card extra" data-tab="${k}"><span class="exi" aria-hidden="true">${ic}</span><span><b>${n}${k === 'rank' ? lk('rank') : ''}</b><span class="sm muted">${d}</span></span><span class="chev" aria-hidden="true">›</span></button>`).join('')}</div>`;
}
function vRules() {
  const groups = {};
  for (const r of D.rules) if (inCls(r.clase)) (groups[r.clase + '|' + r.regla] ||= []).push(r);
  const order = {Validada: 0, Prometedora: 1, 'Sin evidencia': 2, 'Pocos datos': 3};
  let items = Object.entries(groups).map(([k, rows]) => {
    rows.sort((a, b) => order[a.nota] - order[b.nota] || Math.abs(b.edge_OOS || 0) - Math.abs(a.edge_OOS || 0));
    return {k, rows, best: rows[0]};
  }).filter(x => S.lib === 'all' || (S.lib === 'ev' ? ['Validada', 'Prometedora'].includes(x.best.nota) : x.best.nota === S.lib));
  items.sort((a, b) => order[a.best.nota] - order[b.best.nota]);
  return `<div class="row" style="gap:10px"><button class="chip" data-tab="more">‹ Extras</button></div><div class="head"><h1>Signal library</h1><p>Every classic trading idea we tested. A signal is «Validated» only if it beat chance on data the model never saw, after costs and after correcting for testing many ideas at once. By default you see only the ones with evidence.</p></div>
  <div class="chips">${[['ev', 'With evidence'], ['Validada', 'Validadas'], ['Prometedora', 'Prometedoras'], ['all', 'Todas']].map(([k, n]) => `<button class="chip" data-lib="${k}" aria-pressed="${S.lib === k}">${n}</button>`).join('')}</div>
  <div class="grid">${items.map(({rows, best}) => {
    const info = D.info[best.regla], isAbs = info.metric === 'abs';
    return `<div class="card rule"><div class="row between wrapr"><span class="row" style="gap:6px">${famTag(info.family)}<span class="tag">${CLS[best.clase]}</span></span><span class="tag ${esc(best.nota)}">${esc(best.nota)}</span></div>
    <h2>${esc(info.name)}</h2><p class="sm muted">${esc(info.why)}</p>
    <div class="kv"><div><span>Los datos dicen</span><b style="font-family:Geist,system-ui,sans-serif">${['Validada', 'Prometedora'].includes(best.nota) ? esc(best.direccion) : 'no clear effect'}</b></div><div><span>${isAbs ? 'Movimiento medio' : 'Prob. de subida'}</span><b>${isAbs ? pct(best.mean_OOS) : pct(best.win_OOS, false, 0)}</b></div><div><span>${isAbs ? 'Casos' : 'Normal'}</span><b>${isAbs ? (best.n_ALL || 0).toLocaleString(LOC()) : pct(best.base_win_OOS, false, 0)}</b></div></div>
    <details><summary>Ver por horizonte y fuente ›</summary><table class="mini"><tr><th>Plazo</th><th>Nota</th><th>${isAbs ? 'Mov.' : 'Prob.'}</th><th>Medio</th><th>Neto</th><th>Casos</th><th title="Casos simultáneos en varios activos cuentan como uno">Periodos</th></tr>
    ${rows.slice().sort((a, b) => a.h - b.h).map(r => `<tr><td style="font-family:Geist,sans-serif">${HL(r.clase, r.h)}</td><td style="font-family:Geist,system-ui,sans-serif">${esc(r.nota)}</td><td>${isAbs ? pct(r.mean_OOS) : pct(r.win_OOS, false, 0)}</td><td>${pct(r.mean_OOS, !isAbs)}</td><td>${isAbs ? '–' : pct(r.neto_oos, true)}</td><td>${(r.n_ALL || 0).toLocaleString(LOC())}</td><td>${r.nef_ALL == null ? '–' : Math.round(r.nef_ALL).toLocaleString(LOC())}</td></tr>`).join('')}</table>
    <p class="sm muted" style="margin-top:8px">Fuente: ${esc(info.source)}</p></details></div>`;
  }).join('')}</div>`;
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
  <div class="row between"><div><div class="sym" style="font-size:26px">${esc(a.symbol)}</div><div class="sm muted">${esc(a.name !== a.symbol ? a.name + ' · ' : '')}${CLS[c]} · ${esc(a.date)}</div><div class="xs muted mono" style="margin-top:2px">Nº ${a.rank} de ${D.assets.filter(x => x.clase === c).length} por capitalización${a.cap ? ' (' + fcap(a.cap) + ')' : ''}</div></div><div class="row" style="gap:8px"><button class="icon bell${S.alertOpen ? ' on' : ''}" data-bell aria-label="Crear alerta" title="Crear alerta">🔔</button><button class="icon star${inWL(c + '|' + s) ? ' on' : ''}" data-wl="${esc(c + '|' + s)}" aria-label="${inWL(c + '|' + s) ? 'Quitar de tu lista' : 'Añadir a tu lista'}" title="${inWL(c + '|' + s) ? 'Quitar de tu lista' : 'Añadir a tu lista'}">${inWL(c + '|' + s) ? '★' : '☆'}</button><button class="icon" data-close aria-label="Cerrar">${I.x}</button></div></div>
  ${(() => { const e = earnOf(s); return e && c === 'acciones' ? `<div class="warnbox">📅 <b>Presenta resultados el ${fday(e.fecha)}</b>${e.cuando ? (e.cuando === 'antes' ? ', antes de la apertura' : ', tras el cierre') : ''}${e.eps ? ` · BPA previsto ${esc(e.eps)}` : ''}${ivOf(s) ? ` · las opciones descuentan ±${pct(ivOf(s).mov, false, 1)} hasta el ${fday(ivOf(s).vence)}` : ''}. El precio puede abrir con un hueco grande.</div>` : ''; })()}
  <div><div class="big">${lp(a)}<span class="wsb" data-wsb="${esc(lvKey(a))}" hidden>● live</span></div><div class="chg mono sm">${lc(a, true)}<span class="${cls(a.r5)}">${pct(a.r5, true)} ${U().r5}</span><span class="${cls(a.r20)}">${pct(a.r20, true)} ${U().r20}</span></div></div>
  ${a.bad ? `<div class="warnbox">⚠ <b>Datos poco fiables.</b> El precio de ${esc(a.symbol)} vale fracciones de céntimo y la fuente (Yahoo) lo da tan redondeado que el cierre se repite muchos días y luego salta. Las variaciones y señales serían falsas, así que el bot no lo analiza.</div>` : (S.alertOpen ? alertForm(a) : '') + glanceCard(a) + hzCard(c, s) + verdictCard(a) + planCard(a)}
  ${chartShell(c, s, a)}
  <div id="tfind"></div>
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
  ensureItv('1d'); ensureItv('1h');
  const a1 = assetIn(CACHE['1d'], a.clase, a.symbol) || a, ah = assetIn(CACHE['1h'], a.clase, a.symbol);
  const i = a1.ind || {}, p = curPrice(a1) || i.close;
  const cell = (lab, val, sub, tone) => `<div class="gl ${tone || ''}"><span class="xs muted">${lab}</span><b class="num">${val}</b>${sub ? `<span class="xs">${sub}</span>` : ''}</div>`;
  const rsiS = v => v == null ? ['–', '', ''] : v < 30 ? [Math.round(v), 'sobreventa', 'up'] : v > 70 ? [Math.round(v), 'sobrecompra', 'dn'] : [Math.round(v), v < 45 ? 'débil' : v > 55 ? 'fuerte' : 'neutral', ''];
  const r1 = rsiS(liveRsi(a1, a)), rh = rsiS(ah ? liveRsi(ah, a) : null);
  const lrs = (itv, v) => v === '–' ? v : `<span data-lr="${esc(a.clase + '|' + a.symbol + '|' + itv)}">${v}</span>`;
  const macdUp = i.macd != null && i.macd_sig != null ? i.macd > i.macd_sig : null;
  const adx = i.adx, adxS = adx == null ? '' : adx < 20 ? 'sin tendencia' : `${adx < 25 ? 'tendencia débil' : 'tendencia fuerte'} ${i.pdi > i.mdi ? '↑' : '↓'}`;
  const d200 = i.sma200 ? p / i.sma200 - 1 : null, d50 = i.sma50 ? p / i.sma50 - 1 : null, dHi = i.hi_52 ? p / i.hi_52 - 1 : null;
  const bb = i.bb_up && i.bb_dn ? (p - i.bb_dn) / (i.bb_up - i.bb_dn) : null;
  const n = nearLv(a1) || {};
  // Una divergencia se confirma en una vela concreta; la mostramos mientras sea reciente (1 d: 10 velas, 1 h: 6 velas)
  const divs = side => DIVTF[side].map(([lab, itv, ids]) => {
    const X = itv === '1h' ? ah : a1; if (!X) return null;
    if (ids.some(id => (X.signals || []).includes(id))) return [lab, 0, lab];
    const ago = (lab === '1d' || lab === '1h') && X.dv ? X.dv[side === 'bull' ? 'u' : 'd'] : null;
    return ago == null ? null : [lab, ago, lab === '1d' ? (ago === 1 ? 'hace 1 día' : `hace ${ago} días`) : (ago === 1 ? 'hace 1 hora' : `hace ${ago} horas`)];
  }).filter(Boolean);
  const dAge = l => { const o = l.find(x => x[1] > 0); return l.length && l.every(x => x[1] > 0) && o ? ', ' + o[2] : ''; };
  const dU = divs('bull'), dD = divs('bear'), e = a1.clase === 'acciones' ? earnOf(a1.symbol) : null, iv = ivOf(a1.symbol);
  return `<div class="card" style="gap:10px"><div class="row between"><b>De un vistazo</b><span class="xs muted">indicadores clave</span></div><div class="glg">
  ${cell('RSI 14 · diario', lrs('1d', r1[0]), r1[1], r1[2])}${cell('RSI 14 · 1 hora', lrs('1h', rh[0]), rh[1], rh[2])}
  ${cell('MACD', macdUp == null ? '–' : macdUp ? '↑' : '↓', macdUp == null ? '' : macdUp ? 'sobre su señal' : 'bajo su señal', macdUp == null ? '' : macdUp ? 'up' : 'dn')}
  ${cell('ADX', adx == null ? '–' : Math.round(adx), adxS, adx >= 25 ? (i.pdi > i.mdi ? 'up' : 'dn') : '')}
  ${cell('Media de 50', pct(d50, true, 1), d50 == null ? '' : d50 >= 0 ? 'por encima' : 'por debajo', d50 == null ? '' : d50 >= 0 ? 'up' : 'dn')}
  ${cell('Media de 200', pct(d200, true, 1), d200 == null ? '' : d200 >= 0 ? 'por encima' : 'por debajo', d200 == null ? '' : d200 >= 0 ? 'up' : 'dn')}
  ${cell('Bandas de Bollinger', bb == null ? '–' : pct(bb, false, 0), bb == null ? '' : bb < 0 ? 'bajo la banda inferior' : bb > 1 ? 'sobre la banda superior' : bb < .5 ? 'mitad baja' : 'mitad alta', bb == null ? '' : bb < 0 ? 'up' : bb > 1 ? 'dn' : '')}
  ${cell('Desde máximo de 1 año', pct(dHi, true, 1), i.hi_52 ? 'máx. ' + price(i.hi_52) : '', '')}
  ${cell('Soporte cercano', n.s ? price(n.s) : '–', n.s ? pct(n.s / p - 1, true, 1) + (n.atS ? ' · en soporte' : '') : '', n.atS ? 'up' : '')}
  ${cell('Resistencia cercana', n.r ? price(n.r) : '–', n.r ? pct(n.r / p - 1, true, 1) + (n.atR ? ' · en resistencia' : '') : '', n.atR ? 'dn' : '')}
  ${cell('Rango diario (ATR)', i.atr_pct ? pct(i.atr_pct, false, 1) : '–', i.atr_pct_rank != null ? (i.atr_pct_rank > .8 ? 'volatilidad alta' : i.atr_pct_rank < .2 ? 'volatilidad baja' : 'volatilidad normal') : '', '')}
  ${cell('Volumen', i.vol_z == null ? '–' : (i.vol_z >= 0 ? '+' : '') + i.vol_z.toFixed(1).replace('.', ',') + ' σ', i.vol_z == null ? '' : i.vol_z > 2 ? 'muy alto' : i.vol_z > 1 ? 'alto' : i.vol_z < -1 ? 'bajo' : 'normal', '')}
  ${cell('Divergencias', dU.length ? '↑ ' + dU.map(x => x[0]).join(' · ') : dD.length ? '↓ ' + dD.map(x => x[0]).join(' · ') : '–', dU.length ? 'alcista' + dAge(dU) : dD.length ? 'bajista' + dAge(dD) : 'ninguna en los últimos 10 días', dU.length ? 'up' : dD.length ? 'dn' : '')}
  ${a1.clase === 'cripto' && CACHE['1d'] && CACHE['1d'].meta && CACHE['1d'].meta.btc ? (() => { const B = CACHE['1d'].meta.btc; return cell('Tendencia de BTC', B.bajista ? '↓ bajista' : B.alcista ? '↑ alcista' : '→ lateral', B.r20 != null ? pct(B.r20, true, 0) + ' en 20 días' : '', B.bajista ? 'dn' : B.alcista ? 'up' : ''); })() : ''}
  ${a1.clase === 'cripto' && i.fng != null ? cell('Miedo y codicia', Math.round(i.fng), i.fng < 25 ? 'miedo extremo' : i.fng > 75 ? 'codicia extrema' : i.fng < 45 ? 'miedo' : i.fng > 55 ? 'codicia' : 'neutral', '') : ''}
  ${iv && iv.mov_dia ? cell('Movimiento implícito', '±' + pct(iv.mov_dia, false, 1), 'al día (opciones)', '') : ''}
  ${e ? cell('Resultados', fday(e.fecha), e.cuando === 'antes' ? 'antes de abrir' : e.cuando === 'despues' ? 'tras el cierre' : '', 'warn') : ''}
  </div></div>`;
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
function gapRow(i) {
  const p = idxPrice(i), lv = i.lv || {}, f = i.futuro || {}, n = i.noche || {};
  const g = dist(p, lv.pdc);
  const where = p == null || lv.pdh == null ? '' : p > lv.pdh ? '<span class="tag up">sobre el máximo de ayer</span>' : p < lv.pdl ? '<span class="tag dn">bajo el mínimo de ayer</span>' : '<span class="tag">dentro del rango de ayer</span>';
  const fch = f.ultimo && f.cierre_ref ? f.ultimo / f.cierre_ref - 1 : null;
  const rng = i.clase === 'cripto' ? n : f;
  return `<div class="card" style="gap:6px"><div class="row between"><b>${esc(i.symbol)} <span class="muted xs">${esc(i.name)}</span></b><span class="num"><b>${price(p)}</b> <span class="${cls(g)}">${pct(g, true, 2)}</span></span></div>
  <div class="row between wrapr" style="gap:6px"><span class="xs muted">frente al cierre de ayer (${price(lv.pdc)})</span>${where}</div>
  <div class="xs muted">Ayer: máx. ${price(lv.pdh)} · mín. ${price(lv.pdl)}${lv.atr ? ` · ATR ${price(lv.atr)} (${pct(lv.atr / (p || 1), false, 1)})` : ''}</div>
  ${rng && rng.alto ? `<div class="xs muted">${i.clase === 'cripto' ? 'Últimas 24 h' : `Noche (futuro ${esc(f.symbol || '')})`}: ${price(rng.bajo)} – ${price(rng.alto)}${fch != null ? ` · futuro ${pct(fch, true, 2)}` : ''}</div>` : ''}</div>`;
}
function ladder(i) {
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
  return `<div class="card" style="gap:6px"><b>${esc(i.symbol)} <span class="muted xs">${esc(i.name)}</span></b><div class="lvl">${rows.join('')}</div></div>`;
}
const earnOf = sym => AP && AP !== 'loading' ? (AP.resultados || []).find(r => r.symbol === sym) : null;
const ivOf = sym => AP && AP !== 'loading' ? (AP.implicito || {})[sym] : null;
const fday = iso => new Date(iso + 'T12:00:00Z').toLocaleDateString(LOC(), {weekday: 'short', day: 'numeric', month: 'short'});
function nearLv(a) {
  const lv = a.lv, p = curPrice(a); if (!lv || !p) return null;
  const s = (lv.sup || []).map(x => x[0]).concat([lv.pdl, lv.pwl].filter(Boolean)).filter(v => v < p).sort((x, y) => y - x)[0];
  const r = (lv.res || []).map(x => x[0]).concat([lv.pdh, lv.pwh].filter(Boolean)).filter(v => v > p).sort((x, y) => x - y)[0];
  const atr = lv.atr || p * 0.02;
  return {s, r, atS: s && (p - s) < 0.5 * atr, atR: r && (r - p) < 0.5 * atr};
}
function wlRow(a) {
  const k = lvKey(a), n = nearLv(a) || {}, e = earnOf(a.symbol), iv = ivOf(a.symbol), v = verdict(a), news = NEWS[a.symbol];
  const p = curPrice(a);
  return `<div class="card" style="gap:6px"><div class="row between"><button class="lnk" data-asset="${esc(k)}"><b>${esc(a.symbol)}</b> <span class="xs muted">${esc(a.name)}</span></button><span class="num">${lp(a)} ${lc(a, false)}</span></div>
  <div class="row wrapr" style="gap:6px">${vpill(v)}${n.atS ? '<span class="tag up">en soporte</span>' : ''}${n.atR ? '<span class="tag dn">en resistencia</span>' : ''}${e ? `<span class="tag warn">resultados ${fday(e.fecha)}${e.cuando ? (e.cuando === 'antes' ? ' antes de abrir' : ' tras el cierre') : ''}</span>` : ''}</div>
  <div class="xs muted">Soporte ${n.s ? fx(n.s, p) : '–'} · Resistencia ${n.r ? fx(n.r, p) : '–'}${iv && iv.mov_dia ? ` · movimiento implícito ±${pct(iv.mov_dia, false, 1)} al día` : ''}</div>
  ${a.clase === 'acciones' ? (news && news !== 'loading' ? `<div class="news">${news.rows.length ? news.rows.slice(0, 4).map(x => `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.t)} <span class="xs muted">· ${esc(x.src || '')} · ${esc(x.ago || x.fecha || '')}</span></a>`).join('') : '<span class="xs muted">Sin noticias recientes.</span>'}</div>` : `<button class="chip" data-news="${esc(a.symbol)}" style="align-self:flex-start">${news === 'loading' ? 'Cargando…' : 'Ver noticias'}</button>`) : ''}
  <button class="xs muted lnk" data-wl="${esc(k)}" style="align-self:flex-end">Quitar de la lista</button></div>`;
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
function planCard(a, compact) {
  const pl = planOf(a); if (!pl) return '';
  return `<div class="card plan" style="gap:8px">${compact ? `<div class="row between"><button class="lnk" data-asset="${esc(lvKey(a))}"><b>${esc(a.symbol)}</b> <span class="xs muted">${esc(a.name)}</span></button>${vpill(verdict(a))}</div>` : `<div class="row between"><b>Niveles de referencia</b>${vpill(verdict(a))}</div>`}
  <div class="p3"><div><span class="xs muted">Precio</span><b class="num">${price(pl.p)}</b></div><div><span class="xs muted">${pl.L ? 'Pierde el sesgo bajo' : 'Pierde el sesgo sobre'}</span><b class="num dn">${price(pl.stop)}</b><span class="xs muted">${pct(pl.stop / pl.p - 1, true)}</span></div><div><span class="xs muted">Siguiente nivel</span><b class="num up">${price(pl.tgt)}</b><span class="xs muted">${pct(pl.tgt / pl.p - 1, true)}</span></div></div>
  <div class="xs muted">Distancias: ${(Math.abs(pl.tgt - pl.p) / pl.atr).toFixed(1).replace('.', ',')} ATR hasta el siguiente nivel y ${(Math.abs(pl.p - pl.stop) / pl.atr).toFixed(1).replace('.', ',')} ATR hasta perder el sesgo · nivel inferior: ${esc(pl.how)} · plazo ${esc(pl.h)} · en el historial ${pl.L ? 'subió' : 'bajó'} el ${pct(pl.pw, false, 0)} de las veces (normal ${pct(pl.base, false, 0)}) · evidencia ${esc(pl.conf.toLowerCase())}</div></div>`;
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
  const ses = nySession();
  let h = `<div class="head"><h1>Antes de la apertura</h1><p>Lo que conviene revisar antes de que abra Wall Street: dónde abre el mercado, qué datos y resultados hay hoy, los niveles clave, tu lista, tus posiciones, lo que descuentan las opciones y los niveles de referencia de cada señal.</p></div>
  <div class="livebar"><span class="ldot ${ses.st === 'abierto' ? '' : 'off'}"></span><span><b>${esc(ses.txt)}</b>${AP && AP !== 'loading' ? ` · datos de las ${new Date(AP.generado).toLocaleTimeString(LOC(), {hour: '2-digit', minute: '2-digit'})}` : ''}</span></div>`;
  if (AP === undefined) loadAP();
  if (!AP || AP === 'loading') return h + `<div class="empty">${AP === null ? 'Aún no hay datos de apertura: se generan en la próxima actualización (cada 15 minutos).' : 'Cargando…'}</div>`;
  const idx = AP.indices || [];
  // 1. futuros y gaps
  h += `<details class="sect" open><summary><b>1 · Futuros y gaps</b><span class="chev">›</span></summary><div class="sectb"><p class="xs muted">Dónde está el precio frente al cierre, máximo y mínimo de la sesión anterior, y el rango de los futuros durante la noche.</p>${idx.map(gapRow).join('')}</div></details>`;
  // 2. agenda
  const today = new Date().toISOString().slice(0, 10);
  const ag = (AP.agenda || []).filter(x => S.agAll || x.alto);
  const byDay = {};
  ag.forEach(x => (byDay[x.fecha] ||= {m: [], e: []}).m.push(x));
  (AP.resultados || []).forEach(x => (byDay[x.fecha] ||= {m: [], e: []}).e.push(x));
  (AP.fomc || []).forEach(f => { if (byDay[f] || f <= new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10)) (byDay[f] ||= {m: [], e: []}).m.unshift({ts: `${f}T${[3, 4, 5, 6, 7, 8, 9, 10].includes(+f.slice(5, 7)) ? '18' : '19'}:00:00Z`, evento: 'Decisión de tipos de la Fed (FOMC) y rueda de prensa', alto: true, fed: true}); });
  const hloc = ts => ts ? new Date(ts).toLocaleTimeString(LOC(), {hour: '2-digit', minute: '2-digit'}) : 'todo el día';
  h += `<details class="sect" open><summary><b>2 · Agenda: datos macro y resultados</b><span class="chev">›</span></summary><div class="sectb">
  <div class="chips"><button class="chip" data-agall="0" aria-pressed="${!S.agAll}">Solo alto impacto</button><button class="chip" data-agall="1" aria-pressed="${!!S.agAll}">Todos los datos de EE. UU.</button></div>
  ${Object.keys(byDay).sort().map(d => `<div class="card" style="gap:6px"><b>${d === today ? 'Hoy' : fday(d)}</b>
    ${byDay[d].m.map(x => `<div class="agr${x.alto ? ' hi' : ''}"><span class="num xs">${hloc(x.ts)}</span><span>${x.alto ? '● ' : ''}${esc(x.evento)}</span><span class="xs muted">${[x.real ? `real <b>${esc(x.real)}</b>` : '', x.previsto ? `previsto ${esc(x.previsto)}` : '', x.anterior ? `anterior ${esc(x.anterior)}` : ''].filter(Boolean).join(' · ')}</span></div>`).join('')}
    ${byDay[d].e.length ? `<div class="xs" style="margin-top:4px"><b>Resultados:</b> ${byDay[d].e.map(x => `<button class="lnk" data-asset="acciones|${esc(x.symbol)}"><b>${esc(x.symbol)}</b></button> <span class="muted">${x.cuando === 'antes' ? 'antes de abrir' : x.cuando === 'despues' ? 'tras el cierre' : 'hora sin confirmar'}${x.eps ? ` · BPA previsto ${esc(x.eps)}` : ''}</span>`).join(' · ')}</div>` : ''}</div>`).join('') || '<div class="empty">Sin eventos de alto impacto en los próximos días.</div>'}
  <p class="xs muted">Horas en tu zona horaria. Fuente: calendario económico y de resultados de Nasdaq; reuniones de la Fed, calendario oficial.</p></div></details>`;
  // 3. niveles clave
  const main = idx.filter(i => ['SPY', 'QQQ', 'BTC'].includes(i.symbol)), rest = idx.filter(i => !['SPY', 'QQQ', 'BTC'].includes(i.symbol));
  h += `<details class="sect"><summary><b>3 · Niveles clave de SPY, QQQ y BTC</b><span class="chev">›</span></summary><div class="sectb"><p class="xs muted">Niveles a menos de un 8 % del precio: máximos y mínimos de ayer y de la semana anterior, pivotes clásicos, medias y soportes y resistencias donde el precio giró antes (cuantos más toques, más relevantes).</p>${main.map(ladder).join('')}${rest.length ? `<details class="sect"><summary>Más: ${rest.map(i => esc(i.symbol)).join(', ')}<span class="chev">›</span></summary><div class="sectb">${rest.map(ladder).join('')}</div></details>` : ''}</div></details>`;
  // 4. watchlist
  const wl = WL.map(k => { const [c, s] = k.split('|'); return asset(c, s); }).filter(Boolean);
  const auto = D.assets.filter(a => !inWL(lvKey(a)) && (() => { const n = nearLv(a); return n && (n.atS || n.atR); })() && (a.clase === 'cripto' ? a.rank <= 30 : a.rank <= 50)).slice(0, 8);
  h += `<details class="sect" open><summary><b>4 · Tu lista</b> <span class="tag act">${wl.length}</span><span class="chev">›</span></summary><div class="sectb">
  ${wl.length ? wl.map(wlRow).join('') : '<div class="empty">Tu lista está vacía. Abre cualquier activo y pulsa ☆ para añadirlo.</div>'}
  ${auto.length ? `<p class="sm"><b>Ahora mismo en soporte o resistencia</b> <span class="xs muted">(grandes del top)</span></p><div class="row wrapr" style="gap:6px">${auto.map(a => { const n = nearLv(a); return `<button class="chip" data-asset="${esc(lvKey(a))}">${esc(a.symbol)} · ${n.atS ? 'soporte' : 'resistencia'}</button>`; }).join('')}</div>` : ''}</div></details>`;
  // 5. posiciones
  h += `<details class="sect"${POS.length ? ' open' : ''}><summary><b>5 · Tus posiciones</b> <span class="tag act">${POS.length}</span><span class="chev">›</span></summary><div class="sectb">${POS.map(posRow).join('') || '<div class="empty">No tienes posiciones guardadas.</div>'}${posForm()}<p class="xs muted">Solo datos de tus propias operaciones: resultado, gaps, distancia al stop y eventos próximos. Las decisiones son tuyas.</p></div></details>`;
  // 6. movimiento implícito
  const iv = AP.implicito || {};
  const ivl = D.assets.filter(a => a.clase === 'acciones' && iv[a.symbol]).map(a => ({a, x: iv[a.symbol]})).sort((p, q) => q.x.mov_dia - p.x.mov_dia);
  const ivi = ['SPY', 'QQQ', 'DIA', 'IWM', 'BTC', 'ETH'].filter(s => iv[s]).map(s => ({s, x: iv[s]}));
  h += `<details class="sect"><summary><b>6 · Movimiento implícito (opciones)</b><span class="chev">›</span></summary><div class="sectb"><p class="xs muted">Cuánto espera moverse el precio el mercado de opciones, en cualquier dirección: el straddle en el dinero del primer vencimiento (acciones e índices) o el índice DVOL de Deribit (BTC y ETH). Si una acción presenta resultados antes del vencimiento, el movimiento incluye esa sorpresa.</p>
  <div class="row wrapr" style="gap:6px">${ivi.map(({s, x}) => `<span class="tag">${esc(s)} ±${pct(x.mov_dia, false, 1)}/día${x.dvol ? ` · DVOL ${String(x.dvol).replace('.', ',')}` : ''}</span>`).join('')}</div>
  <div class="list">${ivl.slice(0, 40).map(({a, x}) => `<button class="li ivr" data-asset="${esc(lvKey(a))}"><span><b>${esc(a.symbol)}</b>${earnOf(a.symbol) ? ' <span class="tag warn">resultados</span>' : ''}</span><span class="num">±${pct(x.mov_dia, false, 1)} <span class="xs muted">al día</span></span><span class="num xs muted">±${pct(x.mov, false, 1)} hasta ${fday(x.vence)}</span></button>`).join('')}</div></div></details>`;
  // 7. plan
  const plans = D.assets.filter(a => planOf(a)).sort((p, q) => verdict(q).t.score - verdict(p).t.score).slice(0, 12);
  h += `<details class="sect"><summary><b>7 · Niveles de referencia de las señales</b> <span class="tag act">${plans.length}</span><span class="chev">›</span></summary><div class="sectb"><p class="xs muted">Para cada activo con una señal con ventaja estadística: el nivel donde la lectura dejaría de valer (al otro lado del soporte o la resistencia más cercana, entre 1 y 2,5 veces el rango diario) y el siguiente nivel técnico en la dirección del sesgo. Es información técnica, no una recomendación de compra o venta.</p>${plans.map(a => planCard(a, true)).join('') || '<div class="empty">Hoy no hay señales con ventaja demostrada.</div>'}</div></details>`;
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
  $('#app').innerHTML = (S.tab === 'track' || S.tab === 'macro' || S.tab === 'pre' || S.tab === 'more' ? '' : bar) + demo + ({pre: () => canF('pre') ? vPre() : lockedView('pre'), opps: vOpps, rank: () => canF('rank') ? vRank() : lockedView('rank'), track: vTrack, macro: vMacro, market: vMarket, streaks: vStreaks, rules: vRules, more: vMore}[S.tab] || vOpps)();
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
  return `<button class="card upg" data-lock="${need}" style="text-align:left;gap:6px;margin-top:12px"><b>🔒 ${n.map(([c, v]) => `${v.toLocaleString('en-US')} more ${c === 'cripto' ? 'cryptocurrencies' : 'stocks'}`).join(' and ')}</b><span class="sm muted">Your plan shows the top ${top}. ${need === 'top100' ? 'Pro unlocks the top 100; Elite, the full market.' : 'Elite unlocks the full market: 1,000 stocks and ~700 cryptos.'} Tap to see plans.</span></button>`;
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
  const scb = e.target.closest('[data-scan]'); if (scb && scb.dataset.scan !== 'all' && !canF('filtros')) return window.RadarCuenta.upsell('filtros');
  if (scb) { S.scan = scb.dataset.scan; return render(); }
  const ag = e.target.closest('[data-agall]'); if (ag) { S.agAll = ag.dataset.agall === '1'; return render(); }
  const ctf = e.target.closest('[data-ctf]');
  const ovb = e.target.closest('[data-ov]');
  if (ovb) { OV[ovb.dataset.ov] = !OV[ovb.dataset.ov]; try { localStorage.setItem('radar-ov', JSON.stringify(OV)); } catch (x) {} ovb.setAttribute('aria-pressed', !!OV[ovb.dataset.ov]); return drawChart(); }
  if (ctf) { CH.tf = ctf.dataset.ctf; CH.n = startBars(); CH.off = 0; CH.cross = null; document.querySelectorAll('[data-ctf]').forEach(b => b.setAttribute('aria-pressed', b.dataset.ctf === CH.tf)); return mountChart(); }
  const t = e.target.closest('[data-tab],[data-cls],[data-grade],[data-lib],[data-rmode],[data-side],[data-plazo],[data-itv],[data-tm],[data-mh],[data-dv],[data-asset],[data-close],#theme');
  if (!t) return;
  if (t.id === 'theme') { const n = dark() ? 'light' : 'dark'; document.documentElement.dataset.theme = n; try { localStorage.setItem('radar-theme', n) } catch (x) {} return themeBtn(); }
  if (t.dataset.tab) { e.preventDefault(); S.tab = t.dataset.tab; S.asset = null; history.replaceState(null, '', '#' + S.tab); scrollTo(0, 0); }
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
document.addEventListener('change', e => { if (e.target.id === 'sort') { S.sort = e.target.value; render(); } });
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
