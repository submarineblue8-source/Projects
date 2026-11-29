"""Mide qué pasó de verdad después de cada señal y decide si la regla tiene ventaja real."""
import numpy as np
import pandas as pd
from scipy import stats as sps

from . import config
from .indicators import add_all
from .knowledge import RULES

BARS_PER_YEAR = {
    ("acciones", "1d"): 252, ("cripto", "1d"): 365,
    ("acciones", "1h"): 252 * 7, ("cripto", "1h"): 365 * 24,
    ("acciones", "5m"): 252 * 78, ("cripto", "5m"): 365 * 288,
}


def prepare(data, interval=config.INTERVAL):
    """Añade indicadores, rendimientos futuros y las señales de cada regla."""
    out = {}
    for cls, assets in data.items():
        bpy = BARS_PER_YEAR.get((cls, interval), 252)
        out[cls] = {}
        for sym, df in assets.items():
            d = add_all(df, bpy)
            entry = d["open"].shift(-1)  # se entra en la apertura de la vela siguiente
            for h in config.horizons(cls, interval):
                d[f"fwd{h}"] = (d["close"].shift(-h) / entry - 1).replace([np.inf, -np.inf], np.nan)
            for r in RULES:
                try:
                    d["sig_" + r.id] = r.cond(d).fillna(False).astype(bool)
                except Exception:
                    d["sig_" + r.id] = False
            out[cls][sym] = d
    return out


def _events(d, rid, h):
    """Rendimientos tras cada señal, sin solapar operaciones del mismo activo."""
    m = d["sig_" + rid].to_numpy()
    f = d[f"fwd{h}"].to_numpy()
    idx, last = [], -10**9
    for i in np.flatnonzero(m):
        if np.isnan(f[i]) or i - last < h:
            continue
        idx.append(i)
        last = i
    return d.index[idx], f[idx]


def _summ(x, base_mean, base_win, metric):
    x = np.asarray(x, float)
    if metric == "abs":
        x = np.abs(x)
    n = len(x)
    if n < 2:
        return dict(n=n)
    mean = x.mean()
    t, p = sps.ttest_1samp(x, base_mean)
    q = np.percentile(x, [10, 25, 50, 75, 90])
    return dict(n=n, mean=mean, win=(x > 0).mean(), base_mean=base_mean, base_win=base_win,
                edge=mean - base_mean, t=t, p=p, p10=q[0], p25=q[1], median=q[2], p75=q[3], p90=q[4])


def study(prep, interval=config.INTERVAL):
    rows = []
    for cls, assets in prep.items():
        if not assets:
            continue
        all_dates = pd.DatetimeIndex(sorted(set().union(*[d.index for d in assets.values()])))
        cut = all_dates[int(len(all_dates) * (1 - config.OOS_FRACTION))]
        for h in config.horizons(cls, interval):
            base = {}
            for part, sel in (("IS", lambda ix: ix < cut), ("OOS", lambda ix: ix >= cut), ("ALL", lambda ix: ix == ix)):
                vals = np.concatenate([d.loc[sel(d.index), f"fwd{h}"].dropna().to_numpy() for d in assets.values()])
                base[part] = (vals.mean(), (vals > 0).mean(), np.abs(vals).mean())
            for r in RULES:
                ev = [_events(d, r.id, h) for d in assets.values()]
                dates = np.concatenate([e[0].to_numpy() for e in ev]) if ev else np.array([])
                rets = np.concatenate([e[1] for e in ev]) if ev else np.array([])
                for part in ("IS", "OOS", "ALL"):
                    msk = (dates < np.datetime64(cut)) if part == "IS" else (dates >= np.datetime64(cut)) if part == "OOS" else np.ones(len(dates), bool)
                    bm, bw, ba = base[part]
                    s = _summ(rets[msk], ba if r.metric == "abs" else bm, bw, r.metric)
                    rows.append(dict(clase=cls, regla=r.id, h=h, parte=part, **s))
    res = pd.DataFrame(rows)
    return grade(res)


def _bh(p):
    """Benjamini-Hochberg: corrige por haber probado muchas reglas a la vez."""
    p = np.asarray(p, float)
    n = np.sum(~np.isnan(p))
    order = np.argsort(np.where(np.isnan(p), np.inf, p))
    adj = np.full(len(p), np.nan)
    prev = 1.0
    for rank, i in reversed(list(enumerate(order, 1))):
        if np.isnan(p[i]):
            continue
        prev = min(prev, p[i] * n / rank)
        adj[i] = prev
    return adj


def grade(res):
    from .knowledge import BY_ID
    w = res.pivot_table(index=["clase", "regla", "h"], columns="parte",
                        values=["n", "mean", "win", "base_win", "edge", "p", "p25", "p75", "p10", "p90", "median"])
    w.columns = [f"{a}_{b}" for a, b in w.columns]
    w = w.reset_index()
    w["p_adj"] = _bh(w["p_IS"].to_numpy())
    out = []
    for _, r in w.iterrows():
        rule = BY_ID[r.regla]
        d = np.sign(r.get("edge_IS", np.nan)) if not np.isnan(r.get("edge_IS", np.nan)) else 0
        oos_same = d != 0 and np.sign(r.get("edge_OOS", np.nan)) == d
        cost = config.COSTS[r.clase]
        if rule.metric == "abs":
            trade_net = np.nan
            ok_cost = True
        else:
            trade_net = d * r.get("mean_OOS", np.nan) - cost
            ok_cost = trade_net > 0
        enough = r.get("n_IS", 0) >= config.MIN_EVENTS and r.get("n_OOS", 0) >= config.MIN_EVENTS // 2
        if enough and r.p_adj < config.FDR_ALPHA and oos_same and ok_cost:
            g = "Validada"
        elif enough and r.get("p_IS", 1) < 0.10 and oos_same and ok_cost:
            g = "Prometedora"
        elif not enough:
            g = "Pocos datos"
        else:
            g = "Sin evidencia"
        if rule.metric == "abs":
            dirn = "más movimiento" if d > 0 else "menos movimiento"
            teoria = d > 0
        else:
            dirn = "alcista" if d > 0 else "bajista"
            teoria = (d > 0) == (rule.expect == "sube")
        out.append(dict(r, direccion=dirn, d=d, cumple_teoria=bool(teoria), neto_oos=trade_net, nota=g))
    return pd.DataFrame(out)


def asset_stats(d, rid, h, metric):
    _, x = _events(d, rid, h)
    if len(x) < config.MIN_EVENTS_ASSET:
        return None
    if metric == "abs":
        x = np.abs(x)
    return dict(n=len(x), win=float((x > 0).mean()), mean=float(np.mean(x)))
