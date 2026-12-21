"""«Antes de la apertura»: todo lo que un trader revisa antes de que abra Wall Street.

Se genera en cada actualización en vivo (cada 15 minutos) y se guarda en web/data/apertura.json:
- Índices (SPY, QQQ, DIA, IWM) y cripto (BTC, ETH): cierre, máximo y mínimo de la sesión anterior,
  gap del precio actual, rango nocturno de los futuros y niveles clave (pivotes, soportes y
  resistencias por máximos y mínimos locales, semana anterior, medias de 50 y 200, ATR).
- Agenda: datos macro de EE. UU. de hoy y los próximos días (Nasdaq), reuniones de la Fed y
  resultados de las empresas del top 100 (antes de la apertura o tras el cierre).
- Movimiento implícito: lo que descuentan las opciones (straddle en el dinero del primer
  vencimiento) para cada acción del top 100, SPY y QQQ; para BTC y ETH, el índice DVOL de Deribit.

Fuentes: Nasdaq (historial, cotización, opciones, calendarios) y, si no responde desde GitHub, Yahoo
(opciones, fechas de resultados) y Forex Factory (calendario económico); futuros de Yahoo, Deribit, y las velas de cripto del propio bot.
"""
import datetime as dt
import json
import math
import re
import time
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import pandas as pd

from . import config, sources

OUT = config.ROOT / "web" / "data" / "apertura.json"
IV_CACHE = config.DATA_DIR / "implicito.json"
NY = "America/New_York"
INDICES = [("SPY", "S&P 500"), ("QQQ", "Nasdaq 100"), ("DIA", "Dow Jones"), ("IWM", "Russell 2000")]
FUTUROS = {"SPY": ("ES=F", "S&P 500"), "QQQ": ("NQ=F", "Nasdaq 100"), "DIA": ("YM=F", "Dow Jones"), "IWM": ("RTY=F", "Russell 2000")}
CRIPTO = [("BTC", "Bitcoin", "BTC-USD"), ("ETH", "Ethereum", "ETH-USD")]
HIGH = ["cpi", "consumer price", "nonfarm", "non-farm", "unemployment rate", "ppi", "producer price", "retail sales", "gdp",
        "pce", "ism manufacturing", "ism services", "ism non", "fomc", "fed chair", "fed interest", "interest rate decision", "powell", "jobless claims", "jolts", "adp", "michigan", "unemployment claims",
        "consumer confidence", "core inflation", "employment change", "average hourly"]


def _r(x, nd=6):
    try:
        x = float(x)
    except Exception:
        return None
    return None if math.isnan(x) or math.isinf(x) else float(f"{x:.{nd}g}")


def _num(x):
    try:
        return float(str(x).replace("$", "").replace(",", "").replace("%", "").strip())
    except Exception:
        return float("nan")


# ---------------------------------------------------------------- niveles
def levels(d, price=None, today=None):
    """Niveles clave de un activo con velas diarias (índice = fecha)."""
    d = d.dropna(subset=["high", "low", "close"])
    if len(d) < 30:
        return None
    today = pd.Timestamp(today or pd.Timestamp.utcnow().tz_localize(None).normalize())
    done = d[d.index < today]          # sesiones ya cerradas
    if len(done) < 30:
        done = d.iloc[:-1]
    prev = done.iloc[-1]
    price = float(price if price else d["close"].iloc[-1])
    h, l, c = float(prev.high), float(prev.low), float(prev.close)
    p = (h + l + c) / 3
    tr = pd.concat([done.high - done.low, (done.high - done.close.shift()).abs(), (done.low - done.close.shift()).abs()], axis=1).max(axis=1)
    atr = float(tr.rolling(14).mean().iloc[-1])
    wk = done.resample("W-FRI").agg({"high": "max", "low": "min"})
    cur_week = (today - pd.Timedelta(days=today.weekday())).normalize()
    wk = wk[wk.index < cur_week]
    # soportes y resistencias: máximos y mínimos locales (5 velas a cada lado) de los últimos 9 meses
    z = done.iloc[-190:]
    hi, lo = z.high.to_numpy(), z.low.to_numpy()
    piv = []
    for i in range(5, len(z) - 5):
        if hi[i] == hi[i - 5:i + 6].max():
            piv.append(hi[i])
        if lo[i] == lo[i - 5:i + 6].min():
            piv.append(lo[i])
    piv = sorted(piv)
    clus = []
    for v in piv:  # se juntan los niveles a menos de medio ATR
        if clus and v - clus[-1][-1] <= 0.5 * atr:
            clus[-1].append(v)
        else:
            clus.append([v])
    lv = [(float(np.mean(cc)), len(cc)) for cc in clus]
    sup = sorted([x for x in lv if x[0] < price], key=lambda x: -x[0])[:3]
    res = sorted([x for x in lv if x[0] > price], key=lambda x: x[0])[:3]
    close = d["close"]
    out = {
        "pdh": _r(h), "pdl": _r(l), "pdc": _r(c), "pdd": done.index[-1].date().isoformat(),
        "piv": {"P": _r(p), "R1": _r(2 * p - l), "S1": _r(2 * p - h), "R2": _r(p + h - l), "S2": _r(p - (h - l))},
        "pwh": _r(wk.high.iloc[-1]) if len(wk) else None, "pwl": _r(wk.low.iloc[-1]) if len(wk) else None,
        "h20": _r(done.high.iloc[-20:].max()), "l20": _r(done.low.iloc[-20:].min()),
        "h52": _r(done.high.iloc[-252:].max()), "l52": _r(done.low.iloc[-252:].min()),
        "sma50": _r(close.iloc[-50:].mean()) if len(close) >= 50 else None,
        "sma200": _r(close.iloc[-200:].mean()) if len(close) >= 200 else None,
        "atr": _r(atr), "sup": [[_r(v), n] for v, n in sup], "res": [[_r(v), n] for v, n in res],
    }
    return out


# ---------------------------------------------------------------- datos
def _nq(path, params, timeout=25):
    if not sources.nasdaq_ok():  # sin respuesta desde aquí: no se espera 25 s por cada petición
        return None
    try:
        r = sources.S().get("https://api.nasdaq.com/api/" + path, params=params, timeout=timeout)
        return r.json().get("data") if r.status_code == 200 else None
    except Exception:
        return None


def _yahoo(sym, interval, rng):
    for host in ("query1", "query2"):
        try:
            r = sources.S().get(f"https://{host}.finance.yahoo.com/v8/finance/chart/{sym}",
                                params={"interval": interval, "range": rng}, timeout=20)
            res = r.json()["chart"]["result"][0]
            q = res["indicators"]["quote"][0]
            df = pd.DataFrame({k: q[k] for k in ("open", "high", "low", "close", "volume")},
                              index=pd.to_datetime(res["timestamp"], unit="s"))
            return df.dropna(subset=["close"]), res.get("meta", {})
        except Exception:
            continue
    return None, {}


def etf_daily(sym):
    df = sources.nasdaq_daily(sym, years=1.2, assetclass="etf")
    y, _ = _yahoo(sym, "1d", "1mo")  # días que Nasdaq aún no ha publicado, con apertura, máximo y mínimo reales
    if y is not None and len(y):
        y.index = y.index.tz_localize("UTC").tz_convert(NY).tz_localize(None).normalize()
        if df is None:
            df = y
        else:
            df = pd.concat([df, y[["open", "high", "low", "close", "volume"]]]).sort_index()
            df = df[~df.index.duplicated(keep="last")]
    return df


def quote(sym, assetclass="etf"):
    """Precio actual (también antes de la apertura y tras el cierre) y estado del mercado según Nasdaq."""
    d = _nq(f"quote/{sym}/info", {"assetclass": assetclass}) or {}
    best = None
    for k in ("primaryData", "secondaryData"):
        x = d.get(k) or {}
        p = _num(x.get("lastSalePrice"))
        if p == p:
            ts = str(x.get("lastTradeTimestamp") or "")
            best = best or {"p": p, "ts": ts, "ext": bool(re.search(r"pre|after", ts, re.I))}
    if best:
        best["estado"] = d.get("marketStatus")
    if not best:  # Nasdaq no responde: último precio de Yahoo (incluye antes de la apertura y tras el cierre)
        try:
            fi = sources._yf().Ticker(sym).fast_info
            p = float(fi["last_price"])
            if p > 0:
                best = {"p": p, "ts": "", "ext": False, "estado": None}
        except Exception:
            pass
    return best


def overnight(fut):
    """Rango de los futuros desde el cierre de la última sesión (16:00 en Nueva York) hasta ahora."""
    df, meta = _yahoo(fut, "60m", "5d")
    if df is None or not len(df):
        return None
    ny = df.index.tz_localize("UTC").tz_convert(NY)
    now = pd.Timestamp.now(tz=NY)
    last_close = now.normalize() + pd.Timedelta(hours=16)
    if now < last_close:
        last_close -= pd.Timedelta(days=1)
    while last_close.weekday() >= 5:
        last_close -= pd.Timedelta(days=1)
    m = ny >= last_close
    w = df[m]
    if not len(w):
        return None
    ref = df[~m]["close"].iloc[-1] if (~m).any() else None
    return {"desde": last_close.tz_convert("UTC").isoformat(timespec="minutes"), "alto": _r(w.high.max()), "bajo": _r(w.low.min()),
            "ultimo": _r(meta.get("regularMarketPrice") or w.close.iloc[-1]), "cierre_ref": _r(ref)}


def crypto_daily(ticker):
    from . import data
    p = data._path("cripto", ticker, "1d")
    if not p.exists():
        return None
    df = pd.read_csv(p, index_col=0, parse_dates=True)
    df.index = pd.to_datetime(df.index, utc=True).tz_convert(None)
    return df


def crypto_overnight(ticker):
    from . import data
    p = data._path("cripto", ticker, "1h")
    if not p.exists():
        return None
    df = pd.read_csv(p, index_col=0, parse_dates=True)
    df.index = pd.to_datetime(df.index, utc=True).tz_convert(None)
    w = df[df.index >= df.index[-1] - pd.Timedelta(hours=23)]
    return {"desde": w.index[0].isoformat(timespec="minutes") + "+00:00", "alto": _r(w.high.max()), "bajo": _r(w.low.min()),
            "ultimo": _r(w.close.iloc[-1])} if len(w) else None


def agenda(days=6):
    """Datos macro de EE. UU. de hoy y los próximos días hábiles.

    Ojo: el calendario de Nasdaq devuelve con ?date=D los eventos del día anterior (hora de Nueva York),
    y la columna «gmt» viene en realidad en hora de Nueva York (p. ej. Chicago PMI a las 9:45).
    """
    from zoneinfo import ZoneInfo
    tz = ZoneInfo(NY)
    out, d, n = [], pd.Timestamp.now(tz=NY).date(), 0
    clean = lambda v: None if str(v).strip() in ("", "&nbsp;", "-") else str(v).strip()
    while n < days:
        if d.weekday() < 5:
            js = _nq("calendar/economicevents", {"date": (d + dt.timedelta(days=1)).isoformat()}) or {}
            for r in js.get("rows") or []:
                if r.get("country") != "United States":
                    continue
                name = re.sub(r"\s+", " ", str(r.get("eventName") or "")).strip()
                g = str(r.get("gmt") or "")
                ts = None
                if re.match(r"^\d{1,2}:\d{2}$", g):
                    hh, mm = map(int, g.split(":"))
                    ts = dt.datetime(d.year, d.month, d.day, hh, mm, tzinfo=tz).astimezone(dt.timezone.utc).isoformat(timespec="minutes")
                low = name.lower()
                out.append({"fecha": d.isoformat(), "ts": ts, "evento": name,
                            "real": clean(r.get("actual")), "previsto": clean(r.get("consensus")), "anterior": clean(r.get("previous")),
                            "alto": any(k in low for k in HIGH) and "speculative" not in low and "auction" not in low})
            n += 1
        d += dt.timedelta(days=1)
    return out


FF_CACHE = config.DATA_DIR / "agenda_ff.json"
EARN_CACHE = config.DATA_DIR / "resultados_yahoo.json"


def _cache(path, horas):
    try:
        c = json.loads(path.read_text())
        return c["data"], time.time() - c["t"] < horas * 3600
    except Exception:
        return None, False


def _guardar(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"t": time.time(), "data": data}))


def agenda_alternativa():
    """Calendario económico cuando Nasdaq no responde (bloquea a los servidores de GitHub).

    Esta semana: Forex Factory (nombre claro, hora e impacto). Días siguientes: calendario de Yahoo."""
    guardado, fresco = _cache(FF_CACHE, 1)
    if guardado and fresco:
        return guardado
    from zoneinfo import ZoneInfo
    tz, out = ZoneInfo(NY), []
    hoy = dt.datetime.now(tz).date()
    ultimo = hoy - dt.timedelta(days=1)
    try:
        r = sources.S().get("https://nfs.faireconomy.media/ff_calendar_thisweek.json", timeout=20)
        for x in r.json():
            if x.get("country") != "USD":
                continue
            t = dt.datetime.fromisoformat(x["date"])
            f = t.astimezone(tz).date()
            ultimo = max(ultimo, f)
            if f < hoy:
                continue
            low, imp = x["title"].lower(), x.get("impact")
            if imp == "Holiday":
                out.append({"fecha": f.isoformat(), "ts": None, "evento": "US holiday: check market hours", "real": None,
                            "previsto": None, "anterior": None, "alto": True, "festivo": True})
                continue
            out.append({"fecha": f.isoformat(), "ts": t.astimezone(dt.timezone.utc).isoformat(timespec="minutes"),
                        "evento": x["title"], "real": None, "previsto": x.get("forecast") or None, "anterior": x.get("previous") or None,
                        "alto": imp == "High" or (imp == "Medium" and any(k in low for k in HIGH))})
        # Forex Factory cubre hasta el viernes aunque ese día no haya datos de EE. UU.
        ultimo = max(ultimo, hoy + dt.timedelta(days=(4 - hoy.weekday()) % 7 if hoy.weekday() < 5 else 0))
    except Exception as e:
        print(f"  Apertura: calendario de Forex Factory no disponible ({type(e).__name__})")
    try:
        out += _agenda_yahoo(ultimo + dt.timedelta(days=1), hoy + dt.timedelta(days=9), tz)
    except Exception as e:
        print(f"  Apertura: calendario de Yahoo no disponible ({type(e).__name__})")
    if not out:
        return [x for x in guardado or [] if x["fecha"] >= hoy.isoformat()]
    out.sort(key=lambda x: (x["fecha"], x["ts"] or ""))
    _guardar(FF_CACHE, out)
    return out


def _agenda_yahoo(desde, hasta, tz):
    if desde > hasta:
        return []
    cal, out, vistos = sources._yf().Calendars(start=desde, end=hasta), [], set()
    for off in range(0, 600, 100):
        e = cal.get_economic_events_calendar(limit=100, offset=off)
        if e is None or not len(e):
            break
        for nombre, r in e.iterrows():
            if r.get("Region") != "US" or pd.isna(r.get("Event Time")):
                continue
            t = pd.Timestamp(r["Event Time"])
            f = t.tz_convert(tz).date()
            nombre = re.sub(r"\s*\*+$", "", str(nombre)).strip()
            if f < desde or f > hasta or (nombre, f) in vistos:
                continue
            vistos.add((nombre, f))
            v = lambda k: None if pd.isna(r.get(k)) else f"{r[k]:g}" if isinstance(r[k], (int, float)) else str(r[k])
            out.append({"fecha": f.isoformat(), "ts": t.isoformat(timespec="minutes"), "evento": nombre, "real": v("Actual"),
                        "previsto": v("Expected"), "anterior": v("Last"), "alto": any(k in nombre.lower() for k in HIGH)})
        if len(e) < 100:
            break
    return out


def proximos_resultados(universe):
    """Próxima fecha de resultados y de dividendo de cada empresa del top 100 (Yahoo; se renueva cada 12 h)."""
    guardado, fresco = _cache(EARN_CACHE, 12)
    if guardado and fresco:
        return guardado
    hoy, yf = dt.date.today(), sources._yf()

    def una(x):
        try:
            c = yf.Ticker(x["ticker"]).calendar or {}
        except Exception:
            return x["symbol"], None
        fs = sorted(f for f in c.get("Earnings Date") or [] if f >= hoy)
        ex = c.get("Ex-Dividend Date")
        o = {}
        if fs:
            o = {"fecha": fs[0].isoformat(), "est": bool(c.get("Is Earnings Date Estimate")) or len(fs) > 1,
                 "eps": _r(c.get("Earnings Average"), 4)}
        if ex and ex >= hoy:
            o["exdiv"] = ex.isoformat()
        return x["symbol"], o or None
    with ThreadPoolExecutor(4) as ex:
        data = {s: o for s, o in ex.map(una, universe.get("acciones", [])) if o}
    if not data:
        return guardado or {}
    _guardar(EARN_CACHE, data)
    return data


def resultados(universe, days=8):
    """Resultados de las empresas del top 100 en los próximos días (antes de la apertura o tras el cierre)."""
    mine = {x["ticker"].replace("-", ".").upper(): x["symbol"] for x in universe.get("acciones", [])}
    out, d = [], dt.date.today()
    for _ in range(days):
        if d.weekday() < 5:
            js = _nq("calendar/earnings", {"date": d.isoformat()}) or {}
            for r in js.get("rows") or []:
                s = str(r.get("symbol") or "").upper()
                if s in mine:
                    t = str(r.get("time") or "")
                    out.append({"fecha": d.isoformat(), "symbol": mine[s], "name": r.get("name"),
                                "cuando": "antes" if "pre" in t else "despues" if "after" in t else None,
                                "eps": r.get("epsForecast") or None, "eps_prev": r.get("lastYearEPS") if r.get("lastYearEPS") not in ("N/A", "") else None,
                                "analistas": r.get("noOfEsts") or None})
        d += dt.timedelta(days=1)
    return out


def implied_move(sym, assetclass="stocks"):
    """Movimiento que descuentan las opciones: straddle en el dinero del primer vencimiento (desde mañana)."""
    today = dt.date.today()
    js = _nq(f"quote/{sym.replace('-', '.')}/option-chain", {"assetclass": assetclass, "limit": 400, "fromdate": (today + dt.timedelta(days=1)).isoformat(),
                                        "todate": (today + dt.timedelta(days=12)).isoformat(), "excode": "oprac", "callput": "callput",
                                        "money": "all", "type": "all"})
    if not js:
        return None
    m = re.search(r"\$([\d,.]+)", str(js.get("lastTrade") or ""))
    spot = _num(m.group(1)) if m else float("nan")
    rows = ((js.get("table") or {}).get("rows")) or []
    exp, best = None, None
    for r in rows:
        if r.get("expirygroup"):
            if best:
                break
            exp = r["expirygroup"]
            continue
        k = _num(r.get("strike"))
        if not (k == k and spot == spot):
            continue

        def mid(b, a, last):
            b, a, last = _num(b), _num(a), _num(last)
            return (b + a) / 2 if b == b and a == a and a > 0 else last
        st = mid(r.get("c_Bid"), r.get("c_Ask"), r.get("c_Last")) + mid(r.get("p_Bid"), r.get("p_Ask"), r.get("p_Last"))
        if st == st and (best is None or abs(k - spot) < abs(best[0] - spot)):
            best = (k, st)
    if not best or not exp or spot != spot:
        return None
    try:
        ed = dt.datetime.strptime(exp, "%B %d, %Y").date()
    except Exception:
        return None
    dias = max(1, np.busday_count(today, ed))
    mv = best[1] / spot
    return {"vence": ed.isoformat(), "dias": int(dias), "mov": _r(mv, 4), "mov_dia": _r(mv / math.sqrt(dias), 4), "precio": _r(spot)}


def implied_yahoo(sym):
    """Lo mismo con las opciones de Yahoo, cuando Nasdaq no responde."""
    today = dt.date.today()
    try:
        tk = sources._yf().Ticker(sym)
        exp = next((e for e in tk.options if e > today.isoformat()), None)
        if not exp:
            return None
        ch = tk.option_chain(exp)
        spot = float((ch.underlying or {}).get("regularMarketPrice") or tk.fast_info["last_price"])
    except Exception:
        return None

    def mid(r):
        b, a, last = float(r.bid or 0), float(r.ask or 0), float(r.lastPrice or 0)
        return (b + a) / 2 if b > 0 and a > 0 else last
    c, p = ch.calls.dropna(subset=["strike"]).set_index("strike"), ch.puts.dropna(subset=["strike"]).set_index("strike")
    ks = c.index.intersection(p.index)
    if not len(ks) or not spot > 0:
        return None
    k = min(ks, key=lambda v: abs(v - spot))
    if abs(k / spot - 1) > .06:
        return None
    a, b = mid(c.loc[k]), mid(p.loc[k])
    if not (a > 0 and b > 0):
        return None
    ed = dt.date.fromisoformat(exp)
    dias, mv = max(1, np.busday_count(today, ed)), (a + b) / spot
    if not .001 < mv < .8:
        return None
    return {"vence": exp, "dias": int(dias), "mov": _r(mv, 4), "mov_dia": _r(mv / math.sqrt(dias), 4), "precio": _r(spot)}


def implied_all(universe):
    """Para no pedir 100 cadenas de opciones cada 15 minutos, se recalcula como mucho cada hora."""
    try:
        cache = json.loads(IV_CACHE.read_text())
        if time.time() - cache.get("t", 0) < 3300:
            return cache["data"]
    except Exception:
        pass
    jobs = [(x["symbol"], x["ticker"], "stocks") for x in universe.get("acciones", [])] + [(s, s, "etf") for s, _ in INDICES]
    una = (lambda j: (j[0], implied_move(j[1], j[2]))) if sources.nasdaq_ok() else (lambda j: (j[0], implied_yahoo(j[1])))
    with ThreadPoolExecutor(6) as ex:
        res = list(ex.map(una, jobs))
    data = {s: v for s, v in res if v}
    for cur in ("BTC", "ETH"):
        try:
            now = int(time.time() * 1000)
            r = sources.S().get("https://www.deribit.com/api/v2/public/get_volatility_index_data",
                                params={"currency": cur, "resolution": "3600", "start_timestamp": now - 3 * 3600e3, "end_timestamp": now}, timeout=20)
            dv = r.json()["result"]["data"][-1][4]
            data[cur] = {"dvol": _r(dv, 4), "mov_dia": _r(dv / 100 / math.sqrt(365), 4), "fuente": "Deribit DVOL"}
        except Exception:  # Deribit no responde desde EE. UU.: opciones de los fondos cotizados de BTC y ETH
            v = implied_yahoo({"BTC": "IBIT", "ETH": "ETHA"}[cur])
            if v:
                data[cur] = {"vence": v["vence"], "dias": v["dias"], "mov": v["mov"], "mov_dia": v["mov_dia"],
                             "fuente": {"BTC": "IBIT options", "ETH": "ETHA options"}[cur]}
    IV_CACHE.parent.mkdir(parents=True, exist_ok=True)
    IV_CACHE.write_text(json.dumps({"t": time.time(), "data": data}))
    return data


def build(universe):
    t0 = time.time()
    idx = []
    for sym, name in INDICES:
        try:
            d = etf_daily(sym)
            q = quote(sym)
            lv = levels(d, q["p"] if q else None, pd.Timestamp.now(tz=NY).tz_localize(None).normalize()) if d is not None else None
            fut, fname = FUTUROS[sym]
            idx.append({"symbol": sym, "name": name, "clase": "indice", "precio": _r(q["p"]) if q else None,
                        "fuera_horario": bool(q and q["ext"]), "estado": q.get("estado") if q else None, "hora": q.get("ts") if q else None,
                        "lv": lv, "futuro": {"symbol": fut, "name": fname, **(overnight(fut) or {})}})
        except Exception as e:
            print(f"  Apertura: {sym} sin datos ({type(e).__name__}: {e})")
    for sym, name, tk in CRIPTO:
        d = crypto_daily(tk)
        if d is None:
            continue
        idx.append({"symbol": sym, "name": name, "clase": "cripto", "precio": _r(d.close.iloc[-1]), "lv": levels(d), "noche": crypto_overnight(tk)})
    try:
        ag = agenda() or agenda_alternativa()
    except Exception:
        ag = []
    try:
        prox = proximos_resultados(universe)
    except Exception:
        prox = {}
    try:
        er = resultados(universe)
    except Exception:
        er = []
    if not er:  # sin Nasdaq: las fechas de Yahoo (no dice si es antes de abrir o tras el cierre)
        lim = (dt.date.today() + dt.timedelta(days=8)).isoformat()
        nom = {x["symbol"]: x.get("name") for x in universe.get("acciones", [])}
        er = sorted(({"fecha": o["fecha"], "symbol": s, "name": nom.get(s), "cuando": None, "eps": o.get("eps"), "est": o.get("est")}
                     for s, o in prox.items() if o.get("fecha") and o["fecha"] <= lim), key=lambda x: x["fecha"])
    try:
        iv = implied_all(universe)
    except Exception:
        iv = {}
    from .macro import FOMC
    fed = [f for f in FOMC if f >= dt.date.today().isoformat()][:2]
    payload = {"generado": dt.datetime.now(dt.timezone.utc).isoformat(timespec="minutes"), "indices": idx,
               "agenda": ag, "fomc": fed, "resultados": er, "proximos": prox, "implicito": iv}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":"), allow_nan=False), encoding="utf-8")
    print(f"Antes de la apertura: {len(idx)} índices, {len(ag)} datos macro, {len(er)} resultados, "
          f"{len(iv)} movimientos implícitos · {time.time() - t0:.0f} s", flush=True)
    return OUT
