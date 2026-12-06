"""Base de datos del Radar (SQLite): todo lo que el bot recopila, para medir si el algoritmo es rentable.

Archivo: data/radar.db. En GitHub se guarda comprimido (radar.db.gz) en la rama «datos», que se
reescribe en cada pasada completa: el historial vive dentro de la base de datos, no en git.

Tablas
- ejecuciones: cada pasada completa (fecha, temporalidad, nº de activos y señales, sentimiento y macro).
- activos: foto de cada activo en cada pasada (precio, variaciones, RSI, tendencia, señales activas).
- oportunidades: señales con ventaja activas en cada pasada (nota, dirección, plazo, probabilidad, rango).
- reglas: validación de cada regla en cada pasada diaria (casos, aciertos fuera de muestra, ventaja neta).
- predicciones: cada predicción guardada para el seguimiento y su resultado real tras costes.
  Una predicción ya resuelta no se vuelve a tocar, aunque el activo deje de estar en la lista.

Con todo ello se genera web/data/rentabilidad.json (la sección «¿Es rentable?» de Seguimiento).
"""
import datetime as dt
import gzip
import json
import math
import shutil
import sqlite3

import numpy as np
import pandas as pd

from . import config

PATH = config.DATA_DIR / "radar.db"
OUT = config.ROOT / "web" / "data" / "rentabilidad.json"

SCHEMA = """
CREATE TABLE IF NOT EXISTS ejecuciones (
  id INTEGER PRIMARY KEY AUTOINCREMENT, fecha TEXT, intervalo TEXT, activos INTEGER, senales INTEGER,
  oportunidades INTEGER, contexto TEXT);
CREATE TABLE IF NOT EXISTS activos (
  ejecucion INTEGER, clase TEXT, symbol TEXT, fecha_vela TEXT, precio REAL, r1 REAL, r5 REAL, r20 REAL, rsi REAL,
  vs200 REAL, atr REAL, tendencia TEXT, tendencia_puntos INTEGER, fuente TEXT, senales TEXT,
  PRIMARY KEY (ejecucion, clase, symbol));
CREATE TABLE IF NOT EXISTS oportunidades (
  ejecucion INTEGER, clase TEXT, symbol TEXT, regla TEXT, senal TEXT, nota TEXT, direccion TEXT, horizonte INTEGER,
  prob_subida REAL, prob_normal REAL, rend_medio REAL, rango_bajo REAL, rango_alto REAL, casos INTEGER,
  confluencia INTEGER, precio REAL);
CREATE TABLE IF NOT EXISTS reglas (
  ejecucion INTEGER, clase TEXT, regla TEXT, h INTEGER, nota TEXT, direccion TEXT, n_all INTEGER, nef_all REAL,
  win_oos REAL, base_win_oos REAL, mean_oos REAL, edge_oos REAL, neto_oos REAL, p_adj REAL);
CREATE TABLE IF NOT EXISTS predicciones (
  clave TEXT PRIMARY KEY, intervalo TEXT, metodo TEXT, foto TEXT, clase TEXT, symbol TEXT, dir TEXT, plazo TEXT,
  h INTEGER, conf TEXT, senal TEXT, prob REAL, normal REAL, a_favor INTEGER, en_contra INTEGER, puntuacion REAL,
  fecha_vela TEXT, precio REAL, estado TEXT, fecha_salida TEXT, salida REAL, actual REAL, rend REAL, rend_op REAL,
  acierto INTEGER, actualizado TEXT);
CREATE INDEX IF NOT EXISTS i_act ON activos(clase, symbol);
CREATE INDEX IF NOT EXISTS i_opp ON oportunidades(ejecucion);
CREATE INDEX IF NOT EXISTS i_pred ON predicciones(estado, metodo);
"""


def _v(x):
    if x is None:
        return None
    if isinstance(x, (np.floating, float)):
        return None if math.isnan(x) or math.isinf(x) else float(x)
    if isinstance(x, (np.integer,)):
        return int(x)
    if isinstance(x, (np.bool_, bool)):
        return int(bool(x))
    return x


def connect():
    PATH.parent.mkdir(parents=True, exist_ok=True)
    gz = PATH.with_suffix(".db.gz")
    if not PATH.exists() and gz.exists():
        with gzip.open(gz, "rb") as f, open(PATH, "wb") as o:
            shutil.copyfileobj(f, o)
    con = sqlite3.connect(PATH)
    con.executescript(SCHEMA)
    return con


def record_run(interval, graded=None):
    """Guarda la pasada que se acaba de exportar (lee web/data/latest*.json) y las predicciones del seguimiento."""
    from .export import WEB_DATA
    con = connect()
    js = json.loads((WEB_DATA / ("latest.json" if interval == "1d" else f"latest_{interval}.json")).read_text())
    meta = js["meta"]
    cur = con.execute("INSERT INTO ejecuciones (fecha, intervalo, activos, senales, oportunidades, contexto) VALUES (?,?,?,?,?,?)",
                      (meta["generated"], interval, len(js["assets"]), sum(len(a["signals"]) for a in js["assets"]),
                       len(js["opportunities"]), json.dumps(meta.get("sentimiento"), ensure_ascii=False)))
    eid = cur.lastrowid
    con.executemany("INSERT OR REPLACE INTO activos VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", [
        (eid, a["clase"], a["symbol"], a.get("date"), a.get("price"), a.get("r1"), a.get("r5"), a.get("r20"), a.get("rsi"),
         a.get("vs200"), a.get("atr"), (a.get("trend") or {}).get("label"), (a.get("trend") or {}).get("score"),
         a.get("fuente"), ",".join(a.get("signals") or [])) for a in js["assets"]])
    con.executemany("INSERT INTO oportunidades VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", [
        (eid, o.get("clase"), o.get("activo"), o.get("regla"), o.get("senal"), o.get("nota"), o.get("direccion"), o.get("horizonte"),
         o.get("prob_subida"), o.get("prob_normal"), o.get("rend_medio"), o.get("rango_bajo"), o.get("rango_alto"), o.get("casos"),
         o.get("confluencia"), o.get("precio")) for o in js["opportunities"]])
    if interval == "1d" and graded is not None:
        con.executemany("INSERT INTO reglas VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)", [
            (eid, r.clase, r.regla, _v(r.h), r.nota, r.direccion, _v(r.get("n_ALL")), _v(r.get("nef_ALL")), _v(r.get("win_OOS")),
             _v(r.get("base_win_OOS")), _v(r.get("mean_OOS")), _v(r.get("edge_OOS")), _v(r.get("neto_oos")), _v(r.get("p_adj")))
            for _, r in graded.iterrows()])
    n = sync_predictions(con)
    con.commit()
    con.close()
    print(f"Base de datos: pasada {eid} guardada ({len(js['assets'])} activos, {len(js['opportunities'])} oportunidades) · {n} predicciones al día", flush=True)


def sync_predictions(con):
    """Copia las predicciones del seguimiento. Las ya resueltas quedan fijas para siempre."""
    from .tracking import CSV
    if not CSV.exists():
        return 0
    p = pd.read_csv(CSV)
    now = dt.datetime.now(dt.timezone.utc).isoformat(timespec="minutes")
    done = {k for (k,) in con.execute("SELECT clave FROM predicciones WHERE estado = 'resuelta'")}
    rows = []
    for r in p.to_dict("records"):
        clave = "|".join(str(int(r[k]) if k == "h" and r.get(k) == r.get(k) else r.get(k))
                         for k in ("intervalo", "metodo", "foto", "clase", "symbol", "dir", "h", "senal"))
        if clave in done:
            continue
        ac = r.get("acierto")
        ac = None if ac is None or (isinstance(ac, float) and math.isnan(ac)) else int(str(ac).lower() in ("true", "1", "1.0"))
        rows.append((clave, r.get("intervalo"), r.get("metodo"), r.get("foto"), r.get("clase"), r.get("symbol"), r.get("dir"),
                     r.get("plazo"), _v(r.get("h")), r.get("conf"), r.get("senal"), _v(r.get("prob")), _v(r.get("normal")),
                     _v(r.get("a_favor")), _v(r.get("en_contra")), _v(r.get("puntuacion")), r.get("fecha_vela"), _v(r.get("precio")),
                     r.get("estado"), r.get("fecha_salida") if isinstance(r.get("fecha_salida"), str) else None, _v(r.get("salida")),
                     _v(r.get("actual")), _v(r.get("rend")), _v(r.get("rend_op")), ac, now))
    rows = [[_v(x) if not isinstance(x, str) else x for x in r] for r in rows]
    con.executemany("INSERT OR REPLACE INTO predicciones VALUES (" + ",".join("?" * 26) + ")", rows)
    return len(rows)


# ---------------------------------------------------------------- ¿es rentable?
def _stats(df):
    """Rentabilidad de operar todas las predicciones con el mismo importe, tras costes.

    Las predicciones de una misma foto no son independientes (responden al mismo movimiento del mercado),
    así que la prueba de significación usa la media de cada foto: tantos casos como fotos.
    """
    if not len(df):
        return None
    r = df["rend_op"].astype(float)
    win, loss = r[r > 0].sum(), -r[r < 0].sum()
    per = df.groupby("foto")["rend_op"].mean()
    k = len(per)
    t = float(per.mean() / (per.std(ddof=1) / math.sqrt(k))) if k >= 3 and per.std(ddof=1) > 0 else None
    return {"n": int(len(r)), "fotos": int(k), "aciertos": round(float((df["acierto"] == 1).mean()), 4),
            "esperado": round(float(np.where(df["dir"] == "L", df["prob"], 1 - df["prob"]).mean()), 4) if df["prob"].notna().any() else None,
            "medio": round(float(r.mean()), 5), "total": round(float(r.sum()), 4),
            "factor": round(float(win / loss), 3) if loss > 0 else None,
            "mejor": round(float(r.max()), 4), "peor": round(float(r.min()), 4), "t": round(t, 2) if t is not None else None,
            "veredicto": ("Pocos datos" if k < 20 else "Rentable" if t and t > 2 and r.mean() > 0
                          else "Pierde dinero" if t and t < -2 else "Sin evidencia")}


def build_report():
    con = connect()
    p = pd.read_sql_query("SELECT * FROM predicciones WHERE estado = 'resuelta'", con)
    runs = con.execute("SELECT COUNT(*), MIN(fecha) FROM ejecuciones").fetchone()
    tot = {r[0]: r[1] for r in con.execute("SELECT estado, COUNT(*) FROM predicciones GROUP BY estado")}
    con.close()
    out = {"generado": dt.datetime.now(dt.timezone.utc).isoformat(timespec="minutes"), "ejecuciones": runs[0], "desde": runs[1],
           "estados": tot, "metodos": {}}
    for m, pm_all in p.groupby("metodo"):
        exp = pm_all[pm_all["conf"] == "Experimental"]
        pm = pm_all[pm_all["conf"] != "Experimental"]  # solo lo que la web mostró como sesgo
        g = {"global": _stats(pm), "experimental": _stats(exp)}
        for key in ("intervalo", "plazo", "conf", "clase", "dir", "senal"):
            g[key] = {k: _stats(x) for k, x in pm.groupby(key)}
        pm = pm.sort_values("fecha_salida")
        pm["dia"] = pm["fecha_salida"].astype(str).str[:10]
        curve = pm.groupby("dia")["rend_op"].agg(["sum", "count"])
        g["curva"] = [[d, round(float(v), 4), int(c)] for d, (v, c) in zip(curve.index, curve.values)]
        out["metodos"][m] = g
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return out


def pack():
    """Copia comprimida para guardarla en GitHub."""
    with open(PATH, "rb") as f, gzip.open(PATH.with_suffix(".db.gz"), "wb", compresslevel=9) as o:
        shutil.copyfileobj(f, o)
    return PATH.with_suffix(".db.gz")
