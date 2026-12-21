"""Macro: liquidez, tipos de interés, inflación, empleo, crédito, dólar y materias primas.

Fuentes gratuitas y sin clave:
- FRED (Reserva Federal de St. Louis), descarga CSV pública: fred.stlouisfed.org/graph/fredgraph.csv?id=SERIE
- FRED también para S&P 500, VIX, petróleo y cobre; Binance para bitcoin y oro (PAXG).
- Yahoo Finance solo para los futuros de fondos federales (ZQ), que no tienen fuente gratuita alternativa.
- Kalshi (mercado de predicción regulado por la CFTC): probabilidades de la próxima decisión de la Fed.

Cada indicador se puntúa +1 (viento a favor para comprar riesgo), 0 o -1 (en contra) con reglas
fijas y explicadas. La suma es la «puntuación macro». Para el estudio histórico se reconstruye
la puntuación de cada día usando solo datos que ya se habían publicado (retrasos de publicación).
"""
import datetime as dt
import io
import json
import math

import numpy as np
import pandas as pd

from . import config

DIR = config.DATA_DIR / "macro"
OUT = config.ROOT / "web" / "data" / "macro.json"
UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36"}

# serie FRED -> (nombre, retraso de publicación en días)
FRED = {
    # Liquidez
    "WALCL": ("Balance de la Fed (millones $)", 6),
    "WTREGEN": ("Cuenta del Tesoro en la Fed, TGA (millones $)", 6),
    "RRPONTSYD": ("Repos inversos de la Fed, RRP (miles de millones $)", 1),
    "WRESBAL": ("Reservas de los bancos (millones $)", 6),
    "M2SL": ("Masa monetaria M2 (miles de millones $)", 30),
    # Tipos
    "DFF": ("Tipo efectivo de fondos federales (%)", 1),
    "DFEDTARU": ("Techo del rango objetivo de la Fed (%)", 1),
    "DGS3MO": ("Letra a 3 meses (%)", 1),
    "DGS6MO": ("Letra a 6 meses (%)", 1),
    "DGS1": ("Bono a 1 año (%)", 1),
    "DGS2": ("Bono a 2 años (%)", 1),
    "DGS10": ("Bono a 10 años (%)", 1),
    "T10Y2Y": ("Curva 10 años − 2 años (p. p.)", 1),
    "T10Y3M": ("Curva 10 años − 3 meses (p. p.)", 1),
    "DFII10": ("Tipo real a 10 años (%)", 1),
    "T5YIE": ("Inflación esperada a 5 años (%)", 1),
    "FEDTARMD": ("Mediana de previsiones de la Fed para fin de año (%)", 1),
    # Inflación
    "CPIAUCSL": ("IPC general (índice)", 45),
    "CPILFESL": ("IPC subyacente (índice)", 45),
    "PCEPILFE": ("PCE subyacente (índice)", 60),
    # Empleo y crecimiento
    "UNRATE": ("Tasa de paro (%)", 40),
    "PAYEMS": ("Empleo no agrícola (miles)", 40),
    "ICSA": ("Peticiones semanales de paro", 6),
    "SAHMREALTIME": ("Regla de Sahm (p. p.)", 40),
    # Crédito y condiciones financieras
    "DTWEXBGS": ("Índice amplio del dólar", 1),
    # Mercados (antes en Yahoo)
    "SP500": ("S&P 500", 1),
    "VIXCLS": ("VIX", 1),
    "DCOILWTICO": ("Petróleo WTI ($/barril)", 7),
    "PCOPPUSDM": ("Cobre ($/tonelada, mensual)", 30),
}
# Series que se piden siempre a su fuente original. Sustituyen a otras de FRED cuya licencia no permite uso comercial
# (GDPNow de la Fed de Atlanta, confianza de la U. de Michigan y diferenciales de crédito de ICE BofA).
OFICIAL = {
    "OFRFSI": ("Estrés financiero, Tesoro de EE. UU. (0 = normal)", 3),
    "GZSPREAD": ("Diferencial de crédito de empresas (p. p.)", 35),
    "EBPREC": ("Probabilidad de recesión a 12 meses, modelo de la Fed (%)", 35),
    "PIBTRIM": ("Crecimiento del PIB del último trimestre, tasa anual (%)", 120),
    "CONFIANZA": ("Confianza del consumidor, OCDE (100 = media)", 40),
}
SERIES = {**FRED, **OFICIAL}
# Series de mercado que no están en FRED: bitcoin y oro (token PAXG, respaldado por oro físico) desde Binance.
YAHOO = {"BTC-USD": "Bitcoin", "GC=F": "Oro (PAXG)"}

# Calendario oficial de reuniones de la Fed (federalreserve.gov, revisado el 12/11/2026).
# Fecha = día del anuncio. La reunión del 27/10/2027 es de estrategia y no lleva decisión de tipos.
FOMC = ["2026-12-09", "2027-01-27", "2027-03-17", "2027-04-28", "2027-06-09", "2027-07-28", "2027-09-15",
        "2027-11-17", "2028-01-26"]
MONTH_CODE = "FGHJKMNQUVXZ"


# ------------------------------------------------------------------ descarga
_FRED_STATE = {"fails": 0}


def _fred(sid):
    """Serie de FRED. Con FRED_API_KEY usa la API oficial; si no, la descarga CSV pública.
    Si FRED no responde dos veces seguidas, se deja de intentar en esta ejecución (no bloquea el bot)."""
    import os
    import requests
    if _FRED_STATE["fails"] >= 2:
        raise TimeoutError("FRED no responde en esta ejecución")
    key = os.environ.get("FRED_API_KEY", "").strip()
    try:
        if key:
            r = requests.get("https://api.stlouisfed.org/fred/series/observations",
                             params={"series_id": sid, "api_key": key, "file_type": "json"}, timeout=25)
            r.raise_for_status()
            obs = r.json().get("observations", [])
            s = pd.Series(pd.to_numeric([o["value"] for o in obs], errors="coerce"),
                          index=pd.to_datetime([o["date"] for o in obs])).dropna().sort_index()
            _FRED_STATE["fails"] = 0
            return s
        r = requests.get("https://fred.stlouisfed.org/graph/fredgraph.csv", params={"id": sid}, headers=UA,
                         timeout=(10, 20))
        r.raise_for_status()
    except Exception:
        _FRED_STATE["fails"] += 1
        raise
    _FRED_STATE["fails"] = 0
    df = pd.read_csv(io.StringIO(r.text), na_values=".")
    df.columns = ["date", "v"]
    s = pd.Series(pd.to_numeric(df["v"], errors="coerce").to_numpy(), index=pd.to_datetime(df["date"])).dropna()
    return s.sort_index()


def _save(name, s):
    DIR.mkdir(parents=True, exist_ok=True)
    s.rename("v").to_frame().to_csv(DIR / f"{name.replace('^', '_').replace('=', '_')}.csv")


def _yahoo(tickers, period="max"):
    import yfinance as yf
    out = {}
    for t in tickers:
        try:
            df = yf.download(t, period=period, interval="1d", auto_adjust=True, progress=False, threads=False)
            if isinstance(df.columns, pd.MultiIndex):
                df.columns = df.columns.get_level_values(0)
            s = df["Close"].dropna()
            if len(s):
                s.index = pd.to_datetime(s.index).tz_localize(None).normalize()
                out[t] = s.astype(float)
        except Exception:
            pass
    return out


def fed_futures():
    """Precio de los futuros de fondos federales a 30 días (ZQ) de los próximos 16 meses."""
    today = dt.date.today()
    tick = {}
    for k in range(16):
        y, m = today.year + (today.month - 1 + k) // 12, (today.month - 1 + k) % 12 + 1
        tick[f"ZQ{MONTH_CODE[m - 1]}{y % 100:02d}.CBT"] = (y, m)
    got = _yahoo(list(tick), period="10d")
    return {f"{y}-{m:02d}": float(100 - s.iloc[-1]) for t, (y, m) in tick.items() if (s := got.get(t)) is not None}


def kalshi():
    """Probabilidades de la próxima decisión de la Fed en Kalshi (si su API pública responde)."""
    import requests
    base = "https://api.elections.kalshi.com/trade-api/v2/events"
    for series in ("KXFEDDECISION", "KXFED"):
        try:
            r = requests.get(base, params={"series_ticker": series, "status": "open", "with_nested_markets": "true"},
                             headers=UA, timeout=30)
            if not r.ok:
                continue
            evs = r.json().get("events", [])
            if not evs:
                continue
            ev = sorted(evs, key=lambda e: e.get("strike_date") or e.get("close_time") or "9999")[0]
            opts = []
            for m in ev.get("markets", []):
                p = m.get("last_price_dollars") or m.get("yes_bid_dollars")
                p = float(p) if p not in (None, "") else (m.get("last_price") or m.get("yes_bid") or 0) / 100
                opts.append({"opcion": m.get("yes_sub_title") or m.get("subtitle") or m.get("title"), "prob": round(p, 3)})
            opts = [o for o in opts if o["opcion"]]
            if opts:
                return {"fuente": "Kalshi", "serie": series, "evento": ev.get("title"),
                        "opciones": sorted(opts, key=lambda o: -o["prob"])[:6]}
        except Exception:
            continue
    return None


def update():
    ok, saved = 0, set()
    for sid in FRED:
        try:
            _save(sid, _fred(sid))
            saved.add(sid)
            ok += 1
        except Exception as e:
            if _FRED_STATE["fails"] >= 2 and ok == 0:
                print("  Macro · FRED no responde desde GitHub: se usan las fuentes oficiales alternativas", flush=True)
                break
            print(f"  Macro · FRED {sid}: no disponible ({type(e).__name__})", flush=True)
    from . import sources
    missing = [k for k in SERIES if k not in saved]
    if missing:
        from . import official
        for sid, ser in official.fetch_all(set(missing)).items():
            _save(sid, ser)
            ok += 1
    for t, sym in (("BTC-USD", "BTC"), ("GC=F", "PAXG")):
        try:
            df, _ = sources.crypto(sym, "1d", days=4500)
            if df is not None:
                _save(t, df["close"])
        except Exception:
            pass
    try:
        fut = fed_futures()
        (DIR / "futuros_fed.json").write_text(json.dumps(fut))
    except Exception as e:
        print(f"  Macro · futuros de la Fed: no disponibles ({type(e).__name__})")
    try:
        k = kalshi()
        if k:
            (DIR / "kalshi.json").write_text(json.dumps(k, ensure_ascii=False))
    except Exception:
        pass
    print(f"  Macro: {ok} de {len(SERIES)} series descargadas (FRED: {len(saved)}; el resto de fuentes oficiales)")


# Días que puede tener el último dato de cada serie antes de considerarla caducada (el resto, 45)
CADUCA = {**{k: 110 for k in ("M2SL", "CPIAUCSL", "CPILFESL", "PCEPILFE", "UNRATE", "PAYEMS", "SAHMREALTIME", "PCOPPUSDM",
                              "GZSPREAD", "EBPREC", "CONFIANZA")}, "PIBTRIM": 240, "FEDTARMD": 500}


def load():
    out, hoy = {}, pd.Timestamp.today().normalize()
    for name in list(SERIES) + list(YAHOO):
        p = DIR / f"{name.replace('^', '_').replace('=', '_')}.csv"
        if p.exists():
            try:
                out[name] = pd.read_csv(p, index_col=0, parse_dates=True).iloc[:, 0].astype(float).dropna().sort_index()
                # una fuente que deja de actualizarse no puede seguir contando como si fuera de hoy
                if out[name].empty or (hoy - out[name].index[-1]).days > CADUCA.get(name, 45):
                    print(f"  Macro · {name}: dato caducado ({out[name].index[-1].date() if len(out[name]) else 'vacío'}), no se usa", flush=True)
                    del out[name]
            except Exception:
                pass
    return out


# ------------------------------------------------------------------ cálculos
def _known(s, lag):
    """Serie tal como se conocía cada día: se desplaza por el retraso de publicación y se rellena hacia delante."""
    if s is None or s.empty:
        return None
    x = s.copy()
    x.index = x.index + pd.Timedelta(days=lag)
    return x[~x.index.duplicated(keep="last")]


def daily_panel(S, start="2003-01-01"):
    """Tabla diaria con cada indicador tal como se conocía ese día."""
    idx = pd.date_range(start, pd.Timestamp.today().normalize(), freq="D")
    cols = {}
    for sid, (_, lag) in SERIES.items():
        k = _known(S.get(sid), lag)
        if k is not None:
            cols[sid] = k.reindex(k.index.union(idx)).ffill().reindex(idx)
    for t in YAHOO:
        k = _known(S.get(t), 0)
        if k is not None:
            cols[t] = k.reindex(k.index.union(idx)).ffill(limit=5).reindex(idx)
    P = pd.DataFrame(cols, index=idx)
    # liquidez neta = balance de la Fed − TGA − RRP (todo en miles de millones)
    if {"WALCL", "WTREGEN"} <= set(P):
        rrp = P["RRPONTSYD"].fillna(0) if "RRPONTSYD" in P else 0
        P["liq"] = P["WALCL"] / 1000 - P["WTREGEN"] / 1000 - rrp
    return P


def _chg(s, days):
    return s - s.shift(days)


def _pct(s, days):
    return s / s.shift(days) - 1


def components(P):
    """Cada indicador del modelo macro: valor diario y puntuación (+1, 0, −1)."""
    C = {}

    def add(key, name, value, score, why, src, unit=""):
        C[key] = {"name": name, "value": value, "score": score, "why": why, "src": src, "unit": unit}

    if "liq" in P:
        ch = _pct(P["liq"], 91)
        add("liquidez", "Liquidez neta de la Fed", ch,
            np.select([ch > 0.02, ch < -0.02], [1, -1], 0),
            "Balance de la Fed − cuenta del Tesoro − repos inversos, cambio en 13 semanas. Más liquidez suele empujar acciones y cripto.",
            "FRED: WALCL, WTREGEN, RRPONTSYD", "%")
    if {"DGS1", "DFF"} <= set(P):
        sp = P["DGS1"] - P["DFF"]  # >0: el mercado espera subidas en 12 meses; <0: bajadas
        add("fed", "Lo que espera el mercado de la Fed (12 meses)", sp,
            np.select([sp < -0.25, sp > 0.25], [1, -1], 0),
            "Bono a 1 año menos el tipo oficial: si está por debajo, el mercado espera bajadas (a favor); por encima, subidas (en contra).",
            "FRED: DGS1, DFF", "p. p.")
    if "CPILFESL" in P:
        yoy = _pct(P["CPILFESL"], 365)
        ann3 = (P["CPILFESL"] / P["CPILFESL"].shift(91)) ** 4 - 1
        add("inflacion", "Inflación subyacente (IPC)", yoy,
            np.select([(yoy < 0.03) & (ann3 < yoy), (yoy > 0.035) | (ann3 > yoy + 0.005)], [1, -1], 0),
            "Bajando y por debajo del 3 %: la Fed tiene margen para bajar tipos. Alta o acelerando: tendrá que subirlos.",
            "FRED: CPILFESL", "%")
    if "SAHMREALTIME" in P:
        s = P["SAHMREALTIME"]
        add("empleo", "Regla de Sahm (empleo)", s, np.select([s < 0.3, s >= 0.5], [1, -1], 0),
            "Sube cuando el paro empieza a crecer. A partir de 0,5 históricamente ha marcado el inicio de recesiones.",
            "FRED: SAHMREALTIME (Claudia Sahm)", "p. p.")
    if "T10Y3M" in P:
        c = P["T10Y3M"]
        was_inv = c.rolling(365, min_periods=30).min() < 0
        add("curva", "Curva de tipos 10 años − 3 meses", c,
            np.select([c < 0, (c >= 0) & was_inv, c > 0.5], [-1, -1, 1], 0),
            "Invertida (negativa) o recién desinvertida tras estar invertida: históricamente precede a recesiones.",
            "FRED: T10Y3M", "p. p.")
    if "OFRFSI" in P:
        n = P["OFRFSI"]
        add("condiciones", "Estrés financiero", n, np.select([n < 0, n > 3], [1, -1], 0),
            "Mide la tensión en crédito, bolsa, financiación y volatilidad. Por debajo de 0 hay menos tensión de lo normal; por encima de 3, mucha más.",
            "Office of Financial Research (Tesoro de EE. UU.)")
    if "DTWEXBGS" in P:
        d = _pct(P["DTWEXBGS"], 91)
        add("dolar", "Dólar (3 meses)", d, np.select([d < -0.02, d > 0.03], [1, -1], 0),
            "Un dólar que se debilita suele favorecer a la bolsa global y a la cripto; uno que se dispara, lo contrario.",
            "FRED: DTWEXBGS", "%")
    if "DFII10" in P:
        r = _chg(P["DFII10"], 91)
        add("tipo_real", "Tipo real a 10 años (3 meses)", r, np.select([r < -0.3, r > 0.3], [1, -1], 0),
            "Si el tipo real cae, el dinero sin rentabilidad pesa menos y los activos de riesgo suben; si sube, lo contrario.",
            "FRED: DFII10", "p. p.")
    if "GZSPREAD" in P:
        h = P["GZSPREAD"]
        med, alto = h.rolling(3650, min_periods=1000).median(), h.rolling(3650, min_periods=1000).quantile(.8)
        add("credito", "Diferencial de crédito de empresas", h,
            np.select([(h > alto) | (_chg(h, 91) > .5), (h < med) & (_chg(h, 91) <= .25)], [-1, 1], 0),
            "Lo que pagan de más las empresas por endeudarse frente al Tesoro. Bajo y estable: los inversores no temen impagos. Si se dispara, sí.",
            "Reserva Federal (Gilchrist-Zakrajsek)", "p. p.")
    return C


HIST_KEYS = ["liquidez", "fed", "inflacion", "empleo", "curva", "condiciones", "dolar", "tipo_real"]


def score_series(C, keys=HIST_KEYS):
    """Puntuación macro diaria con los componentes que tienen historial largo (el crédito no entra)."""
    cols = [pd.Series(C[k]["score"], index=C[k]["value"].index).where(C[k]["value"].notna()) for k in keys if k in C]
    if not cols:
        return None
    M = pd.concat(cols, axis=1)
    return M.sum(axis=1, min_count=max(4, len(cols) - 2))


def regime(x):
    if x is None or (isinstance(x, float) and math.isnan(x)):
        return None
    return "a favor" if x >= 2 else "en contra" if x <= -2 else "neutral"


# ------------------------------------------------------------------ expectativas de tipos
def fed_path(fut, effr, upper):
    """Probabilidades por reunión al estilo FedWatch (CME) a partir de los futuros ZQ.

    El precio de cada mes = 100 − tipo medio esperado ese mes. En un mes con reunión el día d de N días,
    tipo_tras = (medio_mes − d/N · tipo_antes) / (1 − d/N). Si el mes siguiente no tiene reunión,
    su futuro da directamente el tipo tras la reunión.
    """
    if not fut or effr is None:
        return None
    out, before = [], float(effr)
    meet = {m[:7]: pd.Timestamp(m) for m in FOMC if pd.Timestamp(m) >= pd.Timestamp.today().normalize()}
    for ym, day in sorted(meet.items()):
        if ym not in fut:
            break
        nxt = (day + pd.offsets.MonthBegin(1)).strftime("%Y-%m")
        n = day.days_in_month
        frac = (day.day) / n  # el nuevo tipo rige desde el día siguiente al anuncio
        if nxt in fut and nxt not in meet:
            after = fut[nxt]
        elif frac < 0.97:
            after = (fut[ym] - frac * before) / (1 - frac)
        else:
            after = fut.get(nxt, fut[ym])
        move = after - before
        k = move / 0.25
        lo = math.floor(k)
        p_hi = k - lo
        probs = {int(lo): 1 - p_hi, int(lo) + 1: p_hi}
        probs = {k2: round(v, 3) for k2, v in probs.items() if v > 0.005}
        total = (after - effr) / 0.25
        out.append({"fecha": day.date().isoformat(), "tipo_esperado": round(after, 3), "cambio_pb": round(move * 100, 1),
                    "probs": {str(k2 * 25): v for k2, v in probs.items()},
                    "acumulado_movimientos": round(total, 2),
                    "techo_esperado": round(upper + round(total) * 0.25, 2) if upper is not None else None})
        before = after
    return out


# ------------------------------------------------------------------ estudio histórico
def study(P, C, score):
    """¿Qué pasó después en el S&P 500 y en bitcoin según el viento macro y si venían de una caída?

    Muestras mensuales (último día de cada mes) para no contar el mismo episodio muchas veces.
    """
    res = {}
    for asset, name in (("SP500", "S&P 500"), ("BTC-USD", "Bitcoin")):
        if asset not in P or score is None:
            continue
        px = P[asset].dropna()
        m = px.resample("ME").last()
        sc = score.reindex(px.index).ffill().resample("ME").last()
        dd = (px / px.rolling(365, min_periods=200).max() - 1).resample("ME").last()
        rows = []
        for h, lab in ((1, "1 mes"), (3, "3 meses"), (6, "6 meses"), (12, "12 meses")):
            fwd = m.shift(-h) / m - 1
            df = pd.DataFrame({"r": fwd, "s": sc, "dd": dd}).dropna()
            if df.empty:
                continue
            base = df["r"]
            groups = {
                "Todos los meses": df,
                "Macro a favor": df[df.s >= 2],
                "Macro neutral": df[(df.s > -2) & (df.s < 2)],
                "Macro en contra": df[df.s <= -2],
                "Caída de más del 10 % + macro a favor": df[(df.dd <= -0.10) & (df.s >= 2)],
                "Caída de más del 10 % + macro neutral": df[(df.dd <= -0.10) & (df.s > -2) & (df.s < 2)],
                "Caída de más del 10 % + macro en contra": df[(df.dd <= -0.10) & (df.s <= -2)],
            }
            for g, sub in groups.items():
                if len(sub) == 0:
                    continue
                # muestras solapadas cuando h > 1: el número de periodos independientes es ~n/h
                rows.append({"plazo": lab, "grupo": g, "n": int(len(sub)), "independientes": int(max(1, round(len(sub) / h))),
                             "sube": round(float((sub.r > 0).mean()), 3), "media": round(float(sub.r.mean()), 4),
                             "mediana": round(float(sub.r.median()), 4), "peor": round(float(sub.r.min()), 4),
                             "mejor": round(float(sub.r.max()), 4), "normal_sube": round(float((base > 0).mean()), 3)})
        res[asset] = {"nombre": name, "desde": str(m.index[0].date()), "filas": rows}
    return res


# ------------------------------------------------------------------ exportar
def _last(s):
    s = s.dropna() if s is not None else None
    return (float(s.iloc[-1]), str(s.index[-1].date())) if s is not None and len(s) else (None, None)


def _hist(s, n=156, step=7):
    s = s.dropna() if s is not None else None
    if s is None or s.empty:
        return []
    x = s.iloc[::-1].iloc[::step].iloc[::-1].iloc[-n:]
    return [[str(i.date()), round(float(v), 4)] for i, v in x.items()]


def build():
    S = load()
    if not S:
        return None
    P = daily_panel(S)
    C = components(P)
    score = score_series(C)
    full = score_series(C, keys=list(C))
    today = P.index[-1]

    comp = []
    for k, c in C.items():
        v = c["value"].dropna()
        if v.empty:
            continue
        sc = pd.Series(c["score"], index=c["value"].index)
        comp.append({"key": k, "nombre": c["name"], "valor": round(float(v.iloc[-1]), 4), "unidad": c["unit"],
                     "puntos": int(sc.loc[v.index[-1]]), "porque": c["why"], "fuente": c["src"],
                     "hist": _hist(c["value"], 104, 7)})

    def raw(sid):
        v, d = _last(S.get(sid))
        return {"valor": v, "fecha": d, "nombre": SERIES.get(sid, (YAHOO.get(sid, sid),))[0]}

    def yoy(sid, months=12):
        s = S.get(sid)
        if s is None or len(s) < months + 1:
            return None
        return round(float(s.iloc[-1] / s.iloc[-1 - months] - 1), 4)

    def ann3(sid):
        s = S.get(sid)
        if s is None or len(s) < 4:
            return None
        return round(float((s.iloc[-1] / s.iloc[-4]) ** 4 - 1), 4)

    effr, _ = _last(S.get("DFF"))
    upper, _ = _last(S.get("DFEDTARU"))
    fut = {}
    try:
        fut = json.loads((DIR / "futuros_fed.json").read_text())
    except Exception:
        pass
    path = fed_path(fut, effr, upper)
    approx = None
    if not path and effr is not None:
        approx = {k: round((v - effr) / 0.25, 2) for k, v in
                  (("3 meses", _last(S.get("DGS3MO"))[0]), ("6 meses", _last(S.get("DGS6MO"))[0]),
                   ("12 meses", _last(S.get("DGS1"))[0])) if v is not None}
    kal = None
    try:
        kal = json.loads((DIR / "kalshi.json").read_text())
    except Exception:
        pass
    sep = S.get("FEDTARMD")
    dots = [{"anio": int(i.year), "mediana": round(float(v), 3)} for i, v in sep.items() if i.year >= today.year] if sep is not None else []

    liq = P["liq"].dropna() if "liq" in P else None
    def series_block(sid, transform=None, n=104, step=7):
        s = S.get(sid)
        if s is None:
            return None
        if transform == "yoy":
            s = (s / s.shift(12) - 1).dropna()
            step = 1
            n = 36
        return {"nombre": SERIES.get(sid, (YAHOO.get(sid, sid),))[0], "ultimo": _last(s)[0], "fecha": _last(s)[1],
                "hist": _hist(s, n, step)}

    payems = S.get("PAYEMS")
    nfp = [[str(i.date()), round(float(v))] for i, v in (payems.diff().dropna().iloc[-13:]).items()] if payems is not None else []
    out = {
        "actualizado": dt.datetime.now(dt.timezone.utc).isoformat(timespec="minutes"),
        "puntuacion": None if full is None or full.dropna().empty else int(full.dropna().iloc[-1]),
        "puntuacion_max": len(C),
        "regimen": regime(None if full is None or full.dropna().empty else float(full.dropna().iloc[-1])),
        "puntuacion_hist": _hist(score, 156, 7) if score is not None else [],
        "componentes": comp,
        "fed": {"efectivo": effr, "techo": upper, "suelo": None if upper is None else upper - 0.25,
                "reuniones": FOMC, "camino": path, "aprox_letras": approx, "kalshi": kal, "dots": dots,
                "futuros": fut},
        "liquidez": {"neta": None if liq is None or liq.empty else round(float(liq.iloc[-1]), 1),
                     "cambio_13s": None if liq is None or len(liq) < 92 else round(float(liq.iloc[-1] / liq.iloc[-92] - 1), 4),
                     "hist": _hist(liq, 156, 7), "balance": raw("WALCL"), "tga": raw("WTREGEN"), "rrp": raw("RRPONTSYD"),
                     "reservas": raw("WRESBAL"), "m2_anual": yoy("M2SL")},
        "inflacion": {"ipc": yoy("CPIAUCSL"), "ipc_sub": yoy("CPILFESL"), "ipc_sub_3m": ann3("CPILFESL"),
                      "pce_sub": yoy("PCEPILFE"), "pce_sub_3m": ann3("PCEPILFE"), "esperada_5a": raw("T5YIE"),
                      "hist_ipc_sub": series_block("CPILFESL", "yoy"), "hist_pce_sub": series_block("PCEPILFE", "yoy")},
        "empleo": {"paro": raw("UNRATE"), "sahm": raw("SAHMREALTIME"), "peticiones": raw("ICSA"), "nominas": nfp,
                   "pib": raw("PIBTRIM"), "recesion": raw("EBPREC"), "consumidor": raw("CONFIANZA"),
                   "hist_paro": series_block("UNRATE", n=60, step=1)},
        "mercados": {k: raw(k) for k in ("DGS2", "DGS10", "T10Y2Y", "T10Y3M", "DFII10", "GZSPREAD",
                                         "OFRFSI", "DTWEXBGS")},
        "materias": {},
        "historia": study(P, C, score),
    }
    names = {"DCOILWTICO": "Petróleo WTI", "GC=F": "Oro (PAXG)", "PCOPPUSDM": "Cobre (mensual)", "VIXCLS": "VIX"}
    for t in ("DCOILWTICO", "GC=F", "PCOPPUSDM", "VIXCLS"):
        s = S.get(t)
        if s is not None and len(s) > (24 if t == "PCOPPUSDM" else 70):
            back = 3 if t == "PCOPPUSDM" else 64
            out["materias"][t] = {"nombre": names[t], "valor": round(float(s.iloc[-1]), 4),
                                  "cambio_3m": round(float(s.iloc[-1] / s.iloc[-1 - back] - 1), 4),
                                  "hist": _hist(s, 104, 1 if t == "PCOPPUSDM" else 5)}
    if "PCOPPUSDM" in S and "GC=F" in S:
        g = S["GC=F"].resample("MS").mean()
        r = (S["PCOPPUSDM"] / g.reindex(S["PCOPPUSDM"].index)).dropna()
        if len(r) > 12:
            out["materias"]["cobre_oro"] = {"nombre": "Cobre / oro", "valor": round(float(r.iloc[-1]), 4),
                                            "cambio_3m": round(float(r.iloc[-1] / r.iloc[-4] - 1), 4),
                                            "hist": _hist(r, 60, 1)}

    def clean(o):
        if isinstance(o, dict):
            return {str(k): clean(v) for k, v in o.items()}
        if isinstance(o, (list, tuple)):
            return [clean(v) for v in o]
        if isinstance(o, (np.integer,)):
            return int(o)
        if isinstance(o, (float, np.floating)):
            return None if (math.isnan(o) or math.isinf(o)) else float(o)
        return o

    OUT.write_text(json.dumps(clean(out), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return OUT, P, score


def attach(d, interval, cache={}):
    """Añade a las velas de un activo la puntuación macro tal como se conocía cada día."""
    if "score" not in cache:
        try:
            S = load()
            P = daily_panel(S)
            cache["score"] = score_series(components(P))
        except Exception:
            cache["score"] = None
    sc = cache["score"]
    if sc is None:
        d["macro"] = np.nan
        return d
    day = d.index.normalize() - pd.Timedelta(days=0 if interval == "1d" else 1)
    d["macro"] = sc.reindex(sc.index.union(day.unique())).ffill().reindex(day).to_numpy()
    return d


if __name__ == "__main__":
    update()
    r = build()
    print(r[0] if r else "sin datos")
