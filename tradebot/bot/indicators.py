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


def _wilder(x, n):
    return x.ewm(alpha=1 / n, adjust=False).mean()


def supertrend(h, l, c, atr, mult=3.0):
    """Dirección de SuperTrend: +1 alcista, -1 bajista."""
    hl2 = (h + l) / 2
    up = (hl2 - mult * atr).to_numpy()
    dn = (hl2 + mult * atr).to_numpy()
    cc = c.to_numpy()
    n = len(cc)
    fu, fd, d = up.copy(), dn.copy(), np.ones(n)
    for i in range(1, n):
        if np.isnan(up[i]) or np.isnan(fu[i - 1]):
            continue
        fu[i] = max(up[i], fu[i - 1]) if cc[i - 1] > fu[i - 1] else up[i]
        fd[i] = min(dn[i], fd[i - 1]) if cc[i - 1] < fd[i - 1] else dn[i]
        if cc[i] > fd[i - 1]:
            d[i] = 1
        elif cc[i] < fu[i - 1]:
            d[i] = -1
        else:
            d[i] = d[i - 1]
    return pd.Series(d, index=c.index)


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
    # ---- Tendencia ----
    for n in (20, 50, 200):
        df[f"ema{n}"] = c.ewm(span=n, adjust=False).mean()
    ema12, ema26 = c.ewm(span=12, adjust=False).mean(), c.ewm(span=26, adjust=False).mean()
    df["macd"] = ema12 - ema26
    df["macd_sig"] = df["macd"].ewm(span=9, adjust=False).mean()
    upm, dnm = h.diff(), -l.diff()
    pdm = upm.where((upm > dnm) & (upm > 0), 0.0)
    mdm = dnm.where((dnm > upm) & (dnm > 0), 0.0)
    atrw = _wilder(tr, 14)
    df["pdi"] = 100 * _wilder(pdm, 14) / atrw
    df["mdi"] = 100 * _wilder(mdm, 14) / atrw
    dx = 100 * (df["pdi"] - df["mdi"]).abs() / (df["pdi"] + df["mdi"]).replace(0, np.nan)
    df["adx"] = _wilder(dx.fillna(0), 14)
    df["dc20_hi"], df["dc20_lo"] = h.rolling(20).max().shift(), l.rolling(20).min().shift()
    df["dc55_hi"], df["dc55_lo"] = h.rolling(55).max().shift(), l.rolling(55).min().shift()
    df["st_dir"] = supertrend(h, l, c, df["atr14"])
    tenkan = (h.rolling(9).max() + l.rolling(9).min()) / 2
    kijun = (h.rolling(26).max() + l.rolling(26).min()) / 2
    df["ichi_a"] = ((tenkan + kijun) / 2).shift(26)
    df["ichi_b"] = ((h.rolling(52).max() + l.rolling(52).min()) / 2).shift(26)
    df["tenkan"], df["kijun"] = tenkan, kijun
    if len(df) >= 26:
        from numpy.lib.stride_tricks import sliding_window_view as _sw
        pad = np.full(25, np.nan)
        df["aroon_up"] = np.concatenate([pad, _sw(h.to_numpy(), 26).argmax(axis=1) * 100 / 25])
        df["aroon_dn"] = np.concatenate([pad, _sw(l.to_numpy(), 26).argmin(axis=1) * 100 / 25])
    else:
        df["aroon_up"] = df["aroon_dn"] = np.nan
    df["mom_3m"] = c.pct_change(max(bars_per_year // 4, 5))
    df["mom_12m"] = c.pct_change(bars_per_year)
    obv = (np.sign(c.diff().fillna(0)) * v).cumsum()
    df["obv"], df["obv_ma"] = obv, obv.rolling(20).mean()
    hh = h.rolling(20).max()
    ll = l.rolling(20).min()
    df["hh_hl"] = (hh > hh.shift(20)) & (ll > ll.shift(20))
    df["lh_ll"] = (hh < hh.shift(20)) & (ll < ll.shift(20))
    for kname, kv in divergences(df).items():
        df[kname] = kv
    df["bull_div"] = df["bull_div_rsi"] | df["bull_div_macd"]
    df["bear_div"] = df["bear_div_rsi"] | df["bear_div_macd"]
    return df


def divergences(df, k=3, min_gap=5, max_gap=60, rsi_bull=40, rsi_bear=60):
    """Divergencias alcistas y bajistas con RSI(14) y con el histograma del MACD.

    Alcista: el precio marca un mínimo más bajo que el mínimo anterior, pero el indicador marca un
    mínimo más alto (la presión vendedora se agota). Bajista: lo contrario en los máximos.
    Un mínimo/máximo solo cuenta cuando lo confirman las k velas siguientes, así que la señal sale
    k velas después del giro, sin mirar al futuro. Los dos giros deben estar a 5–60 velas de distancia.
    """
    n = len(df)
    pos = pd.Series(np.arange(n, dtype=float), index=df.index)
    rsi14 = df["rsi14"] if "rsi14" in df else rsi(df["close"], 14)
    hist = df["macd"] - df["macd_sig"]
    out = {}
    w = 2 * k + 1
    for kind, price, ext in (("bull", df["low"], "min"), ("bear", df["high"], "max")):
        roll = price.rolling(w).min() if ext == "min" else price.rolling(w).max()
        is_p = (price.shift(k) == roll) & roll.notna()
        for name, ind in (("rsi", rsi14), ("macd", hist)):
            P = pd.DataFrame({"pr": price.shift(k)[is_p], "iv": ind.shift(k)[is_p], "ps": pos.shift(k)[is_p]}).dropna()
            gap = P.ps - P.ps.shift()
            ok_gap = (gap >= min_gap) & (gap <= max_gap)
            if kind == "bull":
                cond = (P.pr < P.pr.shift()) & (P.iv > P.iv.shift()) & ok_gap
                cond &= (P.iv < rsi_bull) if name == "rsi" else (P.iv < 0)
            else:
                cond = (P.pr > P.pr.shift()) & (P.iv < P.iv.shift()) & ok_gap
                cond &= (P.iv > rsi_bear) if name == "rsi" else (P.iv > 0)
            out[f"{kind}_div_{name}"] = cond.reindex(df.index, fill_value=False).astype(bool)
    return out


def forming_divergence(df, k=2, lookback=60, rsi_max=50):
    """Divergencia alcista «en formación», como la marcan muchos traders en tiempo real.

    La vela actual cierra por debajo del último mínimo confirmado (dentro de las últimas `lookback` velas)
    pero el RSI(14) está por encima del que tenía en aquel mínimo. Solo usa velas ya cerradas.
    """
    rsi14 = df["rsi14"] if "rsi14" in df else rsi(df["close"], 14)
    low = df["low"]
    w = 2 * k + 1
    is_p = (low.shift(k) == low.rolling(w).min()) & low.rolling(w).min().notna()
    pl = low.shift(k).where(is_p).ffill(limit=lookback)
    pr = rsi14.shift(k).where(is_p).ffill(limit=lookback)
    return ((df["close"] < pl) & (rsi14 > pr) & (rsi14 < rsi_max)).fillna(False).astype(bool)
