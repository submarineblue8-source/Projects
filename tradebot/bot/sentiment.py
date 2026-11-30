"""Sentimiento del mercado: miedo y codicia.

Fuentes (todas gratuitas y sin clave):
- Cripto: Crypto Fear & Greed Index de alternative.me (diario desde febrero de 2018).
- Acciones: Fear & Greed Index de CNN (su API solo da ~1 año; el bot guarda cada día
  el valor nuevo, así que el historial crece con el tiempo).
- VIX (índice del miedo de la bolsa de EE. UU., Cboe) desde FRED: historial largo
  para poder medir el "comprar con miedo" en acciones.
- Amplitud: % de los 100 activos de cada clase que están por encima de su media de 200.
  Se calcula con nuestros propios datos (ver stats.prepare).

Todo se guarda en data/sentimiento/*.csv. Si una fuente falla, se usa lo último guardado.
"""
import datetime as dt
import json

import pandas as pd

from . import config

DIR = config.DATA_DIR / "sentimiento"
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
                    "Chrome/124.0 Safari/537.36"}


def _save(name, s):
    DIR.mkdir(parents=True, exist_ok=True)
    p = DIR / f"{name}.csv"
    if p.exists():
        try:
            old = pd.read_csv(p, index_col=0, parse_dates=True).iloc[:, 0]
            s = pd.concat([old[~old.index.isin(s.index)], s]).sort_index()
        except Exception:
            pass
    s.rename(name).to_frame().to_csv(p)
    return s


def fetch_fng_crypto():
    import requests
    r = requests.get("https://api.alternative.me/fng/?limit=0&format=json", headers=UA, timeout=30)
    r.raise_for_status()
    rows = r.json()["data"]
    s = pd.Series({pd.Timestamp(int(x["timestamp"]), unit="s").normalize(): float(x["value"]) for x in rows}).sort_index()
    return _save("fng_cripto", s)


def fetch_fng_stocks():
    import requests
    r = requests.get("https://production.dataviz.cnn.io/index/fearandgreed/graphdata", headers=UA, timeout=30)
    r.raise_for_status()
    js = r.json()
    hist = js.get("fear_and_greed_historical", {}).get("data", [])
    s = pd.Series({pd.Timestamp(int(x["x"]), unit="ms").normalize(): float(x["y"]) for x in hist}).sort_index()
    cur = js.get("fear_and_greed", {})
    if cur.get("score") is not None:
        ts = pd.Timestamp(cur.get("timestamp") or dt.datetime.now(dt.timezone.utc))
        if ts.tzinfo is not None:
            ts = ts.tz_convert(None)
        s.loc[ts.normalize()] = float(cur["score"])
    return _save("fng_acciones", s.sort_index())


def fetch_vix(years=config.YEARS):
    """VIX diario de Cboe (fuente oficial); FRED o Yahoo solo si falla."""
    try:
        from .official import cboe_vix
        s = cboe_vix()["VIXCLS"]
        if len(s) > 250:
            return _save("vix", s.astype(float))
    except Exception:
        pass
    try:
        from .macro import _fred
        s = _fred("VIXCLS")
        if len(s) > 250:
            return _save("vix", s.astype(float))
    except Exception:
        pass
    import yfinance as yf
    df = yf.download("^VIX", period=f"{max(years, 10)}y", interval="1d", auto_adjust=True, progress=False, threads=False)
    if isinstance(df.columns, pd.MultiIndex):
        df.columns = df.columns.get_level_values(0)
    s = df["Close"].dropna()
    s.index = pd.to_datetime(s.index).tz_localize(None).normalize()
    return _save("vix", s.astype(float))


def update():
    """Descarga todo lo que pueda; nunca interrumpe el bot si una fuente falla."""
    for name, fn in (("miedo y codicia cripto", fetch_fng_crypto), ("miedo y codicia acciones (CNN)", fetch_fng_stocks),
                     ("VIX", fetch_vix)):
        try:
            s = fn()
            print(f"  Sentimiento · {name}: {len(s)} días, último {s.index[-1].date()} = {s.iloc[-1]:.0f}")
        except Exception as e:
            print(f"  Sentimiento · {name}: no disponible ({type(e).__name__}); se usa lo guardado")


def load():
    out = {}
    for name in ("fng_cripto", "fng_acciones", "vix"):
        p = DIR / f"{name}.csv"
        if p.exists():
            try:
                out[name] = pd.read_csv(p, index_col=0, parse_dates=True).iloc[:, 0].astype(float).sort_index()
            except Exception:
                pass
    return out


def label(v):
    if v is None:
        return None
    return ("Miedo extremo" if v < 25 else "Miedo" if v < 45 else "Neutral" if v <= 55 else "Codicia" if v <= 75
            else "Codicia extrema")


def attach(d, cls, interval, sent):
    """Añade fng y vix a las velas de un activo sin mirar al futuro.

    Velas diarias: el valor del mismo día ya se conoce al cierre de la vela.
    Velas de 1 hora: se usa el del día anterior (el del día aún no se ha publicado entero).
    """
    day = d.index.normalize()
    lag = pd.Timedelta(days=0 if interval == "1d" else 1)
    for col, key in (("fng", "fng_cripto" if cls == "cripto" else "fng_acciones"), ("vix", "vix")):
        s = sent.get(key)
        if s is None or s.empty:
            d[col] = float("nan")
            continue
        s = s[~s.index.duplicated(keep="last")].sort_index()
        days = (day - lag).unique()
        vals = s.reindex(s.index.union(days)).ffill(limit=4).reindex(day - lag)
        d[col] = vals.to_numpy()
    return d


def snapshot_meta(sent, breadth):
    """Valores actuales para la web."""
    def last(key):
        s = sent.get(key)
        if s is None or s.empty:
            return None
        return {"valor": round(float(s.iloc[-1]), 1), "fecha": s.index[-1].date().isoformat(),
                "etiqueta": label(float(s.iloc[-1])) if key != "vix" else None,
                "hist": [round(float(x), 1) for x in s.iloc[-90:].to_numpy()]}
    return {"fng_cripto": last("fng_cripto"), "fng_acciones": last("fng_acciones"), "vix": last("vix"),
            "amplitud": breadth}


if __name__ == "__main__":
    update()
    print(json.dumps({k: (len(v), str(v.index[-1].date())) for k, v in load().items()}))
