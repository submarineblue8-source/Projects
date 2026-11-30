"""Fuentes oficiales de los datos macro (las mismas de las que copia FRED), sin clave.

Se usan cuando FRED no responde. Cada función devuelve {serie_estilo_FRED: pd.Series} para que el resto
del bot no cambie. Si una fuente falla, se omite sin parar el bot.
"""
import datetime as dt
import io

import numpy as np
import pandas as pd

UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) "
                    "Chrome/126.0 Safari/537.36", "Accept": "*/*"}
T = (10, 30)


def _get(url, **kw):
    import requests
    r = requests.get(url, headers=UA, timeout=T, **kw)
    r.raise_for_status()
    return r


def _ser(dates, values):
    s = pd.Series(pd.to_numeric(pd.Series(values), errors="coerce").to_numpy(), index=pd.to_datetime(dates))
    return s.dropna().sort_index().pipe(lambda x: x[~x.index.duplicated(keep="last")])


# ------------------------------------------------------------------ Fed de Nueva York
def nyfed():
    out = {}
    start = "2015-01-01"
    end = dt.date.today().isoformat()
    js = _get("https://markets.newyorkfed.org/api/rates/unsecured/effr/search.json",
              params={"startDate": start, "endDate": end}).json()
    rows = js.get("refRates", [])
    out["DFF"] = _ser([r["effectiveDate"] for r in rows], [r.get("percentRate") for r in rows])
    out["DFEDTARU"] = _ser([r["effectiveDate"] for r in rows], [r.get("targetRateTo") for r in rows])
    try:
        js = _get("https://markets.newyorkfed.org/api/rp/reverserepo/propositions/search.json",
                  params={"startDate": "2014-01-01", "endDate": end}).json()
        ops = (js.get("repo") or {}).get("operations", [])
        s = _ser([o["operationDate"] for o in ops], [o.get("totalAmtAccepted") for o in ops])
        out["RRPONTSYD"] = s.groupby(level=0).sum() / 1e9  # miles de millones
    except Exception:
        pass
    try:
        js = _get("https://markets.newyorkfed.org/api/soma/summary.json").json()
        rows = (js.get("soma") or {}).get("summary", [])
        out["WALCL"] = _ser([r["asOfDate"] for r in rows], [r.get("total") for r in rows]) / 1e6  # millones
    except Exception:
        pass
    return out


# ------------------------------------------------------------------ Tesoro de EE. UU.
def treasury(first_year=2005):
    nom, real = [], []
    for y in range(first_year, dt.date.today().year + 1):
        for kind, acc in (("daily_treasury_yield_curve", nom), ("daily_treasury_real_yield_curve", real)):
            try:
                r = _get(f"https://home.treasury.gov/resource-center/data-chart-center/interest-rates/"
                         f"daily-treasury-rates.csv/{y}/all",
                         params={"type": kind, "field_tdr_date_value": y, "page": "", "_format": "csv"})
                acc.append(pd.read_csv(io.StringIO(r.text)))
            except Exception:
                pass
    out = {}
    if nom:
        n = pd.concat(nom, ignore_index=True)
        n.index = pd.to_datetime(n.pop("Date"))
        n = n.sort_index()
        col = {c.lower().replace(" ", ""): c for c in n.columns}
        for sid, key in (("DGS3MO", "3mo"), ("DGS6MO", "6mo"), ("DGS1", "1yr"), ("DGS2", "2yr"), ("DGS5", "5yr"),
                         ("DGS10", "10yr")):
            if key in col:
                out[sid] = pd.to_numeric(n[col[key]], errors="coerce").dropna()
        if "DGS10" in out and "DGS2" in out:
            out["T10Y2Y"] = (out["DGS10"] - out["DGS2"]).dropna()
        if "DGS10" in out and "DGS3MO" in out:
            out["T10Y3M"] = (out["DGS10"] - out["DGS3MO"]).dropna()
    if real:
        rr = pd.concat(real, ignore_index=True)
        rr.index = pd.to_datetime(rr.pop("Date"))
        rr = rr.sort_index()
        col = {c.lower().replace(" ", ""): c for c in rr.columns}
        if "10yr" in col:
            out["DFII10"] = pd.to_numeric(rr[col["10yr"]], errors="coerce").dropna()
        if "5yr" in col and "DGS5" in out:
            r5 = pd.to_numeric(rr[col["5yr"]], errors="coerce").dropna()
            out["T5YIE"] = (out["DGS5"] - r5).dropna()
    return out


def tga():
    rows, page = [], 1
    while page <= 6:
        js = _get("https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/dts/operating_cash_balance",
                  params={"fields": "record_date,account_type,open_today_bal,close_today_bal",
                          "filter": "record_date:gte:2015-01-01", "page[size]": 10000, "page[number]": page}).json()
        rows += js.get("data", [])
        if page >= int((js.get("meta") or {}).get("total-pages", 1)):
            break
        page += 1
    vals = {}
    for r in rows:
        a = (r.get("account_type") or "").lower()
        if "closing balance" in a:
            v = r.get("open_today_bal")  # desde 2021 el saldo de cierre va en esta columna
        elif "federal reserve account" in a:
            v = r.get("close_today_bal")
        else:
            continue
        try:
            vals[r["record_date"]] = float(v)
        except (TypeError, ValueError):
            pass
    return {"WTREGEN": _ser(list(vals), list(vals.values()))} if vals else {}  # millones


# ------------------------------------------------------------------ BLS (inflación y empleo)
BLS = {"CUSR0000SA0": "CPIAUCSL", "CUSR0000SA0L1E": "CPILFESL", "LNS14000000": "UNRATE", "CES0000000001": "PAYEMS"}


def bls():
    import requests
    out = {}
    y = dt.date.today().year
    for a, b in ((y - 9, y), (y - 19, y - 10)):
        r = requests.post("https://api.bls.gov/publicAPI/v1/timeseries/data/",
                          json={"seriesid": list(BLS), "startyear": str(a), "endyear": str(b)}, headers=UA, timeout=T)
        r.raise_for_status()
        for s in (r.json().get("Results") or {}).get("series", []):
            sid = BLS.get(s.get("seriesID"))
            pts = [(f"{d['year']}-{d['period'][1:]}-01", d["value"]) for d in s.get("data", [])
                   if d.get("period", "").startswith("M") and d["period"] != "M13"]
            if sid and pts:
                ser = _ser([p[0] for p in pts], [p[1] for p in pts])
                out[sid] = ser if sid not in out else pd.concat([out[sid], ser]).sort_index().pipe(
                    lambda x: x[~x.index.duplicated(keep="last")])
    if "UNRATE" in out:
        m3 = out["UNRATE"].rolling(3).mean()
        out["SAHMREALTIME"] = (m3 - m3.shift(1).rolling(12).min()).dropna().round(2)
    return out


# ------------------------------------------------------------------ Fed de Chicago, Cboe, BCE
def chicago_nfci():
    r = _get("https://www.chicagofed.org/-/media/publications/nfci/nfci-data-series-csv.csv")
    df = pd.read_csv(io.StringIO(r.text))
    dcol = df.columns[0]
    return {"NFCI": _ser(df[dcol], df["NFCI"])}


def cboe_vix():
    r = _get("https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX_History.csv")
    df = pd.read_csv(io.StringIO(r.text))
    return {"VIXCLS": _ser(df["DATE"], df["CLOSE"])}


def ecb_dollar():
    """Dólar frente al euro (BCE). Se invierte y se pasa a índice: sube cuando el dólar se fortalece."""
    r = _get("https://data-api.ecb.europa.eu/service/data/EXR/D.USD.EUR.SP00.A", params={"format": "csvdata"})
    df = pd.read_csv(io.StringIO(r.text))
    eurusd = _ser(df["TIME_PERIOD"], df["OBS_VALUE"])
    return {"DTWEXBGS": (1 / eurusd) * 100}


def spy():
    from . import sources
    df = sources.nasdaq_daily("SPY", years=20, assetclass="etf")
    return {"SP500": df["close"]} if df is not None else {}


def fetch_all(missing):
    """Descarga de las fuentes oficiales las series que faltan."""
    jobs = [(nyfed, {"DFF", "DFEDTARU", "RRPONTSYD", "WALCL"}), (treasury, {"DGS3MO", "DGS6MO", "DGS1", "DGS2", "DGS10",
                                                                             "T10Y2Y", "T10Y3M", "DFII10", "T5YIE"}),
            (tga, {"WTREGEN"}), (bls, {"CPIAUCSL", "CPILFESL", "UNRATE", "PAYEMS", "SAHMREALTIME"}),
            (chicago_nfci, {"NFCI"}), (cboe_vix, {"VIXCLS"}), (ecb_dollar, {"DTWEXBGS"}), (spy, {"SP500"})]
    got = {}
    for fn, sids in jobs:
        if not (sids & set(missing)):
            continue
        try:
            res = fn()
            got.update({k: v for k, v in res.items() if k in missing and v is not None and len(v)})
            print(f"  Macro · {fn.__name__}: {', '.join(k for k in res if k in missing) or 'sin datos'}", flush=True)
        except Exception as e:
            print(f"  Macro · {fn.__name__}: no disponible ({type(e).__name__})", flush=True)
    return got
