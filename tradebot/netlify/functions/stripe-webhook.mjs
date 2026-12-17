// Radar · webhook de Stripe → plan del usuario en Supabase.
// Variables de entorno (Netlify → Environment variables, marcadas como secretas):
//   STRIPE_WEBHOOK_SECRET  whsec_…  (Stripe → Developers → Webhooks → tu endpoint → Signing secret)
//   STRIPE_SECRET_KEY      rk_live_… clave restringida: Customers (escritura), Subscriptions, Products y Checkout Sessions (lectura)
//   SUPABASE_SECRET_KEY    sb_secret_…
// El plan se guarda en app_metadata del usuario: solo el servidor puede escribirlo.
import crypto from 'node:crypto';

const SB = 'https://mvjduvunwhxegduggrzc.supabase.co';
const env = k => (globalThis.Netlify?.env?.get(k)) ?? process.env[k];
const ACTIVE = new Set(['active', 'trialing', 'past_due']);

function verify(raw, header, secret) {
  if (!header || !secret) return false;
  const parts = Object.fromEntries(header.split(',').map(x => x.split('=')).map(([k, ...v]) => [k, v.join('=')]));
  const t = +parts.t; if (!t || Math.abs(Date.now() / 1000 - t) > 300) return false;
  const want = crypto.createHmac('sha256', secret).update(`${t}.${raw}`).digest('hex');
  return header.split(',').filter(x => x.startsWith('v1=')).some(x => {
    const got = Buffer.from(x.slice(3), 'hex'), w = Buffer.from(want, 'hex');
    return got.length === w.length && crypto.timingSafeEqual(got, w);
  });
}

async function stripe(path, form) {
  const r = await fetch('https://api.stripe.com/v1' + path, {
    method: form ? 'POST' : 'GET',
    headers: {authorization: 'Bearer ' + env('STRIPE_SECRET_KEY'), ...(form ? {'content-type': 'application/x-www-form-urlencoded'} : {})},
    body: form ? new URLSearchParams(form) : undefined,
  });
  const j = await r.json();
  if (!r.ok) throw new Error('Stripe ' + r.status + ': ' + (j.error?.message || ''));
  return j;
}

async function setPlan(uid, data) {
  const r = await fetch(`${SB}/auth/v1/admin/users/${encodeURIComponent(uid)}`, {
    method: 'PUT',
    headers: {apikey: env('SUPABASE_SECRET_KEY'), 'content-type': 'application/json'},
    body: JSON.stringify({app_metadata: data}),
  });
  if (!r.ok) throw new Error('Supabase ' + r.status + ': ' + (await r.text()).slice(0, 200));
}

async function apply(uid, subId, customer) {
  const sub = await stripe(`/subscriptions/${subId}?expand[]=items.data.price.product`);
  const item = sub.items?.data?.[0] || {};
  const prod = item.price?.product || {};
  const name = `${prod.metadata?.plan || ''} ${prod.name || ''}`.toLowerCase();
  const tier = name.includes('elite') ? 'elite' : 'pro';
  const live = ACTIVE.has(sub.status);
  const until = sub.current_period_end || item.current_period_end || null;
  await setPlan(uid, {plan: live ? tier : 'gratis', plan_hasta: live ? until : null, stripe_customer: customer || sub.customer, stripe_estado: sub.status, cancela_al_final: !!sub.cancel_at_period_end});
  return `${uid} → ${live ? tier : 'gratis'} (${sub.status})`;
}

export default async (req) => {
  if (req.method !== 'POST') return new Response('ok');
  const raw = await req.text();
  if (!verify(raw, req.headers.get('stripe-signature'), env('STRIPE_WEBHOOK_SECRET'))) return new Response('firma no válida', {status: 400});
  const ev = JSON.parse(raw), o = ev.data?.object || {};
  try {
    let msg = 'ignorado';
    if (ev.type === 'checkout.session.completed' && o.mode === 'subscription') {
      const uid = o.client_reference_id;
      if (!uid) msg = 'pago sin cuenta asociada (client_reference_id vacío): revisar a mano';
      else {
        await stripe(`/customers/${o.customer}`, {'metadata[supabase_uid]': uid});
        msg = await apply(uid, o.subscription, o.customer);
      }
    } else if (ev.type.startsWith('customer.subscription.')) {
      const c = await stripe(`/customers/${o.customer}`);
      const uid = c.metadata?.supabase_uid;
      msg = uid ? await apply(uid, o.id, o.customer) : 'suscripción sin usuario todavía (llegará con checkout.session.completed)';
    }
    console.log(ev.type, msg);
    return new Response(JSON.stringify({ok: true, msg}), {headers: {'content-type': 'application/json'}});
  } catch (e) {
    console.error(ev.type, e.message);
    return new Response(JSON.stringify({ok: false}), {status: 500});  // Stripe reintenta
  }
};

export const config = {path: '/api/stripe-webhook'};
