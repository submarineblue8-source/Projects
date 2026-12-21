"""Todo el mercado: todas las acciones cotizadas en EE. UU. (NYSE, Nasdaq, NYSE American…) y ~1000 criptomonedas.

Se ejecuta aparte del bot principal (workflow «radar-mercado», cada hora) y publica en la rama «mercado»:
- ampliado.json: puestos 101–1000 de acciones y de cripto, con todos los datos (igual que antes).
- resto.json: el resto de acciones (puesto 1001 en adelante), con los datos que necesita la lista.
- det/acciones/<letra>.json: la ficha completa de esas acciones, por la primera letra del símbolo.

Fuentes, todas públicas:
- Lista de valores: directorio oficial de Nasdaq Trader (nasdaqtraded.txt), que incluye NYSE y el resto de bolsas.
- Acciones en circulación: SEC (datos XBRL «frames» de las presentaciones oficiales) → capitalización = acciones × precio.
- Velas: Yahoo en bloque (unas 200 acciones por petición).
Las reglas no se recalculan aquí: se usan las validadas con el top 100 (graded_1d.pkl), como en el top 1000.
"""
import datetime as dt
import json
import os
import pickle
import re
import time

import pandas as pd

from . import config, data, export, scanner, sources, stats, universe

MDIR = config.DATA_DIR / "mercado"
OUT = config.ROOT / "web" / "data" / "mercado"
NASDAQTRADED = "https://www.nasdaqtrader.com/dynamic/SymDir/nasdaqtraded.txt"
SEC_UA = {"User-Agent": os.environ.get("SEC_USER_AGENT") or "Quantignus market research bot",
          "Accept-Encoding": "gzip, deflate"}
EXCH = {"Q": "Nasdaq", "N": "NYSE", "A": "NYSE American", "P": "NYSE Arca", "Z": "Cboe BZX", "V": "IEX"}
# Con límites de palabra: buscar « unit» a secas descartaba UnitedHealth, UPS, United Airlines o Unity
BAD_RE = re.compile(r"\b(warrants?|rights?|units?|notes?|debentures?|preferred|perpetual|subordinated|cvrs?|test)\b|"
                    r"depositary shares representing|contingent value|when[- ]issued|% ", re.I)
GOOD_RE = re.compile(r"\bcommon units?\b|limited partner|^preferred (bank|apartment)", re.I)  # sociedades cotizadas (MLP) y bancos
NAMES = {"BNS": "Bank of Nova Scotia"}


def bad_name(name):
    return bool(BAD_RE.search(name)) and not GOOD_RE.search(name)


# Campos de «ind» que necesita la lista (flechas por plazo y filtros); la ficha completa va aparte
IND_LIST = ["close", "rsi14", "sma50", "sma200", "ema20", "ema50", "macd", "macd_sig", "st_dir", "pdi", "mdi",
            "aroon_up", "aroon_dn", "mom_3m", "mom_12m", "ichi_a", "ichi_b", "hi_52", "near_hi", "vol_z", "atr_pct", "adx",
            "bb_up", "bb_dn"]


def _get(url, headers=None, timeout=40, **kw):
    import requests
    for intento in range(4):
        try:
            r = requests.get(url, headers=headers or sources.UA, timeout=timeout, **kw)
            if r.status_code == 200:
                return r
            if r.status_code in (403, 404):
                return None
        except Exception:
            pass
        time.sleep(3 * (intento + 1))
    return None


# ------------------------------------------------------------------ lista de valores
def us_listed():
    """Acciones ordinarias cotizadas en EE. UU. (sin ETF, warrants, derechos, unidades ni preferentes)."""
    r = _get(NASDAQTRADED)
    if r is None:
        raise RuntimeError("Nasdaq Trader no responde")
    lines = r.text.splitlines()
    head = lines[0].split("|")
    col = {k: i for i, k in enumerate(head)}
    out, seen = [], set()
    for line in lines[1:]:
        f = line.split("|")
        if len(f) < len(head) or line.startswith("File Creation"):
            continue
        sym, name = f[col["Symbol"]].strip(), f[col["Security Name"]].strip()
        if f[col["Nasdaq Traded"]] != "Y" or f[col["ETF"]] == "Y" or f[col["Test Issue"]] == "Y":
            continue
        if not sym or any(c in sym for c in "$^~=") or sym in seen:
            continue
        if bad_name(name) or universe.junk_name("acciones", name, sym):
            continue
        seen.add(sym)
        tick = sym.replace(".", "-")
        clean = name
        for s in (" Common Stock", " Class A", " Class B", " Class C", " Ordinary Shares", " American Depositary Shares",
                  " Common Shares", " Common Units", " Subordinate Voting Shares", " Subordinate voting shares", ", no par value", " Shares of Beneficial Interest", ", Inc.", " Inc.", " Corporation", " Corp."):
            clean = clean.replace(s, "")
        clean = re.split(r"\s+-(?:[\s,]|$)|\s*\(| Sponsored| American Depositary| ADS| ADR", clean)[0].strip().rstrip(",") or sym
        out.append({"symbol": tick, "ticker": tick, "name": NAMES.get(tick, clean), "exchange": EXCH.get(f[col["Listing Exchange"]], "")})
    return out


def sec_shares():
    """Acciones en circulación de cada empresa (último dato oficial presentado a la SEC).
    Devuelve ({ticker: cik} de todas las empresas, {ticker: (acciones, país)} de las que tienen el dato)."""
    r = _get("https://www.sec.gov/files/company_tickers_exchange.json", headers=SEC_UA)
    if r is None:
        return {}, {}
    js = r.json()
    fields = js["fields"]
    i_cik, i_t = fields.index("cik"), fields.index("ticker")
    by_cik = {}
    for row in js["data"]:
        by_cik.setdefault(int(row[i_cik]), []).append(str(row[i_t]).upper().replace(".", "-"))
    best = {}
    today = dt.date.today()
    periods = []
    y, q = today.year, (today.month - 1) // 3 + 1
    for _ in range(8):
        q -= 1
        if q == 0:
            y, q = y - 1, 4
        periods.append(f"CY{y}Q{q}I")
    for per in periods:
        rr = _get(f"https://data.sec.gov/api/xbrl/frames/dei/EntityCommonStockSharesOutstanding/shares/{per}.json", headers=SEC_UA)
        time.sleep(0.2)  # la SEC permite 10 peticiones por segundo
        if rr is None:
            continue
        for x in rr.json().get("data", []):
            cik, end, val = int(x["cik"]), x.get("end") or "", float(x.get("val") or 0)
            if val > 0 and (cik not in best or end > best[cik][0]):
                best[cik] = (end, val, x.get("loc") or "")
    cik_of = {t: cik for cik, ts in by_cik.items() for t in ts}
    out = {}
    for cik, (end, val, loc) in best.items():
        for t in by_cik.get(cik, []):
            out[t] = (val, loc)
    print(f"SEC: {len(cik_of)} símbolos; acciones en circulación de {len(best)} empresas", flush=True)
    return cik_of, out


def _yf_shares(tickers):
    """Respaldo para empresas sin el dato en la SEC (sobre todo extranjeras): Yahoo."""
    from concurrent.futures import ThreadPoolExecutor
    yf = sources._yf()

    def one(t):
        try:
            fi = yf.Ticker(t).fast_info
            v = fi["shares"] if "shares" in fi else getattr(fi, "shares", None)
            return t, float(v) if v else 0.0
        except Exception:
            return t, 0.0
    with ThreadPoolExecutor(8) as ex:
        return {t: v for t, v in ex.map(one, tickers) if v > 0}


# ------------------------------------------------------------------ velas
def _path(cls, ticker):
    d = MDIR / "1d" / cls
    d.mkdir(parents=True, exist_ok=True)
    return d / f"{ticker.replace('/', '_')}.csv"


def _read(p):
    df = pd.read_csv(p, index_col=0, parse_dates=True)
    df.index = pd.to_datetime(df.index, utc=True).tz_convert(None)
    return df


def refresh_stocks(items):
    """Velas diarias de todas las acciones: historial de 2 años la primera vez, después solo los últimos días."""
    t0 = time.time()
    have = [x["ticker"] for x in items if _path("acciones", x["ticker"]).exists()]
    new = [x["ticker"] for x in items if not _path("acciones", x["ticker"]).exists()]
    full = sources.yahoo_batch(new, period="2y") if new else {}
    for t, df in full.items():
        df[["open", "high", "low", "close", "volume"]].to_csv(_path("acciones", t))
    rec = sources.yahoo_batch(have, period="5d") if have else {}
    n = 0
    for t, df in rec.items():
        p = _path("acciones", t)
        try:
            old = _read(p)
            m = pd.concat([old[~old.index.isin(df.index)], df]).sort_index()
            m = m[~m.index.duplicated(keep="last")].iloc[-600:]
            m[["open", "high", "low", "close", "volume"]].to_csv(p)
            n += 1
        except Exception:
            pass
    print(f"Acciones: {len(full)} de {len(new)} nuevas descargadas, {n} de {len(have)} actualizadas · {time.time() - t0:.0f} s", flush=True)


def refresh_crypto(items):
    """Cripto: mismas fuentes que el bot (Binance, Coinbase y demás exchanges, precio verificado con CoinGecko)."""
    from . import vivo
    t0 = time.time()
    old_dir = config.DATA_DIR
    config.DATA_DIR = MDIR  # vivo.refresh guarda en DATA_DIR/1d/cripto
    try:
        vivo.refresh({"cripto": items}, "1d", budget=900, hourly=False)
    finally:
        config.DATA_DIR = old_dir
    print(f"Cripto: {len(items)} monedas revisadas · {time.time() - t0:.0f} s", flush=True)


# ------------------------------------------------------------------ universo completo
def build_universe(core, force=False):
    """Lista completa ordenada por capitalización. Se rehace una vez al día; las velas, cada hora."""
    p = MDIR / "universo.json"
    if p.exists() and not force:
        u = json.loads(p.read_text())
        if time.time() - u.get("t", 0) < 20 * 3600 and u.get("v") == 3:
            return u
    MDIR.mkdir(parents=True, exist_ok=True)
    listed = us_listed()
    print(f"Nasdaq Trader: {len(listed)} acciones ordinarias cotizadas en EE. UU.", flush=True)
    cik_of, shares = sec_shares()
    old = json.loads(p.read_text()) if p.exists() else {}
    crypto = old.get("cripto") or []
    try:
        ext = universe.build_ext(core, save=False)
        if len(ext.get("cripto", [])) > 100:
            crypto = ext["cripto"]
    except Exception as e:
        print(f"CoinGecko no respondió ({e}); se mantiene la lista anterior de cripto", flush=True)
    # Empresas extranjeras (ADR): la SEC da sus acciones ordinarias, no los ADR que cotizan aquí (un ADR puede
    # equivaler a 5, 10 o 1000 acciones), así que su capitalización sale de Yahoo.
    u = {"v": 3, "t": time.time(), "acciones": listed, "cripto": crypto,
         "shares": {t: v for t, (v, loc) in shares.items() if not loc or loc.startswith("US")},
         "cik": cik_of, "yf_shares": old.get("yf_shares", {}), "yf_t": old.get("yf_t", 0)}
    p.write_text(json.dumps(u, ensure_ascii=False))
    return u


def rank_stocks(u, core):
    """Capitalización = acciones en circulación × último cierre. Una sola clase de acción por empresa."""
    core_syms = {x["symbol"] for x in core.get("acciones", [])}
    core_cik = {u["cik"].get(s) for s in core_syms} - {None}
    rows = []
    need_yf = []
    for x in u["acciones"]:
        p = _path("acciones", x["ticker"])
        if not p.exists() or x["symbol"] in core_syms or u["cik"].get(x["ticker"]) in core_cik:
            continue
        try:
            df = _read(p).tail(30)
        except Exception:
            continue
        if len(df) < 5 or (pd.Timestamp.utcnow().tz_localize(None) - df.index[-1]).days > 10:
            continue  # sin cotizar en los últimos días: suspendida o excluida
        price = float(df.close.iloc[-1])
        dvol = float((df.close * df.volume).tail(20).mean())
        sh = u["shares"].get(x["ticker"]) or u.get("yf_shares", {}).get(x["ticker"])
        if not sh or sh * price > 5e12:  # sin dato, o una capitalización imposible: Yahoo
            need_yf.append(x["ticker"])
        rows.append(dict(x, price=price, dvol=dvol, cik=u["cik"].get(x["ticker"])))
    if time.time() - u.get("yf_t", 0) > 14 * 86400:  # el dato de Yahoo se renueva cada dos semanas
        u["yf_shares"], u["yf_t"] = {}, time.time()
    missing = [t for t in need_yf if t not in u.get("yf_shares", {})][:3000]
    if missing:
        got = _yf_shares(missing)
        u.setdefault("yf_shares", {}).update(got)
        (MDIR / "universo.json").write_text(json.dumps(u, ensure_ascii=False))
        print(f"Yahoo: acciones en circulación de {len(got)} de {len(missing)} empresas sin dato en la SEC", flush=True)
    for x in rows:
        sh = u["shares"].get(x["ticker"]) or 0
        if not sh or sh * x["price"] > 5e12:
            sh = u.get("yf_shares", {}).get(x["ticker"]) or 0
        cap = sh * x["price"]
        # Control de cordura: una empresa grande negocia cada día al menos ~0,002 % de lo que vale. Si la cifra
        # no cuadra con el volumen (p. ej. un ADR con las acciones ordinarias contadas), no se usa.
        x["market_cap"] = cap if cap <= 5e12 and (cap < 5e9 or x["dvol"] >= cap * 2e-5) else 0
    # misma empresa con varias clases de acción (GOOGL/GOOG, BRK-A/BRK-B): se queda la más negociada
    rows.sort(key=lambda x: x["dvol"], reverse=True)
    seen, uniq = set(), []
    for x in rows:
        k = x.get("cik") or x["ticker"]
        if k in seen:
            continue
        seen.add(k)
        uniq.append(x)
    uniq.sort(key=lambda x: (x["market_cap"] > 0, x["market_cap"], x["dvol"]), reverse=True)
    n0 = len(core.get("acciones", []))
    for i, x in enumerate(uniq):
        x["rank"] = n0 + i + 1
    return uniq


# ------------------------------------------------------------------ cálculo y publicación
def _r4(v):
    if isinstance(v, float):
        return float(f"{v:.4g}")
    if isinstance(v, list):
        return [_r4(x) for x in v]
    if isinstance(v, dict):
        return {k: _r4(x) for k, x in v.items()}
    return v


def _compact(a):
    b = {k: _r4(v) for k, v in a.items() if k not in ("ind", "trend", "spark", "lv", "fuente", "ext") and not (k == "bad" and not v)}
    b["ind"] = {k: _r4(a["ind"].get(k)) for k in IND_LIST if k in (a.get("ind") or {})}
    b["price"], b["cap"] = a.get("price"), a.get("cap")
    t = a.get("trend") or {}
    b["trend"] = {k: t.get(k) for k in ("score", "n", "label") if k in t}
    b["spark"] = [float(f"{v:.4g}") for v in (a.get("spark") or [])[-60:]]
    lv = a.get("lv")
    if lv:
        b["lv"] = _r4({k: lv.get(k) for k in ("sup", "res", "pdh", "pdl", "atr") if k in lv})
    b["resto"] = True
    return b


def _shard(sym):
    c = sym[:1].upper()
    return c if c.isalpha() else "_"


def run():
    t0 = time.time()
    core = universe.load()
    gp = config.DATA_DIR / "graded_1d.pkl"
    if not core or not gp.exists():
        raise SystemExit("Faltan los datos del bot principal (universo y reglas validadas)")
    graded = pickle.loads(gp.read_bytes())["graded"]
    stats.prepare(data.load(core, "1d"), "1d")  # contexto del top 100: amplitud del mercado y régimen de BTC
    ctx = dict(stats.LAST_CTX)
    u = build_universe(core)
    refresh_stocks(u["acciones"])
    core_c = {x["symbol"] for x in core.get("cripto", [])}
    crypto = [x for x in u.get("cripto", []) if x["symbol"] not in core_c]
    if crypto:
        refresh_crypto(crypto)
    stocks = rank_stocks(u, core)
    print(f"Ranking: {len(stocks)} acciones con datos recientes (más el top {len(core.get('acciones', []))})", flush=True)
    jobs = [("acciones", x) for x in stocks] + [("cripto", x) for x in crypto]
    full_assets, full_opps, rest_assets, rest_opps = [], [], [], []
    shards = {}
    CH = 400
    for i in range(0, len(jobs), CH):
        part = jobs[i:i + CH]
        dat, uni = {"acciones": {}, "cripto": {}}, {"acciones": [], "cripto": []}
        for cls, x in part:
            p = _path(cls, x["ticker"])
            if not p.exists():
                continue
            try:
                df = _read(p)
            except Exception:
                continue
            if len(df) < 60:
                continue
            dat[cls][x["symbol"]] = df
            uni[cls].append(x)
        dat = {c: v for c, v in dat.items() if v}
        if not dat:
            continue
        try:
            prep = stats.prepare(dat, "1d", ctx=ctx)
            opps = scanner.scan(prep, graded, "1d")
            pl = export.build(prep, graded, opps, uni, "1d", live=True, ext=True, ret_payload=True)
        except Exception as e:
            print(f"  bloque {i // CH + 1}: error ({type(e).__name__}: {e})", flush=True)
            continue
        ranks = {(c, x["symbol"]): x.get("rank") or 9999 for c, items in uni.items() for x in items}
        for a in pl["assets"]:
            a["rank"] = ranks.get((a["clase"], a["symbol"]), a.get("rank"))
            if a["clase"] == "acciones":
                a["exchange"] = next((x.get("exchange") for x in uni["acciones"] if x["symbol"] == a["symbol"]), None)
            if a["clase"] == "acciones" and (a["rank"] or 9999) > 1000:
                rest_assets.append(_compact(a))
                shards.setdefault(_shard(a["symbol"]), []).append(a)
            else:
                full_assets.append(a)
        big = {(a["clase"], a["symbol"]) for a in full_assets}
        for o in pl["opportunities"]:
            (full_opps if (o["clase"], o["activo"]) in big else rest_opps).append(o)
        print(f"  bloque {i // CH + 1}/{-(-len(jobs) // CH)}: {sum(len(v) for v in dat.values())} activos · {time.time() - t0:.0f} s", flush=True)
        del prep, dat
    gen = dt.datetime.now(dt.timezone.utc).isoformat(timespec="minutes")
    OUT.mkdir(parents=True, exist_ok=True)

    def dump(name, obj):
        p = OUT / name
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":"), allow_nan=False), encoding="utf-8")
        return p.stat().st_size

    cnt = lambda L: {c: sum(1 for a in L if a["clase"] == c) for c in ("acciones", "cripto")}
    s1 = dump("ampliado.json", {"meta": {"generated": gen, "interval": "1d", "counts": cnt(full_assets), "vivo": True},
                                 "opportunities": full_opps, "assets": full_assets})
    s2 = dump("resto.json", {"meta": {"generated": gen, "interval": "1d", "counts": cnt(rest_assets), "vivo": True},
                              "opportunities": rest_opps, "assets": rest_assets})
    for k, L in shards.items():
        dump(f"det/acciones/{k}.json", {"generated": gen, "assets": L})
    # Índice de búsqueda (todos los activos, ~250 KB): símbolo, nombre, clase y puesto. Lo usa el buscador de la web y la app.
    names = {x["symbol"]: x["name"] for x in u["acciones"]}
    idx = [[c[0], x["symbol"], (names.get(x["symbol"]) if c == "acciones" and x.get("name") in (None, x["symbol"]) else x.get("name")) or x["symbol"], i + 1]
           for c in ("acciones", "cripto") for i, x in enumerate(core.get(c, []))]
    idx += [[a["clase"][0], a["symbol"], a.get("name") or a["symbol"], a.get("rank") or 9999] for a in full_assets + rest_assets]
    dump("buscar.json", {"generated": gen, "a": idx})
    total = len(core.get("acciones", [])) + cnt(full_assets)["acciones"] + len(rest_assets)
    dump("resumen.json", {"generated": gen, "acciones": total, "cripto": len(core.get("cripto", [])) + cnt(full_assets)["cripto"],
                          "bolsas": sorted({x.get("exchange") for x in stocks if x.get("exchange")})})
    print(f"Mercado: {total} acciones y {cnt(full_assets)['cripto'] + len(core_c)} cripto · ampliado {s1 // 1024} KB, "
          f"resto {s2 // 1024} KB, {len(shards)} fichas · {time.time() - t0:.0f} s", flush=True)
