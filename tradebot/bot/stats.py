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


def multi_tf(d):
    """Divergencias en velas de 4 y 12 horas construidas con las de 1 hora, y su coincidencia.

    Una vela de 4 h solo se usa cuando ha cerrado: su señal se conoce en la vela de 1 h que termina a la
    vez que ella. Cada señal se mantiene «reciente» un tiempo (1 h: 6 velas; 4 h: 8; 12 h: 24) para
    poder ver si coinciden varias temporalidades.
    """
    from .indicators import divergences, forming_divergence, rsi as _rsi
    ohlc = {"open": "first", "high": "max", "low": "min", "close": "last", "volume": "sum"}
    end_last = d.index[-1] + pd.Timedelta(hours=1)
    recent = {"1h": d["bull_div"].rolling(6, min_periods=1).max().astype(bool),
              "1h_bear": d["bear_div"].rolling(6, min_periods=1).max().astype(bool)}
    new = {}
    # Como lo ven los traders: mínimo confirmado con 2 velas, RSI < 50 y la señal vigente unas cuantas velas
    for tf, hours, keep in (("4h", 4, 20), ("12h", 12, 48)):
        r = d[list(ohlc)].resample(f"{hours}h", label="left", closed="left").agg(ohlc).dropna(subset=["close"])
        r = r[r.index + pd.Timedelta(hours=hours) <= end_last]  # solo velas ya cerradas
        if len(r) < 60:
            for x in ("bull", "bear", "form"):
                new[f"{x}_div_{tf}"] = pd.Series(False, index=d.index)
            continue
        r["rsi14"] = _rsi(r["close"], 14)
        e12, e26 = r["close"].ewm(span=12, adjust=False).mean(), r["close"].ewm(span=26, adjust=False).mean()
        r["macd"] = e12 - e26
        r["macd_sig"] = r["macd"].ewm(span=9, adjust=False).mean()
        dv = divergences(r, k=2, rsi_bull=50, rsi_bear=50)
        fm = forming_divergence(r, k=2)
        kf = pd.Series(fm.to_numpy(), index=r.index + pd.Timedelta(hours=hours - 1))
        kf = kf[~kf.index.duplicated(keep="last")]
        new[f"form_div_{tf}"] = kf.reindex(kf.index.union(d.index)).fillna(False).astype(bool).reindex(d.index).fillna(False).rolling(hours, min_periods=1).max().astype(bool)
        for x in ("bull", "bear"):
            sig = dv[f"{x}_div_rsi"] | dv[f"{x}_div_macd"]
            known = pd.Series(sig.to_numpy(), index=r.index + pd.Timedelta(hours=hours - 1))  # vela de 1 h que cierra con ella
            known = known[~known.index.duplicated(keep="last")]
            ev = known.reindex(known.index.union(d.index)).fillna(False).astype(bool).reindex(d.index).fillna(False)
            new[f"{x}_div_{tf}"] = ev.rolling(keep, min_periods=1).max().astype(bool)
    n_bull = recent["1h"].astype(int) + new["bull_div_4h"].astype(int) + new["bull_div_12h"].astype(int)
    n_bear = recent["1h_bear"].astype(int) + new["bear_div_4h"].astype(int) + new["bear_div_12h"].astype(int)
    new["bull_div_tfs"] = n_bull
    new["bear_div_tfs"] = n_bear
    return pd.concat([d, pd.DataFrame(new, index=d.index)], axis=1)


def quality_bad(d):
    """Datos poco fiables: precios tan redondeados que el cierre se repite (monedas de fracciones de céntimo).

    Yahoo da, por ejemplo, 0,000001 varios días seguidos y luego 0,0000014: eso parecería un +40 % que
    nunca ocurrió. Si más del 25 % de las últimas 365 velas tienen exactamente el mismo cierre que la
    anterior, el activo se excluye de las estadísticas y de las conclusiones.
    """
    c = d["close"].iloc[-365:]
    if len(c) < 30:
        return False
    return bool((c.diff().iloc[1:] == 0).mean() > 0.25)


LAST_CTX = {}


def prepare(data, interval=config.INTERVAL, sent=None, ctx=None):
    """Añade indicadores, sentimiento, amplitud de mercado, rendimientos futuros y señales de cada regla."""
    from . import sentiment, macro
    if sent is None:
        sent = sentiment.load()
    from .universe import junk_prices
    data = {cls: {s: df for s, df in assets.items() if not (cls == "cripto" and junk_prices(df, interval))} for cls, assets in data.items()}
    out = {}
    for cls, assets in data.items():
        bpy = BARS_PER_YEAR.get((cls, interval), 252)
        base = {sym: add_all(df, bpy) for sym, df in assets.items()}
        if interval == "1h":
            base = {sym: multi_tf(d) for sym, d in base.items()}
        bad = {sym for sym, d in base.items() if quality_bad(d)}
        # Amplitud: % de activos de la clase por encima de su media de 200 (solo si hay al menos 20 con dato)
        above = pd.DataFrame({sym: (d["close"] > d["sma200"]).astype(float).where(d["sma200"].notna())
                              for sym, d in base.items() if sym not in bad})
        cnt = above.notna().sum(axis=1)
        breadth = (above.sum(axis=1) / cnt.where(cnt >= 20)) if len(above.columns) else pd.Series(dtype=float)
        # Régimen de BTC: casi todas las criptos siguen a BTC, así que su tendencia es el contexto de todas
        n = 24 if interval == "1h" else 1
        btc = base.get("BTC") if cls == "cripto" else None
        if btc is not None and len(btc) > 60 * n:
            bc = btc["close"]
            s50 = bc.rolling(50 * n, min_periods=40 * n).mean()
            reg = pd.DataFrame({"btc_bajista": ((bc < s50) & (s50 < s50.shift(10 * n))).astype(float),
                                "btc_alcista": ((bc > s50) & (s50 > s50.shift(10 * n))).astype(float),
                                "btc_r20": bc / bc.shift(20 * n) - 1})
        else:
            reg = None
        if ctx and cls in ctx:  # activos ampliados: la amplitud y el régimen de BTC son los del top 100
            breadth, reg = ctx[cls]["breadth"], ctx[cls]["reg"]
        else:
            LAST_CTX[cls] = {"breadth": breadth, "reg": reg}
        out[cls] = {}
        for sym, d in base.items():
            d["breadth"] = breadth.reindex(d.index).to_numpy()
            d["mkt_bear"] = (d["breadth"] < 0.35).astype(float) if cls != "cripto" else 0.0
            if reg is not None:
                r = reg.reindex(d.index, method="ffill")
                d["btc_bajista"], d["btc_alcista"], d["btc_r20"] = r["btc_bajista"].fillna(0).to_numpy(), r["btc_alcista"].fillna(0).to_numpy(), r["btc_r20"].to_numpy()
                d["mkt_bear"] = d["btc_bajista"]
            else:
                d["btc_bajista"], d["btc_alcista"], d["btc_r20"] = 0.0, 0.0, np.nan
            sentiment.attach(d, cls, interval, sent)
            macro.attach(d, interval)
            entry = d["open"].shift(-1)  # se entra en la apertura de la vela siguiente
            new = {}
            for h in config.horizons(cls, interval):
                # Recorte de valores imposibles (errores de la fuente, p. ej. un precio que se multiplica por 60):
                # como mucho -95 % o +300 % en el plazo. Solo afecta a las estadísticas.
                new[f"fwd{h}"] = (d["close"].shift(-h) / entry - 1).replace([np.inf, -np.inf], np.nan).clip(-0.95, 3.0)
            for r in RULES:
                try:
                    new["sig_" + r.id] = r.cond(d).fillna(False).astype(bool)
                except Exception:
                    new["sig_" + r.id] = pd.Series(False, index=d.index)
            if sym in bad:
                for k in new:
                    new[k] = pd.Series(np.nan if k.startswith("fwd") else False, index=d.index)
            d = pd.concat([d, pd.DataFrame(new, index=d.index)], axis=1)
            if sym in bad:
                d.attrs["bad"] = True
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


def _summ(x, base_mean, base_win, metric, buckets=None):
    """Resumen de los casos tras una señal.

    El test estadístico NO trata cada caso como independiente: los casos que caen en el mismo
    periodo (bloques de h velas) se promedian y cuentan como uno solo. Si 50 acciones dan la
    señal el mismo día porque cae todo el mercado, es una sola apuesta, no 50.
    nef = número de periodos independientes; meanb = rendimiento medio por periodo.
    """
    x = np.asarray(x, float)
    if metric == "abs":
        x = np.abs(x)
    n = len(x)
    if n < 2:
        return dict(n=n, nef=n)
    mean = x.mean()
    q = np.percentile(x, [10, 25, 50, 75, 90])
    if buckets is None:
        xb = x
    else:
        xb = pd.Series(x).groupby(np.asarray(buckets)).mean().to_numpy()
    nef = len(xb)
    if nef >= 3 and np.std(xb) > 0:
        t, p = sps.ttest_1samp(xb, base_mean)
    else:
        t, p = np.nan, np.nan
    return dict(n=n, nef=nef, mean=mean, meanb=xb.mean(), win=(x > 0).mean(), base_mean=base_mean, base_win=base_win,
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
            vb = np.concatenate([d.loc[d.get("mkt_bear", pd.Series(0, index=d.index)) == 1, f"fwd{h}"].dropna().to_numpy() for d in assets.values()])
            base["BEAR"] = (vb.mean(), (vb > 0).mean(), np.abs(vb).mean()) if len(vb) else (np.nan, np.nan, np.nan)
            for r in RULES:
                dl = list(assets.values())
                ev = [_events(d, r.id, h) for d in dl]
                dates = np.concatenate([e[0].to_numpy() for e in ev]) if ev else np.array([])
                rets = np.concatenate([e[1] for e in ev]) if ev else np.array([])
                bear = np.concatenate([d["mkt_bear"].reindex(e[0]).fillna(0).to_numpy() if "mkt_bear" in d else np.zeros(len(e[0])) for d, e in zip(dl, ev)]) if ev else np.array([])
                bk = all_dates.searchsorted(dates) // h if len(dates) else np.array([], int)
                for part in ("IS", "OOS", "ALL", "BEAR"):
                    msk = (dates < np.datetime64(cut)) if part == "IS" else (dates >= np.datetime64(cut)) if part == "OOS" else (bear == 1) if part == "BEAR" else np.ones(len(dates), bool)
                    if part == "BEAR" and np.isnan(base["BEAR"][0]):
                        continue
                    bm, bw, ba = base[part]
                    s = _summ(rets[msk], ba if r.metric == "abs" else bm, bw, r.metric, bk[msk])
                    rows.append(dict(clase=cls, regla=r.id, h=h, parte=part, **s))
    res = pd.DataFrame(rows)
    return grade(res, interval)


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


def grade(res, interval="1d"):
    from .knowledge import BY_ID
    w = res.pivot_table(index=["clase", "regla", "h"], columns="parte",
                        values=["n", "nef", "mean", "meanb", "win", "base_win", "edge", "p", "p25", "p75", "p10", "p90", "median"])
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
            # ganancia neta por operación fuera de muestra: la peor de las dos medias
            # (por caso y por periodo independiente), para que unos pocos días de pánico no lo inflen
            trade_net = min(d * r.get("mean_OOS", np.nan), d * r.get("meanb_OOS", np.nan)) - cost
            ok_cost = trade_net > 0
        enough = (r.get("n_IS", 0) >= config.MIN_EVENTS and r.get("n_OOS", 0) >= config.MIN_EVENTS // 2
                  and r.get("nef_IS", 0) >= config.MIN_PERIODS and r.get("nef_OOS", 0) >= config.MIN_PERIODS // 2)
        if interval != "1d":  # en velas de 1 hora hay muchos casos pero pocos periodos independientes: se exige más
            enough = enough and r.get("nef_ALL", 0) >= 100 and r.get("nef_OOS", 0) >= 30
        # Prueba de estrés: en mercados bajistas (BTC bajista en cripto; menos del 35 % del top sobre su media de 200
        # en acciones) la señal no puede perder de media más que los costes de una operación
        nb = r.get("nef_BEAR", 0)
        bear_net = d * r.get("meanb_BEAR", np.nan) - cost if rule.metric == "ret" else np.nan
        stress_ok = not (rule.metric == "ret" and nb == nb and nb >= 10 and bear_net == bear_net and bear_net < -cost)
        if enough and r.p_adj < config.FDR_ALPHA and oos_same and ok_cost and stress_ok:
            g = "Validada"
        elif enough and r.get("p_IS", 1) < 0.10 and oos_same and ok_cost and stress_ok:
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
        out.append(dict(r, direccion=dirn, d=d, cumple_teoria=bool(teoria), neto_oos=trade_net, nota=g,
                        neto_bajista=bear_net, falla_bajista=not stress_ok))
    return pd.DataFrame(out)


def asset_stats(d, rid, h, metric):
    _, x = _events(d, rid, h)
    if len(x) < config.MIN_EVENTS_ASSET:
        return None
    if metric == "abs":
        x = np.abs(x)
    return dict(n=len(x), win=float((x > 0).mean()), mean=float(np.mean(x)))
