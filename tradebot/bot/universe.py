import os
"""Construye el universo: las 100 acciones y las 100 criptomonedas más valiosas."""
import json
import time

from . import config

# Candidatas: grandes empresas cotizadas en EE. UU. (incluye ADR). Se ordenan por
# capitalización actual al ejecutar y se quedan las N_STOCKS mayores.
STOCK_CANDIDATES = """
AAPL MSFT NVDA GOOGL AMZN META AVGO TSLA BRK-B LLY JPM V WMT ORCL MA XOM UNH COST NFLX JNJ
HD PG ABBV BAC KO CRM CVX AMD TMUS PLTR WFC CSCO MRK IBM PM ABT GE MCD LIN ISRG AXP NOW MS
GS PEP DIS T INTU UBER TXN VZ CAT QCOM RTX BKNG AMGN SPGI ADBE PFE LOW BLK NEE C UNP SCHW
DHR HON BSX PGR TJX SYK ETN AMAT COP BA ANET MU LRCX GILD ADP KLAC PANW DE CMCSA MDT VRTX
SBUX ADI MMC CB LMT INTC PLD APH KKR CRWD BX ICE HCA CEG SO MO MCO WM DUK SHW CME ELV TT CI
CTAS NKE MDLZ ABNB DASH APP HOOD COIN SNPS CDNS ORLY ZTS GEV MSTR NEM FI RCL
TSM ASML NVO SAP TM AZN NVS SHEL BABA HSBC RY TD UL SONY BHP MUFG PDD ARM SHOP SPOT
""".split()

# Stablecoins, tokens envueltos y derivados de staking: no tienen sentido para este análisis
SKIP_CRYPTO = {
    "usdt", "usdc", "dai", "fdusd", "tusd", "usde", "usdd", "pyusd", "usds", "busd", "frax",
    "usd1", "rlusd", "usdtb", "susde", "bsc-usd", "usdx", "gusd", "lusd", "eurc", "eurs",
    "wbtc", "steth", "wsteth", "weth", "weeth", "cbbtc", "wbeth", "reth", "jitosol", "msol",
    "bnsol", "cbeth", "ezeth", "rseth", "lbtc", "solvbtc", "tbtc", "meth", "xaut", "paxg",
    "buidl", "usdf", "bfusd", "syrupusdc", "usdg", "usdy", "usat", "usdb", "usd0", "usdl", "eurt",
    "kag", "kau", "xaum", "nvdab", "eurcv", "eurc", "pyusd", "fdusd", "ousg", "usyc", "bnb-usd", "a7a5", "eure", "gho", "crvusd",
}


# Tokens que no son criptomonedas de verdad: fondos, préstamos, acciones antes de salir a bolsa, materias primas…
CRYPTO_JUNK = ("heloc", "pre-ipo", "(republic", "securities", "powered by blackrock", "portfolio", "uranium",
               "jpy", " yen", " bond", " treasury", "money market", "t-bill", "mortgage", "real estate", "tokenized", "xstock",
               "wrapped", "staked", "bridged", "liquid staking", "restaked", "stable", "dollar", "gold", "silver", " oil ")
STOCK_JUNK = (" notes", " bonds", "debenture", "subordinated", "tangible equity unit", "corporate units", " etf",
              " fund", "preferred", "perpetual", "warrant", " rights", "first mortgage", "% ")


def junk_name(cls, name, symbol=""):
    """True si por el nombre no es una acción o criptomoneda normal."""
    n = f" {(name or '').lower()} "
    if cls == "cripto":
        return (symbol or "").lower() in ("cash",) or any(w in n for w in CRYPTO_JUNK)
    return any(w in n for w in STOCK_JUNK)


def junk_prices(df, interval="1d"):
    """Cripto que casi no se mueve (menos de un 10 % entre máximo y mínimo en ~3 meses): moneda estable,
    token respaldado por un activo o sin negociación real. No tiene sentido analizarla como criptomoneda."""
    try:
        c = df["close"].dropna().tail(90 if interval == "1d" else 1440)
        if len(c) < (45 if interval == "1d" else 720) or c.min() <= 0:
            return False
        return c.max() / c.min() - 1 < 0.10
    except Exception:
        return False


def _is_stable(c):
    """Stablecoins y tokens respaldados por activos: precio clavado en torno a 1 $ o nombre delator."""
    p = c.get("current_price") or 0
    name = (c.get("name") or "").lower()
    hi, lo = c.get("high_24h") or p, c.get("low_24h") or p
    pegged = 0.97 < p < 1.03 and p and (hi - lo) / p < 0.02
    eur = 1.0 < p < 1.35 and (hi - lo) / p < 0.01  # monedas estables en euros (EURC, EURCV…)
    return pegged or eur or junk_name("cripto", c.get("name"), c.get("symbol")) or any(w in name for w in (
        "stable", "usd", "dollar", "euro", "eur ", "gold", "silver", "treasury", "wrapped", "staked",
        # acciones convertidas en token (NVDAB, TSLAX…): no son criptomonedas
        "xstock", "tokenized", "backed", "bstock", "(ondo", "ondo global", "stock token"))


def top_crypto(n=config.N_CRYPTO):
    """Top por capitalización desde CoinGecko (API pública, sin clave)."""
    import requests
    out = []
    for page in (1, 2):
        for intento in range(5):
            r = requests.get(
                "https://api.coingecko.com/api/v3/coins/markets",
                params={"vs_currency": "usd", "order": "market_cap_desc", "per_page": 150, "page": page},
                timeout=30, headers={"accept": "application/json", **({"x-cg-demo-api-key": os.environ["COINGECKO_API_KEY"]}
                                                                    if os.environ.get("COINGECKO_API_KEY") else {})},
            )
            if r.status_code != 429:
                break
            time.sleep(15 * (intento + 1))  # límite de peticiones: espera y reintenta
        r.raise_for_status()
        for c in r.json():
            sym = (c.get("symbol") or "").lower()
            if sym in SKIP_CRYPTO or "usd" in sym or _is_stable(c):
                continue
            out.append({"symbol": sym.upper(), "ticker": f"{sym.upper()}-USD", "name": c.get("name"), "cg_id": c.get("id"),
                        "market_cap": c.get("market_cap") or 0, "ref_price": c.get("current_price"),
                        "volume_24h": c.get("total_volume")})
        if len(out) >= n * 1.9:
            break
        time.sleep(2)
    # Sin duplicados de símbolo y con margen: algunas no estarán en Yahoo o no cuadrará su precio
    seen, uniq = set(), []
    for x in out:
        if x["symbol"] not in seen:
            seen.add(x["symbol"])
            uniq.append(x)
    return uniq[: int(n * 1.8)]


def _nasdaq_top(n):
    """Todas las acciones cotizadas en EE. UU. con su capitalización (screener público de Nasdaq)."""
    import requests
    from . import sources
    if not sources.nasdaq_ok():
        raise RuntimeError("Nasdaq no responde")
    r = requests.get("https://api.nasdaq.com/api/screener/stocks",
                     params={"tableonly": "true", "limit": 10000, "download": "true"}, timeout=40,
                     headers={"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36",
                              "Accept": "application/json, text/plain, */*", "Accept-Language": "en-US,en;q=0.9"})
    r.raise_for_status()
    rows = r.json()["data"]["rows"]
    out, seen = [], set()
    for x in rows:
        sym = (x.get("symbol") or "").strip().replace("/", "-")
        try:
            cap = float(str(x.get("marketCap") or "0").replace(",", "") or 0)
        except ValueError:
            cap = 0
        name = (x.get("name") or sym).strip()
        if not sym or "^" in sym or cap <= 0 or junk_name("acciones", name) or any(w in name.lower() for w in (" warrant", " preferred", " depositary shares representing", " notes due", " right")):
            continue
        out.append({"symbol": sym, "ticker": sym, "name": name, "market_cap": cap})
    out.sort(key=lambda x: x["market_cap"], reverse=True)
    res = []
    for x in out:
        key = " ".join(x["name"].lower().replace(",", "").replace(".", "").split()[:2])  # misma empresa, distinta clase
        if key in seen:
            continue
        seen.add(key)
        x["name"] = x["name"].replace(" Common Stock", "").replace(" Class A", "").replace(" Class B", "").replace(" Ordinary Shares", "").replace(" American Depositary Shares", "").strip()
        res.append(x)
        if len(res) >= n:
            break
    return res


def _yf_cap(t):
    import yfinance as yf
    fi = yf.Ticker(t).fast_info
    for get in (lambda: fi["marketCap"], lambda: fi.market_cap, lambda: fi["market_cap"]):
        try:
            v = get()
            if v:
                return float(v)
        except Exception:
            pass
    return 0


def top_stocks(n=config.N_STOCKS):
    """Las n empresas cotizadas en EE. UU. que más valen, ordenadas por capitalización."""
    try:
        names = {}
        res = _nasdaq_top(n + 15)  # margen por si alguna no se puede descargar
        if len(res) >= n * 0.9:
            print(f"Capitalizaciones de Nasdaq: {res[0]['symbol']} es la mayor.")
            return res
    except Exception as e:
        print(f"Nasdaq no disponible ({e}); uso yfinance.")
        try:  # nombres de las empresas: directorio oficial de Nasdaq Trader
            from .mercado import us_listed
            names = {x["symbol"]: x["name"] for x in us_listed()}
        except Exception:
            names = {}
    rows = []
    for t in STOCK_CANDIDATES:
        try:
            cap = _yf_cap(t)
        except Exception:
            cap = 0
        if cap:
            rows.append({"symbol": t, "ticker": t, "name": names.get(t, t), "market_cap": cap})
    # La lista de candidatas es fija y se queda vieja (salidas a bolsa, empresas que crecen): se completa con las
    # mayores de la pasada de todo el mercado, que mide la capitalización de cada acción cotizada en EE. UU.
    have = {x["symbol"] for x in rows}
    try:
        import requests
        r = requests.get("https://raw.githubusercontent.com/submarineblue8-source/Projects/mercado/ampliado.json", timeout=60)
        r.raise_for_status()
        big = sorted((a for a in r.json()["assets"] if a["clase"] == "acciones" and (a.get("cap") or 0) > 0 and not a.get("bad")),
                     key=lambda a: -a["cap"])[:n]
        new = [{"symbol": a["symbol"], "ticker": a["symbol"], "name": a.get("name") or a["symbol"], "market_cap": a["cap"]}
               for a in big if a["symbol"] not in have]
        rows += new
        print(f"Del mercado completo entran como candidatas {len(new)}: {', '.join(x['symbol'] for x in new[:12])}…")
    except Exception as e:
        print(f"No se pudo leer el mercado completo ({type(e).__name__}); solo la lista fija.")
    rows.sort(key=lambda x: x["market_cap"], reverse=True)
    return rows[:n + 15]  # margen por si alguna no se puede descargar


# Lista de respaldo si CoinGecko no responde (ordenada aprox. por capitalización)
CRYPTO_FALLBACK = """BTC ETH XRP BNB SOL TRX DOGE ADA HYPE LINK BCH XLM SUI AVAX LTC HBAR XMR TON SHIB DOT
UNI CRO AAVE NEAR PEPE APT ICP ETC ONDO TAO KAS POL ATOM ALGO ARB VET RENDER FIL ENA WLD
SEI OP INJ IMX STX TIA GRT BONK FLR QNT JUP XDC LDO FET THETA SAND MANA AXS EGLD XTZ CRV
MKR RUNE GALA FLOW CHZ KAIA EOS NEO IOTA JASMY PENDLE WIF FLOKI SNX ZEC DASH COMP CAKE
PYTH STRK BTT ORDI MINA 1INCH ENS ROSE ZIL KSM CELO GNO SUSHI YFI BAT ZRX ANKR""".split()


def build(save=True):
    try:
        crypto = top_crypto()
    except Exception as e:
        print(f"CoinGecko no disponible ({e}); uso la lista de respaldo.")
        crypto = []
    if len(crypto) < 50:
        crypto = [{"symbol": s, "ticker": f"{s}-USD", "name": s, "market_cap": 0} for s in CRYPTO_FALLBACK]
    try:
        stocks = top_stocks()
    except Exception as e:
        print(f"No pude ordenar por capitalización ({e}); uso el orden de la lista.")
        stocks = []
    if len(stocks) < 50:
        stocks = [{"symbol": t, "ticker": t, "name": t, "market_cap": 0} for t in STOCK_CANDIDATES[:config.N_STOCKS]]
    uni = {"acciones": stocks, "cripto": crypto}
    if save:
        config.DATA_DIR.mkdir(parents=True, exist_ok=True)
        (config.DATA_DIR / "universo.json").write_text(json.dumps(uni, indent=1, ensure_ascii=False))
    return uni


def load():
    p = config.DATA_DIR / "universo.json"
    return json.loads(p.read_text()) if p.exists() else None


# ---------------------------------------------------------------- universo ampliado (top 1000)
N_EXT = 1000


def build_ext(core, n=N_EXT, save=True):
    """Del puesto 101 al 1000 de acciones (screener de Nasdaq) y de cripto (CoinGecko, 4 páginas de 250).

    Estos activos reciben los mismos indicadores, niveles y señales que el top 100, pero las reglas se
    validan solo con el top 100: así la estadística no se mezcla con activos pequeños y poco líquidos."""
    import requests
    core_s = {c: {x["symbol"] for x in items} for c, items in core.items()}
    ext = {"acciones": [], "cripto": []}
    try:
        st = _nasdaq_top(n + 40)
        ext["acciones"] = [x for x in st if x["symbol"] not in core_s.get("acciones", set())][: n - len(core_s.get("acciones", ()))]
    except Exception as e:
        print(f"Universo ampliado: Nasdaq no respondió ({e})")
    out = []
    key = os.environ.get("COINGECKO_API_KEY")
    for page in range(1, 6):
        for intento in range(5):
            try:
                r = requests.get("https://api.coingecko.com/api/v3/coins/markets",
                                 params={"vs_currency": "usd", "order": "market_cap_desc", "per_page": 250, "page": page}, timeout=30,
                                 headers={"accept": "application/json", **({"x-cg-demo-api-key": key} if key else {})})
            except Exception:
                time.sleep(10)
                continue
            if r.status_code != 429:
                break
            time.sleep(20 * (intento + 1))
        if r.status_code != 200:
            break
        for c in r.json():
            sym = (c.get("symbol") or "").lower()
            if sym in SKIP_CRYPTO or "usd" in sym or _is_stable(c) or not c.get("market_cap"):
                continue
            out.append({"symbol": sym.upper(), "ticker": f"{sym.upper()}-USD", "name": c.get("name"), "cg_id": c.get("id"),
                        "market_cap": c.get("market_cap") or 0, "ref_price": c.get("current_price"), "volume_24h": c.get("total_volume")})
        if len(out) >= n + 150:
            break
        time.sleep(2.5 if key else 7)
    seen = set(core_s.get("cripto", set()))
    for x in out:
        if x["symbol"] not in seen and len(ext["cripto"]) < n - len(core_s.get("cripto", ())):
            seen.add(x["symbol"])
            ext["cripto"].append(x)
    for cls, items in ext.items():
        for i, x in enumerate(items):
            x["rank"] = len(core_s.get(cls, ())) + i + 1
    if save:
        (config.DATA_DIR / "universo_ext.json").write_text(json.dumps(ext, ensure_ascii=False))
    print(f"Universo ampliado: {len(ext['acciones'])} acciones y {len(ext['cripto'])} cripto más", flush=True)
    return ext


def load_ext():
    p = config.DATA_DIR / "universo_ext.json"
    return json.loads(p.read_text()) if p.exists() else None
