/* Quantignus · cuentas de usuario (Supabase Auth) y suscripción (Stripe Payment Links).
   Sin dependencias: habla directamente con la API REST de Supabase Auth.
   La clave publicable está pensada para ir en la web; el plan del usuario lo escribe
   solo el servidor (función stripe-webhook con la clave secreta) en app_metadata,
   que el usuario no puede modificar. */
(function () {
  const SB = 'https://mvjduvunwhxegduggrzc.supabase.co';
  const KEY = 'sb_publishable_1T6qAzbQlM8q8KsVNWlCoA_cLmV33ji';
  const LS = 'radar-sesion', PEND = 'radar-compra', BACK = 'radar-volver';
  const RANK = {gratis: 0, pro: 1, elite: 2};
  // Qué plan hace falta para cada función (ver LIMITS para los números).
  const NEED = {top100: 'pro', top1000: 'elite', corto: 'pro', filtros: 'pro', pre: 'pro', rank: 'pro', rt: 'pro', datos: 'elite', estudios: 'elite', activo: 'pro'};
  const LIMITS = {
    gratis: {top: 20, alerts: 3, wl: 5},
    pro: {top: 100, alerts: 25, wl: 100},
    elite: {top: 1000, alerts: 100, wl: 500},
  };
  const PREV = 'qg-vista';  // administradores: ver la web como otro plan
  let ses = null, CFG = null, toastT = null, PROV = null;
  const PROVS = [
    ['google', 'Google', '<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>'],
    ['apple', 'Apple', '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16.4 12.6c0-2.6 2.1-3.8 2.2-3.9-1.2-1.8-3.1-2-3.7-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.3-.9-1.7 0-3.3 1-4.2 2.5-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.2 2.6 1.3-.1 1.8-.8 3.3-.8 1.6 0 2 .8 3.3.8 1.4 0 2.3-1.2 3.1-2.5 1-1.4 1.4-2.8 1.4-2.9-.1 0-2.7-1-2.7-4zM13.9 4.9c.7-.9 1.2-2 1-3.2-1 0-2.3.7-3 1.6-.7.8-1.2 2-1.1 3.1 1.2.1 2.3-.6 3.1-1.5z"/></svg>'],
    ['azure', 'Microsoft', '<svg width="18" height="18" viewBox="0 0 23 23" aria-hidden="true"><path fill="#f35325" d="M1 1h10v10H1z"/><path fill="#81bc06" d="M12 1h10v10H12z"/><path fill="#05a6f0" d="M1 12h10v10H1z"/><path fill="#ffba08" d="M12 12h10v10H12z"/></svg>'],
  ];

  const get = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  const put = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const en = () => true;  // la web es solo en inglés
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
  const isAdmin = () => ((user() || {}).app_metadata || {}).role === 'admin';
  function plan() {
    const u = user(); if (!u) return 'gratis';
    const m = u.app_metadata || {};
    if (m.role === 'admin') { const v = get(PREV); return RANK[v] != null ? v : 'elite'; }
    const p = m.plan;
    if (!RANK[p]) return 'gratis';
    if (m.plan_hasta && m.plan_hasta * 1000 < Date.now() - 3 * 864e5) return 'gratis';  // 3 días de margen por si el pago se retrasa
    return p;
  }
  const cobro = () => !!(CFG && (CFG.limites_activos || CFG.cobro_activo));
  const can = f => !cobro() || RANK[plan()] >= RANK[NEED[f] || 'gratis'];
  const limits = () => cobro() ? LIMITS[plan()] : LIMITS.elite;

  // ---------- acciones ----------
  async function signIn(email) {
    put(BACK, location.hash && !/access_token|error=/.test(location.hash) ? location.hash : null);
    const to = location.origin + location.pathname;
    await api('/otp?redirect_to=' + encodeURIComponent(to), {email, create_user: true});
  }
  function oauth(p) {
    put(BACK, location.hash && !/access_token|error=/.test(location.hash) ? location.hash : null);
    location.href = SB + '/auth/v1/authorize?provider=' + p + '&redirect_to=' + encodeURIComponent(location.origin + location.pathname) + (p === 'azure' ? '&scopes=email' : '');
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
    if (!CFG || !CFG[pl] || !CFG[pl][per === 'anual' ? 'anual' : 'mensual']) return waitlist(pl, per);
    if (!ses) { put(PEND, {pl, per}); return open('entrar', T('Crea tu cuenta (solo tu email) y te llevamos al pago.', 'Create your account (just your email) and we take you to checkout.')); }
    location.href = link(pl, per);
  }
  function portal() {
    const u = CFG && CFG.portal_clientes; if (!u) return toast(T('El portal de suscripción se activa con los pagos.', 'The subscription portal opens with payments.'));
    const me = user();
    location.href = u + (me && me.email ? (u.includes('?') ? '&' : '?') + 'prefilled_email=' + encodeURIComponent(me.email) : '');
  }

  // ---------- interfaz ----------
  const CSS = `.rx-ov{position:fixed;inset:0;background:rgba(2,4,8,.72);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px}
.rx-box{background:#0B0F16;color:#E6EBF2;border:1px solid #1F2838;border-radius:18px;max-width:400px;width:100%;padding:26px 24px 22px;box-shadow:0 0 0 1px rgba(46,230,214,.08),0 24px 80px rgba(0,0,0,.6),0 0 60px rgba(20,184,166,.08);font:15px/1.45 Geist,system-ui,-apple-system,"Segoe UI",sans-serif;position:relative}
.rx-box h2{font-size:21px;margin:0 0 6px;font-weight:650;letter-spacing:-.01em}.rx-box p{margin:0 0 16px;color:#8F9AAD}.rx-box p b{color:#E6EBF2}
.rx-box input{width:100%;box-sizing:border-box;font:inherit;padding:13px 14px;border:1px solid #263041;border-radius:12px;margin:0 0 10px;background:#060910;color:#E6EBF2}
.rx-box input:focus{outline:none;border-color:#2EE6D6;box-shadow:0 0 0 3px rgba(46,230,214,.18)}
.rx-b{display:block;width:100%;box-sizing:border-box;text-align:center;font:600 15px Geist,system-ui,sans-serif;padding:13px;border-radius:12px;border:0;background:linear-gradient(90deg,#12C9B8,#2EE6D6 50%,#7FF5EA);color:#041014;cursor:pointer;text-decoration:none;margin-top:8px}
.rx-b:hover{filter:brightness(1.08)}.rx-b:focus-visible{outline:2px solid #fff;outline-offset:2px}
.rx-b.g{background:#111724;color:#E6EBF2;border:1px solid #263041}.rx-b.g:hover{border-color:#3a4760;filter:none}.rx-b:disabled{opacity:.55;cursor:default}
.rx-box a{color:#2EE6D6}.rx-x{position:absolute;top:10px;right:12px;border:0;background:none;font-size:22px;cursor:pointer;color:#8F9AAD;padding:6px}
.rx-pl{display:inline-block;font:600 12px Geist,system-ui,sans-serif;padding:2px 8px;border-radius:999px;background:rgba(46,230,214,.12);color:#2EE6D6}
.rx-pl.gratis{background:#161d29;color:#8F9AAD}.rx-pl.elite{background:rgba(20,184,166,.15);color:#7FF5EA}
.rx-m{font-size:13px;color:#7D889B;margin-top:14px}.rx-err{color:#FF5C7A;font-size:14px;margin:4px 0 8px}
.rx-t{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:#0F1520;color:#E6EBF2;border:1px solid #263041;padding:12px 18px;border-radius:12px;z-index:10000;font:14px Geist,system-ui,sans-serif;max-width:90vw;box-shadow:0 10px 40px rgba(0,0,0,.5)}
.rx-o{display:flex;align-items:center;justify-content:center;gap:10px}.rx-o svg{flex:none}
.rx-or{display:flex;align-items:center;gap:10px;margin:16px 0 12px;color:#6F7A8D;font-size:13px}.rx-or:before,.rx-or:after{content:"";flex:1;height:1px;background:#1F2838}
.rx-acc{font:600 14px Geist,system-ui,sans-serif;white-space:nowrap;cursor:pointer;display:inline-flex;align-items:center;gap:6px}`;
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
        ${p === 'gratis' ? `<a class="rx-b${pend ? ' g' : ''}" href="/#pricing">${T('Ver planes', 'See plans')}</a>` : `<button class="rx-b g" data-rx="portal">${T('Gestionar suscripción y facturas', 'Manage subscription and invoices')}</button>`}
        ${isAdmin() ? `<p class="rx-m" style="margin-top:16px">Admin · view the site as:</p><div style="display:flex;gap:6px">${['gratis', 'pro', 'elite'].map(v => `<button class="rx-b ${plan() === v ? '' : 'g'}" style="margin:0;padding:9px" data-rx="v-${v}">${PN(v)}</button>`).join('')}</div>` : ''}
        <button class="rx-b g" data-rx="salir">${T('Cerrar sesión', 'Sign out')}</button>`;
    } else if (view === 'enviado') {
      h += `<h2 id="rx-h">${T('Revisa tu correo', 'Check your email')}</h2><p>${T('Te hemos enviado un correo a', 'We sent an email to')} <b>${esc(note || '')}</b>. ${T('Pulsa el enlace en este mismo dispositivo o escribe aquí el código de 6 dígitos si aparece. Si no lo ves, mira en spam.', 'Tap the link in it on this same device, or type the 6-digit code here if it shows one. If you can\'t find it, check spam.')}</p>
        <form data-rx="code"><input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,8}" maxlength="8" required placeholder="123456" aria-label="${T('Código', 'Code')}" style="font-size:22px;letter-spacing:.3em;text-align:center"><div class="rx-err" hidden></div>
        <button class="rx-b" type="submit">${T('Verificar y entrar', 'Verify and sign in')}</button></form>
        <p class="rx-m">${T('También puedes pulsar el enlace del correo en este mismo dispositivo.', 'You can also tap the link in the email on this same device.')} <a href="#" data-rx="otra">${T('Usar otro email', 'Use another email')}</a></p>`;
    } else {
      const pv = PROVS.filter(([k]) => PROV && PROV[k]);
      h += `<h2 id="rx-h">${T('Entrar o crear cuenta', 'Sign in or create an account')}</h2><p>${note ? esc(note) : (pv.length ? T('Elige cómo quieres entrar. Sin contraseñas.', 'Choose how to sign in. No passwords.') : T('Sin contraseñas: te enviamos un código a tu email.', 'No passwords: we email you a sign-in code.'))}</p>
        ${pv.map(([k, n, ic]) => `<button class="rx-b g rx-o" data-rx="o-${k}">${ic}<span>${T('Continuar con', 'Continue with')} ${n}</span></button>`).join('')}
        ${pv.length ? `<div class="rx-or"><span>${T('o con tu email', 'or with your email')}</span></div>` : ''}
        <form data-rx="form"><input type="email" name="email" required autocomplete="email" placeholder="${T('tu@email.com', 'you@email.com')}" aria-label="Email"><div class="rx-err" hidden></div>
        <button class="rx-b" type="submit">${T('Enviarme el código', 'Email me a code')}</button></form>
        <p class="rx-m">${T('Solo guardamos tu email y tu plan. Los pagos los gestiona Stripe: nunca vemos tu tarjeta.', 'We only store your email and plan. Payments are handled by Stripe: we never see your card.')}</p>`;
    }
    o.innerHTML = h + '</div>'; document.body.appendChild(o);
    const fc = o.querySelector('form[data-rx=code]'); if (fc) { const ci = fc.querySelector('input'); setTimeout(() => ci.focus(), 30);
      fc.addEventListener('submit', async e => {
        e.preventDefault(); const b = fc.querySelector('button'), er = fc.querySelector('.rx-err'); b.disabled = true; er.hidden = true;
        try {
          setSes(await api('/verify', {type: 'email', email: note, token: ci.value.replace(/\D/g, '')}));
          close(); const pend = get(PEND);
          if (pend) open('cuenta'); else toast(T('Has entrado como ', 'Signed in as ') + note);
        } catch (x) { er.hidden = false; er.textContent = /expired|invalid/i.test(x.message) ? T('Código incorrecto o caducado. Revísalo o pide uno nuevo.', 'Wrong or expired code. Check it or request a new one.') : T('No se pudo verificar. Inténtalo de nuevo.', 'Could not verify. Try again.'); b.disabled = false; ci.select(); }
      }); }
    const f = o.querySelector('form[data-rx=form]'); if (f) { const i = f.querySelector('input'); setTimeout(() => i.focus(), 30);
      f.addEventListener('submit', async e => {
        e.preventDefault(); const b = f.querySelector('button'), er = f.querySelector('.rx-err'); b.disabled = true; er.hidden = true;
        try { await signIn(i.value.trim()); open('enviado', i.value.trim()); }
        catch (x) { er.hidden = false; er.textContent = /rate|seconds|too many/i.test(x.message) ? T('Has pedido varios enlaces seguidos. Espera un minuto y vuelve a intentarlo.', 'Too many links requested. Wait a minute and try again.') : T('No se pudo enviar el enlace. Revisa el email y vuelve a intentarlo.', 'Could not send the link. Check the email and try again.'); b.disabled = false; }
      }); }
    o.addEventListener('click', async e => {
      const a = e.target.closest('[data-rx]'); if (!a) return; const k = a.dataset.rx;
      if (k === 'close') close();
      else if (k === 'salir') { await signOut(); close(); toast(T('Sesión cerrada.', 'Signed out.')); }
      else if (k === 'portal') portal();
      else if (k === 'otra') { e.preventDefault(); open('entrar'); }
      else if (k.startsWith('v-')) { put(PREV, k.slice(2)); paint(); window.dispatchEvent(new CustomEvent('radar-cuenta')); open('cuenta'); }
      else if (k.startsWith('o-')) oauth(k.slice(2));
      else if (k === 'seguir') { const p = get(PEND); put(PEND, null); if (p) buy(p.pl, p.per); }
    });
    document.addEventListener('keydown', function k(e) { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', k); } });
  }
  // ---------- lista de espera (mientras los pagos no estén activos) ----------
  // Se guarda en Supabase (tabla lista_espera): la web solo puede añadir filas, nunca leerlas.
  function waitlist(pl, per) {
    close();
    const me = user(), o = document.createElement('div'); o.className = 'rx-ov';
    o.innerHTML = `<div class="rx-box" role="dialog" aria-modal="true" aria-labelledby="rx-h"><button class="rx-x" aria-label="Close" data-rx="close">×</button>
      <h2 id="rx-h">${PN(pl)} opens soon</h2><p>Leave your email and we'll write to you once, when it launches.</p>
      <form><input type="email" name="email" required maxlength="254" autocomplete="email" placeholder="you@email.com" aria-label="Email" value="${esc(me && me.email)}"><div class="rx-err" hidden></div>
      <button class="rx-b" type="submit">Tell me when ${PN(pl)} opens</button></form>
      <p class="rx-m">We use your email only for this and delete it on request. <a href="/legal.html#privacy">Privacy</a></p></div>`;
    o.addEventListener('click', e => { if (e.target === o || e.target.closest('[data-rx=close]')) close(); });
    document.body.appendChild(o);
    const f = o.querySelector('form'), i = f.querySelector('input'), er = f.querySelector('.rx-err'), b = f.querySelector('button');
    setTimeout(() => i.focus(), 30);
    f.addEventListener('submit', async e => {
      e.preventDefault(); b.disabled = true; er.hidden = true;
      let r = null;
      try { r = await fetch(SB + '/rest/v1/lista_espera', {method: 'POST', headers: {apikey: KEY, 'content-type': 'application/json', prefer: 'return=minimal'}, body: JSON.stringify({email: i.value.trim().toLowerCase(), plan: pl, periodo: per === 'mensual' ? 'mensual' : 'anual'})}); } catch (x) {}
      if (r && (r.ok || r.status === 409)) {
        o.querySelector('.rx-box').innerHTML = `<button class="rx-x" aria-label="Close" data-rx="close">×</button><h2 id="rx-h">You're on the list</h2><p>We'll email <b>${esc(i.value.trim())}</b> when ${PN(pl)} opens. The free plan is ready now.</p><a class="rx-b" href="/app">Open the app, free</a>`;
      } else { er.hidden = false; er.textContent = r && r.status === 400 ? 'That email doesn\'t look right. Check it and try again.' : 'We couldn\'t save it. Try again in a moment.'; b.disabled = false; }
    });
  }
  // Aviso de plan: qué se abre, con cifras reales de este momento (portada.json) cuando las hay
  let NOW = null;
  const nowData = () => NOW ||= fetch('https://raw.githubusercontent.com/submarineblue8-source/Projects/vivo/portada.json').then(r => r.ok ? r.json() : null).catch(() => null);
  const GIVES = {pro: ['Top 100 stocks and top 100 cryptocurrencies', 'One-tap filters: oversold, at support, divergences', '1-hour to 12-hour signals, pre-market and ranking', '25 Telegram alerts'],
    elite: ['Every US-listed stock and ~600 cryptocurrencies', 'Filters over the whole market', 'Data downloads and special studies', '100 Telegram alerts']};
  async function upsell(f) {
    let need = NEED[f] || 'pro'; if ((f === 'alerts' || f === 'wl') && plan() === 'pro') need = 'elite';
    const t = {top100: 'The top 100 is on Pro', top1000: 'The full market is on Elite', activo: 'This asset is on Pro', corto: 'Short-term signals are on Pro', filtros: 'Filters are on Pro', pre: 'Pre-market is on Pro', rank: 'The ranking is on Pro',
      rt: 'Second-by-second prices are on Pro', datos: 'Data downloads are on Elite', estudios: 'Special studies are on Elite', alerts: `More alerts come with ${PN(need)}`, wl: `A longer watchlist comes with ${PN(need)}`}[f] || `Available on ${PN(need)}`;
    close();
    const o = document.createElement('div'); o.className = 'rx-ov'; o.addEventListener('click', e => { if (e.target === o || e.target.closest('[data-rx=close]')) close(); });
    const open_ = !!(CFG && CFG[need] && (CFG[need].anual || CFG[need].mensual));
    o.innerHTML = `<div class="rx-box" role="dialog" aria-modal="true" aria-labelledby="rx-h"><button class="rx-x" aria-label="Close" data-rx="close">×</button><h2 id="rx-h">${t}</h2><p id="rx-now">With ${PN(need)} you get:</p>
      <ul style="list-style:none;margin:0 0 18px;padding:0;display:grid;gap:9px">${GIVES[need].map(x => `<li style="display:flex;gap:10px"><b style="color:#2EE6D6">✓</b><span>${x}</span></li>`).join('')}</ul>
      <button class="rx-b" data-rx2="go">${open_ ? `Get ${PN(need)}` : `Join the ${PN(need)} waitlist`}</button><a class="rx-b g" href="/#pricing">Compare plans</a>${ses ? '' : `<p class="rx-m">Already have an account? <a href="#" data-rx2="in">Sign in</a></p>`}</div>`;
    document.body.appendChild(o);
    o.querySelector('[data-rx2=go]').onclick = () => { if (open_) location.href = '/#pricing'; else waitlist(need, 'anual'); };
    const b = o.querySelector('[data-rx2=in]'); if (b) b.onclick = e => { e.preventDefault(); open('entrar'); };
    const j = await nowData(), el = o.querySelector('#rx-now');
    if (j && el && need === 'elite') el.innerHTML = `Right now <b>${j.hoy.sobreventa.acciones.n.toLocaleString('en-US')}</b> US stocks are oversold and <b>${j.hoy.maximos.acciones.n.toLocaleString('en-US')}</b> are near their 1-year high. With Elite you get:`;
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
  fetch(SB + '/auth/v1/settings', {headers: {apikey: KEY}}).then(r => r.ok ? r.json() : null).then(j => { PROV = (j && j.external) || null; }).catch(() => {});
  const ready = fetch('/planes.json', {cache: 'no-store'}).then(r => r.ok ? r.json() : null).catch(() => null).then(j => { CFG = j; paint(); window.dispatchEvent(new CustomEvent('radar-cuenta')); return j; });

  window.RadarCuenta = {user, plan, can, cobro, limits, isAdmin, LIMITS, buy, waitlist, nowData, link, portal, open, upsell, signOut, fresh, ready, toast, paint, get session() { return ses; }};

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
