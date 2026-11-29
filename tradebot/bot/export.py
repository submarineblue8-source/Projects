"""Exporta todo lo que necesita la web a un único JSON (web/data/latest.json)."""
import datetime as dt
import json
import math

import numpy as np

from . import config
from .knowledge import RULES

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
    return [float(f"{a:.6g}") for a in v]


def streak_table(prep, max_len=8):
    out = {}
    for cls, assets in prep.items():
        rows, s_all, g_all = [], [], []
        for d in assets.values():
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


def build(prep, graded, opps, universe, interval, demo=False):
    names = {cls: {x["symbol"]: x.get("name") or x["symbol"] for x in items} for cls, items in universe.items()}
    caps = {cls: {x["symbol"]: x.get("market_cap") or 0 for x in items} for cls, items in universe.items()}
    assets = []
    for cls, ad in prep.items():
        for sym, d in ad.items():
            last = d.iloc[-1]
            sigs = [r.id for r in RULES if bool(last.get("sig_" + r.id, False))]
            assets.append({
                "clase": cls, "symbol": sym, "name": names.get(cls, {}).get(sym, sym), "cap": caps.get(cls, {}).get(sym, 0),
                "price": float(f"{float(last.close):.6g}"), "r1": _f(last.ret1), "r5": _f(last.ret5), "r20": _f(last.ret20),
                "rsi": _f(last.rsi14, 1), "trend": bool(last.close > last.sma200) if not math.isnan(last.sma200) else None,
                "nearHi": _f(last.near_hi), "atr": _f(last.atr_pct), "signals": sigs, "spark": _spark(d["close"]),
                "date": d.index[-1].date().isoformat(),
            })
    rules = []
    meta_rules = {r.id: r for r in RULES}
    for _, r in graded.iterrows():
        rules.append({k: (_f(v) if isinstance(v, (float, np.floating)) else (v.item() if hasattr(v, "item") else v))
                      for k, v in r.items() if k in (
                          "clase", "regla", "h", "nota", "direccion", "cumple_teoria", "n_ALL", "n_IS", "n_OOS",
                          "win_OOS", "base_win_OOS", "mean_OOS", "edge_OOS", "neto_oos", "p_adj",
                          "p10_ALL", "p25_ALL", "median_ALL", "p75_ALL", "p90_ALL")})
    info = [{"id": r.id, "name": r.name, "family": r.family, "expect": r.expect, "metric": r.metric,
             "why": r.why, "source": r.source} for r in RULES]
    op = []
    for _, r in opps.iterrows():
        row = {k: (_f(v) if isinstance(v, (float, np.floating)) else (v.item() if hasattr(v, "item") else v))
               for k, v in r.items() if k not in ("porque", "fuente")}
        row["precio"] = float(f"{float(r.precio):.6g}")
        op.append(row)
    payload = {
        "meta": {"generated": dt.datetime.now(dt.timezone.utc).isoformat(timespec="minutes"), "interval": interval,
                 "demo": demo, "oos": config.OOS_FRACTION, "costs": config.COSTS, "horizons": config.HORIZONS,
                 "counts": {cls: len(v) for cls, v in prep.items()}},
        "opportunities": op, "assets": assets, "rules": rules, "ruleInfo": info, "streaks": streak_table(prep),
    }
    WEB_DATA.mkdir(parents=True, exist_ok=True)
    p = WEB_DATA / "latest.json"
    p.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":"), allow_nan=False), encoding="utf-8")
    return p
