"""Indicadores técnicos. Todos usan solo información disponible al cierre de cada vela."""
import numpy as np
import pandas as pd


def rsi(close, n):
    d = close.diff()
    up = d.clip(lower=0).ewm(alpha=1 / n, adjust=False).mean()
    dn = (-d.clip(upper=0)).ewm(alpha=1 / n, adjust=False).mean()
    rs = up / dn.replace(0, np.nan)
    return (100 - 100 / (1 + rs)).fillna(50)


def streak(close):
    """Velas seguidas en la misma dirección: +3 = tres verdes seguidas, -4 = cuatro rojas."""
    sign = np.sign(close.diff().fillna(0)).astype(int).to_numpy()
    out = np.zeros(len(sign), dtype=int)
    for i in range(1, len(sign)):
        s = sign[i]
        if s == 0:
            out[i] = 0
        elif np.sign(out[i - 1]) == s:
            out[i] = out[i - 1] + s
        else:
            out[i] = s
    return pd.Series(out, index=close.index)


def add_all(df, bars_per_year=252):
    df = df.copy()
    c, h, l, v = df["close"], df["high"], df["low"], df["volume"]
    y = bars_per_year
    df["ret1"] = c.pct_change()
    df["ret5"] = c.pct_change(5)
    df["ret20"] = c.pct_change(20)
    df["rsi2"] = rsi(c, 2)
    df["rsi14"] = rsi(c, 14)
    df["sma20"] = c.rolling(20).mean()
    df["sma50"] = c.rolling(50).mean()
    df["sma200"] = c.rolling(200).mean()
    sd20 = c.rolling(20).std()
    df["bb_up"] = df["sma20"] + 2 * sd20
    df["bb_dn"] = df["sma20"] - 2 * sd20
    tr = pd.concat([h - l, (h - c.shift()).abs(), (l - c.shift()).abs()], axis=1).max(axis=1)
    df["atr14"] = tr.rolling(14).mean()
    df["atr_pct"] = df["atr14"] / c
    df["atr_pct_rank"] = df["atr_pct"].rolling(126).rank(pct=True)
    df["hi_52"] = h.rolling(y).max()
    df["lo_52"] = l.rolling(y).min()
    df["near_hi"] = c / df["hi_52"]
    df["mom_12_1"] = c.shift(y // 12) / c.shift(y) - 1
    lv = np.log(v.replace(0, np.nan))
    df["vol_z"] = (lv - lv.rolling(50).mean()) / lv.rolling(50).std()
    df["streak"] = streak(c)
    df["gap"] = df["open"] / c.shift() - 1
    df["move_atr"] = (c - c.shift()) / df["atr14"].shift()
    return df
