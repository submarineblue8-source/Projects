"""Alertas por Telegram.

Funciona sin servidor: en cada actualización en vivo (cada 15 minutos) el bot de GitHub
1. lee los mensajes nuevos que los usuarios han enviado al bot de Telegram (getUpdates),
2. da de alta o de baja sus alertas,
3. comprueba todas las alertas con los datos recién calculados y avisa por Telegram.

Para activarlo basta con crear un bot con @BotFather y guardar su clave como secreto
TELEGRAM_BOT_TOKEN en GitHub (Settings → Secrets and variables → Actions). Sin esa clave no hace nada.

Las alertas de los usuarios (incluido su identificador de chat) se guardan CIFRADAS con una clave
derivada del token en data/alertas.enc, que viaja en la rama «vivo»: nadie sin el token puede leerlas.

Tipos de alerta (código usado en los enlaces t.me/<bot>?start=…):
  pa / pb  precio por encima / por debajo de un valor
  ra / rb  RSI(14) diario por encima / por debajo de un valor
  so / re  el precio llega a un soporte / a una resistencia (a menos de medio rango diario)
  dv       aparece una divergencia alcista (1 h, 4 h, 12 h o diaria)
  db       aparece una divergencia bajista
  se       aparece una señal con ventaja estadística (alcista o bajista)
"""
import base64
import datetime as dt
import hashlib
import html
import json
import os
import re
import time

from . import config

TOKEN = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
STATE = config.DATA_DIR / "alertas.enc"
WEB = config.ROOT / "web" / "data"
SITE = "https://radar-probabilidades.netlify.app"
MAX_ALERTAS = 25
TIPOS = {
    "pa": "el precio sube por encima de", "pb": "el precio baja por debajo de",
    "ra": "el RSI(14) diario sube por encima de", "rb": "el RSI(14) diario baja por debajo de",
    "so": "el precio llega a un soporte", "re": "el precio llega a una resistencia",
    "dv": "aparece una divergencia alcista", "db": "aparece una divergencia bajista",
    "se": "aparece una señal con ventaja estadística",
}
TIPOS_EN = {
    "pa": "price rises above", "pb": "price falls below",
    "ra": "daily RSI(14) rises above", "rb": "daily RSI(14) falls below",
    "so": "price reaches a support", "re": "price reaches a resistance",
    "dv": "a bullish divergence appears", "db": "a bearish divergence appears",
    "se": "a statistically proven signal appears",
}
CMDS = {
    "es": [("alertas", "Ver tus alertas"), ("alerta", "Crear una alerta: /alerta BTC precio < 58000"), ("borrar", "Borrar una alerta: /borrar 2"), ("ayuda", "Cómo funciona"), ("stop", "Dejar de recibir alertas")],
    "en": [("alerts", "See your alerts"), ("alert", "Create an alert: /alert BTC price < 58000"), ("delete", "Delete an alert: /delete 2"), ("help", "How it works"), ("stop", "Stop receiving alerts")],
}
DIV = {"dv": ["div_alcista_rsi", "div_alcista_macd", "div_alcista_4h", "div_alcista_12h"],
       "db": ["div_bajista_rsi", "div_bajista_macd", "div_bajista_4h", "div_bajista_12h"]}
AYUDA = (
    "<b>Quantignus · alertas</b>\n\n"
    "La forma más fácil: en la web abre un activo y pulsa <b>🔔 Create alert</b>.\n\n"
    "También puedes escribir aquí:\n"
    "<code>/alerta BTC precio &lt; 58000</code>\n"
    "<code>/alerta NVDA rsi &lt; 30</code>\n"
    "<code>/alerta ETH soporte</code> · <code>/alerta SOL resistencia</code>\n"
    "<code>/alerta BTC divergencia</code> · <code>/alerta AAPL señal</code>\n\n"
    "<code>/alertas</code> ver tus alertas · <code>/borrar 2</code> borrar la nº 2 · <code>/borrar todas</code>\n\n"
    "Las alertas se comprueban cada 15 minutos. Es información técnica, no una recomendación de inversión."
)
HELP = (
    "<b>Quantignus · alerts</b>\n\n"
    "The easiest way: on the website open an asset and tap <b>🔔 Create alert</b>.\n\n"
    "You can also type here:\n"
    "<code>/alert BTC price &lt; 58000</code>\n"
    "<code>/alert NVDA rsi &lt; 30</code>\n"
    "<code>/alert ETH support</code> · <code>/alert SOL resistance</code>\n"
    "<code>/alert BTC divergence</code> · <code>/alert AAPL signal</code>\n\n"
    "<code>/alerts</code> see your alerts · <code>/delete 2</code> delete no. 2 · <code>/delete all</code>\n\n"
    "Alerts are checked every 15 minutes. This is technical information, not investment advice."
)


def L(lang, es, en):
    return en if lang == "en" else es


# ---------------------------------------------------------------- estado cifrado
def _fernet():
    from cryptography.fernet import Fernet
    return Fernet(base64.urlsafe_b64encode(hashlib.sha256(("radar-alertas|" + TOKEN).encode()).digest()))


def load():
    try:
        return json.loads(_fernet().decrypt(STATE.read_bytes()))
    except Exception:
        return {"offset": 0, "chats": {}}


def save(st):
    STATE.parent.mkdir(parents=True, exist_ok=True)
    STATE.write_bytes(_fernet().encrypt(json.dumps(st, separators=(",", ":")).encode()))


# ---------------------------------------------------------------- Telegram
def _api(method, **params):
    import requests
    r = requests.post(f"https://api.telegram.org/bot{TOKEN}/{method}", json=params, timeout=(params.get("timeout") or 0) + 30)
    js = r.json()
    if not js.get("ok"):
        raise RuntimeError(js.get("description", "error de Telegram"))
    return js["result"]


def send(chat, text):
    try:
        _api("sendMessage", chat_id=chat, text=text, parse_mode="HTML", disable_web_page_preview=True)
        return True
    except Exception as e:
        print(f"  Telegram: no se pudo enviar ({e})")
        return False


# ---------------------------------------------------------------- datos
def _assets():
    out = {}
    for f in ("latest.json", "latest_1h.json", "ampliado.json", "resto.json"):
        try:
            js = json.loads((WEB / f).read_text())
        except Exception:
            continue
        for a in js["assets"]:
            k = (a["clase"], a["symbol"])
            d = out.setdefault(k, {"a": None, "sig": set()})
            if f in ("latest.json", "ampliado.json", "resto.json") and not d["a"]:
                d["a"] = a
            d["sig"].update(a.get("signals") or [])
        if f in ("latest.json", "ampliado.json", "resto.json"):
            for o in js.get("opportunities", []):
                k = (o.get("clase"), o.get("activo"))
                if k in out and o.get("nota") in ("Validada", "Prometedora"):
                    out[k].setdefault("edge", []).append(o)
    return out


def _find(assets, text):
    t = text.strip().upper().replace("/", "")
    for (c, s), d in assets.items():
        if s.upper() == t and d["a"]:
            return c, s
    for (c, s), d in assets.items():
        if d["a"] and (d["a"].get("name") or "").upper() == t:
            return c, s
    return None


def _num(x):
    return float(str(x).replace("p", ".").replace(",", ".").replace("_", ""))


def _fmt(v, lang="es"):
    v = float(v)
    s = f"{v:,.0f}" if v >= 1000 else f"{v:,.2f}" if v >= 1 else f"{v:.6g}"
    return s if lang == "en" else s.replace(",", " ").replace(".", ",").replace(" ", ".")


def describe(al, lang="es"):
    t = (TIPOS_EN if lang == "en" else TIPOS)[al["t"]]
    v = f" {_fmt(al['v'], lang)}" if al["t"] in ("pa", "pb") else f" {al['v']:g}" if al["t"] in ("ra", "rb") else ""
    return f"<b>{html.escape(al['s'])}</b>: {t}{v}"


# ---------------------------------------------------------------- comandos
def _parse_start(payload, assets):
    """t.me/<bot>?start=c_BTC__pb_58000 → alerta. Clase: c (cripto) o s (acciones)."""
    m = re.match(r"^([cs])_([A-Za-z0-9\-]{1,15})__(pa|pb|ra|rb|so|re|dv|db|se)(?:_([0-9p]+))?$", payload or "")
    if not m:
        return None
    c = "cripto" if m.group(1) == "c" else "acciones"
    s = m.group(2).upper()
    if (c, s) not in assets:
        return None
    al = {"c": c, "s": s, "t": m.group(3)}
    if al["t"] in ("pa", "pb", "ra", "rb"):
        if not m.group(4):
            return None
        al["v"] = _num(m.group(4))
    return al


def _parse_text(text, assets, lang="es"):
    m = re.match(r"^/alerta?(?:@\w+)?\s+(\S+)\s+(.+)$", text.strip(), re.I)
    if not m:
        return None, L(lang, "Formato: <code>/alerta BTC precio &lt; 58000</code> (escribe /ayuda para ver más).", "Format: <code>/alert BTC price &lt; 58000</code> (type /help for more).")
    k = _find(assets, m.group(1))
    if not k:
        return None, L(lang, f"No encuentro «{html.escape(m.group(1))}» en Quantignus.", f"I can't find “{html.escape(m.group(1))}” on Quantignus.")
    rest = m.group(2).lower().strip()
    al = {"c": k[0], "s": k[1]}
    mm = re.match(r"^(precio|price|rsi)\s*([<>])\s*([\d.,]+)$", rest)
    if mm:
        kind, op, val = mm.groups()
        al["t"] = ("p" if kind in ("precio", "price") else "r") + ("a" if op == ">" else "b")
        al["v"] = _num(val.replace(".", "") if kind != "rsi" and re.match(r"^\d{1,3}(\.\d{3})+(,\d+)?$", val) else val)
        return al, None
    for words, t in ((("soporte", "support"), "so"), (("resistencia", "resistance"), "re"), (("divergencia bajista", "bearish"), "db"),
                     (("divergencia", "divergence"), "dv"), (("señal", "senal", "signal"), "se")):
        if any(rest.startswith(w) for w in words):
            al["t"] = t
            return al, None
    return None, L(lang, "No entiendo el tipo de alerta. Escribe /ayuda para ver ejemplos.", "I don't understand that alert type. Type /help for examples.")


def _cmd(low, *names):
    w = low.split(maxsplit=1)[0].split("@")[0] if low else ""
    return w in tuple("/" + n for n in names)


def handle_updates(st, assets, wait=0):
    """Lee y responde los mensajes pendientes. wait > 0: espera hasta wait segundos a que llegue alguno.
    Devuelve cuántos mensajes se procesaron."""
    try:
        ups = _api("getUpdates", offset=st.get("offset", 0) + 1 if st.get("offset") else 0, timeout=wait, allowed_updates=["message"])
    except Exception as e:
        print(f"  Telegram: no se pudieron leer mensajes ({e})")
        if wait:
            time.sleep(min(wait, 10))
        return 0
    for u in ups:
        st["offset"] = max(st.get("offset", 0), u["update_id"])
        msg = u.get("message") or {}
        chat = str((msg.get("chat") or {}).get("id") or "")
        text = (msg.get("text") or "").strip()
        if not chat or not text:
            continue
        lc = ((msg.get("from") or {}).get("language_code") or "").lower()
        mine = st["chats"].setdefault(chat, {"alertas": [], "alta": dt.date.today().isoformat()})
        if "lang" not in mine or lc:
            mine["lang"] = "es" if lc.startswith(("es", "ca", "gl", "eu")) else "en" if lc else mine.get("lang", "es")
        lg = mine["lang"]
        low = text.lower()
        if _cmd(low, "start"):
            payload = text.split(maxsplit=1)[1] if " " in text else ""
            al = _parse_start(payload, assets) if payload else None
            if al:
                _add(chat, mine, al)
            else:
                send(chat, L(lg, "👋 Bienvenido a las alertas de Quantignus.\n\n" + AYUDA, "👋 Welcome to Quantignus alerts.\n\n" + HELP))
        elif _cmd(low, "alertas", "alerts", "list"):
            al = mine["alertas"]
            send(chat, L(lg, "Tus alertas:\n", "Your alerts:\n") + "\n".join(f"{i + 1}. {describe(x, lg)}" for i, x in enumerate(al)) if al
                 else L(lg, "No tienes alertas. Créalas desde la web (🔔 en cada activo) o con /alerta.", "You have no alerts. Create them on the website (🔔 on each asset) or with /alert."))
        elif _cmd(low, "borrar", "delete", "del"):
            arg = low.split(maxsplit=1)[1] if " " in low else ""
            if arg.startswith(("toda", "all")):
                mine["alertas"] = []
                send(chat, L(lg, "Hecho: todas tus alertas borradas.", "Done: all your alerts deleted."))
            elif arg.isdigit() and 1 <= int(arg) <= len(mine["alertas"]):
                x = mine["alertas"].pop(int(arg) - 1)
                send(chat, L(lg, "Borrada: ", "Deleted: ") + describe(x, lg))
            else:
                send(chat, L(lg, "Indica el número: <code>/borrar 2</code> (lo ves con /alertas) o <code>/borrar todas</code>.",
                             "Give the number: <code>/delete 2</code> (see it with /alerts) or <code>/delete all</code>."))
        elif _cmd(low, "alerta", "alert"):
            al, err = _parse_text(text, assets, lg)
            if al:
                _add(chat, mine, al)
            else:
                send(chat, err)
        elif _cmd(low, "english", "en"):
            mine["lang"] = "en"
            send(chat, "OK, I'll write in English. /espanol to switch back.")
        elif _cmd(low, "espanol", "español", "es"):
            mine["lang"] = "es"
            send(chat, "Vale, te escribo en español. /english para cambiar.")
        elif _cmd(low, "stop"):
            st["chats"].pop(chat, None)
            send(chat, L(lg, "Has dejado de recibir alertas. Vuelve cuando quieras con /start.", "You've stopped receiving alerts. Come back anytime with /start."))
        else:
            send(chat, L(lg, AYUDA, HELP))
    return len(ups)


def _add(chat, mine, al):
    lg = mine.get("lang", "es")
    if len(mine["alertas"]) >= MAX_ALERTAS:
        send(chat, L(lg, f"Tienes el máximo de {MAX_ALERTAS} alertas. Borra alguna con /borrar.", f"You have the maximum of {MAX_ALERTAS} alerts. Delete one with /delete."))
        return
    key = (al["c"], al["s"], al["t"], al.get("v"))
    if any((x["c"], x["s"], x["t"], x.get("v")) == key for x in mine["alertas"]):
        send(chat, L(lg, "Ya tenías esa alerta: ", "You already had that alert: ") + describe(al, lg))
        return
    al["armada"] = True
    al["creada"] = dt.datetime.now(dt.timezone.utc).isoformat(timespec="minutes")
    mine["alertas"].append(al)
    send(chat, L(lg, f"✅ Alerta creada: {describe(al, lg)}.\nTe aviso aquí cuando ocurra (se comprueba cada 15 minutos; el bot te responde al momento). /alertas para verlas.",
                 f"✅ Alert created: {describe(al, lg)}.\nI'll notify you here when it happens (checked every 15 minutes). /alerts to see them."))


# ---------------------------------------------------------------- comprobar
def _state(al, d, lg="es"):
    """¿Se cumple ahora? Devuelve (cumple, texto del aviso)."""
    a = d["a"]
    p, ind, lv = a.get("price"), a.get("ind") or {}, a.get("lv") or {}
    t = al["t"]
    f = lambda v: _fmt(v, lg)
    if t in ("pa", "pb"):
        ok = p is not None and (p > al["v"] if t == "pa" else p < al["v"])
        return ok, L(lg, f"precio {f(p)} $ ({'por encima' if t == 'pa' else 'por debajo'} de {f(al['v'])} $)",
                     f"price ${f(p)} ({'above' if t == 'pa' else 'below'} ${f(al['v'])})")
    if t in ("ra", "rb"):
        r = ind.get("rsi14", a.get("rsi"))
        ok = r is not None and (r > al["v"] if t == "ra" else r < al["v"])
        if r is None:
            return ok, ""
        return ok, L(lg, f"RSI(14) diario {r:.0f} ({'por encima' if t == 'ra' else 'por debajo'} de {al['v']:g})",
                     f"daily RSI(14) {r:.0f} ({'above' if t == 'ra' else 'below'} {al['v']:g})")
    if t in ("so", "re"):
        atr = lv.get("atr") or (p or 0) * 0.02
        if t == "so":
            lvls = [x[0] for x in lv.get("sup") or []] + [v for v in (lv.get("pdl"), lv.get("pwl")) if v]
            near = [v for v in lvls if v and v <= p and p - v < 0.5 * atr]
        else:
            lvls = [x[0] for x in lv.get("res") or []] + [v for v in (lv.get("pdh"), lv.get("pwh")) if v]
            near = [v for v in lvls if v and v >= p and v - p < 0.5 * atr]
        if not near:
            return False, ""
        v = max(near) if t == "so" else min(near)
        return True, L(lg, f"precio {f(p)} $ junto a {'un soporte' if t == 'so' else 'una resistencia'} en {f(v)} $",
                       f"price ${f(p)} near a {'support' if t == 'so' else 'resistance'} at ${f(v)}")
    if t in ("dv", "db"):
        on = [s for s in DIV[t] if s in d["sig"]]
        tfs = sorted({"4 h" if s.endswith("4h") else "12 h" if s.endswith("12h") else L(lg, "1 h / diaria", "1 h / daily") for s in on})
        return bool(on), L(lg, f"divergencia {'alcista' if t == 'dv' else 'bajista'} ({', '.join(tfs)})",
                           f"{'bullish' if t == 'dv' else 'bearish'} divergence ({', '.join(tfs)})")
    if t == "se":
        e = d.get("edge") or []
        if not e:
            return False, ""
        o = e[0]
        up = o.get("direccion") == "alcista"
        return True, L(lg, f"señal «{o.get('senal')}» · sesgo {'alcista' if up else 'bajista'} ({o.get('nota', '').lower()})",
                       f"signal “{o.get('senal')}” · {'bullish' if up else 'bearish'} bias")
    return False, ""


LIVE_T = ("pa", "pb", "so", "re")


def _live(st, assets):
    """Precio en directo (el mismo que ve la web, /api/precios) para los activos con alertas de precio:
    los ficheros de datos pueden llevar minutos u horas de retraso en los activos menos líquidos."""
    import requests
    keys = {(al["c"], al["s"]) for m in st["chats"].values() for al in m["alertas"] if al["t"] in LIVE_T}
    c, s, b, back = set(), set(), set(), {}
    for k in keys:
        a = (assets.get(k) or {}).get("a")
        if not a or not a.get("live"):
            continue
        (c if k[0] == "cripto" else s).add(a["live"])
        back[(k[0], a["live"])] = k
        if k[0] == "cripto" and "Binance" in (a.get("fuente") or ""):
            b.add(a["symbol"])
            back[("binance", a["symbol"])] = k
    if not back:
        return 0
    try:
        js = requests.get(f"{SITE}/api/precios", params={"c": ",".join(sorted(c)), "b": ",".join(sorted(b)), "s": ",".join(sorted(s)), "f": "0"}, timeout=20).json()
    except Exception as e:
        print(f"  Alertas: sin precio en directo ({type(e).__name__})")
        return 0
    n = 0
    for cls, part in (("cripto", js.get("cripto") or {}), ("acciones", js.get("acciones") or {}), ("binance", js.get("binance") or {})):
        for lid, v in part.items():
            k = back.get((cls, lid))
            if k and v and v.get("p"):
                assets[k]["a"] = {**assets[k]["a"], "price": float(v["p"])}
                n += 1
    return n


def check(st, assets, only=None):
    sent = 0
    for chat, mine in st["chats"].items():
        for al in mine["alertas"]:
            if only and al["t"] not in only:
                continue
            d = assets.get((al["c"], al["s"]))
            if not d or not d["a"]:
                continue
            lg = mine.get("lang", "es")
            ok, why = _state(al, d, lg)
            if ok and al.get("armada", True):
                link = f"{SITE}/app#a={al['c']}|{al['s']}"
                if send(chat, f"🔔 <b>{html.escape(al['s'])}</b> · {html.escape(why)}\n<a href=\"{link}\">{L(lg, 'Ver en Quantignus', 'View on Quantignus')}</a>\n"
                              f"<i>{L(lg, 'Información técnica, no una recomendación de inversión.', 'Technical information, not investment advice.')}</i>"):
                    sent += 1
                    al["armada"] = False
                    al["ultima"] = dt.datetime.now(dt.timezone.utc).isoformat(timespec="minutes")
            elif not ok:
                al["armada"] = True  # se rearma cuando deja de cumplirse
    return sent


def run():
    if not TOKEN:
        print("Alertas: sin TELEGRAM_BOT_TOKEN (no activadas)")
        return
    t0 = time.time()
    st = load()
    assets = _assets()
    try:
        me = _api("getMe")
        (WEB / "bot.json").write_text(json.dumps({"username": me.get("username"), "actualizado": dt.datetime.now(dt.timezone.utc).isoformat(timespec="minutes")}))
    except Exception as e:
        print(f"Alertas: token no válido ({e})")
        return
    if st.get("cmds") != 2:  # menú de comandos de Telegram en español (por defecto inglés)
        try:
            for lg, lc in (("en", None), ("es", "es")):
                _api("setMyCommands", commands=[{"command": c, "description": d} for c, d in CMDS[lg]], **({"language_code": lc} if lc else {}))
            st["cmds"] = 2
        except Exception as e:
            print(f"  Telegram: no se pudo fijar el menú ({e})")
    handle_updates(st, assets)
    _live(st, assets)
    n = check(st, assets)
    save(st)
    tot = sum(len(c["alertas"]) for c in st["chats"].values())
    print(f"Alertas: {len(st['chats'])} usuarios, {tot} alertas, {n} avisos enviados · {time.time() - t0:.0f} s", flush=True)


def listen(seconds):
    """Entre dos actualizaciones, responde al momento: espera mensajes con long polling.
    En cuanto cambia algo (mensaje atendido o aviso enviado) guarda y sale con True para que el
    flujo publique el estado enseguida: así un reinicio del proceso no pierde alertas recién creadas."""
    end = time.time() + seconds
    if not TOKEN:
        time.sleep(max(0, seconds))
        return False
    st, assets = load(), _assets()
    last_px = 0
    while (left := end - time.time()) > 3:
        got = handle_updates(st, assets, wait=int(min(25, left - 2)))
        sent = 0
        if time.time() - last_px > 120:  # alertas de precio con el precio en directo cada 2 minutos
            last_px = time.time()
            if _live(st, assets):
                sent = check(st, assets, only=LIVE_T)
        if got or sent:
            save(st)
            print(f"Alertas: {got} mensajes respondidos al momento, {sent} avisos", flush=True)
            return True
    return False
