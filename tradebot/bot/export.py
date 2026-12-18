"""Exporta todo lo que necesita la web a un único JSON (web/data/latest.json)."""
import datetime as dt
import json
import math

import numpy as np
import pandas as pd

from . import config
from .knowledge import CONTRA_BTC, RULES

WEB_DATA = config.ROOT / "web" / "data"


def _f(x, nd=4):
    try:
        x = float(x)
    except Exception:
        return None
    return None if math.isnan(x) or math.isinf(x) else round(x, nd)


def _spark(close, n=90):
    v = close.dropna().to_numpy()[-n:]
    if len(v) == 0:
        return []
    return [float(f"{a:.6g}") for a in v if np.isfinite(a)]


def streak_table(prep, max_len=8):
    out = {}
    for cls, assets in prep.items():
        rows, s_all, g_all = [], [], []
        for d in assets.values():
            if d.attrs.get("bad"):
                continue
            s = d["streak"].to_numpy()[:-1]
            g = (d["close"].shift(-1) > d["close"]).to_numpy()[:-1]
            s_all.append(s)
            g_all.append(g)
        if not s_all:
            continue
        s, g = np.concatenate(s_all), np.concatenate(g_all)
        base = float(g.mean())
        for n in range(1, max_len + 1):
            for sign, name in ((-1, "rojas"), (1, "verdes")):
                m = (s <= -n) if (sign < 0 and n == max_len) else (s >= n) if (sign > 0 and n == max_len) else (s == sign * n)
                k = int(m.sum())
                if k >= 20:
                    rows.append({"n": n, "tipo": name, "mas": n == max_len, "casos": k, "prob": _f(g[m].mean()), "base": _f(base)})
        out[cls] = {"base": _f(base), "rows": rows}
    return out


IND = ["close", "rsi2", "rsi14", "sma50", "sma200", "ema20", "ema50", "ema200", "bb_up", "bb_dn", "adx", "pdi", "mdi",
       "macd", "macd_sig", "dc20_hi", "dc20_lo", "dc55_hi", "st_dir", "ichi_a", "ichi_b", "tenkan", "kijun",
       "aroon_up", "aroon_dn", "mom_3m", "mom_12m", "mom_12_1", "near_hi", "hi_52", "lo_52", "vol_z", "streak",
       "atr_pct", "atr_pct_rank", "ret5", "ret20", "gap", "move_atr", "obv", "obv_ma", "fng", "vix", "breadth"]


def _rsi_state(d, interval):
    """Estado de Wilder del RSI(14) al cierre de la última vela TERMINADA: [media de subidas, media de bajadas, cierre].
    Con esto la web recalcula el RSI en directo con cada precio nuevo, sin pedir nada al servidor."""
    try:
        import pandas as pd
        c = d["close"].astype(float)
        if len(c) < 30:
            return None
        bar = pd.Timedelta(days=1) if interval == "1d" else pd.Timedelta(hours=1)
        now = pd.Timestamp.now(tz=d.index.tz) if d.index.tz is not None else pd.Timestamp.utcnow().tz_localize(None)
        k = -2 if d.index[-1] + bar > now else -1  # la última vela aún no ha cerrado
        delta = c.diff()
        up = delta.clip(lower=0).ewm(alpha=1 / 14, adjust=False).mean()
        dn = (-delta.clip(upper=0)).ewm(alpha=1 / 14, adjust=False).mean()
        return [_sig(up.iloc[k]), _sig(dn.iloc[k]), _sig(c.iloc[k])]
    except Exception:
        return None


def _recent_div(d, interval):
    """Velas desde la última divergencia (alcista «u» / bajista «d») dentro de una ventana reciente.
    La señal estadística solo vive en la vela en que se confirma; esto es solo para mostrarla unos días."""
    win = 10 if interval == "1d" else 6
    out = {}
    for k, col in (("u", "bull_div"), ("d", "bear_div")):
        if col not in d:
            continue
        s = d[col].iloc[-win:].fillna(False).astype(bool).to_numpy()
        idx = [i for i, v in enumerate(s) if v]
        if idx:
            out[k] = int(len(s) - 1 - idx[-1])
    return out or None


def _sig(x):
    try:
        x = float(x)
    except Exception:
        return None
    return None if math.isnan(x) or math.isinf(x) else float(f"{x:.6g}")


def trend_score(last):
    """Resumen de tendencia: cada indicador vota alcista (+1), bajista (-1) o neutral (0)."""
    g = lambda k: _sig(last.get(k))
    c = g("close")
    items = []

    def add(key, label, cond_up, cond_dn, detail):
        st = 1 if cond_up else -1 if cond_dn else 0
        items.append({"id": key, "label": label, "state": st, "detail": detail})

    sma200, sma50 = g("sma200"), g("sma50")
    if c and sma200:
        add("sma200", "Precio frente a la media de 200", c > sma200, c < sma200,
            f"{'Por encima' if c > sma200 else 'Por debajo'} de la SMA200 ({(c / sma200 - 1) * 100:+.1f} %)")
    if sma50 and sma200:
        add("cruce", "Media de 50 frente a la de 200", sma50 > sma200, sma50 < sma200,
            "SMA50 sobre SMA200 (estructura alcista)" if sma50 > sma200 else "SMA50 bajo SMA200 (estructura bajista)")
    e20, e50, e200 = g("ema20"), g("ema50"), g("ema200")
    if e20 and e50 and e200:
        add("emas", "Alineación de medias (20/50/200)", e20 > e50 > e200, e20 < e50 < e200,
            "Alineadas al alza" if e20 > e50 > e200 else "Alineadas a la baja" if e20 < e50 < e200 else "Mezcladas, sin dirección clara")
    m, ms = g("macd"), g("macd_sig")
    if m is not None and ms is not None:
        add("macd", "MACD", m > ms, m < ms, f"MACD {'sobre' if m > ms else 'bajo'} su señal ({m:.3g} vs {ms:.3g})")
    adx, pdi, mdi = g("adx"), g("pdi"), g("mdi")
    if adx is not None and pdi is not None:
        add("adx", "ADX / DMI", adx > 20 and pdi > mdi, adx > 20 and mdi > pdi,
            f"ADX {adx:.0f} ({'tendencia fuerte' if adx > 25 else 'tendencia débil' if adx < 20 else 'zona dudosa'}), +DI {pdi:.0f} / -DI {mdi:.0f}")
    st = g("st_dir")
    if st is not None:
        add("supertrend", "SuperTrend", st > 0, st < 0, "Alcista" if st > 0 else "Bajista")
    a, b, tk, kj = g("ichi_a"), g("ichi_b"), g("tenkan"), g("kijun")
    if c and a and b:
        top, bot = max(a, b), min(a, b)
        add("ichimoku", "Nube de Ichimoku", c > top, c < bot,
            "Precio sobre la nube" if c > top else "Precio bajo la nube" if c < bot else "Precio dentro de la nube (indecisión)")
    au, ad = g("aroon_up"), g("aroon_dn")
    if au is not None and ad is not None:
        add("aroon", "Aroon", au > 70 and ad < 30, ad > 70 and au < 30, f"Arriba {au:.0f} / abajo {ad:.0f}")
    m3, m12 = g("mom_3m"), g("mom_12m")
    if m3 is not None:
        add("mom3", "Rentabilidad de 3 meses", m3 > 0, m3 < 0, f"{m3 * 100:+.1f} %")
    if m12 is not None:
        add("mom12", "Rentabilidad de 12 meses", m12 > 0, m12 < 0, f"{m12 * 100:+.1f} %")
    hh, ll = bool(last.get("hh_hl", False)), bool(last.get("lh_ll", False))
    add("dow", "Máximos y mínimos (teoría de Dow)", hh, ll,
        "Máximos y mínimos crecientes" if hh else "Máximos y mínimos decrecientes" if ll else "Sin patrón claro")
    for i in items:
        i["detail"] = i["detail"].replace(".", ",")
    score = sum(i["state"] for i in items)
    n = len(items) or 1
    r = score / n
    label = ("Alcista fuerte" if r >= .6 else "Alcista" if r >= .2 else "Bajista fuerte" if r <= -.6 else "Bajista" if r <= -.2 else "Neutral")
    return {"score": score, "n": len(items), "label": label, "items": items}


def _sentiment(prep):
    from . import sentiment
    breadth = {}
    for cls, ad in prep.items():
        vals = [(d.index[-1], d["breadth"].iloc[-1]) for d in ad.values() if "breadth" in d and not d.attrs.get("bad")]
        vals = [v for t, v in sorted(vals) if v == v]
        series = None
        for d in ad.values():
            if "breadth" in d and d["breadth"].notna().sum() > 90:
                series = [round(float(x), 3) for x in d["breadth"].dropna().iloc[-90:].to_numpy()]
                break
        breadth[cls] = {"valor": round(float(vals[-1]), 3) if vals else None, "hist": series}
    try:
        return sentiment.snapshot_meta(sentiment.load(), breadth)
    except Exception:
        return {"amplitud": breadth}


def _btc(prep):
    """Régimen de BTC (contexto de todas las criptos)."""
    d = prep.get("cripto", {}).get("BTC")
    if d is None or not len(d):
        return None
    last = d.iloc[-1]
    f = lambda k: None if pd.isna(last.get(k)) else float(last.get(k))
    return {"bajista": bool(last.get("btc_bajista", 0) == 1), "alcista": bool(last.get("btc_alcista", 0) == 1), "r20": f("btc_r20")}


def _levels(d):
    try:
        from .apertura import levels
        lv = levels(d[["open", "high", "low", "close"]])
        return {k: lv[k] for k in ("pdh", "pdl", "pdc", "pwh", "pwl", "atr", "sup", "res", "h52", "l52")} if lv else None
    except Exception:
        return None


def build(prep, graded, opps, universe, interval, demo=False, live=False, ext=False, ret_payload=False):
    from .stats import asset_stats
    best = {}
    order = {"Validada": 0, "Prometedora": 1, "Sin evidencia": 2, "Pocos datos": 3}
    g2 = graded.copy()
    g2["_o"] = g2.nota.map(order)
    g2["_e"] = -g2.edge_OOS.abs()
    for (cls, rid), grp in g2.sort_values(["_o", "_e"]).groupby(["clase", "regla"]):
        best[(cls, rid)] = int(grp.iloc[0].h)
    names = {cls: {x["symbol"]: x.get("name") or x["symbol"] for x in items} for cls, items in universe.items()}
    caps = {cls: {x["symbol"]: x.get("market_cap") or 0 for x in items} for cls, items in universe.items()}
    srcs = {cls: {x["symbol"]: x.get("fuente") for x in items} for cls, items in universe.items()}
    try:
        srcs = json.loads((config.DATA_DIR / f"fuentes_{interval}.json").read_text()) | {}
    except Exception:
        pass
    ranks = {cls: {x["symbol"]: x.get("rank") for x in items} for cls, items in universe.items()}
    ids = {cls: {x["symbol"]: (x.get("cg_id") if cls == "cripto" else x.get("ticker")) for x in items}
           for cls, items in universe.items()}
    from .universe import junk_name
    assets = []
    for cls, ad in prep.items():
        for sym, d in ad.items():
            if junk_name(cls, names.get(cls, {}).get(sym, sym), sym):
                continue
            last = d.iloc[-1]
            sigs = [r.id for r in RULES if bool(last.get("sig_" + r.id, False))]
            assets.append({
                "clase": cls, "symbol": sym, "name": names.get(cls, {}).get(sym, sym), "live": ids.get(cls, {}).get(sym), "fuente": srcs.get(cls, {}).get(sym), "cap": caps.get(cls, {}).get(sym, 0),
                "price": _sig(last.close), **({"r1": None, "r5": None, "r20": None} if d.attrs.get("bad") else
                                               {"r1": _f(last.ret1), "r5": _f(last.ret5), "r20": _f(last.ret20)}),
                "rsi": _f(last.rsi14, 1),
                "rw": _rsi_state(d, interval),
                "dv": _recent_div(d, interval),
                "vs200": _f(last.close / last.sma200 - 1) if last.sma200 and not math.isnan(last.sma200) else None,
                "bad": bool(d.attrs.get("bad", False)),
                "nearHi": _f(last.near_hi), "atr": _f(last.atr_pct), "signals": sigs, "spark": _spark(d["close"]),
                "date": d.index[-1].date().isoformat(),
                "ind": {k: _sig(last.get(k)) for k in IND} | {"hh_hl": bool(last.get("hh_hl", False)), "lh_ll": bool(last.get("lh_ll", False))},
                "trend": trend_score(last),
                **({"lv": _levels(d)} if interval == "1d" and not d.attrs.get("bad") else {}),
                **({"ext": True, "rank": ranks.get(cls, {}).get(sym)} if ext else {}),
                **({} if ext else {"rs": {r.id: (lambda st: [st["n"], round(st["win"], 3), round(st["mean"], 4)] if st else None)(
                    asset_stats(d, r.id, best.get((cls, r.id), 5), r.metric)) for r in RULES}}),
            })
    rules = []
    meta_rules = {r.id: r for r in RULES}
    for _, r in graded.iterrows():
        rules.append({k: (_f(v) if isinstance(v, (float, np.floating)) else (v.item() if hasattr(v, "item") else v))
                      for k, v in r.items() if k in (
                          "clase", "regla", "h", "nota", "direccion", "cumple_teoria", "n_ALL", "n_IS", "n_OOS", "nef_ALL", "nef_OOS",
                          "win_OOS", "base_win_OOS", "mean_OOS", "edge_OOS", "neto_oos", "p_adj",
                          "p10_ALL", "p25_ALL", "median_ALL", "p75_ALL", "p90_ALL",
                          "nef_BEAR", "win_BEAR", "base_win_BEAR", "neto_bajista", "falla_bajista")})
    info = [{"id": r.id, "name": r.name, "family": r.family, "expect": r.expect, "metric": r.metric,
             "why": r.why, "source": r.source} for r in RULES]
    op = []
    for _, r in opps.iterrows():
        row = {k: (_f(v) if isinstance(v, (float, np.floating)) else (v.item() if hasattr(v, "item") else v))
               for k, v in r.items() if k not in ("porque", "fuente")}
        row["precio"] = _sig(r.precio)
        op.append(row)
    payload = {
        "meta": {"generated": dt.datetime.now(dt.timezone.utc).isoformat(timespec="minutes"), "interval": interval,
                 "demo": demo, "vivo": live, "oos": config.OOS_FRACTION, "costs": config.COSTS, "horizons": {c: config.horizons(c, interval) for c in prep}, "hlabels": {c: config.hlabels(c, interval) for c in prep},
                 "counts": {cls: len(v) for cls, v in prep.items()},
                 "sentimiento": _sentiment(prep), "btc": _btc(prep), "contra_btc": sorted(CONTRA_BTC), "bear_max_h": config.BEAR_MAX_H.get(interval)},
        "opportunities": op, "assets": assets, "rules": rules, "ruleInfo": info, "streaks": streak_table(prep),
    }
    def clean(o):
        if isinstance(o, dict):
            return {k: clean(v) for k, v in o.items()}
        if isinstance(o, (list, tuple)):
            return [clean(v) for v in o]
        if isinstance(o, (float, np.floating)):
            return None if (math.isnan(o) or math.isinf(o)) else float(o)
        if isinstance(o, np.integer):
            return int(o)
        if isinstance(o, np.bool_):
            return bool(o)
        return o

    if ext:  # archivo aparte, sin reglas (son las del top 100) ni rachas
        payload = {"meta": {"generated": payload["meta"]["generated"], "interval": interval, "counts": payload["meta"]["counts"], "vivo": live},
                   "opportunities": op, "assets": assets}
    payload = clean(payload)
    if ret_payload:
        return payload
    WEB_DATA.mkdir(parents=True, exist_ok=True)
    p = WEB_DATA / ("ampliado.json" if ext else "latest.json" if interval == "1d" else f"latest_{interval}.json")
    p.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":"), allow_nan=False), encoding="utf-8")
    return p
