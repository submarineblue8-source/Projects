# Radar · bot de probabilidades de trading

Analiza las **100 acciones** y las **100 criptomonedas más valiosas**. Convierte ideas clásicas de trading en reglas medibles, comprueba en el historial qué pasó de verdad después de cada señal y te muestra las oportunidades que se activan hoy, con su probabilidad y el rango de movimiento más habitual.

> Herramienta experimental. No opera ni da recomendaciones de inversión: mide probabilidades del pasado, que pueden dejar de cumplirse.

## La web

La carpeta `web/` es la interfaz (estática, se publica en Netlify). Lee `web/data/latest.json`,
que el workflow `.github/workflows/radar.yml` regenera cada día con datos reales y sube al repositorio.
La web carga la versión más reciente directamente de GitHub, así que no hace falta volver a desplegar.

Para lanzarlo a mano: GitHub → pestaña **Actions** → **Radar · actualizar datos** → **Run workflow**.

## Antes de la apertura

Pestaña «Apertura», recalculada cada 15 minutos (`bot/apertura.py`, publicada en la rama `vivo`):

1. **Futuros y gaps**: SPY, QQQ, DIA, IWM, BTC y ETH frente al cierre, máximo y mínimo de la sesión anterior, y rango nocturno de los futuros (ES, NQ, YM, RTY).
2. **Agenda**: datos macro de EE. UU. (calendario económico de Nasdaq), reuniones de la Fed y resultados de las empresas del top 100.
3. **Niveles clave**: máximos y mínimos de ayer y de la semana anterior, pivotes, medias de 50 y 200, y soportes y resistencias por giros anteriores.
4. **Tu lista** (☆ en cada ficha) con soporte y resistencia cercanos, resultados próximos, movimiento implícito y noticias (`/api/noticias`).
5. **Tus posiciones** (solo en el dispositivo): resultado en directo, gap, distancia al stop en ATR, riesgo y avisos.
6. **Movimiento implícito**: straddle en el dinero del primer vencimiento (opciones de Nasdaq); BTC y ETH con el DVOL de Deribit.
7. **Plan**: entrada, stop al otro lado del nivel más cercano (entre 1 y 2,5 ATR) y objetivo en el siguiente nivel.

## Instalación en tu ordenador (opcional)

Necesitas Python 3.10 o superior.

```bash
cd tradebot
pip install -r requirements.txt
```

## Uso

```bash
python main.py demo        # prueba en 5 segundos con datos simulados (sin internet)
python main.py todo        # busca el top 100, descarga 10 años de velas diarias y analiza
python main.py analizar    # vuelve a analizar con los datos ya descargados
python main.py actualizar  # solo descarga datos nuevos
```

El resultado se guarda en `resultados/`:
- `informe.html`: ábrelo en el navegador. Contiene las señales activas hoy y lo que ha aprendido el bot.
- `oportunidades.csv` y `conocimiento_medido.csv`: los mismos datos para Excel.

### Tu pregunta de las velas rojas

```bash
python main.py rachas BTC-USD --intervalo 5m    # 12 velas de 5 min = 60 minutos
python main.py rachas AAPL --intervalo 1h
```

Muestra, para rachas de 1 a 12 velas rojas o verdes, cuántas veces pasó y qué probabilidad hubo de que la siguiente fuera verde, comparada con la probabilidad normal.

Otras velas: `--intervalo 1h` (Yahoo da unos 2 años) o `--intervalo 5m` (unos 60 días). Con velas diarias hay 10 años, que es lo más fiable.

## Cómo decide si una idea funciona

1. **Sin mirar el futuro**: la señal se calcula al cierre de la vela y la entrada se simula en la apertura de la siguiente.
2. **Operaciones sin solapar**: si la señal se repite varios días seguidos, solo cuenta una vez por horizonte.
3. **Aprendizaje y validación separados**: aprende con el 70 % inicial de la historia y comprueba en el 30 % final, que no ha visto.
4. **Corrección por probar muchas reglas** (Benjamini-Hochberg): si pruebas 43 reglas a 4 horizontes, alguna parecerá buena por casualidad, y esto lo corrige.
5. **Costes**: descuenta un 0,2 % por operación en acciones y un 0,4 % en cripto (puedes cambiarlo en `bot/config.py`).

Notas posibles:
- **Validada**: supera las cinco pruebas.
- **Prometedora**: indicios que se mantienen en la validación, pero sin fuerza suficiente.
- **Sin evidencia**: no se comporta mejor que el azar.

La demo usa precios simulados con volatilidad realista pero sin ventajas reales. Lo correcto, y es lo que pasa, es que solo se validan las reglas de volatilidad y ninguna de dirección. Así compruebas que el bot no se inventa patrones.

## Añadir conocimiento

Cada regla está en `bot/knowledge.py`. Copia una y cambia la condición, por ejemplo:

```python
Rule("mi_regla", "RSI(2) < 5 y 3 rojas", "Reversión", "sube", "ret",
     lambda d: (d.rsi2 < 5) & (d.streak <= -3),
     "Explicación", "Fuente"),
```

Indicadores disponibles: `rsi2`, `rsi14`, `sma20/50/200`, `bb_up/bb_dn`, `atr14`, `atr_pct`, `hi_52/lo_52`, `near_hi`, `mom_12_1`, `vol_z`, `streak`, `gap`, `ret1/5/20`, `move_atr`.

Cuantas más reglas pruebes, más exigente se vuelve la corrección estadística. Es intencionado.

## Próximos pasos posibles

- Paper trading: simular operaciones con las señales validadas en tiempo real.
- Modelo que combine varias señales (con validación temporal estricta).
- Alertas por Telegram o correo.
- Conexión a un exchange, solo después de semanas de paper trading y con límites de pérdida.

## Fuentes de precios

| Dato | Fuente | Clave |
|---|---|---|
| Acciones, velas diarias (10 años) | Nasdaq (api.nasdaq.com) | No |
| Acciones, velas de 1 hora | Alpaca (feed IEX) | Gratuita: secretos `ALPACA_KEY` y `ALPACA_SECRET` |
| Cripto, velas diarias y de 1 hora | Binance (data-api.binance.vision) y, si no está, Coinbase Exchange | No |
| Cripto, precio de referencia y último año de cierres | CoinGecko (manda sobre las demás) | Opcional: `COINGECKO_API_KEY` |
| Capitalización | Nasdaq (acciones) y CoinGecko (cripto) | No |
| Macro, VIX, S&P 500, petróleo, cobre | FRED (Reserva Federal de St. Louis) | No |
| Miedo y codicia | alternative.me (cripto) y CNN (bolsa) | No |
| Precios en directo | CoinGecko (cripto), Nasdaq (acciones), Yahoo (futuros) | No |

Yahoo Finance queda solo como último recurso (activos que no estén en las fuentes anteriores, velas de 1 hora
de acciones sin clave de Alpaca, futuros de la Fed y de índices).
