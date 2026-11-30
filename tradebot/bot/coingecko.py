"""CoinGecko: fuente principal de los precios de cripto.

El plan gratuito da 1 año de cierres diarios por moneda (sin máximos ni mínimos del día) y
unas 30 peticiones por minuto. Por eso:
- El último año sale de CoinGecko y manda sobre cualquier otra fuente.
- Yahoo solo aporta los años anteriores y los máximos/mínimos de cada día, y únicamente en los
  días en que su cierre coincide con el de CoinGecko (±2 %). Si no coincide, se usa CoinGecko.
- Si Yahoo no tiene la moneda o la tiene mal (otra moneda con el mismo código, precios redondeados),
  se usa solo CoinGecko.

Clave opcional: variable de entorno COINGECKO_API_KEY (clave «Demo» gratuita de coingecko.com).
Sin clave funciona igual, pero más despacio para no superar el límite.
"""
import os
import time

import numpy as np
import pandas as pd

BASE = "https://api.coingecko.com/api/v3"
KEY = os.environ.get("COINGECKO_API_KEY", "").strip()
PAUSE = 2.2 if KEY else 6.5  # segundos entre peticiones (≈27/min con clave, ≈9/min sin ella)
_last = [0.0]
BUDGET = (6 if KEY else 3) * 60  # segundos máximos de CoinGecko por ejecución; el resto se completa en las siguientes
_state = {"start": None, "fails": 0, "off": False}


class Skip(Exception):
    """CoinGecko no disponible ahora (límite de peticiones o presupuesto de tiempo agotado)."""


def _get(path, params):
    if _state["start"] is None:
        _state["start"] = time.time()
    if _state["off"] or time.time() - _state["start"] > BUDGET:
        _state["off"] = True
        raise Skip()
    import requests
    headers = {"accept": "application/json"}
    if KEY:
        headers["x-cg-demo-api-key"] = KEY
    for intento in range(5):
        wait = PAUSE - (time.time() - _last[0])
        if wait > 0:
            time.sleep(wait)
        _last[0] = time.time()
        r = requests.get(BASE + path, params=params, headers=headers, timeout=40)
        if r.status_code == 429:
            if intento >= 1:
                break
            time.sleep(20)
            continue
        r.raise_for_status()
        _state["fails"] = 0
        return r.json()
    _state["fails"] += 1
    if _state["fails"] >= 4:  # cuatro rechazos seguidos: CoinGecko nos limita; se deja para la próxima ejecución
        _state["off"] = True
        print("  CoinGecko limita las peticiones: el resto de monedas usa Yahoo verificado con el precio de CoinGecko")
    raise Skip()


def daily(cg_id, days=365):
    """Velas diarias (UTC) de CoinGecko con el mismo calendario que Yahoo.

    CoinGecko da el precio a las 00:00 UTC de cada día, que es el CIERRE del día anterior.
    El último punto es el precio de ahora mismo: cierre provisional de hoy.
    """
    js = _get(f"/coins/{cg_id}/market_chart", {"vs_currency": "usd", "days": days, "interval": "daily",
                                                "precision": "full"})
    return from_chart(js)


CACHE = None  # se fija al importar config (abajo)


def cache_path(cid):
    from . import config
    d = config.DATA_DIR / "coingecko"
    d.mkdir(parents=True, exist_ok=True)
    return d / f"{cid}.csv"


def backfill(items, max_coins=None):
    """Rellena la caché de las monedas que aún no la tienen (o la tienen atrasada), por orden de capitalización.

    Se ejecuta en cada pasada (también cada 2 horas) con el presupuesto de tiempo: sin clave caben unas
    15-25 monedas por pasada, así que la caché completa se forma en unas horas sin bloquear nada.
    """
    today = pd.Timestamp.utcnow().tz_localize(None).normalize()
    done = 0
    for it in items:
        cid = it.get("cg_id")
        if not cid or _state["off"]:
            continue
        p = cache_path(cid)
        if p.exists():
            try:
                last = pd.read_csv(p, index_col=0, parse_dates=True).index[-1]
                if last >= today - pd.Timedelta(days=1):
                    continue
            except Exception:
                pass
        try:
            cached_daily(it, allow_fetch=True)
            done += 1
        except Skip:
            break
        except Exception:
            continue
        if max_coins and done >= max_coins:
            break
    have = sum(1 for it in items if it.get("cg_id") and cache_path(it["cg_id"]).exists())
    print(f"  CoinGecko: {done} monedas añadidas a la caché en esta pasada; {have} de {len(items)} con historial propio", flush=True)
    return done


def cached_daily(item, allow_fetch=False):
    """Velas diarias con caché en data/coingecko/<id>.csv (se guarda en el repositorio).

    - Si la caché llega hasta ayer: no se llama a CoinGecko; el cierre provisional de hoy es el precio
      actual que ya vino en el ranking (/coins/markets).
    - Si faltan días: se piden solo esos días (una llamada).
    - Si no hay caché: se descarga el año completo (solo la primera vez).
    """
    cid = item["cg_id"]
    p = cache_path(cid)
    today = pd.Timestamp.utcnow().tz_localize(None).normalize()
    old = None
    if p.exists():
        try:
            old = pd.read_csv(p, index_col=0, parse_dates=True)[["close", "volume"]]
        except Exception:
            old = None
    if old is not None and len(old) and old.index[-1] >= today - pd.Timedelta(days=1):
        closed = old
    elif not allow_fetch and (old is None or not len(old)):
        return None  # sin caché todavía: la rellenará backfill() poco a poco
    else:
        gap = 365 if old is None or not len(old) else int((today - old.index[-1]).days) + 2
        js = _get(f"/coins/{cid}/market_chart", {"vs_currency": "usd", "days": min(365, max(2, gap)),
                                                 "interval": "daily", "precision": "full"})
        new = from_chart(js)
        if new is None:
            return None
        new = new[new.index < today][["close", "volume"]]
        closed = new if old is None else pd.concat([old[~old.index.isin(new.index)], new]).sort_index()
        closed = closed[closed.index >= today - pd.Timedelta(days=400)]
        closed.to_csv(p)
    df = closed[closed.index < today].copy()
    ref = item.get("ref_price")
    if ref:
        df.loc[today] = [float(ref), float(item.get("volume_24h") or (df["volume"].iloc[-1] if len(df) else 0))]
    df = df.sort_index()
    df["open"] = df["close"].shift().fillna(df["close"])
    df["high"] = df[["open", "close"]].max(axis=1)
    df["low"] = df[["open", "close"]].min(axis=1)
    df.index.name = "Date"
    return df[["open", "high", "low", "close", "volume"]]


def from_chart(js):
    pr = pd.DataFrame(js.get("prices", []), columns=["t", "close"])
    vo = pd.DataFrame(js.get("total_volumes", []), columns=["t", "volume"])
    if pr.empty:
        return None
    ts = pd.to_datetime(pr["t"], unit="ms")
    midnight = (ts == ts.dt.normalize())
    day = ts.dt.normalize() - pd.to_timedelta(midnight.astype(int), unit="D")
    df = pd.DataFrame({"close": pr["close"].to_numpy(), "volume": vo["volume"].reindex(pr.index).to_numpy()}, index=day)
    df = df[~df.index.duplicated(keep="last")].sort_index()
    df = df[df["close"] > 0]
    df["open"] = df["close"].shift().fillna(df["close"])
    df["high"] = df[["open", "close"]].max(axis=1)
    df["low"] = df[["open", "close"]].min(axis=1)
    df.index.name = "Date"
    return df[["open", "high", "low", "close", "volume"]]


def _quantized(close):
    c = close.dropna()
    return len(c) > 30 and (c.diff().iloc[1:] == 0).mean() > 0.25


def match(yahoo, cg):
    """Mediana del error relativo entre Yahoo y CoinGecko en los días comunes (None si no hay)."""
    if yahoo is None or cg is None:
        return None
    common = yahoo.index.intersection(cg.index[:-1])  # sin el día de hoy (provisional)
    if len(common) < 30:
        return None
    return float(np.nanmedian(np.abs(yahoo.loc[common, "close"].to_numpy() / cg.loc[common, "close"].to_numpy() - 1)))


def merge(yahoo, cg, tol=0.02):
    """Une Yahoo (historial largo y máximos/mínimos) con CoinGecko (precio de referencia).

    Devuelve (velas, resumen).
    """
    if cg is None or cg.empty:
        return yahoo, "solo Yahoo (CoinGecko sin datos)"
    err = match(yahoo, cg)
    if yahoo is None or err is None or err > tol or _quantized(yahoo.loc[yahoo.index >= cg.index[0], "close"]):
        why = ("Yahoo no la tiene" if yahoo is None else "precios de Yahoo redondeados"
               if err is not None and err <= tol else "Yahoo no coincide")
        return cg.copy(), f"solo CoinGecko ({len(cg)} días; {why})"
    y = yahoo.copy()
    y = y[y.index <= cg.index[-1]]
    days = cg.index
    yc = y["close"].reindex(days)
    bad = (yc.isna()) | ((yc / cg["close"] - 1).abs() > tol)
    fixed = int(bad.sum())
    out = pd.concat([y[~y.index.isin(days[bad.to_numpy()])], cg[bad.to_numpy()]]).sort_index()
    # cierre de cada día del último año = CoinGecko; máximos y mínimos ajustados para contenerlo
    c = cg["close"].reindex(out.index)
    has = c.notna()
    out.loc[has, "close"] = c[has]
    out.loc[has, "high"] = out.loc[has, ["high", "close", "open"]].max(axis=1)
    out.loc[has, "low"] = out.loc[has, ["low", "close", "open"]].min(axis=1)
    return out, f"CoinGecko {len(cg)} días ({fixed} corregidos) + Yahoo {int((out.index < days[0]).sum())} días anteriores"
