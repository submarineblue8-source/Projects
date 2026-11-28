import { runCheck } from '../../lib/shared.mjs';

// Se ejecuta cada minuto (el mínimo de Netlify) y revisa dos veces en cada ejecución:
// así las alertas se comprueban aproximadamente cada 20-30 segundos, aunque cierres Chrome.
export default async () => {
  const t0 = Date.now();
  try { await runCheck(); } catch (e) { console.error('check 1', e.message); }
  const wait = Math.min(18000, 24000 - (Date.now() - t0));
  if (wait > 3000) {
    await new Promise((r) => setTimeout(r, wait));
    try { await runCheck(); } catch (e) { console.error('check 2', e.message); }
  }
};

export const config = { schedule: '* * * * *' };
