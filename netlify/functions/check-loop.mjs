import { runCheck, store } from '../../lib/shared.mjs';

// Función en segundo plano: revisa las alertas a los 15, 30 y 45 s de cada minuto.
// Solo se ejecuta una vez por minuto aunque alguien la llame más veces.
export default async () => {
  const s = store();
  const last = await s.get('config/loop', { type: 'json' }).catch(() => null);
  if (last && Date.now() - last.at < 50_000) return;
  await s.setJSON('config/loop', { at: Date.now() });
  for (let i = 0; i < 3; i++) {
    await new Promise((r) => setTimeout(r, 15_000));
    try { await runCheck(); } catch (e) { console.error('loop check', e.message); }
  }
};

export const config = { background: true, path: '/internal/check-loop' };
