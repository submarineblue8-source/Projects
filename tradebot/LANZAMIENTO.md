# Quantignus · lista obligatoria antes del lanzamiento oficial

Nada de esto es opcional. Revisar punto por punto antes de abrir al público o de cobrar.

## Datos y privacidad
- [ ] **Sacar los datos internos del repositorio público.** Hoy el seguimiento (track record), las rachas, la base de datos SQLite (rama `datos`), `rentabilidad.json`, `seguimiento*.json` y la rama `vivo` son públicos en GitHub aunque la web los oculte. Hay que:
  - hacer privado el repositorio o mover los datos a un almacenamiento privado (por ejemplo, Supabase Storage o la base de datos de Supabase con reglas de acceso);
  - servir a la web solo lo que ve el usuario, a través de funciones de Netlify que comprueben la sesión y el plan;
  - el panel de administración (Seguimiento, Rachas) debe leer los datos desde ese sitio privado y comprobar el rol en el servidor, no solo en el navegador.
- [ ] Datos de pago (top 1000, corto plazo) servidos solo a usuarios Pro y Elite, comprobado en el servidor.

- [ ] **Todo privado, incluido el código** (decisión del 17/12/2026: nada público en el lanzamiento).
  - Repositorio privado. Ojo: en un repositorio privado GitHub Actions solo da 2.000 minutos gratis al mes y el bot en vivo
    usa unos 43.000 (unos 300 $/mes). Solución prevista: un **runner propio** (servidor pequeño tipo Hetzner/DigitalOcean,
    ~5 €/mes) registrado en GitHub como self-hosted runner: los flujos siguen igual y no gastan minutos de GitHub.
  - Los datos en vivo dejan de leerse de raw.githubusercontent.com (no funciona con repositorio privado): la web los pide a
    Supabase Storage o a una función de Netlify que comprueba la sesión y el plan.

- [ ] **Datos de acciones con licencia.** Hoy salen de las API internas de nasdaq.com y Yahoo Finance, cuyas condiciones no
  permiten un uso comercial ni redistribuirlos. Contratar un proveedor con licencia de visualización (p. ej. Polygon/Massive,
  Twelve Data, FMP; con 15 min de retraso desde ~30–100 $/mes). Tiempo real de acciones = proveedor + licencias de las bolsas
  (cientos de $/mes): decidir según suscriptores. Revisar también las condiciones de uso de cada exchange de cripto.

## Claves que han pasado por el chat (renovar todas)
- [ ] Supabase: crear una clave secreta nueva, ponerla en Netlify (`SUPABASE_SECRET_KEY`) y borrar la antigua.
- [ ] Telegram: `/revoke` en BotFather y actualizar el secreto `TELEGRAM_BOT_TOKEN` en GitHub.

## Cobro
- [ ] Stripe: productos, Payment Links, portal de clientes, webhook (`STRIPE_WEBHOOK_SECRET`, `STRIPE_SECRET_KEY` en Netlify), precios con IVA incluido.
- [ ] Activar `cobro_activo: true` en `web/planes.json` y probar un pago real de principio a fin.
- [ ] Límite de alertas por plan en el bot (3 / 25 / 100), enlazando la cuenta de Telegram con la de la web.

## Correo e inicio de sesión
- [ ] Servicio de envío propio en Supabase (Resend u otro): el de serie solo envía unos pocos correos por hora.
- [ ] Plantillas de correo con el nombre Quantignus y el código `{{ .Token }}`.
- [ ] Google (y opcionalmente Apple/Microsoft) activados en Supabase.

## Marca y dominio
- [ ] Dominio propio (por ejemplo, quantignus.com) conectado a Netlify; actualizar las URL en Supabase, Stripe, Google y el bot.
- [ ] Nombre visible del bot de Telegram y foto (`/setname`, `/setuserpic`).

## Legal
- [ ] Política de privacidad y condiciones de uso (nombre o empresa y NIF del titular).
- [ ] Revisión por un abogado de mercados de valores (información, no asesoramiento).
- [ ] Gestoría: alta y IVA de servicios digitales.
- [ ] Quitar el teléfono de prueba del artefacto del planificador si alguna vez se comparte.

## Añadido el 21/12/2026 (portada nueva)
- [ ] **Titular en `web/legal.html`**: nombre o empresa, NIF, dirección y correo de contacto (hoy pone «Pre-launch version»). Que lo revise el abogado.
- [ ] Al tener dominio, cambiar `radar-probabilidades.netlify.app` en `web/index.html` (canonical, og), `robots.txt` y `sitemap.xml`.
- [ ] Lista de espera: tabla `lista_espera` en Supabase. Avisar una vez al abrir los pagos y borrar los correos después.
- [ ] Fuentes de Google: servirlas desde la propia web (privacidad en la UE).
- [ ] No anunciar rentabilidad ni «señales que funcionan»: los textos dicen lo que los datos respaldan (3 de 76 reglas validadas el 21/12).
