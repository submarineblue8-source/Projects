"""Busca en la última vela de cada activo las señales que han demostrado ventaja."""
import numpy as np
import pandas as pd

from . import config
from .knowledge import BY_ID, CONTRA_BTC
from .stats import asset_stats

WEIGHT = {"Validada": 1.0, "Prometedora": 0.5}


def scan(prep, graded, interval="1d"):
    interval_h = config.BEAR_MAX_H.get(interval)
    g = graded[graded.nota.isin(WEIGHT)].copy()
    rows = []
    for cls, assets in prep.items():
        gc = g[g.clase == cls]
        for sym, d in assets.items():
            last = d.iloc[-1]
            for rid in gc.regla.unique():
                if not bool(last.get("sig_" + rid, False)):
                    continue
                if cls == "cripto" and rid in CONTRA_BTC and last.get("btc_bajista", 0) == 1:
                    continue  # con BTC bajista, las señales de rebote no cuentan: manda su versión con régimen
                rule = BY_ID[rid]
                cand = gc[gc.regla == rid].copy()
                if cls == "cripto" and last.get("btc_bajista", 0) == 1 and interval_h is not None:
                    cand = cand[(cand.direccion != "alcista") | (cand.h <= interval_h)]  # BTC bajista: rebotes solo a corto plazo
                    if cand.empty:
                        continue
                cand["score"] = cand.nota.map(WEIGHT) * cand.edge_OOS.abs() / np.sqrt(cand.h)
                best = cand.sort_values("score", ascending=False).iloc[0]
                a = asset_stats(d, rid, int(best.h), rule.metric)
                rows.append(dict(
                    clase=cls, activo=sym, fecha=d.index[-1].date().isoformat(), precio=float(last.close),
                    senal=rule.name, regla=rid, familia=rule.family, nota=best.nota, direccion=best.direccion,
                    horizonte=int(best.h), prob_subida=best.win_OOS if rule.metric == 'ret' else float('nan'),
                    prob_normal=best.base_win_OOS if rule.metric == 'ret' else float('nan'),
                    rend_medio=best.mean_OOS, rango_bajo=best.p25_ALL, rango_alto=best.p75_ALL,
                    extremo_bajo=best.p10_ALL, extremo_alto=best.p90_ALL, casos=int(best.n_ALL),
                    neto_oos=best.neto_oos, prob_activo=(a or {}).get("win"), casos_activo=(a or {}).get("n"),
                    metrica=rule.metric, score=float(best.score), porque=rule.why, fuente=rule.source))
    df = pd.DataFrame(rows)
    if df.empty:
        return df
    # Confluencia: cuántas señales con ventaja coinciden en el mismo activo y dirección
    conf = df[df.metrica == "ret"].groupby(["clase", "activo", "direccion"]).size().rename("confluencia")
    df = df.merge(conf, how="left", left_on=["clase", "activo", "direccion"], right_index=True)
    df["confluencia"] = df["confluencia"].fillna(1).astype(int)
    df["score"] = df["score"] * (1 + 0.5 * (df["confluencia"] - 1))
    return df.sort_values("score", ascending=False).reset_index(drop=True)
