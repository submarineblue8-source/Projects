"""Datos ligeros para la portada de la web (portada.json, ~40 KB): la portada no descarga los ficheros grandes.

- lecturas: velas diarias recientes de unos pocos activos conocidos (el lector de la portada las muestra al instante).
- hoy: cuántos activos cumplen ahora cada filtro en todo el mercado, con algunos ejemplos.
- reglas: veredicto actual de cada una de las reglas probadas (validada, prometedora, sin evidencia, pocos datos).
Todo sale de lo que ya ha calculado el bot; aquí no se calcula ninguna señal nueva.
"""
import datetime as dt
import json

from . import config

WEB = config.ROOT / "web" / "data"
LECTURAS = [("acciones", "NVDA"), ("cripto", "BTC"), ("acciones", "AAPL"), ("acciones", "TSLA"), ("cripto", "ETH"), ("cripto", "SOL")]
ORDEN = {"Validada": 3, "Prometedora": 2, "Sin evidencia": 1, "Pocos datos": 0}


def _js(name):
    p = WEB / name
    try:
        return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}
    except ValueError:
        return {}


def _g(v):
    return float(f"{float(v):.6g}")


def _cerca(a, lado):
    lv, p = a.get("lv") or {}, a.get("price")
    if not p:
        return False
    tol = max((lv.get("atr") or p * .02) * .5, p * .005)
    xs = [x[0] for x in lv.get("sup" if lado == "s" else "res") or [] if x and x[0]]
    xs = [x for x in xs if (x <= p * 1.002 if lado == "s" else x >= p * .998)]
    return any(abs(p - x) <= tol for x in xs)


FILTROS = {
    "sobreventa": lambda a: (a.get("rsi") if a.get("rsi") is not None else 50) < 30,
    "sobrecompra": lambda a: (a.get("rsi") if a.get("rsi") is not None else 50) > 70,
    "div_alcista": lambda a: "u" in (a.get("dv") or {}),
    "div_bajista": lambda a: "d" in (a.get("dv") or {}),
    "soporte": lambda a: _cerca(a, "s"),
    "resistencia": lambda a: _cerca(a, "r"),
    "maximos": lambda a: ((a.get("ind") or {}).get("near_hi") or 0) >= .97,
    "volumen": lambda a: ((a.get("ind") or {}).get("vol_z") or 0) > 2,
}


def build(prep):
    core = _js("latest.json")
    activos, vistos = [], set()
    for f in (core, _js("ampliado.json"), _js("resto.json")):
        for a in f.get("assets", []):
            k = (a["clase"], a["symbol"])
            if k not in vistos:
                vistos.add(k)
                activos.append(a)
    hoy = {}
    for k, fn in FILTROS.items():
        r = {}
        for cls in ("acciones", "cripto"):
            xs = [a for a in activos if a["clase"] == cls and fn(a)]
            xs.sort(key=lambda a: -(a.get("cap") or 0))
            r[cls] = {"n": len(xs), "ej": [a["symbol"] for a in xs[:4]]}
        hoy[k] = r
    lecturas = []
    por = {(a["clase"], a["symbol"]): a for a in core.get("assets", [])}
    for cls, sym in LECTURAS:
        a, d = por.get((cls, sym)), (prep.get(cls) or {}).get(sym)
        if a is None or d is None or len(d) < 60:
            continue
        d = d.iloc[-260:]
        lecturas.append({"c": cls[0], "s": sym, "n": a.get("name") or sym, "live": a.get("live"),
                         "bars": [[int(t.timestamp() * 1000), _g(o), _g(h), _g(lo), _g(c), _g(v)] for t, o, h, lo, c, v in
                                  zip(d.index, d.open, d.high, d.low, d.close, d.volume.fillna(0))]})
    reglas = {}
    for r in core.get("rules", []):
        x = reglas.get(r["regla"])
        k = (ORDEN.get(r.get("nota"), 0), int(r.get("n_ALL") or 0))
        if x is None or k > x["k"]:  # el veredicto y los casos salen de la misma prueba (clase y plazo)
            reglas[r["regla"]] = {"k": k, "nota": r.get("nota") or "Pocos datos", "n": k[1], "c": r["clase"][0]}
    cnt = {c: sum(1 for a in activos if a["clase"] == c) for c in ("acciones", "cripto")}
    out = {"generated": dt.datetime.now(dt.timezone.utc).isoformat(timespec="minutes"), "total": cnt, "hoy": hoy,
           "reglas": {k: [v["nota"][0:3], v["n"], v["c"]] for k, v in reglas.items()}, "lecturas": lecturas}
    p = WEB / "portada.json"
    p.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":"), allow_nan=False), encoding="utf-8")
    print(f"Portada: {cnt['acciones']} acciones, {cnt['cripto']} cripto, {len(lecturas)} lecturas · {p.stat().st_size // 1024} KB", flush=True)
    return out
