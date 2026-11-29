# Base de conocimiento del bot

Resumen de lo que dice la investigación sobre cada idea que el bot pone a prueba. El bot no da nada por sentado: mide cada idea en el historial de cada mercado.

## Lo más importante antes de empezar

- **La mayoría de reglas técnicas no sobreviven a una prueba honesta.** Los estudios que corrigen el «data snooping» (probar muchas reglas hasta que alguna sale bien por suerte) y los costes suelen encontrar que gran parte de la rentabilidad aparente desaparece. En algunos mercados y épocas sí quedan reglas rentables, sobre todo las de seguir tendencia.
- **Las rachas no «tienen que» romperse.** Pensar que tras muchas velas rojas toca una verde es la falacia del jugador. Puede haber rebotes o continuaciones; solo los datos lo dicen, y por eso existe la orden `rachas`.
- **Lo que sí está muy documentado es la volatilidad agrupada**: tras movimientos grandes suelen venir más movimientos grandes, en cualquier dirección (Mandelbrot, 1963; modelos ARCH y GARCH). Sirve para el tamaño de la posición y los stops, no para saber hacia dónde irá el precio.

## Reversión a la media (corto plazo)

- **RSI(2) de Connors**: comprar caídas bruscas de pocos días (RSI de 2 periodos por debajo de 10) solo cuando el precio está sobre su media de 200, y salir en el rebote. Es una de las estrategias de reversión más estudiadas en acciones e índices, con operaciones de pocos días. Advertencia de la propia literatura: la señal puede llegar pronto y el movimiento continuar.
- **Reversión semanal y mensual**: en acciones, los rendimientos de la última semana o mes tienden a revertir (Jegadeesh, 1990). La investigación reciente (Jegadeesh, Luo, Subrahmanyam y Titman, 2025) muestra que a corto plazo hay reversión y que con el tiempo pasa a impulso.
- **Excepción importante**: en valores con mucho volumen el último mes puede haber continuación en vez de reversión (Medhat y Schmeling, 2021).
- **Bandas de Bollinger**: un cierre por debajo de la banda inferior dentro de una tendencia alcista es el uso de reversión; un cierre por encima de la superior puede indicar fuerza.

## Impulso y tendencia (semanas a meses)

- **Impulso 3-12 meses** (Jegadeesh y Titman, 1993): las acciones que más han subido en los últimos 3 a 12 meses suelen seguir haciéndolo bien en los meses siguientes. Es uno de los efectos más replicados en finanzas.
- **Máximo de 52 semanas** (George y Hwang, 2004): estar cerca del máximo anual predice rendimientos futuros mejor que la rentabilidad pasada, y ese efecto no revierte a largo plazo. Se atribuye al anclaje de los inversores.
- **Medias móviles y rupturas**: en varios estudios, las reglas de seguir tendencia (medias, canales) son las que mejor aguantan tras corregir por data snooping y costes.

## Seguimiento de tendencia (20 señales nuevas)

- **Momentum temporal** (Moskowitz, Ooi y Pedersen, 2012): la rentabilidad de los últimos 12 meses de un activo predice la suya futura; el efecto dura alrededor de un año y luego revierte en parte. El bot mide 12 y 3 meses.
- **Roturas de canal (Tortugas)**: comprar al superar el máximo de las 20 velas anteriores (sistema 1) o de las 55 (sistema 2), y vender al perder el mínimo. Es la base de muchos sistemas profesionales de seguimiento de tendencia.
- **ADX y DMI** (Wilder, 1978): el ADX mide la fuerza de la tendencia, no su dirección; por encima de 25 se considera tendencia fuerte, y +DI/−DI indican quién domina.
- **MACD** (Appel): cruce de la línea MACD con su señal.
- **Medias alineadas**: EMA 20 > 50 > 200 con el precio encima (y al revés).
- **SuperTrend**: giro de la banda de 3 ATR.
- **Ichimoku** (Hosoda): precio sobre o bajo la nube, con Tenkan frente a Kijun.
- **Aroon** (Chande): lo recientes que son los máximos frente a los mínimos.
- **Teoría de Dow**: máximos y mínimos crecientes o decrecientes.
- **Rotura con volumen** (OBV de Granville): rotura acompañada de volumen.

Además, cada activo tiene un **resumen de tendencia**: 11 indicadores votan alcista, bajista o neutral, y el bot da una etiqueta (de «Bajista fuerte» a «Alcista fuerte»). Es una descripción del estado actual, no una predicción: la ventaja de cada señal se mide aparte.

## Criptomonedas

- **Impulso temporal fuerte**: Liu y Tsyvinski (Review of Financial Studies, 2021) encuentran un efecto de impulso temporal fuerte y que la atención de los inversores predice los rendimientos.
- **Estudios recientes con supuestos realistas** (comisiones, liquidaciones) confirman el impulso temporal en cripto y encuentran más débil el impulso entre monedas.
- **Mucha más volatilidad**: por eso el bot aplica costes más altos y mide aparte acciones y cripto.

## Gestión del riesgo (lo que el bot no decide por ti)

- **Tamaño de posición según volatilidad (ATR)**: arriesga siempre una fracción pequeña y fija del capital por operación.
- **Probar primero en simulado**: una estrategia «Validada» en el pasado debe funcionar semanas en papel antes de usar dinero real.
- **Revisar de forma periódica**: los efectos se debilitan cuando se popularizan.

## Fuentes principales

- Connors, L. y Alvarez, C. (2008). *Short Term Trading Strategies That Work*.
- Wilder, J. W. (1978). *New Concepts in Technical Trading Systems*.
- Bollinger, J. (2001). *Bollinger on Bollinger Bands*.
- Jegadeesh, N. (1990). Evidence of predictable behavior of security returns. *Journal of Finance*.
- Jegadeesh, N. y Titman, S. (1993). Returns to buying winners and selling losers. *Journal of Finance*.
- Jegadeesh, N., Luo, J., Subrahmanyam, A. y Titman, S. (2025). Short-term reversals and longer-term momentum around the world. *Review of Financial Studies*.
- Medhat, M. y Schmeling, M. (2021). Short-term momentum. *Review of Financial Studies*.
- George, T. y Hwang, C. Y. (2004). The 52-week high and momentum investing. *Journal of Finance*.
- Brock, W., Lakonishok, J. y LeBaron, B. (1992). Simple technical trading rules and the stochastic properties of stock returns. *Journal of Finance*.
- Liu, Y. y Tsyvinski, A. (2021). Risks and returns of cryptocurrency. *Review of Financial Studies*.
- Mandelbrot, B. (1963). The variation of certain speculative prices. *Journal of Business*.
- Hsu, P. H. y Kuan, C. M. (2005). Reexamining the profitability of technical analysis with data snooping checks. *Journal of Financial Econometrics*.

## Sentimiento: miedo y codicia

| Señal | Teoría | Datos |
|---|---|---|
| Miedo extremo (índice < 20) | Comprar con pánico: sube a medio plazo | Cripto: alternative.me (desde 2018). Bolsa: CNN (historial corto, crece cada día) |
| Codicia extrema (índice > 80) | Euforia: suele corregir | Igual |
| VIX > 30 | Pánico en la bolsa: mejores rentabilidades después | Cboe VIX vía Yahoo |
| VIX < 13 | Complacencia: riesgo infravalorado | Cboe VIX |
| Capitulación (< 15 % del top 100 sobre su media de 200) | Suelo cercano | Calculado con nuestros datos |
| Euforia (> 90 % sobre su media de 200) | Pocos compradores nuevos | Calculado con nuestros datos |

Fuentes: Baker y Wurgler, *Investor Sentiment and the Cross-Section of Stock Returns* (Journal of Finance, 2006);
Whaley, *The Investor Fear Gauge* (Journal of Portfolio Management, 2000); Zweig, *Winning on Wall Street* (1986).
La evidencia para cripto es mixta: hay análisis que encuentran rentabilidades a 90 días bajas tras miedo extremo
y otros que ven mejor resultado que comprar y mantener. Por eso el bot lo mide en vez de darlo por bueno.

## Cómo evita el bot engañarse (revisión del 29/11/2026)

- **Casos simultáneos = un caso.** Si una señal salta el mismo periodo en 50 activos (una caída de todo el
  mercado), el test estadístico los promedia y cuenta como uno. Para validar hacen falta al menos 20 periodos
  independientes en la parte de aprendizaje y 10 en la de prueba, y la ganancia tras costes debe salir positiva
  tanto por caso como por periodo.
- **Datos poco fiables fuera.** Monedas de fracciones de céntimo cuyo precio Yahoo redondea (el cierre se repite
  más del 25 % de los días) se excluyen de las estadísticas, las rachas y las conclusiones.
- **Sesgo de supervivencia (no corregido).** El top 100 es el de hoy: las empresas que cayeron y no se recuperaron
  ya no están. Eso hace que «comprar tras una caída» parezca mejor de lo que es. La sección Seguimiento,
  que mide predicciones reales hacia delante, es la prueba que no tiene este sesgo.

## Macro

Puntuación de 10 indicadores (+1 a favor de comprar riesgo, −1 en contra, 0 neutral). Reglas en `bot/macro.py`.

| Indicador | A favor | En contra | Fuente |
|---|---|---|---|
| Liquidez neta (balance Fed − TGA − RRP), 13 semanas | > +2 % | < −2 % | FRED |
| Bono a 1 año − tipo oficial (lo que espera el mercado) | < −0,25 (bajadas) | > +0,25 (subidas) | FRED |
| IPC subyacente | < 3 % y bajando | > 3,5 % o acelerando | FRED |
| Regla de Sahm | < 0,3 | ≥ 0,5 | FRED (Claudia Sahm) |
| Curva 10 años − 3 meses | > 0,5 | invertida o recién desinvertida | FRED |
| Condiciones financieras (NFCI) | < −0,4 | > 0 | Fed de Chicago |
| Dólar amplio, 3 meses | < −2 % | > +3 % | FRED |
| Tipo real a 10 años, 3 meses | baja > 0,3 | sube > 0,3 | FRED |
| Diferencial de bonos basura | < 4 y bajando | > 5,5 o +1 en 3 meses | ICE BofA vía FRED |
| GDPNow | > 2 % | < 0,5 % | Fed de Atlanta |

- Expectativas de la Fed por reunión: método FedWatch de CME con los futuros de fondos federales (ZQ);
  probabilidades de Kalshi si su API responde; previsiones de la propia Fed (mediana del «dot plot»).
- Cada dato se usa con su retraso de publicación (p. ej., el IPC ~45 días) para no mirar al futuro.
- Estudio histórico del S&P 500 (desde 2003) y bitcoin: rentabilidad a 1, 3, 6 y 12 meses por viento macro y
  tras caídas de más del 10 %, con muestras mensuales y periodos independientes aproximados.
- Evidencia: tras la primera bajada de tipos la bolsa sube de media, pero cae si hay recesión (Ned Davis Research,
  Carson Group, Goldman Sachs); las correcciones del 10–20 % tardan de media ~8 meses en recuperarse (Invesco).
