// Conversaciones en IndexedDB y ajustes en localStorage: todo se queda en este navegador.
let db;
const memory = new Map(); // Respaldo si el navegador bloquea IndexedDB (modo privado).

function open() {
  db ??= new Promise((resolve) => {
    try {
      const r = indexedDB.open('abisal', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('chats', { keyPath: 'id' });
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
  return db;
}

async function run(mode, fn) {
  const d = await open();
  if (!d) return undefined;
  return new Promise((resolve, reject) => {
    const tx = d.transaction('chats', mode);
    const req = fn(tx.objectStore('chats'));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const chats = {
  async all() {
    const list = (await run('readonly', (s) => s.getAll())) ?? [...memory.values()];
    return list.sort((a, b) => b.updated - a.updated);
  },
  async save(chat) { memory.set(chat.id, chat); await run('readwrite', (s) => s.put(chat)); },
  async remove(id) { memory.delete(id); await run('readwrite', (s) => s.delete(id)); },
  async clear() { memory.clear(); await run('readwrite', (s) => s.clear()); },
};

const temp = {};
export const prefs = {
  get(k, fallback = null) {
    try { const v = localStorage.getItem(`abisal:${k}`); return v === null ? temp[k] ?? fallback : JSON.parse(v); } catch { return temp[k] ?? fallback; }
  },
  set(k, v) { temp[k] = v; try { localStorage.setItem(`abisal:${k}`, JSON.stringify(v)); } catch { /* sin almacenamiento */ } },
  del(k) { delete temp[k]; try { localStorage.removeItem(`abisal:${k}`); } catch { /* sin almacenamiento */ } },
};
