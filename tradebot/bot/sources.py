"""Fuentes de velas (sin Yahoo salvo como último recurso).

- Acciones, diario: Nasdaq (api.nasdaq.com), la misma web oficial que ya usamos para la capitalización.
- Acciones, 1 hora: Alpaca (cuenta gratuita; variables ALPACA_KEY y ALPACA_SECRET). Sin clave, Yahoo.
- Cripto, diario y 1 hora: Binance (dominio público de datos, sin clave) y, si no tiene la moneda,
  Coinbase Exchange (sin clave). El precio se verifica siempre con CoinGecko.
"""
import datetime as dt
import os
import time

import pandas as pd

UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
                    "Chrome/126.0 Safari/537.36", "Accept": "application/json, text/plain, */*",
      "Accept-Language": "en-US,en;q=0.9", "Origin": "https://www.nasdaq.com", "Referer": "https://www.nasdaq.com/"}
COLS = ["open", "high", "low", "close", "volume"]


def _session():
    import requests
    s = requests.Session()
    s.headers.update(UA)
    return s


_S = None


def S():
    global _S
    if _S is None:
        _S = _session()
    return _S


def _num(x):
    if x is None:
        return float("nan")
    x = str(x).replace("$", "").replace(",", "").strip()
    try:
        return float(x)
    except ValueError:
        return float("nan")


def _clean(df):
    if df is None or df.empty:
        return None
    df = df[COLS].astype(float).dropna()
    df = df[(df[["open", "high", "low", "close"]] > 0).all(axis=1)]
    df = df[~df.index.duplicated(keep="last")].sort_index()
    df.index.name = "Date"
    return df if len(df) else None


# ------------------------------------------------------------------ Nasdaq (acciones, diario)
def nasdaq_last(sym, assetclass="stocks"):
    """Último cierre oficial (el historial de Nasdaq va unos días por detrás)."""
    import re
    try:
        r = S().get(f"https://api.nasdaq.com/api/quote/{sym}/info", params={"assetclass": assetclass}, timeout=20)
        d = (r.json() or {}).get("data") or {}
    except Exception:
        return None
    best = None
    for k in ("secondaryData", "primaryData"):  # fuera de horario, el cierre está en secondaryData
        x = d.get(k) or {}
        m = re.search(r"([A-Z][a-z]{2} \d{1,2}, \d{4})", str(x.get("lastTradeTimestamp") or ""))
        p = _num(x.get("lastSalePrice"))
        if m and p == p:
            ts = "after" in str(x.get("lastTradeTimestamp")).lower() or "pre" in str(x.get("lastTradeTimestamp")).lower()
            if not ts:
                best = (pd.Timestamp(dt.datetime.strptime(m.group(1), "%b %d, %Y")), p)
                break
    return best


def _fill_recent(df, symbol):
    """El historial de Nasdaq tarda unos días en publicar las últimas sesiones (p. ej. el viernes 27/11):
    esos días se completan con el diario reciente de Yahoo, con apertura, máximo y mínimo reales."""
    if df is None or not len(df):
        return df
    for host in ("query1", "query2"):
        try:
            r = S().get(f"https://{host}.finance.yahoo.com/v8/finance/chart/{symbol}", params={"interval": "1d", "range": "1mo"}, timeout=20)
            res = r.json()["chart"]["result"][0]
            q = res["indicators"]["quote"][0]
            y = pd.DataFrame({c: q[c] for c in COLS}, index=pd.to_datetime(res["timestamp"], unit="s"))
            y.index = y.index.tz_localize("UTC").tz_convert("America/New_York").tz_localize(None).normalize()
            y = y.dropna()
            y = y[(y[["open", "high", "low", "close"]] > 0).all(axis=1) & (y.index > df.index[-1])]
            if len(y):
                df = pd.concat([df, y[COLS]]).sort_index()
                df = df[~df.index.duplicated(keep="last")]
            return df
        except Exception:
            continue
    return df


_NASDAQ = {"ok": None}


def nasdaq_ok():
    """api.nasdaq.com deja de responder a veces desde los servidores de GitHub (se queda colgado 40 s por petición).
    Se prueba una vez por pasada; si no responde, todo va directamente a Yahoo."""
    if _NASDAQ["ok"] is None:
        try:
            r = S().get("https://api.nasdaq.com/api/quote/AAPL/info", params={"assetclass": "stocks"}, timeout=8)
            _NASDAQ["ok"] = r.status_code == 200 and bool((r.json() or {}).get("data"))
        except Exception:
            _NASDAQ["ok"] = False
        if not _NASDAQ["ok"]:
            print("Nasdaq no responde desde aquí: las velas diarias de acciones salen de Yahoo.", flush=True)
    return _NASDAQ["ok"]


def _yf():
    import yfinance as yf
    try:
        from . import config
        yf.set_tz_cache_location(str(config.DATA_DIR / ".yf_cache"))
    except Exception:
        pass
    return yf


def yahoo_batch(tickers, period="2y", chunk=200, interval="1d"):
    """Velas de muchas acciones de golpe (Yahoo, unas 200 por petición). Devuelve {ticker: DataFrame}."""
    yf = _yf()
    out, tickers = {}, list(dict.fromkeys(tickers))
    for i in range(0, len(tickers), chunk):
        part = tickers[i:i + chunk]
        for intento in range(4):
            try:
                df = yf.download(part, period=period, interval=interval, group_by="ticker", auto_adjust=True,
                                 threads=True, progress=False)
                break
            except Exception as e:
                df = None
                time.sleep(15 * (intento + 1))
        if df is None or df.empty:
            continue
        for t in part:
            try:
                multi = hasattr(df.columns, "levels") and t in df.columns.get_level_values(0)
                if not multi and len(part) > 1:
                    continue
                sub = (df[t] if multi else df)[["Open", "High", "Low", "Close", "Volume"]].dropna(how="all")
                sub.columns = COLS
                sub = sub.dropna(subset=["open", "high", "low", "close"])
                sub["volume"] = sub["volume"].fillna(0)
                sub = sub[(sub[["open", "high", "low", "close"]] > 0).all(axis=1)]
                if len(sub):
                    sub.index = pd.to_datetime(sub.index).tz_localize(None) if getattr(sub.index, "tz", None) else pd.to_datetime(sub.index)
                    sub.index.name = "Date"
                    out[t] = sub
            except Exception:
                pass
    return out


def yahoo_daily(symbol, years=2):
    period = "1mo" if years <= 0.09 else "3mo" if years <= 0.25 else f"{max(1, int(-(-years // 1)))}y"
    return yahoo_batch([symbol.replace(".", "-")], period=period).get(symbol.replace(".", "-"))


def nasdaq_daily(symbol, years=10, assetclass="stocks"):
    """Historial diario de Nasdaq + el último cierre. Precios ajustados por splits, no por dividendos.
    Si Nasdaq no responde desde aquí, Yahoo (mismo formato)."""
    if not nasdaq_ok():
        return yahoo_daily(symbol, years)
    sym = symbol.replace("-", ".").upper()  # BRK-B -> BRK.B
    end = dt.date.today()
    start = end - dt.timedelta(days=int(365.25 * years))
    for attempt in range(2):
        try:
            r = S().get(f"https://api.nasdaq.com/api/quote/{sym}/historical",
                        params={"assetclass": assetclass, "fromdate": start.isoformat(), "todate": end.isoformat(),
                                "limit": 9999}, timeout=25)
            if r.status_code == 200:
                rows = ((r.json().get("data") or {}).get("tradesTable") or {}).get("rows") or []
                if rows:
                    df = pd.DataFrame(rows)
                    df.index = pd.to_datetime(df["date"], format="%m/%d/%Y")
                    for c in COLS:
                        df[c] = df[c].map(_num)
                    df = _clean(df)
                    df = _fill_recent(df, symbol)
                    last = nasdaq_last(sym, assetclass)
                    if df is not None and last and last[0] > df.index[-1]:
                        df.loc[last[0]] = [last[1], last[1], last[1], last[1], 0.0]
                        df = df.sort_index()
                    return df
                return None
        except Exception:
            pass
        time.sleep(1.5 * (attempt + 1))
    return None


# ------------------------------------------------------------------ Alpaca (acciones, 1 hora)
def alpaca_ok():
    return bool(os.environ.get("ALPACA_KEY") and os.environ.get("ALPACA_SECRET"))


def alpaca_hourly(symbol, days=730):
    if not alpaca_ok():
        return None
    import requests
    h = {"APCA-API-KEY-ID": os.environ["ALPACA_KEY"], "APCA-API-SECRET-KEY": os.environ["ALPACA_SECRET"]}
    start = (dt.datetime.utcnow() - dt.timedelta(days=days)).strftime("%Y-%m-%dT00:00:00Z")
    rows, token = [], None
    for _ in range(40):
        p = {"timeframe": "1Hour", "start": start, "limit": 10000, "adjustment": "split", "feed": "iex"}
        if token:
            p["page_token"] = token
        r = requests.get(f"https://data.alpaca.markets/v2/stocks/{symbol.replace('-', '.')}/bars", params=p,
                         headers=h, timeout=40)
        if r.status_code != 200:
            break
        js = r.json()
        rows += js.get("bars") or []
        token = js.get("next_page_token")
        if not token:
            break
    if not rows:
        return None
    df = pd.DataFrame(rows)
    df.index = pd.to_datetime(df["t"], utc=True).dt.tz_convert(None)
    df = df.rename(columns={"o": "open", "h": "high", "l": "low", "c": "close", "v": "volume"})
    # solo sesión regular (9:30-16:00 Nueva York), como el resto del bot
    ny = df.index.tz_localize("UTC").tz_convert("America/New_York")
    mins = ny.hour * 60 + ny.minute
    df = df[(mins >= 9 * 60) & (mins < 16 * 60)]
    return _clean(df)


# ------------------------------------------------------------------ Binance (cripto)
BINANCE = "https://data-api.binance.vision/api/v3/klines"


def binance(symbol, interval="1d", days=3650):
    pair = f"{symbol.upper()}USDT"
    start = int((time.time() - days * 86400) * 1000)
    rows = []
    for _ in range(60):
        try:
            r = S().get(BINANCE, params={"symbol": pair, "interval": interval, "startTime": start, "limit": 1000},
                        timeout=30)
        except Exception:
            return None
        if r.status_code != 200:
            return None if not rows else _bin_df(rows)
        js = r.json()
        if not js:
            break
        rows += js
        if len(js) < 1000:
            break
        start = js[-1][0] + 1
        time.sleep(0.05)
    return _bin_df(rows) if rows else None


def _bin_df(rows):
    df = pd.DataFrame([r[:6] for r in rows], columns=["t"] + COLS)
    df.index = pd.to_datetime(df["t"], unit="ms")
    return _clean(df)


# ------------------------------------------------------------------ Coinbase (cripto, respaldo)
def coinbase(symbol, interval="1d", days=3650):
    gran = 86400 if interval == "1d" else 3600
    prod = f"{symbol.upper()}-USD"
    end = dt.datetime.utcnow()
    start_lim = end - dt.timedelta(days=days)
    rows = []
    for _ in range(80):
        st = max(start_lim, end - dt.timedelta(seconds=gran * 299))
        try:
            r = S().get(f"https://api.exchange.coinbase.com/products/{prod}/candles",
                        params={"granularity": gran, "start": st.isoformat(), "end": end.isoformat()}, timeout=30)
        except Exception:
            break
        if r.status_code != 200:
            break
        js = r.json()
        if not js:
            break
        rows += js
        end = st
        if end <= start_lim:
            break
        time.sleep(0.12)
    if not rows:
        return None
    df = pd.DataFrame(rows, columns=["t", "low", "high", "open", "close", "volume"])
    df.index = pd.to_datetime(df["t"], unit="s")
    return _clean(df)


def crypto(symbol, interval, ref=None, days=None, min_rows=60):
    """Binance, Coinbase y, si ninguno tiene la moneda, otros exchanges reconocidos (ver bot/exchanges.py).

    Se descarta una fuente si sus velas no están al día (par retirado: p. ej. XMR dejó Binance en 2024)
    o si su precio no coincide con CoinGecko (±5 %: otra moneda con el mismo código).
    """
    from . import exchanges
    days = days or (3650 if interval == "1d" else 730)
    for name, fn in [("Binance", binance), ("Coinbase", coinbase)] + exchanges.ALL:
        try:
            df = fn(symbol, interval, days)
        except Exception:
            df = None
        if df is not None and interval == "1d" and len(df):
            df = df.copy()
            df.index = df.index.normalize()  # algunos exchanges cierran el día a otra hora (HTX, Bitget: 16:00 UTC)
            df = df[~df.index.duplicated(keep="last")]
        if df is None or len(df) < min_rows or not exchanges.fresh(df, interval):
            continue
        if ref and abs(float(df["close"].iloc[-1]) / float(ref) - 1) > 0.05:
            continue  # otra moneda con el mismo código o par poco líquido
        return df, name
    return None, None
