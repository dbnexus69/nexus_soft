# Spec 062 — Enviar los vouchers del proveedor al cliente

**Estado: implementada (2026-11-25): migración aplicada en local y `test:paquetes-proveedor` correcto; falta la revisión en el navegador.** · **Toca la base compartida:** sí (`vouchers_venta.incluyo_vouchers_reserva`) · **Relacionadas:** 011 (voucher generado y enviado por el servidor), 060 (documentos de proveedor con casilla al enviar), 061 (varios vouchers por línea, internos)

> **Ajustada por la spec 063 (2026-11-25):** el diálogo «Opciones de Voucher» queda con una sola casilla, la de los vouchers de la reserva; la del documento del catálogo se retiró con él, y el interruptor «Enviar Vouchers al Cliente» también está en Paquete.

## Qué y por qué

Los formularios de Tours y Cruceros del asistente muestran un interruptor «Enviar Vouchers al Cliente» con el texto «Se enviará automáticamente al finalizar». El servidor no lo usa: `sendVoucher` llega con la línea y se descarta, y nada se envía. Promete algo que no pasa. La spec 061 decidió que los vouchers del proveedor son internos y dejó el interruptor como estaba para resolverlo aquí: el usuario quiere que funcione.

## Lo que ya existe

- El correo del voucher (`services/voucher/index.js::sendVoucher`, «Enviar al Cliente» en Ventas) adjunta el PDF de la venta y, con la casilla de la spec 060, los documentos de proveedor PDF/imagen, con un tope de 35 MB.
- Los vouchers del proveedor viven en `vouchers_linea` (spec 061): hasta 5 por línea, de cualquier servicio.
- Un voucher de proveedor puede llevar tarifas netas o datos internos: el voucher de la venta, a propósito, no muestra el proveedor al cliente.

## Decisiones (con el usuario, 2026-11-25)

1. **El correo del voucher puede llevar dos cosas aparte del PDF de la venta, cada una con su casilla desmarcada por defecto:** los vouchers de la reserva de las líneas (spec 061) y el documento del proveedor del catálogo (spec 060). Se pueden marcar las dos, una o ninguna, y lo mismo al descargar (los archivos salen como enlaces en el diálogo).
2. **Solo PDF e imágenes.** Un Word nunca sale, ni voucher ni documento.
3. **El documento del catálogo solo sale si quien lo subió lo marcó como enviable** (spec 060, decisión 12): puede ser una cotización con tarifas netas o una muestra del paquete.
4. **Tope por correo medido como lo cuenta Resend:** 40 MB con los adjuntos ya en Base64 (4/3 de su tamaño), con 1 MB de margen para el cuerpo (39 MB). Lo que guarda su tamaño se descarta antes de leer nada; el resto se lee de a uno y se para al pasarse, para no retener en memoria más de lo que cabe (los vouchers de antes de la spec 061 no guardan su tamaño). Si se pasa, no se envía nada y se avisa. *(Auditoría 2026-11-25: antes se leía todo a la vez y se comparaba en binario con 35 MB, lo que dejaba pasar correos que Resend rechaza.)*
5. **Constancia:** `vouchers_venta.incluyo_vouchers_reserva`, como `incluyo_documentos` en la spec 060.

## Implementación

- Migración `20261125150000_enviar_vouchers_de_reserva` (`vouchers_venta.incluyo_vouchers_reserva`).
- `services/voucher/index.js`: `extraFilesOf` reúne lo elegido; `sendVoucher` y `getDownloadUrl` aceptan `includeReservationVouchers` (cuerpo booleano y query `true`/`false`, validados con Zod).
- `pages/Sales.tsx`: dos casillas (`VoucherExtraOption`) que aparecen solo si hay algo enviable de cada tipo, y los enlaces de descarga agrupados.
- `NewSaleWizard.tsx::enviarVouchersAlCliente`: el envío al crear la venta, con `reservationVoucherLineIds` (uuid de líneas, validado con Zod; una línea ajena a la venta no aporta nada).

6. **El interruptor «Enviar Vouchers al Cliente» de Tours y Cruceros envía el correo al crear la venta.** Al terminar el asistente, después de subir los vouchers, si alguna línea tiene el interruptor encendido y algún voucher subido, se envía el correo del voucher con los vouchers de la reserva de esas líneas solamente (`reservationVoucherLineIds`); los de las demás líneas no. Si el correo falla (por ejemplo, el cliente no tiene correo), la venta queda registrada y se avisa para enviarlo desde «Opciones de Voucher».

## Auditoría (2026-11-25)

- El tope del correo pasó a medirse en Base64 y a leer de a uno (decisión 4). Verificado con `test:paquetes-proveedor` (envíos normales); no hay prueba automática de un correo que se pase del tope.

## Fuera de alcance

- El interruptor también se ve al corregir un servicio de Tours o Cruceros (los formularios son los mismos), donde no envía nada: la corrección no sube vouchers.

## Cómo se comprobaría

- En una venta con un voucher de la reserva y el documento del catálogo marcado como enviable, «Opciones de Voucher» muestra las dos casillas; cada una añade lo suyo al correo y a la descarga.
- Un documento del catálogo sin marcar, o un Word, no ofrece casilla.
- En el asistente, un tour con dos vouchers y el interruptor encendido: al terminar, el correo sale con esos dos vouchers y el aviso de la venta dice a quién se envió; sin correo del cliente, se avisa y la venta queda registrada.
