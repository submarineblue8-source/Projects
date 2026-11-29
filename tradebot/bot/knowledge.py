"""Base de conocimiento del bot.

Cada regla es una idea clásica de trading convertida en una condición medible.
El bot NO da por buena ninguna: mide qué pasó de verdad después de cada señal en el
historial y solo la usa si sobrevive a la validación (fuera de muestra, costes y
control de falsos positivos).

expect:  qué dice la teoría que debería pasar ('sube', 'baja' o 'vol' = movimiento grande)
metric:  'ret' mide el rendimiento; 'abs' mide el tamaño del movimiento (volatilidad)
"""
from dataclasses import dataclass
from typing import Callable


@dataclass
class Rule:
    id: str
    name: str
    family: str
    expect: str
    metric: str
    cond: Callable
    why: str
    source: str


def _cross_up(a, b):
    return (a > b) & (a.shift() <= b.shift())


def _turn(s, v):
    return (s == v) & (s.shift() != v)


RULES = [
    # ---------- Reversión a la media a corto plazo ----------
    Rule("rsi2_sobreventa_tendencia", "RSI(2) < 10 en tendencia alcista", "Reversión", "sube", "ret",
         lambda d: (d.rsi2 < 10) & (d.close > d.sma200),
         "Caída brusca de pocos días dentro de una tendencia alcista: suele haber rebote.",
         "Larry Connors y Cesar Alvarez, Short Term Trading Strategies That Work (2008)"),
    Rule("rsi2_sobrecompra_bajista", "RSI(2) > 90 en tendencia bajista", "Reversión", "baja", "ret",
         lambda d: (d.rsi2 > 90) & (d.close < d.sma200),
         "Subida brusca de pocos días dentro de una tendencia bajista: suele corregir.",
         "Connors y Alvarez (2008)"),
    Rule("rsi14_bajo_30", "RSI(14) por debajo de 30", "Reversión", "sube", "ret",
         lambda d: d.rsi14 < 30,
         "Sobreventa clásica de Wilder. Ojo: en tendencias fuertes puede seguir cayendo.",
         "J. Welles Wilder, New Concepts in Technical Trading Systems (1978)"),
    Rule("rsi14_alto_70", "RSI(14) por encima de 70", "Reversión", "baja", "ret",
         lambda d: d.rsi14 > 70,
         "Sobrecompra clásica. En la práctica a menudo indica fuerza (impulso), no techo.",
         "Wilder (1978)"),
    Rule("bajo_banda_bollinger", "Cierre bajo la banda inferior de Bollinger (con SMA200 al alza)", "Reversión", "sube", "ret",
         lambda d: (d.close < d.bb_dn) & (d.close > d.sma200),
         "Precio a más de 2 desviaciones por debajo de su media de 20 velas dentro de tendencia alcista.",
         "John Bollinger, Bollinger on Bollinger Bands (2001)"),
    Rule("caida_10_en_5", "Caída de más del 10 % en 5 velas", "Reversión", "sube", "ret",
         lambda d: d.ret5 < -0.10,
         "Impulso bajista fuerte. A corto plazo los rendimientos tienden a revertir.",
         "Jegadeesh (1990); Jegadeesh, Luo, Subrahmanyam y Titman, Review of Financial Studies (2025)"),
    Rule("subida_10_en_5", "Subida de más del 10 % en 5 velas", "Reversión", "baja", "ret",
         lambda d: d.ret5 > 0.10,
         "Impulso alcista fuerte: ¿corrige o continúa? El bot lo mide.",
         "Jegadeesh (1990); Medhat y Schmeling, Short-term Momentum (2021)"),
    Rule("mes_muy_malo", "Caída de más del 15 % en 20 velas", "Reversión", "sube", "ret",
         lambda d: d.ret20 < -0.15,
         "Reversión mensual documentada en acciones: los grandes perdedores del mes tienden a rebotar.",
         "Jegadeesh (1990)"),
    # ---------- Rachas (la idea de "muchas velas rojas") ----------
    Rule("racha_roja_3", "3 velas rojas seguidas", "Rachas", "sube", "ret",
         lambda d: d.streak == -3, "Pone a prueba la intuición de que tras varias rojas viene una verde.",
         "Prueba de la falacia del jugador; Connors (2008) para rachas en tendencia"),
    Rule("racha_roja_5", "5 o más velas rojas seguidas", "Rachas", "sube", "ret",
         lambda d: d.streak <= -5, "Racha larga bajista. ¿Rebote o continuación?",
         "Prueba empírica de rachas"),
    Rule("racha_verde_5", "5 o más velas verdes seguidas", "Rachas", "baja", "ret",
         lambda d: d.streak >= 5, "Racha larga alcista. ¿Agotamiento o impulso?",
         "Prueba empírica de rachas"),
    Rule("racha_roja_3_tendencia", "3 velas rojas seguidas con precio sobre SMA200", "Rachas", "sube", "ret",
         lambda d: (d.streak <= -3) & (d.close > d.sma200),
         "Retroceso corto dentro de tendencia alcista: la variante con más respaldo práctico.",
         "Connors y Alvarez (2008)"),
    # ---------- Impulso y tendencia ----------
    Rule("cerca_maximo_52", "A menos del 2 % del máximo de 52 semanas", "Impulso", "sube", "ret",
         lambda d: d.near_hi > 0.98,
         "Los valores cerca de su máximo anual tienden a seguir subiendo (anclaje de los inversores).",
         "George y Hwang, The 52-Week High and Momentum Investing, Journal of Finance (2004)"),
    Rule("minimo_52", "Nuevo mínimo de 52 semanas", "Impulso", "baja", "ret",
         lambda d: d.low <= d.lo_52,
         "Debilidad persistente. ¿Sigue cayendo o rebota?",
         "George y Hwang (2004)"),
    Rule("momentum_12_1", "Rentabilidad 12-1 meses positiva y precio sobre SMA200", "Impulso", "sube", "ret",
         lambda d: (d.mom_12_1 > 0.10) & (d.close > d.sma200),
         "Los ganadores de los últimos 3-12 meses suelen seguir ganando.",
         "Jegadeesh y Titman, Journal of Finance (1993); Liu y Tsyvinski, RFS (2021) en cripto"),
    Rule("cruce_dorado", "Cruce dorado (SMA50 cruza sobre SMA200)", "Impulso", "sube", "ret",
         lambda d: _cross_up(d.sma50, d.sma200),
         "Señal clásica de cambio a tendencia alcista.",
         "Análisis técnico clásico; Brock, Lakonishok y LeBaron, Journal of Finance (1992)"),
    Rule("cruce_muerte", "Cruce de la muerte (SMA50 cruza bajo SMA200)", "Impulso", "baja", "ret",
         lambda d: _cross_up(d.sma200, d.sma50),
         "Señal clásica de cambio a tendencia bajista.",
         "Brock, Lakonishok y LeBaron (1992)"),
    Rule("rotura_banda_superior", "Cierre sobre la banda superior de Bollinger", "Impulso", "sube", "ret",
         lambda d: d.close > d.bb_up,
         "Ruptura alcista con fuerza. ¿Continúa (impulso) o vuelve a la media?",
         "Bollinger (2001)"),
    # ---------- Tendencia (seguimiento de tendencia) ----------
    Rule("tsmom_12m_pos", "Rentabilidad de 12 meses positiva", "Tendencia", "sube", "ret",
         lambda d: d.mom_12m > 0,
         "Momentum temporal: si el activo ha subido en el último año, tiende a seguir haciéndolo.",
         "Moskowitz, Ooi y Pedersen, Time Series Momentum, Journal of Financial Economics (2012)"),
    Rule("tsmom_12m_neg", "Rentabilidad de 12 meses negativa", "Tendencia", "baja", "ret",
         lambda d: d.mom_12m < 0,
         "Momentum temporal negativo: lo que cae en el año tiende a seguir débil.",
         "Moskowitz, Ooi y Pedersen (2012)"),
    Rule("tsmom_3m_pos", "Rentabilidad de 3 meses positiva y precio sobre SMA200", "Tendencia", "sube", "ret",
         lambda d: (d.mom_3m > 0) & (d.close > d.sma200),
         "Tendencia de medio plazo confirmada por la de largo plazo.",
         "Moskowitz, Ooi y Pedersen (2012); Jegadeesh y Titman (1993)"),
    Rule("donchian20_rotura", "Rotura del máximo de 20 velas (Tortugas, sistema 1)", "Tendencia", "sube", "ret",
         lambda d: d.close > d.dc20_hi,
         "Entrada clásica de las Tortugas: el precio supera el máximo de las 20 velas anteriores.",
         "Richard Dennis y las Tortugas (1983); canal de Richard Donchian"),
    Rule("donchian55_rotura", "Rotura del máximo de 55 velas (Tortugas, sistema 2)", "Tendencia", "sube", "ret",
         lambda d: d.close > d.dc55_hi,
         "Rotura de largo plazo, menos señales pero más fiables según las Tortugas.",
         "Richard Dennis y las Tortugas (1983)"),
    Rule("donchian20_perdida", "Pérdida del mínimo de 20 velas", "Tendencia", "baja", "ret",
         lambda d: d.close < d.dc20_lo,
         "El precio cae por debajo del mínimo de 20 velas: entrada bajista de las Tortugas.",
         "Richard Dennis y las Tortugas (1983)"),
    Rule("adx_alcista", "ADX > 25 con +DI sobre -DI", "Tendencia", "sube", "ret",
         lambda d: (d.adx > 25) & (d.pdi > d.mdi),
         "Tendencia fuerte (ADX alto) y dominada por las compras.",
         "J. Welles Wilder, New Concepts in Technical Trading Systems (1978)"),
    Rule("adx_bajista", "ADX > 25 con -DI sobre +DI", "Tendencia", "baja", "ret",
         lambda d: (d.adx > 25) & (d.mdi > d.pdi),
         "Tendencia fuerte dominada por las ventas.", "Wilder (1978)"),
    Rule("macd_cruce_alcista", "MACD cruza sobre su señal", "Tendencia", "sube", "ret",
         lambda d: _cross_up(d.macd, d.macd_sig),
         "El impulso a corto plazo gira al alza respecto al de medio plazo.",
         "Gerald Appel, Technical Analysis: Power Tools for Active Investors (2005)"),
    Rule("macd_cruce_bajista", "MACD cruza bajo su señal", "Tendencia", "baja", "ret",
         lambda d: _cross_up(d.macd_sig, d.macd),
         "El impulso a corto plazo gira a la baja.", "Appel (2005)"),
    Rule("medias_alineadas_alcistas", "Medias alineadas al alza (EMA20 > EMA50 > EMA200)", "Tendencia", "sube", "ret",
         lambda d: (d.ema20 > d.ema50) & (d.ema50 > d.ema200) & (d.close > d.ema20),
         "Corto, medio y largo plazo apuntan arriba y el precio está por encima de todos.",
         "Análisis técnico clásico (abanico de medias); Brock, Lakonishok y LeBaron (1992)"),
    Rule("medias_alineadas_bajistas", "Medias alineadas a la baja (EMA20 < EMA50 < EMA200)", "Tendencia", "baja", "ret",
         lambda d: (d.ema20 < d.ema50) & (d.ema50 < d.ema200) & (d.close < d.ema20),
         "Todos los plazos apuntan abajo.", "Análisis técnico clásico"),
    Rule("supertrend_alcista", "SuperTrend gira a alcista", "Tendencia", "sube", "ret",
         lambda d: _turn(d.st_dir, 1),
         "El precio supera la banda de volatilidad (3 ATR) y cambia la tendencia a alcista.",
         "Olivier Seban, SuperTrend (basado en el ATR de Wilder)"),
    Rule("supertrend_bajista", "SuperTrend gira a bajista", "Tendencia", "baja", "ret",
         lambda d: _turn(d.st_dir, -1),
         "El precio pierde la banda de volatilidad y la tendencia cambia a bajista.", "Seban (SuperTrend)"),
    Rule("ichimoku_sobre_nube", "Precio sobre la nube de Ichimoku con Tenkan > Kijun", "Tendencia", "sube", "ret",
         lambda d: (d.close > d.ichi_a) & (d.close > d.ichi_b) & (d.tenkan > d.kijun),
         "Configuración alcista completa del sistema Ichimoku.",
         "Goichi Hosoda, Ichimoku Kinko Hyo (1969)"),
    Rule("ichimoku_bajo_nube", "Precio bajo la nube de Ichimoku con Tenkan < Kijun", "Tendencia", "baja", "ret",
         lambda d: (d.close < d.ichi_a) & (d.close < d.ichi_b) & (d.tenkan < d.kijun),
         "Configuración bajista completa del sistema Ichimoku.", "Hosoda (1969)"),
    Rule("aroon_alcista", "Aroon alcista (arriba > 70 y abajo < 30)", "Tendencia", "sube", "ret",
         lambda d: (d.aroon_up > 70) & (d.aroon_dn < 30),
         "Los máximos recientes son muy recientes y los mínimos quedan lejos: tendencia nueva al alza.",
         "Tushar Chande, Aroon (1995)"),
    Rule("maximos_crecientes", "Máximos y mínimos crecientes", "Tendencia", "sube", "ret",
         lambda d: d.hh_hl & (d.close > d.sma50),
         "Definición clásica de tendencia alcista de la teoría de Dow.",
         "Charles Dow; Edwards y Magee, Technical Analysis of Stock Trends (1948)"),
    Rule("minimos_decrecientes", "Máximos y mínimos decrecientes", "Tendencia", "baja", "ret",
         lambda d: d.lh_ll & (d.close < d.sma50),
         "Definición clásica de tendencia bajista de la teoría de Dow.", "Edwards y Magee (1948)"),
    Rule("rotura_con_volumen", "Rotura de 20 velas confirmada por el volumen (OBV)", "Tendencia", "sube", "ret",
         lambda d: (d.close > d.dc20_hi) & (d.obv > d.obv_ma) & (d.vol_z > 1),
         "El precio rompe y el volumen acompaña: rotura con más convicción.",
         "Joseph Granville, OBV (1963)"),
    # ---------- Swing: tendencia de fondo + retroceso para entrar ----------
    Rule("swing_largo", "Tendencia alcista de meses + retroceso diario", "Swing", "sube", "ret",
         lambda d: (d.close > d.sma200) & (d.mom_3m > 0) & (d.mom_12m > 0) & ((d.rsi2 < 20) | (d.streak <= -3)) & (d.close < d.ema20),
         "Opera a favor de la tendencia grande y entra cuando el precio retrocede unos días: comprar barato dentro de una subida.",
         "Combinación de momentum temporal (Moskowitz, Ooi y Pedersen, 2012) y retroceso de Connors y Alvarez (2008)"),
    Rule("swing_corto", "Tendencia bajista de meses + rebote diario", "Swing", "baja", "ret",
         lambda d: (d.close < d.sma200) & (d.mom_3m < 0) & (d.mom_12m < 0) & ((d.rsi2 > 80) | (d.streak >= 3)) & (d.close > d.ema20),
         "A favor de la tendencia bajista: vender (corto) cuando el precio rebota unos días dentro de una caída.",
         "Momentum temporal negativo + rebote de corto plazo"),
    # ---------- Volumen ----------
    Rule("volumen_alto_subida", "Volumen muy alto en vela verde", "Volumen", "sube", "ret",
         lambda d: (d.vol_z > 2.5) & (d.ret1 > 0),
         "Entrada fuerte de compradores.", "Análisis de volumen clásico"),
    Rule("volumen_alto_caida", "Volumen muy alto en vela roja", "Volumen", "baja", "ret",
         lambda d: (d.vol_z > 2.5) & (d.ret1 < 0),
         "Ventas fuertes; a veces marca capitulación.", "Análisis de volumen clásico"),
    Rule("hueco_bajista_tendencia", "Apertura con hueco a la baja de más del 3 % en tendencia alcista", "Reversión", "sube", "ret",
         lambda d: (d.gap < -0.03) & (d.close > d.sma200),
         "Hueco bajista en un valor fuerte: ¿se cierra el hueco?", "Análisis técnico clásico"),
    # ---------- Volatilidad (tamaño del movimiento, no dirección) ----------
    Rule("movimiento_extremo", "Movimiento de más de 3 ATR en una vela", "Volatilidad", "vol", "abs",
         lambda d: d.move_atr.abs() > 3,
         "Tras un movimiento grande suelen venir más movimientos grandes, en cualquier dirección.",
         "Mandelbrot (1963); Engle (1982); Bollerslev (1986)"),
    Rule("compresion_volatilidad", "Volatilidad (ATR %) en el 10 % más bajo de 6 meses", "Volatilidad", "vol", "abs",
         lambda d: d.atr_pct_rank < 0.10,
         "Calma antes de la tormenta: ¿la compresión anticipa un movimiento fuerte?",
         "John Bollinger, 'squeeze'; agrupación de volatilidad"),

    # ---------- Sentimiento (miedo y codicia de todo el mercado) ----------
    # Son señales de mercado: se activan a la vez en muchos activos. Por eso las estadísticas
    # cuentan los casos simultáneos como un solo periodo (ver stats._summ).
    Rule("fng_miedo_extremo", "Miedo extremo (índice de miedo y codicia < 20)", "Sentimiento", "sube", "ret",
         lambda d: d.fng < 20,
         "«Compra cuando hay sangre en las calles»: con el pánico, muchos venden barato y luego el precio se recupera. "
         "En cripto usa el índice de alternative.me (desde 2018); en acciones, el de CNN (historial corto).",
         "Baker y Wurgler, 'Investor Sentiment and the Cross-Section of Stock Returns' (Journal of Finance, 2006); "
         "Crypto Fear & Greed Index (alternative.me); CNN Business Fear & Greed Index"),
    Rule("fng_codicia_extrema", "Codicia extrema (índice de miedo y codicia > 80)", "Sentimiento", "baja", "ret",
         lambda d: d.fng > 80,
         "Euforia generalizada: suele coincidir con techos o con correcciones en las semanas siguientes.",
         "Baker y Wurgler (2006); Crypto Fear & Greed Index (alternative.me)"),
    Rule("vix_panico", "VIX por encima de 30 (pánico en la bolsa)", "Sentimiento", "sube", "ret",
         lambda d: d.vix > 30,
         "El VIX es el «índice del miedo» de la bolsa de EE. UU. Por encima de 30 indica pánico; históricamente "
         "las rentabilidades de los meses siguientes han sido mejores de lo normal.",
         "Whaley, 'The Investor Fear Gauge' (Journal of Portfolio Management, 2000); Cboe VIX"),
    Rule("vix_complacencia", "VIX por debajo de 13 (complacencia)", "Sentimiento", "baja", "ret",
         lambda d: d.vix < 13,
         "Con el VIX muy bajo nadie se protege: la teoría dice que el riesgo de caída está infravalorado.",
         "Whaley (2000); Cboe VIX"),
    Rule("amplitud_capitulacion", "Capitulación: menos del 15 % del top 100 sobre su media de 200", "Sentimiento", "sube", "ret",
         lambda d: d.breadth < 0.15,
         "Cuando casi todo el mercado está en tendencia bajista a la vez, suele estar cerca de un suelo.",
         "Amplitud de mercado: Zweig, 'Winning on Wall Street' (1986); Fosback, 'Stock Market Logic' (1976)"),
    Rule("amplitud_euforia", "Euforia: más del 90 % del top 100 sobre su media de 200", "Sentimiento", "baja", "ret",
         lambda d: d.breadth > 0.90,
         "Si prácticamente todo sube a la vez, quedan pocos compradores nuevos.",
         "Zweig (1986); Fosback (1976)"),

    # ---------- Macro (liquidez, Fed, inflación, empleo, curva, crédito, dólar, tipo real) ----------
    # «macro» es la puntuación macro del día (ver bot/macro.py), con los datos que ya se conocían.
    Rule("macro_a_favor", "Macro a favor (puntuación ≥ +2)", "Macro", "sube", "ret",
         lambda d: d.macro >= 2,
         "Liquidez creciendo, Fed con margen para bajar tipos, inflación contenida y sin señales de recesión.",
         "Ned Davis Research y Northern Trust sobre ciclos de bajadas de tipos; Fed de Chicago (NFCI); Sahm (2019)"),
    Rule("macro_en_contra", "Macro en contra (puntuación ≤ −2)", "Macro", "baja", "ret",
         lambda d: d.macro <= -2,
         "Fed subiendo tipos o esperada al alza, liquidez cayendo, curva invertida o empleo empeorando.",
         "Estrella y Mishkin (1998) sobre la curva de tipos; Sahm (2019)"),
    Rule("caida_macro_a_favor", "Caída de más del 10 % con la macro a favor", "Macro", "sube", "ret",
         lambda d: (d.close / d.close.rolling(252, min_periods=120).max() - 1 < -0.10) & (d.macro >= 2),
         "La idea de comprar caídas cuando el contexto acompaña: correcciones sin recesión suelen recuperarse.",
         "Invesco: recuperación media de 8 meses en correcciones del 10-20 %; estudios sobre bajadas de tipos sin recesión"),
    Rule("caida_macro_en_contra", "Caída de más del 10 % con la macro en contra", "Macro", "baja", "ret",
         lambda d: (d.close / d.close.rolling(252, min_periods=120).max() - 1 < -0.10) & (d.macro <= -2),
         "Caídas con la Fed endureciendo o la economía girando suelen alargarse («no luches contra la Fed»).",
         "Martin Zweig, 'Winning on Wall Street' (1986): «Don't fight the Fed»"),
]

BY_ID = {r.id: r for r in RULES}
