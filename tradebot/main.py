"""Bot de análisis de probabilidades en las 100 acciones y 100 criptomonedas más valiosas.

Uso:
  python main.py todo            # descarga datos, estudia las reglas y busca oportunidades
  python main.py actualizar      # solo descarga/actualiza datos
  python main.py analizar        # estudia reglas y busca oportunidades con los datos guardados
  python main.py vivo            # cada 15 min: velas recientes + indicadores y señales (1 día y 1 hora)
  python main.py demo            # prueba completa con datos simulados (sin internet)
  python main.py rachas BTC-USD --intervalo 5m   # estudia rachas de velas rojas/verdes en un activo

Opciones: --intervalo 1d|1h|5m   --anios 10
"""
import argparse
import sys
import datetime as dt

from bot import config, data, export, report, scanner, stats, universe


def analyze(uni, dat, interval, demo=False):
    prep = stats.prepare(dat, interval)
    graded = stats.study(prep, interval)
    if not demo:  # la actualización en vivo (cada 15 min) reutiliza esta validación
        import pickle
        config.DATA_DIR.mkdir(parents=True, exist_ok=True)
        (config.DATA_DIR / f"graded_{interval}.pkl").write_bytes(pickle.dumps({"graded": graded, "fecha": dt.datetime.now(dt.timezone.utc).isoformat(timespec="minutes")}))
    opps = scanner.scan(prep, graded, interval)
    n = {k: len(v) for k, v in dat.items()}
    meta = (f"Generado el {dt.datetime.now():%d/%m/%Y %H:%M} · velas {interval} · "
            f"{n.get('acciones', 0)} acciones y {n.get('cripto', 0)} criptomonedas · "
            f"{int(config.OOS_FRACTION * 100)} % final reservado para validar")
    path = report.build(graded, opps, meta)
    web = export.build(prep, graded, opps, uni, interval, demo=demo)
    if interval == "1d" and not demo:
        from bot.ampliado import run_ext
        run_ext(graded)
    if interval == "1d" and not demo:
        try:
            from bot import macro
            r = macro.build()
            if r:
                print(f"Macro: {r[0]}")
        except Exception as e:
            print(f"Macro: no se pudo generar ({type(e).__name__}: {e})")
    if not demo:
        from bot import tracking
        snap = tracking.snapshot(prep, graded, interval)
        seg = tracking.evaluate(prep, interval)
        if snap:
            print(f"Foto del día guardada: {snap.name} · seguimiento: {seg}")
        try:
            from bot import db
            db.record_run(interval, graded)
            rep = db.build_report()
            db.pack()
            g = ((rep.get("metodos") or {}).get(tracking.METHOD) or {}).get("global")
            if g:
                print(f"¿Rentable? {g['veredicto']} · {g['n']} operaciones en {g['fotos']} fotos · media {g['medio'] * 100:+.2f} % tras costes")
        except Exception as e:
            print(f"Base de datos: no se pudo actualizar ({type(e).__name__}: {e})")
    val = graded[graded.nota == "Validada"]
    print(f"\nReglas con ventaja validada: {val[['clase', 'regla']].drop_duplicates().shape[0]}")
    print(f"Señales activas hoy: {len(opps)}")
    if len(opps):
        cols = ["clase", "activo", "senal", "nota", "direccion", "horizonte", "prob_subida", "prob_normal"]
        print(opps[cols].head(15).to_string(index=False))
    print(f"\nInforme: {path}\nDatos para la web: {web}")


def rachas(ticker, interval, max_len=12):
    """Responde a la pregunta: tras N velas rojas seguidas, ¿qué probabilidad hay de una verde?"""
    import yfinance as yf
    from bot.indicators import streak
    period = data.PERIOD.get(interval) or f"{config.YEARS}y"
    df = yf.download(ticker, period=period, interval=interval, auto_adjust=True, progress=False)
    c = df["Close"].squeeze().dropna()
    s = streak(c)
    nxt_green = (c.shift(-1) > c)
    base = nxt_green[:-1].mean()
    print(f"\n{ticker} · velas {interval} · {len(c)} velas · probabilidad normal de vela verde: {base:.1%}\n")
    print("Racha            Casos   Prob. siguiente verde   Diferencia")
    for n in range(1, max_len + 1):
        for sign, name in ((-1, "rojas"), (1, "verdes")):
            m = (s == sign * n)
            m = m[:-1]
            k = int(m.sum())
            if k < 20:
                continue
            p = nxt_green[:-1][m].mean()
            print(f"{n:>2} {name:<8}    {k:>6}   {p:>10.1%}              {p - base:+.1%}")
    print("\nCon pocos casos las diferencias pueden ser casualidad. Compara con la probabilidad normal.")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("orden", choices=["todo", "actualizar", "analizar", "demo", "rachas", "vivo", "alertas", "escuchar"])
    ap.add_argument("ticker", nargs="?", default="BTC-USD")
    ap.add_argument("--intervalo", default=config.INTERVAL)
    ap.add_argument("--anios", type=int, default=config.YEARS)
    ap.add_argument("--reusar", action="store_true", help="usa el universo ya calculado (para la pasada por horas)")
    a = ap.parse_args()

    if a.orden == "demo":
        uni, dat = data.synthetic()
        print("Datos simulados sin ventajas reales: lo correcto es que casi nada salga «Validada».")
        return analyze(uni, dat, "1d", demo=True)
    if a.orden == "alertas":
        from bot import alertas
        alertas.run()
        return
    if a.orden == "escuchar":  # responde a Telegram al momento durante N segundos (ticker = segundos)
        from bot import alertas
        sys.exit(10 if alertas.listen(float(a.ticker)) else 0)
    if a.orden == "vivo":
        from bot import vivo
        ok = [vivo.run(i) for i in ("1d", "1h")]
        raise SystemExit(0 if any(ok) else 1)
    if a.orden == "rachas":
        return rachas(a.ticker, a.intervalo)
    if a.orden in ("todo", "actualizar"):
        uni = universe.load() if a.reusar else None
        if not uni:
            print("Buscando las acciones y criptomonedas más valiosas…")
            uni = universe.build()
        print(f"{len(uni['acciones'])} acciones y {len(uni['cripto'])} criptomonedas. Descargando velas…")
        from bot import coingecko
        coingecko.backfill(uni["cripto"])  # caché de CoinGecko, unas cuantas monedas por pasada
        print(f"Descargados {data.download(uni, a.intervalo, a.anios)} activos.", flush=True)
        if a.intervalo == "1d":
            try:
                data.download_ext(universe.build_ext(uni))
            except Exception as e:
                print(f"Ampliado: no se pudo descargar ({type(e).__name__}: {e})", flush=True)
        from bot import sentiment
        sentiment.update()
        if a.intervalo == "1d":
            from bot import macro
            macro.update()
        if a.orden == "actualizar":
            return
    uni = universe.load()
    if not uni:
        raise SystemExit("No hay datos. Ejecuta primero: python main.py actualizar")
    analyze(uni, data.load(uni, a.intervalo), a.intervalo)


if __name__ == "__main__":
    main()
