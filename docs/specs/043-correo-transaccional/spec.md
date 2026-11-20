# Spec 043 — Correo transaccional real (Resend) y envío de cotizaciones por correo

**Estado: implementada y probada en pantalla.** · **Toca la base compartida:** no (sin migración; usa
columnas que ya existían) · **Relacionadas:** ninguna spec previa documentaba el correo saliente como
tema aparte

## Qué y por qué

El usuario quería dejar funcionando de verdad el envío de correos (hasta ahora solo probado en
sandbox) y, de paso, notó que el botón "Enviar" de una cotización solo cambiaba su estado — nunca le
llegaba nada al cliente. Dos pedidos relacionados, una spec: activar el correo real para una agencia
(Moon Travel, de prueba) y completar el envío de cotizaciones.

## Diagnóstico: qué ya estaba cableado

Antes de tocar código se mapeó todo el envío de correo existente (`backend/src/utils/emailService.js`
es la única puerta). Resultado: **ninguna de las cinco funciones reales necesitaba código nuevo** —
voucher, recuperación de contraseña, bienvenida de usuario, aviso de cambio de contraseña y aviso de
check-in ya llamaban a `sendEmail`. Lo único que faltaba era un dominio verificado en la cuenta de
Resend del `.env`; no había ninguna bandera ni permiso bloqueando nada. La única función a medias era
el envío de cotizaciones (ver abajo).

## Decisiones

1. **El dominio del remitente se verifica por agencia, con lo que ya existía.** `empresas.email_remitente`/
   `email_nombre` (editable solo por superadmin, pantalla Empresas) ya resolvía el remitente por
   agencia desde antes de esta spec — no hizo falta ninguna columna nueva. Lo que faltaba era que ese
   dominio estuviera verificado en Resend; escribir cualquier correo en el campo no alcanza, Resend lo
   rechaza por dominio no verificado aunque el DNS real sea correcto.
2. **Si el dominio ya tiene correo real (Google Workspace u otro), verificarlo como subdominio evita
   romperlo.** Se probó primero con un subdominio (`mail.moontravelco.net`) para no tocar los MX/SPF de
   Google Workspace en la raíz. Al final se verificó también la raíz (`moontravelco.net`) directamente
   porque Resend no pidió ningún MX en `@` (solo TXT/CNAME en nombres propios) y se confirmó que no
   chocaba con nada de Google Workspace — así el remitente se ve más profesional (`gerencia@
   moontravelco.net` en vez de `gerencia@mail.moontravelco.net`). La recomendación general sigue siendo
   el subdominio cuando haya cualquier duda sobre qué tiene ya el dominio raíz.
3. **El envío de una cotización por correo es una elección explícita, no automático.** Al hacer clic en
   "Enviar" aparece un diálogo: *por correo* (manda el PDF al cliente) o *por otro medio* (solo cambia el
   estado a "enviada", como antes de esta spec). Se descartó mandar el correo siempre porque una
   cotización puede no tener cliente (no es obligatorio, spec 007) o el asesor puede preferir mandarla
   por WhatsApp — forzar el correo habría roto ese flujo.
4. **Si se elige "por correo" sin que el cliente tenga uno registrado, se bloquea con un mensaje claro**
   ("El cliente no tiene correo registrado: regístralo para enviarle la cotización") — mismo patrón que
   ya usa el voucher de una venta, en vez de fallar en silencio o mandarlo a cualquier otro lado.
5. **El correo sale antes que el cambio de estado.** Si Resend falla, la cotización se queda en su
   estado real en vez de decir "enviada" sin haber llegado a ningún lado.

## Qué se comprobó

- Prueba real: correo de prueba enviado y confirmado recibido, primero al correo de la propia cuenta de
  Resend (sandbox, sin dominio), después con el remitente real de Moon Travel ya verificado.
- Cotización con cliente y correo, eligiendo "por correo": llega el PDF adjunto, asunto con el número de
  cotización, la cotización queda "enviada" solo si el correo salió.
- Cotización eligiendo "por otro medio": igual que el comportamiento de antes de esta spec, sin mandar
  nada.
- Cotización con cliente sin correo, eligiendo "por correo": bloquea con el mensaje, no cambia el
  estado.
- `pnpm build` (frontend) y `node --check` (los 3 archivos de backend tocados) en verde.

## Pendiente, fuera de esta spec

El remitente genérico de producción (`EMAIL_FROM` en el entorno real de Render, no en el archivo local
`backend/.env.production`, que no lo lee nadie) sigue apuntando al dominio de una agencia específica
(`comercial@samturtravel.com`) en vez de algo neutral del sistema. El usuario pidió dejarlo así por
ahora: lo ajusta directamente su compañero en Render. **2026-11-20:** ajustado, confirmado por el usuario (spec 049).
