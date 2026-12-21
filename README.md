# Abisal

Chat de inteligencia artificial con modelos Qwen, sin servidor propio y sin coste.

## Dos formas de usarlo

| | En la nube | En este dispositivo |
|---|---|---|
| Modelo | El Qwen gratuito más nuevo de OpenRouter (hoy, Qwen3.8 27B) | Qwen3.5 de 0.8B, 2B, 4B o 9B |
| Límite | Unos 50 mensajes al día y 20 por minuto | Ninguno |
| Requisitos | Cuenta gratuita de OpenRouter, sin tarjeta | Chrome, Edge o Safari 26 y de 1,6 a 7,4 GB de memoria gráfica |
| Privacidad | Los mensajes pasan por OpenRouter y el proveedor del modelo | Los mensajes no salen del dispositivo |
| Imágenes | Sí, si el modelo las admite | No |

La app solo muestra y solo llama a modelos con precio cero (`:free`).

## Publicarlo en GitHub Pages

En este repositorio: **Settings → Pages → Deploy from a branch → `gh-pages` → `/ (root)` → Save**.
En uno o dos minutos la web queda en `https://submarineblue8-source.github.io/Projects/`.

## Probarlo en un ordenador

    python3 -m http.server 8000

Y abre `http://localhost:8000`. Abrir `index.html` con doble clic no funciona.

## Claves y datos

- La clave de OpenRouter y las conversaciones se guardan solo en el navegador de cada persona.
- No escribas nunca una clave en el código: el repositorio es público.
- La vista previa de páginas HTML se ejecuta en un marco aislado, sin acceso a la clave ni a los chats.

## Archivos

- `js/app.js`: interfaz y conversación. La constante `PERSONA` contiene las instrucciones del asistente.
- `js/cloud.js`: OpenRouter.
- `js/local.js` y `js/worker.js`: modelo en el dispositivo, con [WebLLM](https://github.com/mlc-ai/web-llm).
- `js/markdown.js`: formato de las respuestas.
- `js/store.js`: guardado en el navegador.
- `css/style.css`: colores y diseño, con las variables al principio.
