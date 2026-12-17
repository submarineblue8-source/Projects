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


_HOURLY = {}


def prefetch_stock_hourly(items):
    """Velas de 1 hora recientes de todas las acciones de una vez (Alpaca si hay clave; si no, Yahoo en bloque)."""
    if _HOURLY:
        return
    tick = [x["ticker"] for x in items]
    if sources.alpaca_ok():
        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(8) as ex:
            for t, df in zip(tick, ex.map(lambda t: sources.alpaca_hourly(t, days=RECENT_DAYS["1h"] + 3), tick)):
                _HOURLY[t] = df
        return
    try:
        import yfinance as yf
        for i in range(0, len(tick), 50):
            _HOURLY.update(data._fetch(yf, tick[i:i + 50], "5d", "1h", threads=True))
    except Exception as e:
        print(f"  Yahoo no respondió para las velas de 1 hora ({type(e).__name__})")


def _recent_stock_hourly(item):
    return _HOURLY.get(item["ticker"])


def _recent(cls, item, interval, cg_price):
    days = RECENT_DAYS[interval]
    if cls == "cripto":
        df, _ = sources.crypto(item["symbol"], interval, cg_price or item.get("ref_price"), days=days, min_rows=1)
        return df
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
    today = pd.Timestamp.utcnow().tz_localize(None).normalize()
    if t.empty or (len(daily) and daily.index[-1] > day) or (len(daily) and daily.index[-1] == day and day != today):
        return daily
    row = pd.DataFrame({"open": [t.open.iloc[0]], "high": [t.high.max()], "low": [t.low.min()],
                        "close": [t.close.iloc[-1]], "volume": [t.volume.sum()]}, index=[day])
    return _merge(daily, row)


def refresh(uni, interval, budget=None, hourly=True):
    """Añade las velas recientes a las guardadas. Devuelve cuántos activos se actualizaron.
    budget: segundos máximos; se empieza por los activos actualizados hace más tiempo, así que
    con muchos activos (top 1000) cada pasada continúa por donde lo dejó la anterior."""
    t0 = time.time()
    cg = live_crypto_prices(uni.get("cripto", [])) if "cripto" in uni else {}
    if "acciones" in uni and hourly:
        prefetch_stock_hourly(uni["acciones"])

    def one(job):
        cls, item = job
        if budget and time.time() - t0 > budget:
            return "skip"
        p = data._path(cls, item["ticker"], interval)
        if not p.exists():  # activo nuevo en la lista: se descarga su historial completo una vez
            try:
                if cls == "cripto":
                    full, _ = sources.crypto(item["symbol"], interval, cg.get(item.get("cg_id")) or item.get("ref_price"))
                elif interval == "1d":
                    full = sources.nasdaq_daily(item["ticker"])
                else:
                    full = data._yahoo_one(item, cls, "730d", "1h")
            except Exception:
                full = None
            if full is None or len(full) < (250 if interval == "1d" else 300):
                return "miss"
            _utc_naive(full).to_csv(p)
        old = _utc_naive(pd.read_csv(p, index_col=0, parse_dates=True))
        price = cg.get(item.get("cg_id")) if cls == "cripto" else None
        try:
            new = _utc_naive(_recent(cls, item, interval, price))
        except Exception:
            new = None
        df = _merge(old, new)
        if cls == "acciones" and interval == "1d" and hourly:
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
        return "ok" if new is not None else "old"

    from collections import Counter
    from concurrent.futures import ThreadPoolExecutor
    jobs = [(cls, item) for cls, items in uni.items() for item in items]
    if budget:
        def age(j):
            p = data._path(j[0], j[1]["ticker"], interval)
            return p.stat().st_mtime if p.exists() else 0
        jobs.sort(key=age)
    with ThreadPoolExecutor(8) as ex:
        res = Counter(ex.map(one, jobs))
    n_ok, n_miss = res["ok"], res["miss"]
    extra = f", {res['skip']} quedan para la próxima pasada" if res["skip"] else ""
    print(f"Velas recientes de {interval}: {n_ok} activos actualizados, {n_miss} sin caché{extra} · {time.time() - t0:.0f} s", flush=True)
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
    opps = scanner.scan(prep, graded, interval)
    p = export.build(prep, graded, opps, uni, interval, live=saved.get("fecha") or True)
    if interval == "1d":
        # Top 1000: velas recientes una vez por hora (son 1.800 activos) y recálculo de indicadores y señales
        ext = universe.load_ext()
        out = config.ROOT / "web" / "data" / "ampliado.json"
        if ext and (dt.datetime.utcnow().minute < 15 or not out.exists()):
            try:
                # Máximo 3 minutos por hora: el bucle de 15 minutos no se retrasa
                refresh(ext, "1d", budget=180, hourly=False)
                from .ampliado import run_ext
                run_ext(graded, live=saved.get("fecha") or True)
            except Exception as e:
                print(f"Ampliado: no se pudo actualizar ({type(e).__name__}: {e})")
        try:
            from . import apertura
            apertura.build(uni)
        except Exception as e:
            print(f"Antes de la apertura: no se pudo generar ({type(e).__name__}: {e})")
    print(f"Indicadores y señales de {interval} recalculados en {time.time() - t0:.0f} s → {p.name} "
          f"({len(opps)} señales activas) · {dt.datetime.utcnow():%H:%M} UTC", flush=True)
    return True
