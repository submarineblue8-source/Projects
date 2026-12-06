"""Seguimiento: guarda las conclusiones del bot y comprueba después si acertaron.

- Velas diarias (plazos de 1 día a 1 mes): una foto al día en web/data/historial/AAAA-MM-DD.json.
- Velas de 1 hora (plazos de 1 hora a 3 días): una foto en cada pasada (cada 2 horas) en
  web/data/historial_1h/AAAA-MM-DDTHH.json. Como con velas de 1 hora casi ninguna señal supera
  los costes, aquí también se guardan las señales «experimentales»: las que acertaron más de lo
  normal en los datos de prueba aunque no lleguen a cubrir costes. Así medimos si mejoran.
- Comprobación: cuando pasan las velas del plazo, se compara el precio de cierre con el de entrada.
- Resumen para la web: seguimiento.json y seguimiento_1h.json.
- Base de datos completa (para abrir con Excel): web/data/predicciones.csv.
"""
import datetime as dt
import json
import math

import numpy as np
import pandas as pd

from . import config
from .knowledge import BY_ID, CONTRA_BTC

DATA = config.ROOT / "web" / "data"
# Versión del método de análisis. v1: hasta el 29/11/2026 (casos simultáneos contados por separado).
# v2: casos simultáneos = un periodo, datos redondeados excluidos, señales de sentimiento.
METHOD = "v3"  # v3: régimen de BTC en cripto y señales experimentales separadas
CSV = DATA / "predicciones.csv"


def hist_dir(interval):
    return DATA / ("historial" if interval == "1d" else f"historial_{interval}")


def out_path(interval):
    return DATA / ("seguimiento.json" if interval == "1d" else f"seguimiento_{interval}.json")


ORDER = {"Validada": 0, "Prometedora": 1, "Sin evidencia": 2, "Pocos datos": 3}


def _num(x):
    try:
        x = float(x)
    except Exception:
        return None
    return None if math.isnan(x) or math.isinf(x) else x


def _clean(o):
    if isinstance(o, dict):
        return {k: _clean(v) for k, v in o.items()}
    if isinstance(o, list):
        return [_clean(v) for v in o]
    if isinstance(o, (np.bool_,)):
        return bool(o)
    if isinstance(o, (np.integer,)):
        return int(o)
    if isinstance(o, (float, np.floating)):
        o = float(o)
        return None if (math.isnan(o) or math.isinf(o)) else round(o, 6)
    return o


def verdicts(prep, graded, interval="1d"):
    """Misma lógica que la conclusión de la web: solo cuentan señales con ventaja tras costes."""
    g = graded.copy()
    g["_o"] = g.nota.map(ORDER)
    g["_e"] = -g.edge_OOS.abs()
    best = {k: grp.iloc[0] for k, grp in g.sort_values(["_o", "_e"]).groupby(["clase", "regla"])}
    intraday = interval != "1d"
    out = []
    for cls, assets in prep.items():
        for sym, d in assets.items():
            last = d.iloc[-1]
            fav = {"L": [], "S": []}
            for rid, rule in BY_ID.items():
                if rule.metric != "ret" or not bool(last.get("sig_" + rid, False)):
                    continue
                if cls == "cripto" and rid in CONTRA_BTC and last.get("btc_bajista", 0) == 1:
                    continue
                b = best.get((cls, rid))
                if b is None:
                    continue
                if cls == "cripto" and last.get("btc_bajista", 0) == 1 and b.direccion == "alcista" and b.h > config.BEAR_MAX_H.get(interval, 1):
                    continue  # BTC bajista: los rebotes solo cuentan a corto plazo
                strong = b.nota in ("Validada", "Prometedora") and b.neto_oos > 0
                exper = (intraday and b.nota in ("Validada", "Prometedora", "Sin evidencia")
                         and b.d != 0 and np.sign(b.edge_OOS) == b.d)
                if not (strong or exper):
                    continue
                w = (1 if b.nota == "Validada" and strong else .5 if strong else .2) * abs(b.mean_OOS) / math.sqrt(b.h)
                fav["L" if b.direccion == "alcista" else "S"].append((w, rid, b, strong))
            sL, sS = sum(x[0] for x in fav["L"]), sum(x[0] for x in fav["S"])
            if not (sL or sS):
                continue
            dirn = "L" if sL >= sS else "S"
            pro, con = sorted(fav[dirn], key=lambda x: -x[0]), fav["S" if dirn == "L" else "L"]
            w, rid, b, _ = pro[0]
            val = sum(1 for x in pro if x[2].nota == "Validada" and x[3])
            if not any(x[3] for x in pro):
                conf = "Experimental"
            else:
                conf = "Alta" if val >= 1 and len(pro) >= 2 and not con else "Media" if val >= 1 or len(pro) >= 2 else "Baja"
                if intraday and cls == "cripto" and conf != "Alta":
                    continue  # cripto en 1 hora: solo se muestra con evidencia alta
            win, base = _num(b.win_OOS), _num(b.base_win_OOS)
            out.append({
                "clase": cls, "symbol": sym, "fecha_vela": (d.index[-1].date().isoformat() if not intraday
                                                       else d.index[-1].strftime("%Y-%m-%dT%H:%M")), "precio": _num(last.close),
                "dir": dirn, "h": int(b.h), "plazo": config.hlabels(cls, interval).get(str(int(b.h)), f"{int(b.h)} velas"),
                "prob": (win if dirn == "L" else 1 - win) if win is not None else None,
                "normal": (base if dirn == "L" else 1 - base) if base is not None else None,
                "conf": conf, "senal": BY_ID[rid].name, "a_favor": len(pro), "en_contra": len(con),
                "puntuacion": round(abs(sL - sS) * 1000, 3),
            })
    return out


def snapshot(prep, graded, interval):
    if interval not in ("1d", "1h"):
        return None
    items = verdicts(prep, graded, interval)
    hd = hist_dir(interval)
    hd.mkdir(parents=True, exist_ok=True)
    now = dt.datetime.now(dt.timezone.utc)
    stamp = now.date().isoformat() if interval == "1d" else now.strftime("%Y-%m-%dT%H")
    p = hd / f"{stamp}.json"
    p.write_text(json.dumps(_clean({"fecha": stamp, "intervalo": interval, "metodo": METHOD, "items": items}), ensure_ascii=False,
                            separators=(",", ":")), encoding="utf-8")
    return p


_MISS = {}


def _missing(it, interval):
    """Velas recientes de un activo que ya no está en la lista, comprobando que es el mismo (precio de la foto ±3 %)."""
    key = (it["clase"], it["symbol"])
    if key in _MISS:
        return _MISS[key]
    from . import data, sources
    df = None
    try:
        if it["clase"] == "cripto":
            df, _ = sources.crypto(it["symbol"], interval, None, days=90 if interval == "1d" else 25, min_rows=1)
        elif interval == "1d":
            df = sources.nasdaq_daily(it["symbol"], years=0.4)
        else:
            df = data._yahoo_one({"ticker": it["symbol"], "symbol": it["symbol"]}, "acciones", "1mo", "1h")
        if df is not None and len(df):
            df = df.copy()
            df.index = pd.to_datetime(df.index, utc=True).tz_convert(None)
            i = int(df.index.searchsorted(pd.Timestamp(it["fecha_vela"]), side="right")) - 1
            if i < 0 or abs(float(df["close"].iloc[i]) / float(it["precio"]) - 1) > 0.03:
                df = None
    except Exception:
        df = None
    _MISS[key] = df
    return df


def evaluate(prep, interval):
    """Comprueba todas las fotos guardadas contra los precios actuales."""
    hd = hist_dir(interval)
    if interval not in ("1d", "1h") or not hd.exists():
        return None
    preds = []
    for f in sorted(hd.glob("*.json")):
        try:
            snap = json.loads(f.read_text(encoding="utf-8"))
        except Exception:
            continue
        for it in snap.get("items", []):
            d = prep.get(it["clase"], {}).get(it["symbol"])
            if d is None:  # el activo salió del top 100: se siguen descargando sus velas hasta resolver la predicción
                d = _missing(it, interval)
            rec = dict(it, foto=snap["fecha"], metodo=snap.get("metodo", "v1"), estado="sin datos")
            if d is not None:
                idx = int(d.index.searchsorted(pd.Timestamp(it["fecha_vela"]), side="right")) - 1
                if idx >= 0:
                    entry = float(d["close"].iloc[idx])
                    sign = 1 if it["dir"] == "L" else -1
                    cost = config.COSTS.get(it["clase"], 0.003)
                    end = idx + it["h"]
                    if end < len(d):
                        ex = float(d["close"].iloc[end])
                        r = ex / entry - 1
                        rec.update(estado="resuelta", salida=ex, fecha_salida=d.index[end].strftime("%Y-%m-%d" if interval == "1d" else "%Y-%m-%dT%H:%M"),
                                   rend=r, rend_op=sign * r - cost, acierto=bool(sign * r > 0))
                    else:
                        cur = float(d["close"].iloc[-1])
                        r = cur / entry - 1
                        rec.update(estado="pendiente", actual=cur, rend=r, rend_op=sign * r - cost,
                                   velas_pasadas=int(len(d) - 1 - idx), velas_total=it["h"])
            preds.append(rec)
    allres = [p for p in preds if p["estado"] == "resuelta"]
    res = [p for p in allres if p["metodo"] == METHOD]

    def agg(rows):
        if not rows:
            return None
        return {"n": len(rows), "aciertos": sum(r["acierto"] for r in rows) / len(rows),
                "esperado": float(np.mean([r["prob"] for r in rows if r.get("prob") is not None] or [np.nan])),
                "normal": float(np.mean([r["normal"] for r in rows if r.get("normal") is not None] or [np.nan])),
                "rend_medio": float(np.mean([r["rend_op"] for r in rows]))}

    groups = {}
    for key in ("plazo", "conf", "clase", "dir"):
        groups[key] = {k: agg([r for r in res if r.get(key) == k]) for k in sorted({r.get(key) for r in res})}
    groups["metodo"] = {k: agg([r for r in allres if r["metodo"] == k]) for k in sorted({r["metodo"] for r in allres})}
    out = {"intervalo": interval, "actualizado": dt.datetime.now(dt.timezone.utc).isoformat(timespec="minutes"),
           "fotos": sorted({p["foto"] for p in preds}), "total": len(preds), "resueltas": len(res),
           "pendientes": sum(1 for p in preds if p["estado"] == "pendiente" and p["metodo"] == METHOD),
           "metodo": METHOD,
           "global": agg(res), "por": groups, "predicciones": preds[-1500:]}

    p = out_path(interval)
    p.write_text(json.dumps(_clean(out), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    _write_csv(interval, preds)
    return p


COLS = ["intervalo", "metodo", "foto", "clase", "symbol", "dir", "plazo", "h", "conf", "senal", "prob", "normal", "a_favor",
        "en_contra", "puntuacion", "fecha_vela", "precio", "estado", "fecha_salida", "salida", "actual",
        "velas_pasadas", "velas_total", "rend", "rend_op", "acierto"]


def _write_csv(interval, preds):
    """Base de datos de todas las predicciones (diarias y de 1 hora) en un solo CSV."""
    new = pd.DataFrame([dict(p, intervalo=interval) for p in preds], columns=COLS)
    if CSV.exists():
        try:
            old = pd.read_csv(CSV, dtype=str)
            old = old[old["intervalo"] != interval]
            new = pd.concat([old, new.astype(object)], ignore_index=True)
        except Exception:
            pass
    new.sort_values(["intervalo", "foto", "clase", "symbol"]).to_csv(CSV, index=False)
