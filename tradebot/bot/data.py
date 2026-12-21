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


def _yahoo_one(item, cls, period, interval):
    """Último recurso: Yahoo (solo si las fuentes principales no tienen el activo)."""
    try:
        import yfinance as yf
        try:
            yf.set_tz_cache_location(str(config.DATA_DIR / ".yf_cache"))
        except Exception:
            pass
    except Exception:
        return None
    opts = [item["ticker"]] + (ALT_TICKERS.get(item["symbol"], []) if cls == "cripto" else [])
    for t in opts:
        try:
            sub = _fetch(yf, [t], period, interval, threads=False).get(t)
        except Exception:
            sub = None
        if sub is None:
            continue
        ref = item.get("ref_price")
        if ref and abs(float(sub["close"].iloc[-1]) / float(ref) - 1) > 0.10:
            continue
        return sub
    return None


def download(universe, interval=config.INTERVAL, years=config.YEARS):
    """Descarga las velas de cada activo con la mejor fuente disponible (ver bot/sources.py).

    Acciones: Nasdaq (diario) y Alpaca (1 hora, con clave gratuita). Cripto: Binance o Coinbase, con el
    precio verificado y el cierre del último año de CoinGecko. Yahoo solo si ninguna tiene el activo.
    Se queda con los N primeros válidos en orden de capitalización.
    """
    from collections import Counter
    from . import coingecko, sources
    period = PERIOD.get(interval) or f"{years}y"
    limits = {"acciones": config.N_STOCKS, "cripto": config.N_CRYPTO}
    base_rows = 250 if interval == "1d" else 300
    ok = 0
    for cls, items in universe.items():
        # Una gran empresa recién salida a bolsa también entra en el top 100, aunque tenga pocos meses de historial
        min_rows = 60 if cls == "acciones" and interval == "1d" else base_rows
        kept, src_count = [], Counter()
        print(f"{cls}: descargando velas de {interval}…", flush=True)
        pre = {}
        if cls == "acciones" and interval == "1d" and not sources.nasdaq_ok():
            pre = sources.yahoo_batch([x["ticker"] for x in items], period=f"{years}y")
            print(f"  Yahoo en bloque: {len(pre)} de {len(items)} acciones", flush=True)
        for n_item, item in enumerate(items, 1):
            if len(kept) >= limits.get(cls, 10**9):
                break
            if n_item % 20 == 0:
                print(f"  {cls}: {n_item} revisados, {len(kept)} válidos · fuentes {dict(src_count)}", flush=True)
            try:
                df, src = None, None
                if cls == "acciones":
                    if interval == "1d" and item["ticker"] in pre:
                        df, src = pre[item["ticker"]], "Yahoo"
                    elif interval == "1d":
                        df, src = sources.nasdaq_daily(item["ticker"], years), ("Nasdaq" if sources.nasdaq_ok() else "Yahoo")
                    else:
                        df, src = sources.alpaca_hourly(item["ticker"]), "Alpaca"
                else:
                    df, src = sources.crypto(item["symbol"], interval, item.get("ref_price"))
                    if src and src not in ("Binance", "Coinbase"):
                        # Exchanges con poco historial (Kraken: 720 velas): los años anteriores salen de Yahoo,
                        # y todo lo que tiene el exchange manda sobre Yahoo.
                        try:
                            old = _yahoo_one(item, cls, period, interval)
                            if old is not None and len(old):
                                old = old.copy()
                                old.index = pd.to_datetime(old.index, utc=True).tz_convert(None)  # Yahoo da horas con zona
                                old = old[old.index < df.index[0]]
                        except Exception:
                            old = None
                        if old is not None and len(old):
                            df = pd.concat([old[["open", "high", "low", "close", "volume"]], df]).sort_index()
                            src = f"{src} + Yahoo (años anteriores)"
                    if interval == "1d" and item.get("cg_id"):
                        try:
                            cg = coingecko.cached_daily(item)
                        except Exception:
                            cg = None
                        if cg is not None and len(cg) >= min_rows and df is None:
                            df, src = cg, "CoinGecko"
                        elif cg is not None and df is not None:
                            df, _ = coingecko.merge(df, cg)
                            src = f"{src} + CoinGecko"
                if df is None or len(df) < min_rows:
                    df, src = _yahoo_one(item, cls, period, interval), "Yahoo (respaldo)"
                if df is None or len(df) < min_rows:
                    print(f"  Sin datos válidos para {item['symbol']}", flush=True)
                    continue
                if cls == "cripto" and interval == "1d":
                    df = _with_cg_price(df, item.get("ref_price"))
                df.to_csv(_path(cls, item["ticker"], interval))
                item = dict(item, fuente=src)
                kept.append(item)
                src_count[src.split(" +")[0]] += 1
                ok += 1
            except Exception as e:  # un activo con un fallo nunca debe parar la pasada entera
                print(f"  {item['symbol']}: error inesperado ({type(e).__name__}: {e}); se omite", flush=True)
        print(f"{cls}: {len(kept)} activos · fuentes: {dict(src_count)}", flush=True)
        universe[cls] = kept
    config.DATA_DIR.mkdir(parents=True, exist_ok=True)
    import json
    (config.DATA_DIR / "universo.json").write_text(json.dumps(universe, indent=1, ensure_ascii=False))
    # la fuente depende de la temporalidad (acciones: Nasdaq en diario, Yahoo/Alpaca en 1 hora)
    (config.DATA_DIR / f"fuentes_{interval}.json").write_text(json.dumps(
        {cls: {x["symbol"]: x.get("fuente") for x in items} for cls, items in universe.items()}, ensure_ascii=False))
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


def download_ext(ext, years=2):
    import json
    import time
    from . import sources
    """Velas diarias de los activos ampliados (2 años bastan para todos los indicadores, incluida la media de 200).
    Acciones: Nasdaq (+ días recientes de Yahoo). Cripto: Binance, Coinbase y los demás exchanges,
    comprobando el precio con CoinGecko. Los que no tienen datos fiables se quitan de la lista."""
    from concurrent.futures import ThreadPoolExecutor
    t0 = time.time()

    def one(job):
        cls, x = job
        try:
            if cls == "cripto":
                df, src = sources.crypto(x["symbol"], "1d", x.get("ref_price"), days=int(years * 365), min_rows=60)
            else:
                df, src = sources.nasdaq_daily(x["ticker"], years=years), "Nasdaq"
            if df is None or len(df) < 60:
                return cls, x, None
            df = df.copy()
            df.index = pd.to_datetime(df.index, utc=True).tz_convert(None)
            if cls == "cripto" and x.get("ref_price"):
                df = _with_cg_price(df, x["ref_price"])
            p = _path(cls, x["ticker"], "1d")
            p.parent.mkdir(parents=True, exist_ok=True)
            df[["open", "high", "low", "close", "volume"]].to_csv(p)
            return cls, x, src
        except Exception:
            return cls, x, None

    jobs = [(c, x) for c, items in ext.items() for x in items]
    keep = {c: [] for c in ext}
    with ThreadPoolExecutor(8) as ex:
        for cls, x, src in ex.map(one, jobs):
            if src:
                x["fuente"] = src
                keep[cls].append(x)
    (config.DATA_DIR / "universo_ext.json").write_text(json.dumps(keep, ensure_ascii=False))
    print(f"Ampliado: {len(keep.get('acciones', []))} acciones y {len(keep.get('cripto', []))} cripto con datos · {time.time() - t0:.0f} s", flush=True)
    return keep
