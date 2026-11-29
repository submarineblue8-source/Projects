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
    "kag", "kau", "xaum", "pyusd", "fdusd", "ousg", "usyc", "bnb-usd", "a7a5", "eure", "gho", "crvusd",
}


def _is_stable(c):
    """Stablecoins y tokens respaldados por activos: precio clavado en torno a 1 $ o nombre delator."""
    p = c.get("current_price") or 0
    name = (c.get("name") or "").lower()
    hi, lo = c.get("high_24h") or p, c.get("low_24h") or p
    pegged = 0.97 < p < 1.03 and p and (hi - lo) / p < 0.02
    return pegged or any(w in name for w in ("stable", "usd", "dollar", "euro", "gold", "silver", "treasury", "wrapped", "staked"))


def top_crypto(n=config.N_CRYPTO):
    """Top por capitalización desde CoinGecko (API pública, sin clave)."""
    import requests
    out = []
    for page in (1, 2):
        for intento in range(5):
            r = requests.get(
                "https://api.coingecko.com/api/v3/coins/markets",
                params={"vs_currency": "usd", "order": "market_cap_desc", "per_page": 150, "page": page},
                timeout=30, headers={"accept": "application/json"},
            )
            if r.status_code != 429:
                break
            time.sleep(15 * (intento + 1))  # límite de peticiones: espera y reintenta
        r.raise_for_status()
        for c in r.json():
            sym = (c.get("symbol") or "").lower()
            if sym in SKIP_CRYPTO or "usd" in sym or _is_stable(c):
                continue
            out.append({"symbol": sym.upper(), "ticker": f"{sym.upper()}-USD", "name": c.get("name"),
                        "market_cap": c.get("market_cap") or 0, "ref_price": c.get("current_price")})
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


def top_stocks(n=config.N_STOCKS):
    """Ordena las candidatas por capitalización actual con yfinance."""
    import yfinance as yf
    rows = []
    for t in STOCK_CANDIDATES:
        try:
            cap = yf.Ticker(t).fast_info.get("market_cap") or 0
        except Exception:
            cap = 0
        if cap:
            rows.append({"symbol": t, "ticker": t, "name": t, "market_cap": cap})
    rows.sort(key=lambda x: x["market_cap"], reverse=True)
    return rows[:n]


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
