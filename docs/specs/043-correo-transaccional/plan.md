# Plan — Spec 043, correo transaccional y envío de cotizaciones

**Stack:** igual que el resto (Express 5, Prisma 6, CommonJS; React 19 + TS). Sin dependencias nuevas.
`services/voucher/index.js::enviarVoucher` es la plantilla para el envío de la cotización — mismo
patrón: PDF cacheado por huella, correo con el PDF adjunto, error claro si no hay a quién mandarlo.

## Mapa de archivos (código)

| Archivo | Responsabilidad |
|---|---|
| `backend/src/services/quotes.service.js` | `mapCotizacion` suma `clientEmail`; `sendQuote(id, alcance, { viaEmail })` — con `viaEmail` (default `false`; solo `true` envía correo) manda el PDF por correo antes de marcar "enviada" (usa `clientEmail` de la cotización completa, `obtenerPdf` de `services/quotes/index.js` para el buffer, y `emailService.sendEmail`); con `viaEmail: false` hace solo lo de antes (cambiar el estado) |
| `backend/src/controllers/quotes.controller.js` | `send`, tras `validate(sendQuoteSchema)`, lee `req.validatedBody?.viaEmail === true` y se lo pasa a `sendQuote` |
| `frontend/src/api/quotes.ts` | `sendQuote(id, viaEmail)` manda `{ viaEmail }` en el cuerpo |
| `frontend/src/hooks/useQuotes.ts` | `handleSendQuote(id, viaEmail)` |
| `frontend/src/pages/Quotes.tsx` | el ícono "Enviar" ya no llama `handleSendQuote` directo: abre un modal ("Enviar cotización") con dos botones, "Por correo" / "Por otro medio"; cada uno llama `confirmarEnvio(viaEmail)` |

## Fuera de código (configuración externa)

- **Resend:** dominio `moontravelco.net` (Moon Travel, agencia de prueba) verificado en la cuenta de
  Resend del `.env` (`RESEND_API_KEY`), con los registros DNS que Resend pidió en Google Cloud DNS
  (DKIM por TXT, envío por CNAME; sin ningún MX en la raíz, así que no tocó el Google Workspace real de
  ese dominio). Se probó primero un subdominio (`mail.moontravelco.net`, también verificado, se puede
  borrar si no se usa) antes de confirmar que la raíz no chocaba con nada.
- **Nexus → Empresas (superadmin):** ficha de Moon Travel con `email_remitente: gerencia@
  moontravelco.net`, `email_nombre: Moon Travel co` — campos que ya existían (`companies.service.js`,
  sin cambios de código en esta spec).

## Decisiones técnicas que no están en `spec.md`

- **`sendQuote` requiere adentro, no arriba del archivo.** `services/quotes/index.js` (de donde sale
  `obtenerPdf`) ya importa `quotes.service.js` para resolver la cotización completa al generar el PDF;
  importarlo al revés arriba del archivo crearía un ciclo. Mismo criterio que ya usa
  `emailService.js::marcaDeCorreo` con `config/tenant`/`config/db`.
- **El PDF se reusa, no se regenera.** `obtenerPdf` cachea por huella de contenido (igual que el
  voucher); mandar el correo no genera un PDF aparte del que ya descarga el botón "Descargar".
- **Sin columna ni bandera nueva.** Todo lo que necesitaba el envío (correo del cliente, remitente de
  la agencia) ya estaba en el modelo; esta spec es pura lógica de servicio más una elección en la
  pantalla, no un cambio de esquema.
