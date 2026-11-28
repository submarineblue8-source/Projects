import { runCheck, store } from '../../lib/shared.mjs';

// Función en segundo plano: durante casi todo el minuto revisa las alertas cada CHECK_EVERY_S
// segundos (5 por defecto) con precios de Kraken. La lanza check-prices cada minuto.
// Solo hay una a la vez aunque alguien la llame más veces.
const env = (k) => globalThis.Netlify?.env?.get?.(k) ?? process.env[k];

export default async () => {
  const s = store();
  const last = await s.get('config/loop', { type: 'json' }).catch(() => null);
  if (last && Date.now() - last.at < 50_000) return;
  const t0 = Date.now();
  await s.setJSON('config/loop', { at: t0 });
  const every = Math.max(2, Number(env('CHECK_EVERY_S')) || 5) * 1000;
  for (let t = every; t < 56_000; t += every) {
    const wait = t0 + t - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    try {
      const n = await runCheck();
      if (n === -1) return; // no hay alertas activas: no gastar
    } catch (e) { console.error('loop check', e.message); }
  }
};

export const config = { background: true, path: '/internal/check-loop' };
