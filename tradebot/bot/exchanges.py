"""Exchanges de respaldo para las criptomonedas que no están en Binance ni en Coinbase
(XMR, LEO, OKB, KCS, GT, BGB, HTX, KAS, XDC, MNT, BSV…).

Todas son APIs públicas sin clave. Cada función devuelve velas OHLCV con índice en UTC (sin zona)
o None. Quien llama comprueba que el precio coincide con CoinGecko (±5 %) y que las velas son recientes,
para no mezclar monedas distintas con el mismo código ni pares abandonados.
"""
import time

import pandas as pd

COLS = ["open", "high", "low", "close", "volume"]


def _S():
    from .sources import S
    return S()


def _df(rows, unit):
    if not rows:
        return None
    df = pd.DataFrame(rows, columns=["t"] + COLS)
    df.index = pd.to_datetime(pd.to_numeric(df["t"]), unit=unit)
    df = df[COLS].apply(pd.to_numeric, errors="coerce").dropna()
    df = df[(df[["open", "high", "low", "close"]] > 0).all(axis=1)]
    df = df[~df.index.duplicated(keep="last")].sort_index()
    return df if len(df) else None


def _get(url, params=None):
    try:
        r = _S().get(url, params=params, timeout=25)
        return r.json() if r.status_code == 200 else None
    except Exception:
        return None


def okx(sym, interval, days):
    bar = {"1h": "1H", "1d": "1Dutc"}[interval]
    want = days * (24 if interval == "1h" else 1)
    rows, after = [], None
    for _ in range(60):
        p = {"instId": f"{sym}-USDT", "bar": bar, "limit": 100}
        if after:
            p["after"] = after
        js = _get("https://www.okx.com/api/v5/market/history-candles", p)
        data = (js or {}).get("data") or []
        if not data:
            break
        rows += [r[:6] for r in data]
        after = data[-1][0]
        if len(rows) >= want or len(data) < 100:
            break
        time.sleep(0.12)
    return _df(rows, "ms")


def kraken(sym, interval, days):
    iv = {"1h": 60, "1d": 1440}[interval]
    for pair in (f"{sym}USD", f"X{sym}ZUSD"):
        js = _get("https://api.kraken.com/0/public/OHLC", {"pair": pair, "interval": iv})
        res = (js or {}).get("result") or {}
        k = [x for x in res if x != "last"]
        if k:
            return _df([[r[0], r[1], r[2], r[3], r[4], r[6]] for r in res[k[0]]], "s")
    return None


def kucoin(sym, interval, days):
    typ = {"1h": "1hour", "1d": "1day"}[interval]
    step = 3600 if interval == "1h" else 86400
    end, start_lim = int(time.time()), int(time.time() - days * 86400)
    rows = []
    for _ in range(10):
        st = max(start_lim, end - step * 1500)
        js = _get("https://api.kucoin.com/api/v1/market/candles",
                  {"type": typ, "symbol": f"{sym}-USDT", "startAt": st, "endAt": end})
        data = (js or {}).get("data") or []
        if not data:
            break
        rows += [[r[0], r[1], r[3], r[4], r[2], r[5]] for r in data]  # t, open, close, high, low, vol
        end = st
        if end <= start_lim:
            break
        time.sleep(0.15)
    return _df(rows, "s")


def gate(sym, interval, days):
    js = _get("https://api.gateio.ws/api/v4/spot/candlesticks",
              {"currency_pair": f"{sym}_USDT", "interval": interval, "limit": 1000})
    if not isinstance(js, list):
        return None
    return _df([[r[0], r[5], r[3], r[4], r[2], r[6]] for r in js], "s")  # t, quote_vol, close, high, low, open, base_vol


def mexc(sym, interval, days):
    iv = {"1h": "60m", "1d": "1d"}[interval]
    js = _get("https://api.mexc.com/api/v3/klines", {"symbol": f"{sym}USDT", "interval": iv, "limit": 1000})
    if not isinstance(js, list):
        return None
    return _df([r[:6] for r in js], "ms")


def bitfinex(sym, interval, days):
    tf = {"1h": "1h", "1d": "1D"}[interval]
    for pair in (f"t{sym}USD", f"t{sym}:USD"):
        js = _get(f"https://api-pub.bitfinex.com/v2/candles/trade:{tf}:{pair}/hist", {"limit": 10000, "sort": 1})
        if isinstance(js, list) and js and isinstance(js[0], list):
            return _df([[r[0], r[1], r[3], r[4], r[2], r[5]] for r in js], "ms")  # MTS, OPEN, CLOSE, HIGH, LOW, VOL
    return None


def htx(sym, interval, days):
    per = {"1h": "60min", "1d": "1day"}[interval]
    js = _get("https://api.huobi.pro/market/history/kline", {"symbol": f"{sym.lower()}usdt", "period": per, "size": 2000})
    data = (js or {}).get("data") or []
    return _df([[r["id"], r["open"], r["high"], r["low"], r["close"], r.get("amount", 0)] for r in data], "s")


def bitget(sym, interval, days):
    g = {"1h": "1h", "1d": "1day"}[interval]
    js = _get("https://api.bitget.com/api/v2/spot/market/candles", {"symbol": f"{sym}USDT", "granularity": g, "limit": 1000})
    data = (js or {}).get("data") or []
    return _df([r[:6] for r in data], "ms")


ALL = [("OKX", okx), ("Kraken", kraken), ("KuCoin", kucoin), ("Gate", gate), ("MEXC", mexc),
       ("Bitfinex", bitfinex), ("HTX", htx), ("Bitget", bitget)]


def fresh(df, interval):
    """Velas al día: la última, como mucho 3 horas (1 h) o 3 días (diario) atrás. Descarta pares abandonados."""
    if df is None or not len(df):
        return False
    lim = pd.Timedelta(hours=3) if interval == "1h" else pd.Timedelta(days=3)
    return pd.Timestamp.utcnow().tz_localize(None) - df.index[-1] <= lim
