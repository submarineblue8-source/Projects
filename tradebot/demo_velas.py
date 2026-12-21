"""Velas reales para la vista previa de la web (sin servidor): top 100 en todas las temporalidades y
acciones hasta el puesto 1500 y el resto de cripto en diario y semanal. Se reparten en ficheros pequeños."""
import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pandas as pd
import requests

from bot import config, sources

OUT = Path(sys.argv[1])
OUT.mkdir(parents=True, exist_ok=True)
N = 40
g = lambda v: float(f"{float(v):.5g}")


def shard(k):
    return sum(ord(c) * (i + 1) for i, c in enumerate(k)) % N


def rows(df, n):
    df = df.iloc[-n:]
    return [[int(t.timestamp()), g(o), g(h), g(lo), g(c), float(f"{float(v):.3g}")] for t, o, h, lo, c, v in
            zip(df.index, df.open, df.high, df.low, df.close, df.volume.fillna(0)) if min(o, h, lo, c) > 0]


def leer(p):
    df = pd.read_csv(p, index_col=0, parse_dates=True)
    df.index = pd.to_datetime(df.index, utc=True).tz_convert(None)
    return df


def semana(df):
    return df.resample("W-MON", label="left", closed="left").agg({"open": "first", "high": "max", "low": "min", "close": "last", "volume": "sum"}).dropna()


L = json.load(open("/tmp/latest.json"))["assets"]
core = {(a["clase"], a["symbol"]): a for a in L}
data = {}
st = [a for a in L if a["clase"] == "acciones"]
tk = {(a.get("live") or a["symbol"]).replace(".", "-"): a["symbol"] for a in st}
for tf, iv, per, n in (("15m", "15m", "5d", 130), ("1h", "60m", "3mo", 260), ("1d", "1d", "2y", 320), ("1w", "1wk", "5y", 260), ("1M", "1mo", "max", 240)):
    got = sources.yahoo_batch(list(tk), period=per, interval=iv)
    for t, df in got.items():
        data.setdefault("acciones|" + tk[t], {})[tf] = rows(df, n)
    print(tf, len(got), "acciones", flush=True)


def kl(sym, tf, n):
    for _ in range(3):
        try:
            r = requests.get("https://data-api.binance.vision/api/v3/klines", params={"symbol": sym + "USDT", "interval": tf, "limit": n}, timeout=15)
            if r.status_code == 400:
                return None
            return [[int(b[0] // 1000), g(b[1]), g(b[2]), g(b[3]), g(b[4]), float(f"{float(b[5]):.3g}")] for b in r.json()]
        except Exception:
            time.sleep(2)
    return None


def cr(a):
    out = {}
    for tf, n in (("1d", 320), ("15m", 130), ("1h", 260), ("1w", 260), ("1M", 120)):
        b = kl(a["symbol"], tf, n)
        if not b or (tf == "1d" and abs(b[-1][4] / a["price"] - 1) > .08):
            if tf == "1d":
                return a["symbol"], {}
            continue
        out[tf] = b
    return a["symbol"], out


with ThreadPoolExecutor(6) as ex:
    for s, o in ex.map(cr, [a for a in L if a["clase"] == "cripto"]):
        if o:
            data["cripto|" + s] = o
print("cripto en Binance", sum(k.startswith("cripto") for k in data), flush=True)
D = config.DATA_DIR
for c, s, _, rk in json.load(open("/tmp/buscar.json"))["a"]:
    cls = "acciones" if c == "a" else "cripto"
    k = cls + "|" + s
    if k in data or (cls == "acciones" and rk > 1500):
        continue
    ps = [D / "mercado" / "1d" / cls / f"{x}.csv" for x in (s, s + "-USD")] + [D / "1d" / cls / f"{x}.csv" for x in (s, s + "-USD")]
    p = next((p for p in ps if p.exists()), None)
    if p is None:
        continue
    try:
        df = leer(p)
        data[k] = {"1d": rows(df, 230), "1w": rows(semana(df), 110)}
    except Exception as e:
        print(k, e)
sh = {}
for k, v in data.items():
    sh.setdefault(shard(k), {})[k] = v
for i, v in sh.items():
    (OUT / f"v{i}.json").write_text(json.dumps(v, separators=(",", ":")))
print(len(data), "activos ·", sum(p.stat().st_size for p in OUT.glob("*.json")) // 2**20, "MB")
