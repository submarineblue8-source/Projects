/* Radar · cuentas de usuario (Supabase Auth) y suscripción (Stripe Payment Links).
   Sin dependencias: habla directamente con la API REST de Supabase Auth.
   La clave publicable está pensada para ir en la web; el plan del usuario lo escribe
   solo el servidor (función stripe-webhook con la clave secreta) en app_metadata,
   que el usuario no puede modificar. */
(function () {
  const SB = 'https://mvjduvunwhxegduggrzc.supabase.co';
  const KEY = 'sb_publishable_1T6qAzbQlM8q8KsVNWlCoA_cLmV33ji';
  const LS = 'radar-sesion', PEND = 'radar-compra', BACK = 'radar-volver';
  const RANK = {gratis: 0, pro: 1, elite: 2};
  const NEED = {top1000: 'pro', corto: 'pro', filtros: 'pro', datos: 'elite'};
  let ses = null, CFG = null, toastT = null;

  const get = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  const put = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const en = () => (document.documentElement.lang || 'es').startsWith('en');
  const T = (es, e) => en() ? e : es;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  function payload(tok) {
    try { return JSON.parse(decodeURIComponent(escape(atob(tok.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))))); } catch (e) { return {}; }
  }
  function setSes(s) {
    ses = s && s.access_token ? {access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at || (Math.floor(Date.now() / 1000) + (+s.expires_in || 3600))} : null;
    put(LS, ses); paint(); window.dispatchEvent(new CustomEvent('radar-cuenta'));
  }
  async function api(path, body, tok) {
    const h = {apikey: KEY, 'content-type': 'application/json'};
    if (tok) h.authorization = 'Bearer ' + tok;
    const r = await fetch(SB + '/auth/v1' + path, {method: body === undefined ? 'GET' : 'POST', headers: h, body: body === undefined ? undefined : JSON.stringify(body)});
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.msg || j.error_description || j.message || ('HTTP ' + r.status));
    return j;
  }
  async function refresh() {
    if (!ses || !ses.refresh_token) return null;
    try { setSes(await api('/token?grant_type=refresh_token', {refresh_token: ses.refresh_token})); }
    catch (e) { if (/invalid|not found|revoked|expired/i.test(e.message)) setSes(null); }
    return ses;
  }
  async function fresh() {
    if (ses && ses.expires_at - Date.now() / 1000 < 120) await refresh();
    return ses;
  }

  // ---------- estado ----------
  const user = () => ses ? payload(ses.access_token) : null;
  function plan() {
    const u = user(); if (!u) return 'gratis';
    const m = u.app_metadata || {}, p = m.plan;
    if (!RANK[p]) return 'gratis';
    if (m.plan_hasta && m.plan_hasta * 1000 < Date.now() - 3 * 864e5) return 'gratis';  // 3 días de margen por si el pago se retrasa
    return p;
  }
  const cobro = () => !!(CFG && CFG.cobro_activo);
  const can = f => !cobro() || RANK[plan()] >= RANK[NEED[f] || 'gratis'];

  // ---------- acciones ----------
  async function signIn(email) {
    put(BACK, location.hash && !/access_token|error=/.test(location.hash) ? location.hash : null);
    const to = location.origin + location.pathname;
    await api('/otp?redirect_to=' + encodeURIComponent(to), {email, create_user: true});
  }
  async function signOut() {
    const t = ses && ses.access_token; setSes(null);
    if (t) try { await api('/logout', {}, t); } catch (e) {}
  }
  function link(pl, per) {
    const u = CFG && CFG[pl] && CFG[pl][per === 'anual' ? 'anual' : 'mensual'];
    if (!u) return null;
    const me = user();
    const q = new URLSearchParams();
    if (me) { q.set('client_reference_id', me.sub); if (me.email) q.set('prefilled_email', me.email); }
    q.set('locale', en() ? 'en' : 'es');
    return u + (u.includes('?') ? '&' : '?') + q;
  }
  function buy(pl, per) {
    if (!CFG || !CFG[pl] || !CFG[pl][per === 'anual' ? 'anual' : 'mensual']) return toast(T('Los pagos se activan muy pronto.', 'Payments open very soon.'));
    if (!ses) { put(PEND, {pl, per}); return open('entrar', T('Crea tu cuenta (solo tu email) y te llevamos al pago.', 'Create your account (just your email) and we take you to checkout.')); }
    location.href = link(pl, per);
  }
  function portal() {
    const u = CFG && CFG.portal_clientes; if (!u) return toast(T('El portal de suscripción se activa con los pagos.', 'The subscription portal opens with payments.'));
    const me = user();
    location.href = u + (me && me.email ? (u.includes('?') ? '&' : '?') + 'prefilled_email=' + encodeURIComponent(me.email) : '');
  }

  // ---------- interfaz ----------
  const CSS = `.rx-ov{position:fixed;inset:0;background:rgba(10,16,14,.45);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px}
.rx-box{background:#fff;color:#15201B;border-radius:16px;max-width:400px;width:100%;padding:24px;box-shadow:0 20px 60px rgba(0,0,0,.25);font:15px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;position:relative}
.rx-box h2{font-size:20px;margin:0 0 6px;font-weight:700}.rx-box p{margin:0 0 14px;color:#4b5752}
.rx-box input{width:100%;box-sizing:border-box;font:inherit;padding:12px 14px;border:1px solid #cfd6d2;border-radius:10px;margin:0 0 10px;background:#fff;color:#15201B}
.rx-box input:focus{outline:2px solid #2350E6;outline-offset:1px}
.rx-b{display:block;width:100%;box-sizing:border-box;text-align:center;font:600 15px system-ui,sans-serif;padding:12px;border-radius:10px;border:1px solid #15201B;background:#15201B;color:#fff;cursor:pointer;text-decoration:none;margin-top:8px}
.rx-b.g{background:#fff;color:#15201B;border-color:#cfd6d2}.rx-b:disabled{opacity:.55;cursor:default}
.rx-x{position:absolute;top:10px;right:12px;border:0;background:none;font-size:22px;cursor:pointer;color:#4b5752;padding:6px}
.rx-pl{display:inline-block;font:600 12px system-ui,sans-serif;padding:2px 8px;border-radius:999px;background:#e6f2ec;color:#0F7A53}
.rx-pl.gratis{background:#eef0ee;color:#4b5752}.rx-pl.elite{background:#e8edfd;color:#2350E6}
.rx-m{font-size:13px;color:#6b7671;margin-top:12px}.rx-err{color:#BF3A2D;font-size:14px;margin:4px 0 8px}
.rx-t{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:#15201B;color:#fff;padding:12px 18px;border-radius:12px;z-index:10000;font:14px system-ui,sans-serif;max-width:90vw;box-shadow:0 8px 30px rgba(0,0,0,.25)}
.rx-acc{font:600 14px system-ui,sans-serif;white-space:nowrap;cursor:pointer;display:inline-flex;align-items:center;gap:6px}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]) .rx-box{background:#1b2420;color:#e9eeeb}:root:not([data-theme=light]) .rx-box p{color:#a9b4ae}:root:not([data-theme=light]) .rx-box input{background:#121916;color:#e9eeeb;border-color:#34413b}:root:not([data-theme=light]) .rx-b.g{background:#1b2420;color:#e9eeeb;border-color:#34413b}}
[data-theme=dark] .rx-box{background:#1b2420;color:#e9eeeb}[data-theme=dark] .rx-box p{color:#a9b4ae}[data-theme=dark] .rx-box input{background:#121916;color:#e9eeeb;border-color:#34413b}[data-theme=dark] .rx-b.g{background:#1b2420;color:#e9eeeb;border-color:#34413b}`;
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);

  function toast(msg, ms = 4500) {
    let t = document.querySelector('.rx-t'); if (!t) { t = document.createElement('div'); t.className = 'rx-t'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg; clearTimeout(toastT); toastT = setTimeout(() => t.remove(), ms);
  }
  const PN = p => ({gratis: T('Gratis', 'Free'), pro: 'Pro', elite: 'Elite'}[p]);
  function close() { const o = document.querySelector('.rx-ov'); if (o) o.remove(); }
  function open(view, note) {
    close();
    const o = document.createElement('div'); o.className = 'rx-ov';
    o.addEventListener('click', e => { if (e.target === o) close(); });
    const me = user(), pend = get(PEND);
    let h = `<div class="rx-box" role="dialog" aria-modal="true" aria-labelledby="rx-h"><button class="rx-x" aria-label="${T('Cerrar', 'Close')}" data-rx="close">×</button>`;
    if (view === 'cuenta' && me) {
      const p = plan();
      h += `<h2 id="rx-h">${T('Tu cuenta', 'Your account')}</h2><p>${esc(me.email)}</p>
        <p>${T('Plan', 'Plan')}: <span class="rx-pl ${p}">${PN(p)}</span>${me.app_metadata && me.app_metadata.plan_hasta && p !== 'gratis' ? ` · ${T('renueva el', 'renews on')} ${new Date(me.app_metadata.plan_hasta * 1000).toLocaleDateString(en() ? 'en-GB' : 'es-ES')}` : ''}</p>
        ${pend ? `<button class="rx-b" data-rx="seguir">${T('Continuar al pago', 'Continue to checkout')} · ${PN(pend.pl)}</button>` : ''}
        ${p === 'gratis' ? `<a class="rx-b${pend ? ' g' : ''}" href="/#planes">${T('Ver planes', 'See plans')}</a>` : `<button class="rx-b g" data-rx="portal">${T('Gestionar suscripción y facturas', 'Manage subscription and invoices')}</button>`}
        <button class="rx-b g" data-rx="salir">${T('Cerrar sesión', 'Sign out')}</button>`;
    } else if (view === 'enviado') {
      h += `<h2 id="rx-h">${T('Revisa tu correo', 'Check your email')}</h2><p>${T('Te hemos enviado un enlace para entrar. Ábrelo en este mismo dispositivo. Si no lo ves en unos minutos, mira en spam.', 'We sent you a sign-in link. Open it on this same device. If it is not there in a few minutes, check spam.')}</p><button class="rx-b g" data-rx="close">${T('Entendido', 'Got it')}</button>`;
    } else {
      h += `<h2 id="rx-h">${T('Entrar o crear cuenta', 'Sign in or create an account')}</h2><p>${note ? esc(note) : T('Sin contraseñas: te enviamos un enlace a tu email.', 'No passwords: we email you a sign-in link.')}</p>
        <form data-rx="form"><input type="email" name="email" required autocomplete="email" placeholder="${T('tu@email.com', 'you@email.com')}" aria-label="Email"><div class="rx-err" hidden></div>
        <button class="rx-b" type="submit">${T('Enviarme el enlace', 'Email me the link')}</button></form>
        <p class="rx-m">${T('Solo guardamos tu email y tu plan. Los pagos los gestiona Stripe: nunca vemos tu tarjeta.', 'We only store your email and plan. Payments are handled by Stripe: we never see your card.')}</p>`;
    }
    o.innerHTML = h + '</div>'; document.body.appendChild(o);
    const f = o.querySelector('form'); if (f) { const i = f.querySelector('input'); setTimeout(() => i.focus(), 30);
      f.addEventListener('submit', async e => {
        e.preventDefault(); const b = f.querySelector('button'), er = f.querySelector('.rx-err'); b.disabled = true; er.hidden = true;
        try { await signIn(i.value.trim()); open('enviado'); }
        catch (x) { er.hidden = false; er.textContent = /rate|seconds|too many/i.test(x.message) ? T('Has pedido varios enlaces seguidos. Espera un minuto y vuelve a intentarlo.', 'Too many links requested. Wait a minute and try again.') : T('No se pudo enviar el enlace. Revisa el email y vuelve a intentarlo.', 'Could not send the link. Check the email and try again.'); b.disabled = false; }
      }); }
    o.addEventListener('click', async e => {
      const a = e.target.closest('[data-rx]'); if (!a) return; const k = a.dataset.rx;
      if (k === 'close') close();
      else if (k === 'salir') { await signOut(); close(); toast(T('Sesión cerrada.', 'Signed out.')); }
      else if (k === 'portal') portal();
      else if (k === 'seguir') { const p = get(PEND); put(PEND, null); if (p) buy(p.pl, p.per); }
    });
    document.addEventListener('keydown', function k(e) { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', k); } });
  }
  function upsell(f) {
    const need = NEED[f] || 'pro';
    const what = {top1000: T('el top 1000 de acciones y cripto', 'the top 1000 stocks and crypto'), corto: T('el corto plazo (velas de 1 hora)', 'short term (1-hour candles)'), filtros: T('los filtros rápidos', 'quick filters'), datos: T('la descarga de datos', 'data downloads')}[f] || '';
    close();
    const o = document.createElement('div'); o.className = 'rx-ov'; o.addEventListener('click', e => { if (e.target === o || e.target.closest('[data-rx=close]')) close(); });
    o.innerHTML = `<div class="rx-box" role="dialog" aria-modal="true" aria-labelledby="rx-h"><button class="rx-x" aria-label="${T('Cerrar', 'Close')}" data-rx="close">×</button><h2 id="rx-h">${T('Disponible en', 'Available on')} ${PN(need)}</h2><p>${T('Para ver', 'To see')} ${what} ${T('necesitas el plan', 'you need the')} ${PN(need)}${en() ? ' plan' : ''}.</p><a class="rx-b" href="/#planes">${T('Ver planes', 'See plans')}</a>${ses ? '' : `<button class="rx-b g" data-rx2="in">${T('Ya tengo cuenta', 'I already have an account')}</button>`}</div>`;
    document.body.appendChild(o);
    const b = o.querySelector('[data-rx2]'); if (b) b.onclick = () => open('entrar');
  }
  function paint() {
    document.querySelectorAll('[data-cuenta]').forEach(b => {
      const me = user(), p = plan();
      const ic = '<svg class="rx-ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>';
      b.innerHTML = me ? `<span class="rx-acc">${ic}<span class="rx-lbl">${esc((me.email || '?').split('@')[0].slice(0, 12))}</span>${p !== 'gratis' ? ` <span class="rx-pl ${p}">${PN(p)}</span>` : ''}</span>` : `<span class="rx-acc">${ic}<span class="rx-lbl">${T('Entrar', 'Sign in')}</span></span>`;
      b.setAttribute('aria-label', me ? T('Tu cuenta', 'Your account') : T('Entrar o crear cuenta', 'Sign in or create an account'));
    });
  }
  document.addEventListener('click', e => { const b = e.target.closest('[data-cuenta]'); if (b) { e.preventDefault(); open(ses ? 'cuenta' : 'entrar'); } });

  // ---------- arranque ----------
  ses = get(LS);
  const hq = new URLSearchParams(location.hash.slice(1));
  if (hq.get('access_token')) {
    setSes({access_token: hq.get('access_token'), refresh_token: hq.get('refresh_token'), expires_in: hq.get('expires_in'), expires_at: +hq.get('expires_at') || 0});
    const back = get(BACK); put(BACK, null);
    history.replaceState(null, '', location.pathname + location.search + (back || ''));
    window.__rxNew = true;
  } else if (hq.get('error')) {
    history.replaceState(null, '', location.pathname + location.search);
    window.__rxErr = hq.get('error_code') || hq.get('error');
  }
  const qs = new URLSearchParams(location.search);
  const ready = fetch('/planes.json', {cache: 'no-store'}).then(r => r.ok ? r.json() : null).catch(() => null).then(j => { CFG = j; paint(); window.dispatchEvent(new CustomEvent('radar-cuenta')); return j; });

  window.RadarCuenta = {user, plan, can, cobro, buy, link, portal, open, upsell, signOut, fresh, ready, toast, paint, get session() { return ses; }};

  function boot() {
    paint();
    if (window.__rxErr) toast(/expired/i.test(window.__rxErr) ? T('El enlace ha caducado. Pide uno nuevo.', 'The link has expired. Request a new one.') : T('No se pudo entrar con ese enlace. Pide uno nuevo.', 'Could not sign in with that link. Request a new one.'), 7000);
    if (window.__rxNew) {
      const pend = get(PEND);
      if (pend) ready.then(() => open('cuenta')); else toast(T('Has entrado como ', 'Signed in as ') + ((user() || {}).email || ''));
    }
    if (qs.get('pago') === 'ok') {
      history.replaceState(null, '', location.pathname + location.hash);
      put(PEND, null);
      toast(T('Pago recibido. Activando tu plan…', 'Payment received. Activating your plan…'), 8000);
      let n = 0; const before = plan();
      (async function poll() {
        await refresh();
        if (plan() !== before && plan() !== 'gratis') return toast(T('Listo: tu plan ', 'Done: your ') + PN(plan()) + T(' está activo.', ' plan is active.'), 6000);
        if (++n < 12) setTimeout(poll, 5000);
        else toast(T('Tu pago está registrado; el plan puede tardar unos minutos. Si no aparece, escríbenos.', 'Your payment is recorded; the plan may take a few minutes. If it does not show up, contact us.'), 9000);
      })();
    }
    fresh();
    setInterval(fresh, 10 * 60 * 1000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
