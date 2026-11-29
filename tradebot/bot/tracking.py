"""Seguimiento: guarda cada día las conclusiones del bot y comprueba después si acertaron.

- Foto diaria: web/data/historial/AAAA-MM-DD.json con cada activo con conclusión Largo o Corto.
- Comprobación: cuando pasan las velas del plazo, se compara el precio de cierre con el de entrada.
- Resumen: web/data/seguimiento.json, que lee la sección «Seguimiento» de la web.
"""
import datetime as dt
import json
import math

import numpy as np

from . import config
from .knowledge import BY_ID

HIST = config.ROOT / "web" / "data" / "historial"
OUT = config.ROOT / "web" / "data" / "seguimiento.json"
ORDER = {"Validada": 0, "Prometedora": 1, "Sin evidencia": 2, "Pocos datos": 3}


def _num(x):
    try:
        x = float(x)
    except Exception:
        return None
    return None if math.isnan(x) or math.isinf(x) else x


def verdicts(prep, graded):
    """Misma lógica que la conclusión de la web: solo cuentan señales con ventaja tras costes."""
    g = graded.copy()
    g["_o"] = g.nota.map(ORDER)
    g["_e"] = -g.edge_OOS.abs()
    best = {k: grp.iloc[0] for k, grp in g.sort_values(["_o", "_e"]).groupby(["clase", "regla"])}
    out = []
    for cls, assets in prep.items():
        for sym, d in assets.items():
            last = d.iloc[-1]
            fav = {"L": [], "S": []}
            for rid, rule in BY_ID.items():
                if rule.metric != "ret" or not bool(last.get("sig_" + rid, False)):
                    continue
                b = best.get((cls, rid))
                if b is None or b.nota not in ("Validada", "Prometedora") or not (b.neto_oos > 0):
                    continue
                w = (1 if b.nota == "Validada" else .5) * abs(b.mean_OOS) / math.sqrt(b.h)
                fav["L" if b.direccion == "alcista" else "S"].append((w, rid, b))
            sL, sS = sum(x[0] for x in fav["L"]), sum(x[0] for x in fav["S"])
            if not (sL or sS):
                continue
            dirn = "L" if sL >= sS else "S"
            pro, con = sorted(fav[dirn], key=lambda x: -x[0]), fav["S" if dirn == "L" else "L"]
            w, rid, b = pro[0]
            val = sum(1 for x in pro if x[2].nota == "Validada")
            conf = "Alta" if val >= 1 and len(pro) >= 2 and not con else "Media" if val >= 1 or len(pro) >= 2 else "Baja"
            win, base = _num(b.win_OOS), _num(b.base_win_OOS)
            out.append({
                "clase": cls, "symbol": sym, "fecha_vela": d.index[-1].date().isoformat(), "precio": _num(last.close),
                "dir": dirn, "h": int(b.h), "plazo": config.hlabels(cls, "1d").get(str(int(b.h)), f"{int(b.h)} velas"),
                "prob": (win if dirn == "L" else 1 - win) if win is not None else None,
                "normal": (base if dirn == "L" else 1 - base) if base is not None else None,
                "conf": conf, "senal": BY_ID[rid].name, "a_favor": len(pro), "en_contra": len(con),
                "puntuacion": round(abs(sL - sS) * 1000, 3),
            })
    return out


def snapshot(prep, graded, interval):
    if interval != "1d":
        return None
    items = verdicts(prep, graded)
    HIST.mkdir(parents=True, exist_ok=True)
    today = dt.datetime.now(dt.timezone.utc).date().isoformat()
    p = HIST / f"{today}.json"
    p.write_text(json.dumps({"fecha": today, "intervalo": interval, "items": items}, ensure_ascii=False, separators=(",", ":")),
                 encoding="utf-8")
    return p


def evaluate(prep, interval):
    """Comprueba todas las fotos guardadas contra los precios actuales."""
    if interval != "1d" or not HIST.exists():
        return None
    preds = []
    for f in sorted(HIST.glob("*.json")):
        try:
            snap = json.loads(f.read_text(encoding="utf-8"))
        except Exception:
            continue
        for it in snap.get("items", []):
            d = prep.get(it["clase"], {}).get(it["symbol"])
            rec = dict(it, foto=snap["fecha"], estado="sin datos")
            if d is not None:
                idx = d.index.searchsorted(np.datetime64(it["fecha_vela"]), side="right") - 1
                if idx >= 0:
                    entry = float(d["close"].iloc[idx])
                    sign = 1 if it["dir"] == "L" else -1
                    cost = config.COSTS.get(it["clase"], 0.003)
                    end = idx + it["h"]
                    if end < len(d):
                        ex = float(d["close"].iloc[end])
                        r = ex / entry - 1
                        rec.update(estado="resuelta", salida=ex, fecha_salida=d.index[end].date().isoformat(),
                                   rend=r, rend_op=sign * r - cost, acierto=bool(sign * r > 0))
                    else:
                        cur = float(d["close"].iloc[-1])
                        r = cur / entry - 1
                        rec.update(estado="pendiente", actual=cur, rend=r, rend_op=sign * r - cost,
                                   velas_pasadas=len(d) - 1 - idx, velas_total=it["h"])
            preds.append(rec)
    res = [p for p in preds if p["estado"] == "resuelta"]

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
    out = {"actualizado": dt.datetime.now(dt.timezone.utc).isoformat(timespec="minutes"),
           "fotos": sorted({p["foto"] for p in preds}), "total": len(preds), "resueltas": len(res),
           "pendientes": sum(1 for p in preds if p["estado"] == "pendiente"),
           "global": agg(res), "por": groups, "predicciones": preds[-1500:]}

    def clean(o):
        if isinstance(o, dict):
            return {k: clean(v) for k, v in o.items()}
        if isinstance(o, list):
            return [clean(v) for v in o]
        if isinstance(o, (np.bool_,)):
            return bool(o)
        if isinstance(o, (np.integer,)):
            return int(o)
        if isinstance(o, (float, np.floating)):
            o = float(o)
            return None if (math.isnan(o) or math.isinf(o)) else round(o, 6)
        return o

    OUT.write_text(json.dumps(clean(out), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return OUT
