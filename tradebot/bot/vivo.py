"""Actualización «en vivo» (cada 15 minutos).

Reutiliza las velas guardadas por la última pasada completa (caché de GitHub Actions) y
solo descarga las velas recientes de cada activo. Con ellas recalcula todos los indicadores,
las señales activas, los veredictos y el resumen por plazos.

Lo que NO recalcula (no cambia en 15 minutos y es lo más lento): la validación estadística de
las reglas. Usa la de la última pasada completa (diaria para velas de 1 día, cada 2 horas para
las de 1 hora). Tampoco guarda fotos para el seguimiento: eso lo hacen las pasadas completas.
"""
import datetime as dt
import time

import pandas as pd

from . import config, data, sources

RECENT_DAYS = {"1d": 12, "1h": 4}


def _utc_naive(df):
    if df is None or not len(df):
        return None
    df = df.copy()
    df.index = pd.to_datetime(df.index, utc=True).tz_convert(None)
    return df[["open", "high", "low", "close", "volume"]]


def _merge(old, new):
    if new is None or not len(new):
        return old
    out = pd.concat([old[~old.index.isin(new.index)], new]).sort_index()
    return out[~out.index.duplicated(keep="last")]


def live_crypto_prices(items):
    """Precio actual de CoinGecko para todas las monedas en una sola petición."""
    from . import coingecko
    ids = [x["cg_id"] for x in items if x.get("cg_id")]
    out = {}
    for i in range(0, len(ids), 200):
        try:
            js = coingecko._get("/simple/price", {"ids": ",".join(ids[i:i + 200]), "vs_currencies": "usd"})
            out.update({k: v.get("usd") for k, v in js.items() if v.get("usd")})
        except Exception as e:
            print(f"  CoinGecko no respondió ({type(e).__name__}); el precio de hoy sale del exchange")
    return out


def _recent_stock_hourly(item):
    if sources.alpaca_ok():
        df = sources.alpaca_hourly(item["ticker"], days=RECENT_DAYS["1h"] + 3)
        if df is not None:
            return df
    return data._yahoo_one(item, "acciones", "5d", "1h")


def _recent(cls, item, interval, cg_price):
    days = RECENT_DAYS[interval]
    if cls == "cripto":
        for fn in (sources.binance, sources.coinbase):
            try:
                df = fn(item["symbol"], interval, days)
            except Exception:
                df = None
            if df is None or not len(df):
                continue
            ref = cg_price or item.get("ref_price")
            if ref and abs(float(df["close"].iloc[-1]) / float(ref) - 1) > 0.05:
                continue
            return df
        return None
    if interval == "1h":
        return _recent_stock_hourly(item)
    return sources.nasdaq_daily(item["ticker"], years=days / 365.25)


def _today_from_hourly(daily, hourly):
    """Vela diaria de hoy en una acción, construida con sus velas de 1 hora (mientras la bolsa está abierta)."""
    if hourly is None or not len(hourly):
        return daily
    h = _utc_naive(hourly)
    day = h.index[-1].normalize()
    t = h[h.index.normalize() == day]
    if t.empty or (len(daily) and daily.index[-1] > day):
        return daily
    row = pd.DataFrame({"open": [t.open.iloc[0]], "high": [t.high.max()], "low": [t.low.min()],
                        "close": [t.close.iloc[-1]], "volume": [t.volume.sum()]}, index=[day])
    return _merge(daily, row)


def refresh(uni, interval):
    """Añade las velas recientes a las guardadas. Devuelve cuántos activos se actualizaron."""
    t0 = time.time()
    cg = live_crypto_prices(uni.get("cripto", [])) if "cripto" in uni else {}
    n_ok = n_miss = 0
    for cls, items in uni.items():
        for item in items:
            p = data._path(cls, item["ticker"], interval)
            if not p.exists():
                n_miss += 1
                continue
            old = _utc_naive(pd.read_csv(p, index_col=0, parse_dates=True))
            price = cg.get(item.get("cg_id")) if cls == "cripto" else None
            try:
                new = _utc_naive(_recent(cls, item, interval, price))
            except Exception:
                new = None
            df = _merge(old, new)
            if cls == "acciones" and interval == "1d":
                try:
                    df = _today_from_hourly(df, _recent_stock_hourly(item))
                except Exception:
                    pass
            if cls == "cripto" and price:
                if interval == "1d":
                    df = data._with_cg_price(df, price)
                elif df.index[-1] >= pd.Timestamp.utcnow().tz_localize(None).floor("h"):
                    i = df.index[-1]
                    df.loc[i, "close"] = float(price)
                    df.loc[i, "high"] = max(df.loc[i, "high"], float(price))
                    df.loc[i, "low"] = min(df.loc[i, "low"], float(price))
            df.to_csv(p)
            n_ok += new is not None
        print(f"  {cls}: velas de {interval} al día", flush=True)
    print(f"Velas recientes de {interval}: {n_ok} activos actualizados, {n_miss} sin caché · {time.time() - t0:.0f} s", flush=True)
    return n_ok, n_miss


def run(interval):
    import pickle
    from . import export, scanner, stats, universe
    uni = universe.load()
    gp = config.DATA_DIR / f"graded_{interval}.pkl"
    if not uni or not gp.exists():
        print(f"Sin caché de la última pasada completa ({interval}); se omite hasta que exista.")
        return False
    refresh(uni, interval)
    t0 = time.time()
    prep = stats.prepare(data.load(uni, interval), interval)
    saved = pickle.loads(gp.read_bytes())
    graded = saved["graded"]
    opps = scanner.scan(prep, graded)
    p = export.build(prep, graded, opps, uni, interval, live=saved.get("fecha") or True)
    print(f"Indicadores y señales de {interval} recalculados en {time.time() - t0:.0f} s → {p.name} "
          f"({len(opps)} señales activas) · {dt.datetime.utcnow():%H:%M} UTC", flush=True)
    return True
