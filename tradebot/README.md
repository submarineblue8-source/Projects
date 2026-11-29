# Radar · bot de probabilidades de trading

Analiza las **100 acciones** y las **100 criptomonedas más valiosas**. Convierte ideas clásicas de trading en reglas medibles, comprueba en el historial qué pasó de verdad después de cada señal y te muestra las oportunidades que se activan hoy, con su probabilidad y el rango de movimiento más habitual.

> Herramienta experimental. No opera ni da recomendaciones de inversión: mide probabilidades del pasado, que pueden dejar de cumplirse.

## La web

La carpeta `web/` es la interfaz (estática, se publica en Netlify). Lee `web/data/latest.json`,
que el workflow `.github/workflows/radar.yml` regenera cada día con datos reales y sube al repositorio.
La web carga la versión más reciente directamente de GitHub, así que no hace falta volver a desplegar.

Para lanzarlo a mano: GitHub → pestaña **Actions** → **Radar · actualizar datos** → **Run workflow**.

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

- **Cripto: CoinGecko.** El último año de cierres diarios y el precio actual salen de CoinGecko y mandan
  sobre cualquier otra fuente. El plan gratuito de CoinGecko solo da 1 año de historial y sin máximos ni
  mínimos del día, así que Yahoo completa los años anteriores y los máximos/mínimos **solo si su precio
  coincide con el de CoinGecko** (±2 %). Si no coincide o no tiene la moneda, se usa solo CoinGecko.
  Opcional: crea una clave «Demo» gratuita en coingecko.com y guárdala en GitHub como secreto
  `COINGECKO_API_KEY` (Settings → Secrets and variables → Actions) y en Netlify como variable de entorno
  con el mismo nombre. Sin clave funciona igual, pero más despacio.
- **Acciones: Yahoo Finance** (historial) y Nasdaq (capitalización).
- **Precios en directo (cada minuto):** la función `netlify/functions/precios.mjs` (ruta `/api/precios`)
  consulta CoinGecko para cripto y Yahoo para acciones (con preapertura y after-hours) y los futuros del
  S&P 500, Nasdaq 100, Dow Jones y Russell 2000, que cotizan casi 24 horas y dan el pulso del mercado
  cuando la bolsa está cerrada. Solo funciona en la web publicada en Netlify.
