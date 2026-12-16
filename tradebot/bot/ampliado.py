"""Universo ampliado (top 1000 acciones y top 1000 cripto)."""
from . import data, export, scanner, stats, universe


def run_ext(graded, live=False):
    """Top 1000: mismos indicadores y señales; reglas validadas con el top 100."""
    try:
        ext = universe.load_ext()
        if not ext:
            return
        dat = data.load(ext, "1d")
        prep = stats.prepare(dat, "1d", ctx=stats.LAST_CTX)
        opps = scanner.scan(prep, graded, "1d")
        p = export.build(prep, graded, opps, ext, "1d", live=live, ext=True)
        print(f"Ampliado: {sum(len(v) for v in prep.values())} activos y {len(opps)} señales → {p.name}", flush=True)
    except Exception as e:
        print(f"Ampliado: no se pudo generar ({type(e).__name__}: {e})", flush=True)
