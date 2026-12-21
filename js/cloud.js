// Modo nube: OpenRouter, usando solo modelos con precio cero.
import { prefs } from './store.js';
import { splitThink } from './markdown.js';

const API = 'https://openrouter.ai/api/v1';
const FALLBACK = { id: 'qwen/qwen3.8-27b:free', name: 'Qwen3.8 27B', context: 262144, vision: true, reasoning: true };

export class ChatError extends Error {
  constructor(message, kind) { super(message); this.kind = kind; }
}

export const connected = () => Boolean(prefs.get('key'));
export const disconnect = () => prefs.del('key');
export const setKey = (k) => prefs.set('key', k.trim());

const free = (m) => {
  const p = m.pricing ?? {};
  return m.id.endsWith(':free') && Number(p.prompt) === 0 && Number(p.completion) === 0 && !Number(p.request ?? 0);
};

let models;
export async function freeModels() {
  if (models) return models;
  try {
    const r = await fetch(`${API}/models`, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error(r.status);
    const { data } = await r.json();
    const list = data
      .filter((m) => free(m) && (m.architecture?.output_modalities ?? ['text']).includes('text') && !(m.expiration_date && new Date(m.expiration_date) < new Date()))
      .map((m) => ({
        id: m.id,
        name: (m.name ?? m.id).replace(/^[^:]+:\s*/, '').replace(/\s*\(free\)$/i, ''),
        context: m.context_length ?? 32768,
        vision: (m.architecture?.input_modalities ?? []).includes('image'),
        reasoning: (m.supported_parameters ?? []).includes('reasoning'),
        created: m.created ?? 0,
        qwen: m.id.startsWith('qwen/'),
      }))
      // Primero Qwen, del más nuevo al más antiguo: cuando salga gratis uno mejor, aparece solo.
      .sort((a, b) => b.qwen - a.qwen || b.created - a.created);
    if (list.length) return (models = list);
  } catch { /* sin conexión: se usa el de reserva y se reintenta la próxima vez */ }
  return [FALLBACK];
}

export async function currentModel() {
  const list = await freeModels();
  return list.find((m) => m.id === prefs.get('cloudModel')) ?? list[0];
}

/* Conexión con un toque (OAuth PKCE) */
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => b64url(crypto.getRandomValues(new Uint8Array(32)));

export async function connect() {
  const verifier = random();
  const state = random();
  prefs.set('oauth', { verifier, state });
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const q = new URLSearchParams({ callback_url: location.origin + location.pathname, code_challenge: challenge, code_challenge_method: 'S256', state });
  location.assign(`https://openrouter.ai/auth?${q}`);
}

export async function finishConnect() {
  const q = new URLSearchParams(location.search);
  const code = q.get('code');
  if (!code) return false;
  const saved = prefs.get('oauth');
  prefs.del('oauth');
  history.replaceState(null, '', location.pathname);
  if (!saved || (q.has('state') && q.get('state') !== saved.state)) throw new ChatError('La conexión con OpenRouter no se completó. Vuelve a pulsar Conectar.', 'auth');
  const r = await fetch(`${API}/auth/keys`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, code_verifier: saved.verifier, code_challenge_method: 'S256' }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.key) throw new ChatError('OpenRouter no aceptó la conexión. Vuelve a pulsar Conectar.', 'auth');
  setKey(data.key);
  return true;
}

function explain(status, body) {
  const msg = body?.error?.message ?? '';
  if (status === 401) return new ChatError('OpenRouter ya no reconoce tu conexión. Conéctate de nuevo.', 'auth');
  if (status === 402) return new ChatError('OpenRouter pide saldo para este modelo. Elige otro modelo gratuito.', 'model');
  if (status === 404 && /polic|privacy/i.test(msg)) return new ChatError('Tu cuenta de OpenRouter bloquea los modelos gratuitos. Permítelos en openrouter.ai/settings/privacy y reintenta.', 'privacy');
  if (status === 404) return new ChatError('Este modelo ya no está disponible gratis. Elige otro.', 'model');
  if (status === 429 && /per-day|daily|per day/i.test(msg)) return new ChatError('Has gastado los mensajes gratis de hoy. Se renuevan mañana; mientras tanto puedes usar el modelo de tu dispositivo.', 'limit');
  if (status === 429) return new ChatError('El modelo gratuito está saturado ahora mismo. Espera un minuto o elige otro.', 'limit');
  return new ChatError(msg ? `OpenRouter respondió: ${msg}` : `OpenRouter falló (error ${status}). Reintenta en un momento.`, 'server');
}

const reasoningText = (d) => typeof d.reasoning === 'string' ? d.reasoning
  : (d.reasoning_details ?? []).map((x) => x.text ?? x.summary ?? '').join('');

export async function* stream({ model, messages, think, signal }) {
  // Última barrera contra gastos: nunca se envía nada a un modelo de pago.
  if (!model.id.endsWith(':free')) throw new ChatError('Solo se permiten modelos gratuitos.', 'model');
  const send = (withReasoning) => fetch(`${API}/chat/completions`, {
    method: 'POST',
    signal,
    headers: { Authorization: `Bearer ${prefs.get('key')}`, 'Content-Type': 'application/json', 'X-Title': 'Abisal' },
    body: JSON.stringify({ model: model.id, messages, stream: true, ...(withReasoning ? { reasoning: { enabled: think } } : {}) }),
  });
  let r;
  try {
    r = await send(model.reasoning);
    if (r.status === 400 && model.reasoning) r = await send(false); // Algunos modelos no dejan apagar el razonamiento.
  } catch (e) {
    if (e.name === 'AbortError') return;
    throw new ChatError('No hay conexión con OpenRouter. Comprueba tu internet y reintenta.', 'network');
  }
  if (!r.ok) throw explain(r.status, await r.json().catch(() => null));

  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  let raw = '';
  let thought = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      buf += done ? '\n' : dec.decode(value, { stream: true });
      const lines = buf.split(/\r?\n/);
      buf = lines.pop();
      let changed = false;
      for (const line of lines) {
        if (!line.startsWith('data:')) continue; // Comentarios de espera del servidor.
        const data = line.slice(5).trim();
        if (data === '[DONE]') continue;
        let j;
        try { j = JSON.parse(data); } catch { continue; }
        if (j.error) throw explain(Number(j.error.code) || 500, j);
        const d = j.choices?.[0]?.delta;
        if (!d) continue;
        raw += d.content ?? '';
        thought += reasoningText(d);
        changed = true;
      }
      if (changed) { const s = splitThink(raw); yield { text: s.text, think: thought || s.think }; }
      if (done) return;
    }
  } catch (e) {
    if (e.name === 'AbortError') return;
    if (e instanceof ChatError) throw e;
    throw new ChatError('Se cortó la conexión a mitad de la respuesta.', 'network');
  }
}
