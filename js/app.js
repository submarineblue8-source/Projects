import { markdown } from './markdown.js';
import { chats, prefs } from './store.js';
import * as cloud from './cloud.js';
import * as local from './local.js';

const $ = (id) => document.getElementById(id);
const touch = matchMedia('(pointer: coarse)').matches;
const PERSONA = () => `Eres Abisal, un asistente útil que funciona con un modelo Qwen de código abierto. Responde en el idioma en que te escriban. Sé claro, directo y concreto; usa Markdown cuando ayude a leer. Si no sabes algo o no estás seguro, dilo. No tienes acceso a internet ni a noticias recientes. Cuando te pidan una página web, un juego o una visualización, entrega un único bloque de código html completo y autónomo. Hoy es ${new Date().toLocaleDateString('es-ES', { dateStyle: 'full' })}.`;

let list = [];
let chat = null;          // Conversación abierta (null = nueva)
let mode = prefs.get('mode'); // 'cloud' | 'local' | null
let model = null;         // Modelo de nube activo
let attached = [];
let busy = null;          // AbortController de la respuesta en curso
let loading = null;       // { progress, text } de la descarga del modelo local
let follow = true;

const isReady = () => (mode === 'cloud' && cloud.connected()) || (mode === 'local' && local.ready());

/* ---------- Piezas de interfaz ---------- */
const make = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const icon = (id) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); const u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); u.setAttribute('href', `#${id}`); s.append(u); return s; };

let noticeTimer;
function notice(text, ms = 6000) {
  clearTimeout(noticeTimer);
  $('notice').textContent = text;
  $('notice').hidden = !text;
  if (text && ms) noticeTimer = setTimeout(() => notice(''), ms);
}

function side(open) { $('side').classList.toggle('open', open); $('shade').hidden = !open; }

function renderSide() {
  $('chats').replaceChildren(...(list.length ? list.map((c) => {
    const open = make('button', { className: 'row', type: 'button' }, make('span', { textContent: c.title }));
    open.onclick = () => { openChat(c); side(false); };
    const bin = make('button', { className: 'icon', type: 'button', ariaLabel: `Borrar «${c.title}»` }, icon('i-bin'));
    bin.onclick = async () => {
      if (!confirm(`¿Borrar «${c.title}»? No se puede recuperar.`)) return;
      list = list.filter((x) => x.id !== c.id);
      if (chat?.id === c.id) newChat(); else renderSide();
      await chats.remove(c.id);
    };
    const row = make('div', { className: 'chat' }, open, bin);
    row.setAttribute('aria-current', String(chat?.id === c.id));
    return row;
  }) : [make('p', { textContent: 'Aquí aparecerán tus conversaciones.' })]));
}

/* ---------- Mensajes ---------- */
function thoughtBox(m, live) {
  const d = make('details', { className: 'thought', open: live && !m.content },
    make('summary', { textContent: live && !m.content ? 'Razonando' : 'Ver razonamiento' }), make('div', { textContent: m.think }));
  return d;
}

function fillReply(li, m, live) {
  const opened = li.querySelector('.thought')?.open;
  const kids = [];
  if (m.think) { const t = thoughtBox(m, live); if (opened !== undefined && m.content && !live) t.open = opened; kids.push(t); }
  if (m.content) kids.push(make('div', { className: 'body', innerHTML: markdown(m.content) }));
  else if (live && !m.think) kids.push(make('span', { className: 'wait', role: 'img', ariaLabel: 'Esperando respuesta' }));
  if (m.error) {
    kids.push(make('p', { className: `fault${m.content ? ' fault-gap' : ''}`, textContent: m.error }));
  }
  if (!live) {
    const acts = make('div', { className: 'acts' });
    if (m.content) acts.append(make('button', { type: 'button', textContent: 'Copiar', onclick: (e) => copy(m.content, e.currentTarget) }));
    if (chat?.messages.at(-1) === m) acts.append(make('button', { type: 'button', textContent: m.error ? 'Reintentar' : 'Otra respuesta', onclick: retry }));
    if (m.error) acts.append(make('button', { type: 'button', textContent: 'Cambiar de modelo', onclick: openPicker }));
    if (acts.children.length) kids.push(acts);
  }
  li.replaceChildren(...kids);
  const box = li.querySelector('.thought div');
  if (live && box) box.scrollTop = box.scrollHeight;
}

function messageNode(m) {
  if (m.role === 'assistant') { const li = make('li'); fillReply(li, m, false); return li; }
  const li = make('li', { className: 'mine' });
  for (const src of m.images ?? []) li.append(make('img', { src, alt: 'Imagen adjunta' }));
  for (const d of m.docs ?? []) li.append(make('span', { className: 'doc', textContent: d.name }));
  if (m.content) li.append(make('div', { className: 'bubble', textContent: m.content }));
  return li;
}

function render() {
  const msgs = chat?.messages ?? [];
  $('log').replaceChildren(...msgs.map(messageNode));
  $('welcome').hidden = msgs.length > 0;
  $('composer').hidden = false;
  if (!msgs.length) renderWelcome();
  renderSide(); renderHead(); toEnd(true);
}

const STARTERS = ['Explícame un tema difícil con un ejemplo sencillo', 'Escribe un correo para pedir un presupuesto', 'Crea un juego de la serpiente en una página web'];

function renderWelcome() {
  const w = $('welcome');
  if (isReady()) {
    $('composer').hidden = false;
    w.replaceChildren(make('h1', { textContent: '¿Qué necesitas?' }), make('div', { className: 'starters' },
      ...STARTERS.map((t) => make('button', { type: 'button', textContent: t, onclick: () => { $('input').value = t; grow(); $('input').focus(); } }))));
  } else {
    $('composer').hidden = true; // Primero se elige modelo.
    const box = make('div');
    w.replaceChildren(make('h1', { textContent: 'Una IA gratis, en tu dispositivo o en la nube' }), box);
    renderOptions(box);
  }
}

async function renderHead() {
  if (mode === 'cloud' && cloud.connected()) { model ??= await cloud.currentModel(); $('engine-name').textContent = `${model.name}, en la nube`; }
  else if (mode === 'local') $('engine-name').textContent = `Qwen3.5 ${local.currentSize().id}, en este dispositivo`;
  else $('engine-name').textContent = 'Elegir modelo';
  $('think').hidden = mode === 'cloud' && model && !model.reasoning;
  $('think').setAttribute('aria-pressed', String(prefs.get('think', false)));
  sound(); syncSend();
}

/* ---------- Elección de modelo ---------- */
async function renderOptions(box) {
  const [gpu, free] = await Promise.all([local.support(), cloud.freeModels()]);
  const nube = make('section', { className: 'option' }, make('h3', { textContent: 'En la nube' }));
  if (cloud.connected()) {
    const current = await cloud.currentModel();
    const sel = make('select', { ariaLabel: 'Modelo de la nube' }, ...free.map((m) => make('option', { value: m.id, textContent: m.name, selected: m.id === current.id })));
    sel.onchange = () => { prefs.set('cloudModel', sel.value); model = null; if (mode === 'cloud') renderHead(); };
    nube.append(make('p', { textContent: 'Modelos más capaces. OpenRouter permite unos 50 mensajes gratis al día.' }), sel);
    nube.append(make('button', { type: 'button', className: `main${mode === 'cloud' ? ' second' : ''}`, textContent: mode === 'cloud' ? 'En uso' : 'Usar este', disabled: mode === 'cloud', onclick: () => choose('cloud') }));
  } else {
    const paste = make('form', { className: 'paste', hidden: true, onsubmit: (e) => { e.preventDefault(); const v = e.target.k.value.trim(); if (v) { cloud.setKey(v); choose('cloud'); } } },
      make('input', { name: 'k', type: 'password', placeholder: 'Clave de OpenRouter', ariaLabel: 'Clave de OpenRouter', autocomplete: 'off' }), make('button', { className: 'main second', textContent: 'Guardar' }));
    nube.append(make('p', { textContent: `${free[0].name} y otros modelos grandes. Unos 50 mensajes gratis al día con una cuenta de OpenRouter, sin tarjeta.` }),
      make('div', { className: 'pair' },
        make('button', { type: 'button', className: 'main', textContent: 'Conectar con OpenRouter', onclick: () => cloud.connect() }),
        make('button', { type: 'button', className: 'plain', textContent: 'Ya tengo una clave', onclick: (e) => { paste.hidden = false; e.currentTarget.hidden = true; paste.k.focus(); } })), paste);
  }

  const mine = make('section', { className: 'option' }, make('h3', { textContent: 'En este dispositivo' }));
  if (!gpu.ok) {
    mine.append(make('p', { textContent: 'Este navegador no permite usar la tarjeta gráfica. Funciona en Chrome y Edge, y en Safari desde la versión 26.' }));
  } else if (loading) {
    mine.append(make('p', { textContent: 'Puedes seguir mirando mientras tanto, pero no cierres la página.' }),
      make('div', { className: 'bar' }, make('i')), make('p', { className: 'pct' }),
      make('button', { type: 'button', className: 'plain', textContent: 'Detener', onclick: local.cancelLoad }));
  } else {
    const size = local.currentSize();
    const sel = make('select', { ariaLabel: 'Tamaño del modelo' }, ...local.SIZES.map((s) => make('option', { value: s.id, textContent: `Qwen3.5 ${s.id}, usa ${s.gb[gpu.f16 ? 0 : 1].toLocaleString('es')} GB`, selected: s === size })));
    const note = make('p', { textContent: `${size.note}.` });
    const active = mode === 'local' && local.ready();
    const go = make('button', { type: 'button', className: `main${active ? ' second' : ''}`, textContent: active ? 'En uso' : 'Cargar modelo', disabled: active, onclick: startLocal });
    sel.onchange = () => { prefs.set('localSize', sel.value); renderPlaces(); renderHead(); };
    mine.append(make('p', { textContent: 'Sin cuenta ni límites, y tus mensajes no salen de aquí. La primera vez descarga el modelo, mejor con wifi.' }), sel, note, go);
    if (gpu.phone && size.id !== '0.8B') note.textContent += ' En un móvil puede cerrarse por falta de memoria.';
  }
  box.replaceChildren(nube, mine);
  showProgress();
}

function renderPlaces() {
  if ($('picker').open) renderOptions($('picker-body'));
  if (!chat?.messages.length) renderWelcome();
}

function showProgress() {
  if (!loading) return;
  const pct = Math.round(loading.progress * 100);
  for (const n of document.querySelectorAll('.bar i')) n.style.width = `${pct}%`;
  for (const n of document.querySelectorAll('.pct')) n.textContent = `${loading.text}: ${pct} %`;
}

function openPicker() { renderOptions($('picker-body')); if (!$('picker').open) $('picker').showModal(); }

function choose(m) {
  mode = m; prefs.set('mode', m); model = null;
  if ($('picker').open) $('picker').close();
  attached = attached.filter((a) => a.kind !== 'image' || m === 'cloud');
  renderFiles();
  if (!chat?.messages.length) { renderWelcome(); if (!touch) $('input').focus(); }
  renderHead();
}

async function startLocal() {
  if (loading) return false;
  loading = { progress: 0, text: 'Preparando' };
  renderPlaces(); syncSend();
  let ok = false;
  try {
    await local.prepare((p) => { loading = p; showProgress(); if (mode === 'local' && !$('picker').open && chat?.messages.length) notice(`${p.text} el modelo: ${Math.round(p.progress * 100)} %`, 0); });
    ok = true;
  } catch (e) { loading = null; notice(e.message, 12000); }
  loading = null;
  if (ok) { notice(''); choose('local'); } else { renderPlaces(); syncSend(); }
  return ok;
}

/* ---------- Memoria de la conversación ---------- */
const CHARS = 3; // Aproximación prudente de caracteres por token en español.
const budget = () => (mode === 'local' ? local.CONTEXT - 1300 : Math.min(model?.context ?? 32768, 131072) * 0.8) * CHARS;
const textOf = (m) => [...(m.docs ?? []).map((d) => `Archivo «${d.name}»:\n${d.text}`), m.content].filter(Boolean).join('\n\n');
const weight = (m) => textOf(m).length + 12 + (m.images?.length ?? 0) * 3600;

function buildMessages() {
  const extra = prefs.get('persona', '');
  const system = PERSONA() + (extra ? `\n\nInstrucciones de la persona usuaria:\n${extra}` : '');
  let left = Math.floor(budget() - system.length);
  const kept = [];
  for (const m of chat.messages.filter((x) => x.content || x.docs || x.images).toReversed()) {
    const need = weight(m);
    if (need > left) {
      // Lo que no cabe entero se recorta, para no perder el hilo.
      const extraRoom = left - (m.images?.length ?? 0) * 3600 - 60;
      if (extraRoom > 400 || !kept.length) kept.unshift({ ...m, docs: undefined, content: `${textOf(m).slice(0, Math.max(extraRoom, 400))}\n\n[Texto recortado porque no cabe]` });
      break;
    }
    left -= need;
    kept.unshift(m);
  }
  while (kept.length > 1 && kept[0].role === 'assistant') kept.shift();
  const vision = mode === 'cloud' && model?.vision;
  return [{ role: 'system', content: system }, ...kept.map((m) => {
    let text = textOf(m);
    if (m.images?.length && vision) return { role: m.role, content: [{ type: 'text', text: text || 'Describe la imagen.' }, ...m.images.map((url) => ({ type: 'image_url', image_url: { url } }))] };
    if (m.images?.length) text = `${text}\n\n[Había una imagen adjunta que este modelo no puede ver]`.trim();
    return { role: m.role, content: text };
  })];
}

function sound() {
  const used = (chat?.messages ?? []).reduce((n, m) => n + weight(m), 0);
  const f = Math.min(1, used / budget());
  const show = Boolean(mode && used && f > 0.02);
  $('sounder').hidden = !show;
  $('sounder').firstElementChild.style.width = `${f * 100}%`;
  $('sounder').setAttribute('aria-valuenow', Math.round(f * 100));
  $('sounder').title = f < 1 ? `Memoria de la conversación: ${Math.round(f * 100)} %` : 'La conversación ya no cabe entera';
  if (f >= 1 && chat && !chat.warned) { chat.warned = true; notice('La conversación ya no cabe entera: el modelo solo recuerda lo último. Para otro tema, abre una nueva.', 12000); }
}

/* ---------- Enviar y responder ---------- */
function syncSend() {
  const b = $('send');
  const has = $('input').value.trim() || attached.length;
  b.disabled = busy ? false : !has || Boolean(loading);
  b.ariaLabel = busy ? 'Detener' : 'Enviar';
  b.querySelector('use').setAttribute('href', busy ? '#i-stop' : '#i-send');
}

function grow() { const t = $('input'); t.style.height = 'auto'; t.style.height = `${t.scrollHeight}px`; syncSend(); }

async function submit() {
  if (busy) { busy.abort(); return; }
  const content = $('input').value.trim();
  if ((!content && !attached.length) || loading) return;
  if (mode === 'cloud' ? !cloud.connected() : mode !== 'local') { openPicker(); return; }
  const now = Date.now();
  if (!chat) { chat = { id: crypto.randomUUID(), title: '', created: now, updated: now, messages: [] }; list.unshift(chat); }
  const m = { role: 'user', content };
  const images = attached.filter((a) => a.kind === 'image').map((a) => a.url);
  const docs = attached.filter((a) => a.kind === 'text').map(({ name, text }) => ({ name, text }));
  if (images.length) m.images = images;
  if (docs.length) m.docs = docs;
  chat.messages.push(m);
  chat.title ||= (content || docs[0]?.name || 'Imagen').replace(/\s+/g, ' ').slice(0, 60);
  $('input').value = ''; attached = []; renderFiles(); grow();
  $('welcome').hidden = true;
  $('log').append(messageNode(m));
  await reply();
}

async function retry() {
  if (busy || loading) return;
  if (chat.messages.at(-1)?.role === 'assistant') { chat.messages.pop(); $('log').lastElementChild.remove(); }
  await reply();
}

async function reply() {
  const here = chat;
  const previous = $('log').lastElementChild?.previousElementSibling;
  const before = here.messages.at(-2);
  if (previous && before?.role === 'assistant') { here.messages.push({}); fillReply(previous, before, false); here.messages.pop(); }
  const m = { role: 'assistant', content: '', think: '' };
  const li = make('li');
  const ctrl = new AbortController();
  busy = ctrl;
  follow = true;
  fillReply(li, m, true);
  $('log').append(li);
  toEnd(true); syncSend();
  let frame = 0;
  const paint = () => { frame = 0; if (chat === here) { fillReply(li, m, true); toEnd(); } };
  const think = prefs.get('think', false);
  try {
    if (mode === 'local' && !local.ready()) { busy = null; const ok = await startLocal(); busy = ctrl; syncSend(); if (!ok) throw new cloud.ChatError('El modelo no está cargado.', 'gpu'); }
    if (mode === 'cloud') model ??= await cloud.currentModel();
    const messages = buildMessages();
    const out = mode === 'cloud' ? cloud.stream({ model, messages, think, signal: ctrl.signal }) : local.stream({ messages, think, signal: ctrl.signal });
    for await (const part of out) {
      m.content = part.text; m.think = part.think;
      frame ||= requestAnimationFrame(paint);
    }
    if (!m.content && !ctrl.signal.aborted) m.error = 'El modelo no devolvió ninguna respuesta. Reintenta o cambia de modelo.';
  } catch (e) {
    if (!(e instanceof cloud.ChatError)) console.error(e);
    m.error = e instanceof cloud.ChatError ? e.message : 'Algo falló al generar la respuesta. Reintenta.';
    if (e.kind === 'auth') cloud.disconnect();
  }
  cancelAnimationFrame(frame);
  busy = null;
  if (!m.think) delete m.think;
  if (m.content || m.think || m.error) here.messages.push(m); else li.remove();
  here.updated = Date.now();
  if (chat === here) { fillReply(li, m, false); toEnd(); renderHead(); }
  list.sort((a, b) => b.updated - a.updated);
  renderSide(); syncSend();
  try { await chats.save(here); } catch { notice('No se pudo guardar la conversación: el navegador no tiene espacio.'); }
}

/* ---------- Desplazamiento ---------- */
const scroller = $('scroll');
function toEnd(force) { if (force || follow) scroller.scrollTop = scroller.scrollHeight; }
scroller.addEventListener('scroll', () => {
  const gap = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
  follow = gap < 60;
  $('to-end').hidden = gap < 240;
}, { passive: true });
$('to-end').onclick = () => { follow = true; toEnd(true); };

/* ---------- Adjuntos ---------- */
function renderFiles() {
  $('files').hidden = !attached.length;
  $('files').replaceChildren(...attached.map((a) => make('div', { className: 'chip' },
    a.kind === 'image' ? make('img', { src: a.url, alt: '' }) : make('span', { textContent: a.name }),
    make('button', { type: 'button', className: 'icon', ariaLabel: `Quitar ${a.name}`, onclick: () => { attached = attached.filter((x) => x !== a); renderFiles(); syncSend(); } }, icon('i-close')))));
}

async function shrink(file) {
  const img = await createImageBitmap(file);
  const k = Math.min(1, 1280 / Math.max(img.width, img.height));
  const c = make('canvas', { width: Math.round(img.width * k), height: Math.round(img.height * k) });
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85);
}

async function addFiles(files) {
  for (const f of files) {
    try {
      if (f.type.startsWith('image/')) {
        if (mode === 'cloud') model ??= await cloud.currentModel();
        if (mode !== 'cloud' || !model.vision) { notice('Este modelo no puede ver imágenes. Elige uno de la nube que las admita, como Qwen3.8.'); continue; }
        if (attached.filter((a) => a.kind === 'image').length >= 4) { notice('Como máximo cuatro imágenes por mensaje.'); continue; }
        attached.push({ kind: 'image', name: f.name || 'imagen', url: await shrink(f) });
      } else {
        const text = f.size < 2e6 ? await f.text() : null;
        if (text === null) { notice(`«${f.name}» es demasiado grande. El máximo son 2 MB de texto.`); continue; }
        if (text.includes('\u0000') || text.startsWith('%PDF')) { notice(`«${f.name}» no es un archivo de texto. Copia y pega su contenido.`); continue; }
        attached.push({ kind: 'text', name: f.name, text });
      }
    } catch { notice(`No se pudo abrir «${f.name}».`); }
  }
  renderFiles(); syncSend();
}

/* ---------- Copiar y ver código ---------- */
async function copy(text, btn) {
  const label = btn.textContent;
  try { await navigator.clipboard.writeText(text); btn.textContent = 'Copiado'; } catch { btn.textContent = 'No se pudo copiar'; }
  setTimeout(() => { btn.textContent = label; }, 1500);
}
$('log').addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const code = b.closest('.code').querySelector('pre').textContent;
  if (b.dataset.act === 'copy-code') copy(code, b);
  else {
    const f = $('frame');
    f.onload = () => { f.onload = null; f.contentWindow.postMessage(code, '*'); };
    f.src = 'preview.html';
    $('preview').showModal();
  }
});
$('preview').addEventListener('close', () => { $('frame').src = 'about:blank'; });

/* ---------- Conversaciones y ajustes ---------- */
function openChat(c) { if (busy) busy.abort(); chat = c; notice(''); render(); }
function newChat() { if (busy) busy.abort(); chat = null; notice(''); side(false); render(); if (!touch) $('input').focus(); }

async function openSettings() {
  side(false);
  $('persona').value = prefs.get('persona', '');
  const c = $('cloud-setting');
  c.hidden = !cloud.connected();
  c.replaceChildren(make('span', { textContent: 'Conectado con OpenRouter. La clave se guarda en este navegador.' }),
    make('button', { type: 'button', className: 'plain danger', textContent: 'Desconectar', onclick: () => { cloud.disconnect(); model = null; c.hidden = true; render(); } }));
  const l = $('local-setting');
  l.hidden = true;
  $('settings').showModal();
  if (prefs.get('mode') === 'local' || local.ready()) {
    const have = await local.downloaded();
    if (!have.length) return;
    l.replaceChildren(make('span', { textContent: `Modelos descargados: ${have.map((s) => `Qwen3.5 ${s}`).join(', ')}.` }),
      make('button', { type: 'button', className: 'plain danger', textContent: 'Borrar modelos descargados', onclick: async (e) => { e.currentTarget.disabled = true; await local.removeDownloads(); l.hidden = true; renderPlaces(); } }));
    l.hidden = false;
  }
}

/* ---------- Eventos ---------- */
$('composer').onsubmit = (e) => { e.preventDefault(); submit(); };
$('input').oninput = grow;
$('input').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !touch && !e.isComposing) { e.preventDefault(); if (!busy) submit(); } };
$('input').addEventListener('paste', (e) => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); addFiles(f); } });
$('attach').onclick = () => $('file').click();
$('file').onchange = (e) => { addFiles([...e.target.files]); e.target.value = ''; };
$('think').onclick = () => { prefs.set('think', !prefs.get('think', false)); renderHead(); };
$('engine').onclick = openPicker;
$('new-side').onclick = $('new-top').onclick = newChat;
$('side-open').onclick = () => side(true);
$('side-close').onclick = $('shade').onclick = () => side(false);
$('open-settings').onclick = openSettings;
$('persona').onchange = (e) => prefs.set('persona', e.target.value.trim());
$('wipe').onclick = async () => { if (!confirm('¿Borrar todas las conversaciones? No se pueden recuperar.')) return; list = []; await chats.clear(); $('settings').close(); newChat(); };
for (const d of document.querySelectorAll('dialog')) d.addEventListener('click', (e) => { if (e.target === d || e.target.closest('[data-close]')) d.close(); });
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer.files.length) addFiles([...e.dataTransfer.files]); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') side(false); });

/* ---------- Arranque ---------- */
try { if (await cloud.finishConnect()) { mode = 'cloud'; prefs.set('mode', mode); } } catch (e) { notice(e.message ?? 'No se pudo conectar con OpenRouter.', 12000); }
try { list = await chats.all(); } catch { list = []; }
render();
if (mode === 'local') local.downloaded().then((have) => { if (have.includes(local.currentSize().id) && !loading && !local.ready()) startLocal(); });
if (!touch) $('input').focus();
