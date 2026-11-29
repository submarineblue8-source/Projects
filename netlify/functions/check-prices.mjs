import { runCheck } from '../../lib/shared.mjs';

// Cada minuto: revisa las alertas con precios de Kraken (CoinGecko si Kraken no tiene la moneda).
// Sin alertas activas termina al instante y casi no gasta créditos de Netlify.
export default async () => {
  try { await runCheck(); } catch (e) { console.error('check', e.message); }
};

export const config = { schedule: '* * * * *' };
