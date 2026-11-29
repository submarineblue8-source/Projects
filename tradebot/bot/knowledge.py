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
]

BY_ID = {r.id: r for r in RULES}
