"""Comprueba desde GitHub qué exchange de respaldo tiene cada moneda (y si sus velas están al día)."""
import sys
sys.path.insert(0, ".")
from bot import exchanges, sources

SYMS = sys.argv[1].split(",")
for iv in ("1d", "1h"):
    print(f"\n=== {iv} ===")
    for s in SYMS:
        res = []
        for name, fn in [("Binance", sources.binance), ("Coinbase", sources.coinbase)] + exchanges.ALL:
            try:
                df = fn(s, iv, 30 if iv == "1h" else 400)
            except Exception as e:
                df = None
            if df is not None and len(df):
                res.append(f"{name}:{len(df)}:{df.index[-1]:%m-%d %H}:{df.close.iloc[-1]:.6g}{'' if exchanges.fresh(df, iv) else '(viejo)'}")
        print(s, " | ".join(res) or "NINGUNO", flush=True)
