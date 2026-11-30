"""Descarga y guarda velas OHLCV. También genera datos sintéticos para probar sin internet."""
import numpy as np
import pandas as pd

from . import config

PERIOD = {"1d": None, "1h": "730d", "5m": "60d", "15m": "60d", "30m": "60d"}


def _path(cls, ticker, interval):
    d = config.DATA_DIR / interval / cls
    d.mkdir(parents=True, exist_ok=True)
    return d / f"{ticker.replace('/', '_')}.csv"


# Yahoo guarda algunas criptomonedas con un código distinto (símbolo + identificador)
ALT_TICKERS = {
    "UNI": ["UNI7083-USD"], "SUI": ["SUI20947-USD"], "PEPE": ["PEPE24478-USD"], "TAO": ["TAO22974-USD"],
    "HYPE": ["HYPE32196-USD"], "APT": ["APT21794-USD"], "ARB": ["ARB11841-USD"], "IMX": ["IMX10603-USD"],
    "STX": ["STX4847-USD"], "TON": ["TON11419-USD"], "MNT": ["MNT27075-USD"], "GRT": ["GRT6719-USD"],
    "TIA": ["TIA22861-USD"], "POL": ["POL28321-USD"], "JUP": ["JUP29210-USD"], "BEAM": ["BEAM28298-USD"],
    "AERO": ["AERO29270-USD"], "WIF": ["WIF-USD"], "BONK": ["BONK-USD"], "ENA": ["ENA-USD"], "ONDO": ["ONDO-USD"],
    "MORPHO": ["MORPHO34104-USD"], "VIRTUAL": ["VIRTUAL-USD"], "FET": ["FET-USD"], "RENDER": ["RENDER-USD"],
}


def _fetch(yf, tickers, period, interval, threads):
    df = yf.download(tickers, period=period, interval=interval, group_by="ticker",
                     auto_adjust=True, threads=threads, progress=False)
    out = {}
    for t in tickers:
        try:
            multi = hasattr(df.columns, "levels") and t in df.columns.get_level_values(0)
            sub = (df[t] if multi else df).dropna(how="all")
            sub = sub[["Open", "High", "Low", "Close", "Volume"]].dropna()
            sub = sub[(sub[["Open", "High", "Low", "Close"]] > 0).all(axis=1)]  # sin precios a cero
            if len(sub):
                sub.columns = ["open", "high", "low", "close", "volume"]
                out[t] = sub
        except Exception:
            pass
    return out


def _with_cg_price(df, ref):
    """El precio de hoy siempre es el de CoinGecko, aunque el historial venga de Yahoo."""
    if not ref:
        return df
    df = df.copy()
    today = pd.Timestamp.utcnow().tz_localize(None).normalize()
    if df.index[-1] >= today:
        i = df.index[-1]
        df.loc[i, "close"] = float(ref)
        df.loc[i, "high"] = max(df.loc[i, "high"], float(ref))
        df.loc[i, "low"] = min(df.loc[i, "low"], float(ref))
    return df


def _crypto_daily(yf, item, options, got, period, interval):
    """Cripto diaria: CoinGecko manda; Yahoo completa años anteriores y máximos/mínimos si coincide."""
    import time
    from . import coingecko
    try:
        cg = coingecko.cached_daily(item)
    except coingecko.Skip:
        cg = None
    except Exception as e:
        cg = None
        print(f"  {item['symbol']}: CoinGecko no responde ({type(e).__name__}); se usa Yahoo")
    best = None
    for k, t in enumerate(options):
        sub = got.get(t) if k == 0 else None
        for _ in range(2):
            if sub is not None:
                break
            sub = _fetch(yf, [t], period, interval, threads=False).get(t)
            time.sleep(0.3)
        if sub is None:
            continue
        if cg is None:
            ref = item.get("ref_price")
            if len(sub) >= 250 and not (ref and abs(float(sub["close"].iloc[-1]) / float(ref) - 1) > 0.15):
                return _with_cg_price(sub, ref)
            continue
        e = coingecko.match(sub, cg)
        if e is not None and e <= 0.02:
            best = sub
            break
    if cg is None:
        return None
    out, note = coingecko.merge(best, cg)
    print(f"  {item['symbol']}: {note}")
    return out if out is not None and len(out) >= 250 else None


def download(universe, interval=config.INTERVAL, years=config.YEARS):
    """Descarga velas en bloques, reintenta una a una las que fallen y prueba códigos alternativos.
    En cripto comprueba que el precio de Yahoo coincide con el de CoinGecko (el mismo símbolo
    puede ser otra moneda en Yahoo) y se queda con las N primeras válidas, en orden de capitalización."""
    import time
    import yfinance as yf
    try:
        yf.set_tz_cache_location(str(config.DATA_DIR / ".yf_cache"))
    except Exception:
        pass
    period = PERIOD.get(interval) or f"{years}y"
    limits = {"acciones": config.N_STOCKS, "cripto": config.N_CRYPTO}
    ok = 0
    for cls, items in universe.items():
        got = {}
        tickers = [x["ticker"] for x in items]
        for i in range(0, len(tickers), 20):
            got.update(_fetch(yf, tickers[i:i + 20], period, interval, threads=False))
            time.sleep(0.5)
        kept = []
        print(f"{cls}: {len(got)} de {len(tickers)} descargados de Yahoo; comprobando uno a uno…", flush=True)
        for n_item, item in enumerate(items, 1):
            if n_item % 10 == 0:
                print(f"  {cls}: {n_item}/{len(items)} revisados, {len(kept)} válidos", flush=True)
            if len(kept) >= limits.get(cls, 10**9):
                break
            options = [item["ticker"]] + ALT_TICKERS.get(item["symbol"], []) if cls == "cripto" else [item["ticker"]]
            chosen = None
            if cls == "cripto" and interval == "1d" and item.get("cg_id"):
                chosen = _crypto_daily(yf, item, options, got, period, interval)
                if chosen is None:
                    print(f"Sin datos válidos para {item['symbol']}")
                    continue
                chosen.to_csv(_path(cls, item["ticker"], interval))
                kept.append(item)
                ok += 1
                continue
            for k, t in enumerate(options):
                sub = got.get(t) if k == 0 else None
                for _ in range(2):  # reintento individual si falló en bloque
                    if sub is not None:
                        break
                    sub = _fetch(yf, [t], period, interval, threads=False).get(t)
                    time.sleep(0.3)
                if sub is None or (len(sub) < 250 and interval == "1d"):
                    continue
                ref = item.get("ref_price")
                if ref and abs(float(sub["close"].iloc[-1]) / float(ref) - 1) > (0.15 if interval == "1d" else 0.05):
                    print(f"Descarto {t}: el precio no coincide con CoinGecko (otra moneda con el mismo código)")
                    continue
                chosen = sub
                break
            if chosen is None:
                print(f"Sin datos válidos para {item['symbol']}")
                continue
            chosen.to_csv(_path(cls, item["ticker"], interval))
            kept.append(item)
            ok += 1
        universe[cls] = kept
    config.DATA_DIR.mkdir(parents=True, exist_ok=True)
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
