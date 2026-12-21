// Modo dispositivo: Qwen se descarga una vez y funciona en la tarjeta gráfica, con WebLLM.
import { prefs } from './store.js';
import { splitThink } from './markdown.js';
import { ChatError } from './cloud.js';

const LIB = 'https://cdn.jsdelivr.net/npm/@mlc-ai/web-llm@0.2.89/+esm';
export const CONTEXT = 4096;
// Memoria gráfica en GB según webllm.mlc.ai/models: [con shader-f16, sin él].
export const SIZES = [
  { id: '0.8B', gb: [1.6, 1.8], note: 'Ligero, para móviles y equipos modestos' },
  { id: '2B', gb: [2.2, 2.5], note: 'Equilibrado, para la mayoría de portátiles' },
  { id: '4B', gb: [3.8, 4.6], note: 'Más capaz, para equipos con buena gráfica' },
  { id: '9B', gb: [6.3, 7.4], note: 'El mejor, con 8 GB de gráfica o un Mac reciente' },
];

const phone = /iPhone|iPad|Android/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
let probe;
export function support() {
  probe ??= (async () => {
    try {
      const a = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
      return a ? { ok: true, f16: a.features.has('shader-f16'), phone } : { ok: false, phone };
    } catch { return { ok: false, phone }; }
  })();
  return probe;
}

export const currentSize = () => SIZES.find((s) => s.id === prefs.get('localSize')) ?? SIZES[phone ? 0 : 1];
const modelId = (size, f16) => `Qwen3.5-${size.id}-q4${f16 ? 'f16' : 'f32'}_1-MLC`;

let lib;
const load = () => (lib ??= import(LIB).catch((e) => { lib = undefined; throw e; }));
let engine;
let worker;
let loaded = null;
let cancel = null;

export const ready = () => loaded === currentSize().id;

export async function downloaded() {
  try {
    const { f16 } = await support();
    const { hasModelInCache } = await load();
    const flags = await Promise.all(SIZES.map((s) => hasModelInCache(modelId(s, f16))));
    return SIZES.filter((_, i) => flags[i]).map((s) => s.id);
  } catch { return []; }
}

export async function removeDownloads() {
  const { f16 } = await support();
  const { deleteModelAllInfoInCache } = await load();
  const have = await downloaded();
  stopEngine();
  for (const s of SIZES) if (have.includes(s.id)) await deleteModelAllInfoInCache(modelId(s, f16));
}

function stopEngine() {
  worker?.terminate();
  engine = worker = loaded = null;
}

export function cancelLoad() { cancel?.(); }

export async function prepare(onProgress) {
  const size = currentSize();
  if (loaded === size.id) return;
  const { ok, f16 } = await support();
  if (!ok) throw new ChatError('Este navegador no puede usar la tarjeta gráfica. Prueba con Chrome, Edge o Safari 26, o usa el modo nube.', 'gpu');
  stopEngine();
  navigator.storage?.persist?.();
  onProgress({ progress: 0, text: 'Preparando' });
  const stopped = new Promise((_, reject) => { cancel = () => reject(new ChatError('Descarga detenida. Lo ya descargado se conserva.', 'cancelled')); });
  try {
    const { CreateWebWorkerMLCEngine } = await Promise.race([load(), stopped]);
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    const broken = new Promise((_, reject) => { worker.onerror = () => reject(new Error('worker')); });
    engine = await Promise.race([
      CreateWebWorkerMLCEngine(worker, modelId(size, f16), { initProgressCallback: (p) => onProgress({ progress: p.progress ?? 0, text: /cache|fetch/i.test(p.text ?? '') ? 'Descargando' : 'Cargando' }) }),
      stopped, broken,
    ]);
    loaded = size.id;
  } catch (e) {
    stopEngine();
    if (e instanceof ChatError) throw e;
    console.error(e);
    if (/quota|storage/i.test(String(e))) throw new ChatError('No queda espacio para descargar el modelo. Libera espacio o elige un tamaño menor.', 'space');
    if (!navigator.onLine) throw new ChatError('Hace falta internet para descargar el modelo la primera vez.', 'network');
    throw new ChatError('El modelo no se pudo cargar. Suele ser falta de memoria: elige un tamaño menor o usa el modo nube.', 'gpu');
  } finally { cancel = null; }
}

export async function* stream({ messages, think, signal }) {
  const stop = () => engine?.interruptGenerate();
  signal.addEventListener('abort', stop);
  let raw = '';
  try {
    const out = await engine.chat.completions.create({ messages, stream: true, max_tokens: 1200, temperature: 0.7, extra_body: { enable_thinking: think } });
    for await (const c of out) {
      raw += c.choices[0]?.delta?.content ?? '';
      yield splitThink(raw);
    }
  } catch (e) {
    if (signal.aborted) return;
    console.error(e);
    stopEngine();
    throw new ChatError('El modelo se quedó sin memoria. Reintenta, o elige un tamaño menor.', 'gpu');
  } finally { signal.removeEventListener('abort', stop); }
}
