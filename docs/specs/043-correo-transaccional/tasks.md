# Tareas — Spec 043

Leyenda: `[x]` hecho · `[~]` hecho, con algo por confirmar · `[ ]` pendiente

**Estado (2026-11-16).** Implementada y probada en pantalla con un envío real.

## T1 · Diagnóstico de lo ya cableado `[x]`

Mapeadas las cinco funciones reales de correo (voucher, recuperación de contraseña, bienvenida de
usuario, aviso de cambio de contraseña, aviso de check-in): las cinco ya llamaban a
`emailService.sendEmail`, sin ninguna bandera ni permiso bloqueándolas. Confirmado que `EMAIL_SIMULADO`
no estaba activo. Único hueco real encontrado: el envío de cotizaciones no mandaba ningún correo,
solo cambiaba el estado.

## T2 · Primera prueba real (sandbox de Resend) `[x]`

Script suelto (`sendEmail` directo, sin servidor ni base) confirmó que `RESEND_API_KEY` estaba viva.
El remitente guardado (`pruebasNexus@ildaiastae.resend.app`) no estaba verificado → 403. Con el
remitente de pruebas de Resend (`onboarding@resend.dev`) tampoco, porque el sandbox solo manda al
correo de la propia cuenta — confirmó que la cuenta existe y funciona, sin dominio verificado todavía.

## T3 · Dominio de Moon Travel verificado en Resend `[x]`

Se verificó primero un subdominio (`mail.moontravelco.net`, vía Google Cloud DNS) para no arriesgar el
Google Workspace real del dominio — un registro viejo de un intento con Amazon SES chocó con uno de los
CNAME de Resend (`send`), confirmado que no tenía relación con Google Workspace y reemplazado sin
problema. Después se verificó también la raíz (`moontravelco.net`) directamente — Resend lo hizo con su
integración a Google Cloud DNS, sin pedir ningún MX en `@`, así que no tocó el correo real de Google
Workspace (confirmado revisando los registros que agregó: un TXT de DKIM y CNAME de envío, nada más).
Ficha de Moon Travel actualizada con `email_remitente: gerencia@moontravelco.net`. Correo de prueba
enviado y confirmado recibido con ese remitente.

## T4 · Envío de cotización por correo, con elección `[x]`

`quotes.service.js::sendQuote` manda el PDF por correo antes de marcar "enviada" cuando `viaEmail` es
`true` (bloquea con mensaje claro si el cliente no tiene correo); con `viaEmail: false` hace solo lo de
antes. `quotes.controller.js` lee `req.body.viaEmail`. Frontend: `api/quotes.ts`, `useQuotes.ts` pasan
el parámetro; `Quotes.tsx` reemplaza el envío directo por un modal ("Enviar cotización") que pregunta
"Por correo" / "Por otro medio" antes de ejecutar.

## T5 · Verificación `[x]`

`node --check` de `quotes.service.js` y `quotes.controller.js`, y requires resueltos sin ciclo
(confirmado cargando el módulo aparte). `pnpm build` del frontend en verde.

---

## Registro

| Fecha | Tarea | Qué pasó |
|---|---|---|
| 2026-11-16 | T1-T2 | A pedido del usuario: mapeado el correo existente y confirmada la cuenta de Resend con un envío de prueba (con permiso para la consulta a la base y el script suelto). |
| 2026-11-16 | T3 | Dominio de Moon Travel verificado en Resend (DNS en Google Cloud DNS, con permiso del usuario en cada paso). Remitente actualizado en la ficha de la agencia. |
| 2026-11-16 | T4-T5 | Envío real de cotizaciones implementado, con elección por correo/otro medio a pedido del usuario. Verificado con `node --check` y `pnpm build`. |
| 2026-11-16 | Revisión | Auditoría del merge en `feat-bayrol`, a pedido del usuario: «Enviar» sin indicar el medio ya no manda correo. Antes el controlador leía `req.body.viaEmail !== false`, así que un POST sin cuerpo (una pantalla vieja en caché, una llamada directa a la API) o con `"false"` como texto le escribía al cliente. Ahora `viaEmail` se valida con `sendQuoteSchema` (Zod), solo `true` manda el correo y el default de `sendQuote` es `false`; en el frontend `viaEmail` deja de tener default en `api/quotes.ts` y `useQuotes.ts`. La pantalla no cambia: los dos botones siguen haciendo lo mismo. `plan.md` aún describe el default anterior (`true`, `!== false`). |
| 2026-11-16 | Spec 044 | Correcciones de correo implementadas; detalle y verificación en `../044-correcciones-auditoria-042-043/tasks.md`. |
