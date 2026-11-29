"""Descarga y guarda velas OHLCV. También genera datos sintéticos para probar sin internet."""
import numpy as np
import pandas as pd

from . import config

PERIOD = {"1d": None, "1h": "730d", "5m": "60d", "15m": "60d", "30m": "60d"}


def _path(cls, ticker, interval):
    d = config.DATA_DIR / interval / cls
    d.mkdir(parents=True, exist_ok=True)
    return d / f"{ticker.replace('/', '_')}.csv"


def download(universe, interval=config.INTERVAL, years=config.YEARS):
    """Descarga velas. En cripto comprueba que el precio de Yahoo coincide con el de CoinGecko
    (el mismo símbolo puede ser otra moneda en Yahoo) y se queda con las N_CRYPTO primeras válidas."""
    import yfinance as yf
    period = PERIOD.get(interval) or f"{years}y"
    ok = 0
    limits = {"acciones": config.N_STOCKS, "cripto": config.N_CRYPTO}
    for cls, items in universe.items():
        kept = []
        tickers = [x["ticker"] for x in items]
        for i in range(0, len(tickers), 25):
            chunk = tickers[i:i + 25]
            df = yf.download(chunk, period=period, interval=interval, group_by="ticker",
                             auto_adjust=True, threads=True, progress=False)
            for t in chunk:
                try:
                    sub = df[t] if (hasattr(df.columns, 'levels') and t in df.columns.get_level_values(0)) else df
                    sub = sub.dropna(how="all")
                    sub = sub[["Open", "High", "Low", "Close", "Volume"]].dropna()
                    sub = sub[(sub[["Open", "High", "Low", "Close"]] > 0).all(axis=1)]  # sin precios a cero
                    if len(sub) < 250 and interval == "1d":
                        continue
                    sub.columns = ["open", "high", "low", "close", "volume"]
                    item = next(x for x in items if x["ticker"] == t)
                    ref = item.get("ref_price")
                    if ref and abs(float(sub["close"].iloc[-1]) / float(ref) - 1) > 0.15:
                        print(f"Descarto {t}: el precio de Yahoo no coincide con CoinGecko (otra moneda con el mismo símbolo)")
                        continue
                    if len(kept) >= limits.get(cls, 10**9):
                        continue
                    sub.to_csv(_path(cls, t, interval))
                    kept.append(item)
                    ok += 1
                except Exception:
                    pass
        universe[cls] = kept
    if config.DATA_DIR.exists():
        import json
        (config.DATA_DIR / "universo.json").write_text(json.dumps(universe, indent=1, ensure_ascii=False))
    return ok


def load(universe, interval=config.INTERVAL):
    out = {}
    for cls, items in universe.items():
        out[cls] = {}
        for x in items:
            p = _path(cls, x["ticker"], interval)
            if p.exists():
                df = pd.read_csv(p, index_col=0, parse_dates=True)
                df.index = pd.to_datetime(df.index, utc=True).tz_convert(None)
                if len(df) > 60:
                    out[cls][x["symbol"]] = df
    return out


def synthetic(n_assets=30, bars=2500, seed=7):
    """Precios simulados con volatilidad agrupada (tipo GARCH) para probar el bot sin internet.
    No contienen ventajas reales: sirven para comprobar que todo funciona y que el bot
    NO se inventa patrones donde no los hay."""
    rng = np.random.default_rng(seed)
    idx = pd.bdate_range(end=pd.Timestamp.today().normalize(), periods=bars)
    uni, data = {}, {}
    for cls, mu, base in (("acciones", 0.0004, 0.012), ("cripto", 0.0008, 0.035)):
        uni[cls], data[cls] = [], {}
        for k in range(n_assets):
            sym = f"{'ACC' if cls == 'acciones' else 'CRY'}{k:02d}"
            var, rets = base ** 2, []
            for _ in range(bars):
                z = rng.standard_t(5) / np.sqrt(5 / 3)
                r = mu + np.sqrt(var) * z
                rets.append(r)
                var = base ** 2 * 0.05 + 0.10 * r ** 2 + 0.85 * var
            close = 100 * np.exp(np.cumsum(rets))
            op = close * np.exp(rng.normal(0, base / 4, bars))
            hi = np.maximum(op, close) * np.exp(np.abs(rng.normal(0, base / 2, bars)))
            lo = np.minimum(op, close) * np.exp(-np.abs(rng.normal(0, base / 2, bars)))
            vol = rng.lognormal(15, 0.4, bars) * (1 + 20 * np.abs(rets))
            data[cls][sym] = pd.DataFrame({"open": op, "high": hi, "low": lo, "close": close, "volume": vol}, index=idx)
            uni[cls].append({"symbol": sym, "ticker": sym, "name": sym, "market_cap": 0})
    return uni, data
