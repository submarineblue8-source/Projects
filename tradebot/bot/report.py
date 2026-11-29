"""Genera el informe en HTML (se abre en cualquier navegador) y los CSV."""
import html
import math

import pandas as pd

from . import config
from .knowledge import BY_ID, RULES


def pct(x, signed=False):
    if x is None or (isinstance(x, float) and math.isnan(x)):
        return "–"
    s = f"{x * 100:+.1f} %" if signed else f"{x * 100:.0f} %"
    return s.replace(".", ",")


CSS = """
body{font:15px/1.55 -apple-system,Segoe UI,Roboto,sans-serif;margin:0;background:#FAF8F4;color:#2B2925}
.w{max-width:1180px;margin:0 auto;padding:28px 18px 60px}h1{font-size:28px;margin:0 0 6px;letter-spacing:-.02em}
h2{font-size:20px;margin:36px 0 10px}.m{color:#6E6A62}.card{background:#fff;border:1px solid #EAE4DA;border-radius:14px;padding:16px;margin:12px 0}
.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:14px;background:#fff}
th,td{padding:8px 10px;border-bottom:1px solid #EAE4DA;text-align:left;vertical-align:top}th{background:#F3EEE6;font-weight:600;white-space:nowrap}
td.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.tag{display:inline-block;padding:2px 8px;border-radius:999px;font-size:12px;font-weight:600;white-space:nowrap}
.Validada{background:#E1EEDF;color:#2F5B34}.Prometedora{background:#F8ECDB;color:#8A5414}.Sin{background:#EEE;color:#555}.Pocos{background:#EEE;color:#777}
.warn{background:#F8ECDB;border-radius:12px;padding:14px 16px}
"""


def _tag(n):
    return f'<span class="tag {n.split()[0]}">{html.escape(n)}</span>'


def build(graded, opps, meta, path=None):
    config.OUT_DIR.mkdir(parents=True, exist_ok=True)
    path = path or config.OUT_DIR / "informe.html"
    graded.to_csv(config.OUT_DIR / "conocimiento_medido.csv", index=False)
    opps.to_csv(config.OUT_DIR / "oportunidades.csv", index=False)

    e = html.escape
    parts = [f"<!DOCTYPE html><html lang='es'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>Informe del bot</title><style>{CSS}</style></head><body><div class='w'>",
             f"<h1>Oportunidades detectadas</h1><p class='m'>{e(meta)}</p>",
             "<div class='warn'><b>Herramienta experimental.</b> Son probabilidades medidas en el pasado, no garantías. "
             "Lo «Validado» ha superado la prueba fuera de muestra, los costes y la corrección por probar muchas reglas a la vez; aun así puede dejar de funcionar.</div>"]

    parts.append("<h2>Señales activas hoy</h2>")
    if opps.empty:
        parts.append("<p class='m'>Ninguna señal con ventaja demostrada está activa en la última vela.</p>")
    else:
        parts.append("<div class='scroll'><table><tr><th>Activo</th><th>Señal</th><th>Nota</th><th>Lo que dicen los datos</th><th>Horizonte</th>"
                     "<th>Prob. de subida</th><th>Normal</th><th>Rango probable (50 %)</th><th>Casos</th><th>Este activo</th><th>Confluencia</th></tr>")
        for _, r in opps.head(60).iterrows():
            abs_m = r.metrica == "abs"
            rango = (f"movimiento de {pct(r.rango_bajo)} a {pct(r.rango_alto)}" if abs_m
                     else f"{pct(r.rango_bajo, True)} a {pct(r.rango_alto, True)}")
            act = f"{pct(r.prob_activo)} ({int(r.casos_activo)})" if pd.notna(r.prob_activo) else "–"
            parts.append(f"<tr><td><b>{e(r.activo)}</b><br><span class='m'>{e(r.clase)} · {e(str(r.fecha))}</span></td>"
                         f"<td>{e(r.senal)}</td><td>{_tag(r.nota)}</td><td>{e(r.direccion)}</td><td class='n'>{r.horizonte} velas</td>"
                         f"<td class='n'>{'–' if abs_m else pct(r.prob_subida)}</td><td class='n'>{'–' if abs_m else pct(r.prob_normal)}</td>"
                         f"<td class='n'>{e(rango)}</td><td class='n'>{r.casos}</td><td class='n'>{act}</td><td class='n'>{r.confluencia}</td></tr>")
        parts.append("</table></div><p class='m'>«Prob. de subida» y «Normal» se miden en el periodo de validación. "
                     "«Rango probable» es donde quedó el 50 % central de los casos. «Este activo» es la probabilidad solo en ese activo.</p>")

    parts.append("<h2>Qué ha aprendido el bot</h2><p class='m'>Cada idea clásica de trading, medida en el historial. "
                 "Se muestra el horizonte con más ventaja de cada regla.</p>")
    for cls in graded.clase.unique():
        g = graded[graded.clase == cls].copy()
        g["absedge"] = g.edge_OOS.abs()
        best = g.sort_values(["regla", "absedge"], ascending=[True, False]).groupby("regla").head(1)
        order = {"Validada": 0, "Prometedora": 1, "Sin evidencia": 2, "Pocos datos": 3}
        best = best.sort_values(by="nota", key=lambda s: s.map(order))
        parts.append(f"<h3>{e(cls.capitalize())}</h3><div class='scroll'><table><tr><th>Regla</th><th>Nota</th><th>Datos</th><th>¿Cumple la teoría?</th>"
                     "<th>Horizonte</th><th>Prob. de subida (valid.)</th><th>Normal</th><th>Rend. medio (valid.)</th><th>Neto de costes</th><th>Casos</th><th>Fuente</th></tr>")
        for _, r in best.iterrows():
            rule = BY_ID[r.regla]
            abs_m = rule.metric == "abs"
            parts.append(f"<tr><td>{e(rule.name)}<br><span class='m'>{e(rule.why)}</span></td><td>{_tag(r.nota)}</td><td>{e(r.direccion)}</td>"
                         f"<td>{'sí' if r.cumple_teoria else 'no'}</td><td class='n'>{int(r.h)}</td>"
                         f"<td class='n'>{'–' if abs_m else pct(r.win_OOS)}</td><td class='n'>{'–' if abs_m else pct(r.base_win_OOS)}</td>"
                         f"<td class='n'>{pct(r.mean_OOS, not abs_m)}</td><td class='n'>{'–' if abs_m else pct(r.neto_oos, True)}</td>"
                         f"<td class='n'>{int(r.n_ALL) if pd.notna(r.n_ALL) else 0}</td><td class='m'>{e(rule.source)}</td></tr>")
        parts.append("</table></div>")
    parts.append("<h2>Cómo leer las notas</h2><div class='card'><p>"
                 + _tag("Validada") + " ventaja significativa tras corregir por probar muchas reglas, se repite en datos que el bot no usó para aprender y gana después de costes.<br>"
                 + _tag("Prometedora") + " indicios en el aprendizaje que se mantienen en la validación, pero sin suficiente fuerza estadística.<br>"
                 + _tag("Sin evidencia") + " en el historial no se comporta mejor que el azar.</p></div></div></body></html>")
    path.write_text("\n".join(parts), encoding="utf-8")
    return path
