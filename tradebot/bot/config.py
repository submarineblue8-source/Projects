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

# Horizontes (en velas) a los que se mide qué pasa después de cada señal
HORIZONS = [1, 5, 10, 20]

# Costes de ida y vuelta (comisión + spread + deslizamiento), en tanto por uno
COSTS = {"acciones": 0.0020, "cripto": 0.0040}

OOS_FRACTION = 0.30            # el 30 % final de la historia se reserva para validar
MIN_EVENTS = 30                # mínimo de casos para sacar conclusiones
MIN_EVENTS_ASSET = 15          # mínimo de casos en un activo concreto
FDR_ALPHA = 0.05               # control de falsos descubrimientos (Benjamini-Hochberg)
