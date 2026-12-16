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
DIV = {"dv": ["div_alcista_rsi", "div_alcista_macd", "div_alcista_4h", "div_alcista_12h"],
       "db": ["div_bajista_rsi", "div_bajista_macd", "div_bajista_4h", "div_bajista_12h"]}
AYUDA = (
    "<b>Radar · alertas</b>\n\n"
    "La forma más fácil: en la web abre un activo y pulsa <b>🔔 Crear alerta</b>.\n\n"
    "También puedes escribir aquí:\n"
    "<code>/alerta BTC precio &lt; 58000</code>\n"
    "<code>/alerta NVDA rsi &lt; 30</code>\n"
    "<code>/alerta ETH soporte</code> · <code>/alerta SOL resistencia</code>\n"
    "<code>/alerta BTC divergencia</code> · <code>/alerta AAPL señal</code>\n\n"
    "<code>/alertas</code> ver tus alertas · <code>/borrar 2</code> borrar la nº 2 · <code>/borrar todas</code>\n\n"
    "Las alertas se comprueban cada 15 minutos. Es información técnica, no una recomendación de inversión."
)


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
    r = requests.post(f"https://api.telegram.org/bot{TOKEN}/{method}", json=params, timeout=30)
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
    for f in ("latest.json", "latest_1h.json"):
        try:
            js = json.loads((WEB / f).read_text())
        except Exception:
            continue
        for a in js["assets"]:
            k = (a["clase"], a["symbol"])
            d = out.setdefault(k, {"a": None, "sig": set()})
            if f == "latest.json":
                d["a"] = a
            d["sig"].update(a.get("signals") or [])
        if f == "latest.json":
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


def _fmt(v):
    v = float(v)
    s = f"{v:,.0f}" if v >= 1000 else f"{v:,.2f}" if v >= 1 else f"{v:.6g}"
    return s.replace(",", " ").replace(".", ",").replace(" ", ".")


def describe(al):
    t = TIPOS[al["t"]]
    v = f" {_fmt(al['v'])}" if al["t"] in ("pa", "pb") else f" {al['v']:g}" if al["t"] in ("ra", "rb") else ""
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


def _parse_text(text, assets):
    m = re.match(r"^/alerta(?:@\w+)?\s+(\S+)\s+(.+)$", text.strip(), re.I)
    if not m:
        return None, "Formato: <code>/alerta BTC precio &lt; 58000</code> (escribe /ayuda para ver más)."
    k = _find(assets, m.group(1))
    if not k:
        return None, f"No encuentro «{html.escape(m.group(1))}» en el Radar (top 100 acciones y top 100 cripto)."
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
    return None, "No entiendo el tipo de alerta. Escribe /ayuda para ver ejemplos."


def handle_updates(st, assets):
    try:
        ups = _api("getUpdates", offset=st.get("offset", 0) + 1 if st.get("offset") else 0, timeout=0, allowed_updates=["message"])
    except Exception as e:
        print(f"  Telegram: no se pudieron leer mensajes ({e})")
        return
    for u in ups:
        st["offset"] = max(st.get("offset", 0), u["update_id"])
        msg = u.get("message") or {}
        chat = str((msg.get("chat") or {}).get("id") or "")
        text = (msg.get("text") or "").strip()
        if not chat or not text:
            continue
        mine = st["chats"].setdefault(chat, {"alertas": [], "alta": dt.date.today().isoformat()})
        low = text.lower()
        if low.startswith("/start"):
            payload = text.split(maxsplit=1)[1] if " " in text else ""
            al = _parse_start(payload, assets) if payload else None
            if al:
                _add(chat, mine, al)
            else:
                send(chat, "👋 Bienvenido a las alertas del Radar.\n\n" + AYUDA)
        elif low.startswith("/alertas"):
            al = mine["alertas"]
            send(chat, "Tus alertas:\n" + "\n".join(f"{i + 1}. {describe(x)}" for i, x in enumerate(al)) if al
                 else "No tienes alertas. Créalas desde la web (🔔 en cada activo) o con /alerta.")
        elif low.startswith("/borrar"):
            arg = low.split(maxsplit=1)[1] if " " in low else ""
            if arg.startswith("toda"):
                mine["alertas"] = []
                send(chat, "Hecho: todas tus alertas borradas.")
            elif arg.isdigit() and 1 <= int(arg) <= len(mine["alertas"]):
                x = mine["alertas"].pop(int(arg) - 1)
                send(chat, f"Borrada: {describe(x)}")
            else:
                send(chat, "Indica el número: <code>/borrar 2</code> (lo ves con /alertas) o <code>/borrar todas</code>.")
        elif low.startswith("/alerta"):
            al, err = _parse_text(text, assets)
            if al:
                _add(chat, mine, al)
            else:
                send(chat, err)
        elif low.startswith("/stop"):
            st["chats"].pop(chat, None)
            send(chat, "Has dejado de recibir alertas. Vuelve cuando quieras con /start.")
        else:
            send(chat, AYUDA)


def _add(chat, mine, al):
    if len(mine["alertas"]) >= MAX_ALERTAS:
        send(chat, f"Tienes el máximo de {MAX_ALERTAS} alertas. Borra alguna con /borrar.")
        return
    key = (al["c"], al["s"], al["t"], al.get("v"))
    if any((x["c"], x["s"], x["t"], x.get("v")) == key for x in mine["alertas"]):
        send(chat, f"Ya tenías esa alerta: {describe(al)}")
        return
    al["armada"] = True
    al["creada"] = dt.datetime.now(dt.timezone.utc).isoformat(timespec="minutes")
    mine["alertas"].append(al)
    send(chat, f"✅ Alerta creada: {describe(al)}.\nTe aviso aquí cuando ocurra (se comprueba cada 15 minutos). /alertas para verlas.")


# ---------------------------------------------------------------- comprobar
def _state(al, d):
    """¿Se cumple ahora? Devuelve (cumple, texto del aviso)."""
    a = d["a"]
    p, ind, lv = a.get("price"), a.get("ind") or {}, a.get("lv") or {}
    t = al["t"]
    if t in ("pa", "pb"):
        ok = p is not None and (p > al["v"] if t == "pa" else p < al["v"])
        return ok, f"precio {_fmt(p)} $ ({'por encima' if t == 'pa' else 'por debajo'} de {_fmt(al['v'])} $)"
    if t in ("ra", "rb"):
        r = ind.get("rsi14", a.get("rsi"))
        ok = r is not None and (r > al["v"] if t == "ra" else r < al["v"])
        return ok, f"RSI(14) diario {r:.0f} ({'por encima' if t == 'ra' else 'por debajo'} de {al['v']:g})" if r is not None else ""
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
        return True, f"precio {_fmt(p)} $ junto a {'un soporte' if t == 'so' else 'una resistencia'} en {_fmt(v)} $"
    if t in ("dv", "db"):
        on = [s for s in DIV[t] if s in d["sig"]]
        tfs = sorted({"4 h" if s.endswith("4h") else "12 h" if s.endswith("12h") else "1 h / diaria" for s in on})
        return bool(on), f"divergencia {'alcista' if t == 'dv' else 'bajista'} ({', '.join(tfs)})"
    if t == "se":
        e = d.get("edge") or []
        if not e:
            return False, ""
        o = e[0]
        return True, f"señal «{o.get('senal')}» · sesgo {'alcista' if o.get('direccion') == 'alcista' else 'bajista'} ({o.get('nota', '').lower()})"
    return False, ""


def check(st, assets):
    sent = 0
    for chat, mine in st["chats"].items():
        for al in mine["alertas"]:
            d = assets.get((al["c"], al["s"]))
            if not d or not d["a"]:
                continue
            ok, why = _state(al, d)
            if ok and al.get("armada", True):
                link = f"{SITE}/app#a={al['c']}|{al['s']}"
                if send(chat, f"🔔 <b>{html.escape(al['s'])}</b> · {html.escape(why)}\n<a href=\"{link}\">Ver en el Radar</a>\n"
                              f"<i>Información técnica, no una recomendación de inversión.</i>"):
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
    handle_updates(st, assets)
    n = check(st, assets)
    save(st)
    tot = sum(len(c["alertas"]) for c in st["chats"].values())
    print(f"Alertas: {len(st['chats'])} usuarios, {tot} alertas, {n} avisos enviados · {time.time() - t0:.0f} s", flush=True)
