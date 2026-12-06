"""Ajustes generales del bot. Cámbialos aquí."""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
OUT_DIR = ROOT / "resultados"

# Velas: "1d" (diarias, recomendado), "1h" (máx. ~2 años en Yahoo), "5m" (máx. ~60 días)
INTERVAL = "1d"
YEARS = 10                     # años de historia para velas diarias

N_STOCKS = 100                 # las 100 acciones más valiosas
N_CRYPTO = 100                 # las 100 criptomonedas más valiosas (sin stablecoins)

# Horizontes (en velas) a los que se mide qué pasa después de cada señal, con su plazo en tiempo real.
# Las acciones cotizan 5 días por semana (~7 velas de 1 hora por día); la cripto, todos los días y a todas horas.
HORIZONS = {
    ("acciones", "1d"): [(1, "1 día"), (5, "1 semana"), (10, "2 semanas"), (20, "1 mes")],
    ("cripto", "1d"): [(1, "1 día"), (7, "1 semana"), (14, "2 semanas"), (30, "1 mes")],
    ("acciones", "1h"): [(1, "1 hora"), (4, "4 horas"), (7, "1 día"), (14, "2 días")],
    ("cripto", "1h"): [(1, "1 hora"), (4, "4 horas"), (24, "1 día"), (72, "3 días")],
}


def horizons(cls, interval):
    return [h for h, _ in HORIZONS.get((cls, interval), HORIZONS[(cls, "1d")])]


def hlabels(cls, interval):
    return {str(h): lab for h, lab in HORIZONS.get((cls, interval), HORIZONS[(cls, "1d")])}

# Costes de ida y vuelta (comisión + spread + deslizamiento), en tanto por uno
COSTS = {"acciones": 0.0020, "cripto": 0.0040}

OOS_FRACTION = 0.30            # el 30 % final de la historia se reserva para validar
MIN_EVENTS = 30                # mínimo de casos para sacar conclusiones
MIN_PERIODS = 20               # mínimo de periodos independientes (casos simultáneos cuentan como uno)
MIN_EVENTS_ASSET = 15          # mínimo de casos en un activo concreto
FDR_ALPHA = 0.05               # control de falsos descubrimientos (Benjamini-Hochberg)

# Con BTC en tendencia bajista, un sesgo alcista en cripto solo se muestra a plazos cortos (los rebotes duran horas, no días)
BEAR_MAX_H = {"1h": 4, "1d": 1}
