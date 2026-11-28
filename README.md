# Cripto Alertas

Top 100 de criptomonedas (CoinGecko) con alertas de precio que llegan al móvil
como notificación push, aunque Chrome esté cerrado.

## Subir a Netlify (importante: con GitHub, NO arrastrando la carpeta)

Netlify Drop (arrastrar la carpeta) no sube la parte de servidor, así que las
notificaciones con Chrome cerrado no funcionarían. Hazlo así, desde un ordenador:

1. Crea una cuenta en github.com → botón **New repository** → nombre `cripto-alertas` → Create.
2. En el repositorio pulsa **uploading an existing file** y arrastra TODO el contenido
   de esta carpeta (netlify.toml, package.json, public/, netlify/, lib/) → **Commit changes**.
3. En app.netlify.com → **Add new site → Import an existing project → GitHub** →
   elige `cripto-alertas` → **Deploy**. No hace falta cambiar ningún ajuste.
4. Abre en Chrome del móvil la dirección que te da Netlify (algo como `xxx.netlify.app`).
5. Pulsa **Activar notificaciones**, acepta, y después **Probar**. Cierra Chrome:
   la prueba debe llegarte igualmente.
6. Opcional: menú ⋮ → **Añadir a pantalla de inicio** para tenerla como app.

## Cada cuánto se revisa
- Con la web abierta: cada 10 segundos.
- Con Chrome cerrado: el servidor revisa unas 2 veces por minuto (Netlify no permite menos de 1 minuto entre ejecuciones).

## Opcional
- Si CoinGecko da errores de "límite de peticiones", crea una clave gratuita "Demo" en
  coingecko.com/en/api y añádela en Netlify → Site configuration → Environment variables
  como `COINGECKO_API_KEY`. Después vuelve a desplegar.
- iPhone: solo recibe avisos si añades la web a la pantalla de inicio (Compartir → Añadir a pantalla de inicio) y la abres desde ese icono.
