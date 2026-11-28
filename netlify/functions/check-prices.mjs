import { runCheck } from '../../lib/shared.mjs';

// Cada minuto (el mínimo de Netlify): revisa las alertas al momento y lanza check-loop,
// que vuelve a revisar a los 15, 30 y 45 segundos. Resultado: una revisión cada ~15 s.
export default async () => {
  try { await runCheck(); } catch (e) { console.error('check', e.message); }
  const site = globalThis.Netlify?.env?.get?.('URL') ?? process.env.URL;
  if (site) {
    try { await fetch(site + '/internal/check-loop', { method: 'POST' }); } catch (e) { console.error('loop', e.message); }
  }
};

export const config = { schedule: '* * * * *' };
