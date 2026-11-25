# Spec 062 — Enviar los vouchers del proveedor al cliente

**Estado: en diseño, sin aprobar (2026-11-25).** · **Toca la base compartida:** probablemente (dónde se guarda la elección) · **Relacionadas:** 011 (voucher generado y enviado por el servidor), 060 (documentos de proveedor con casilla al enviar), 061 (varios vouchers por línea, internos)

## Qué y por qué

Los formularios de Tours y Cruceros del asistente muestran un interruptor «Enviar Vouchers al Cliente» con el texto «Se enviará automáticamente al finalizar». El servidor no lo usa: `sendVoucher` llega con la línea y se descarta, y nada se envía. Promete algo que no pasa. La spec 061 decidió que los vouchers del proveedor son internos y dejó el interruptor como estaba para resolverlo aquí: el usuario quiere que funcione.

## Lo que ya existe

- El correo del voucher (`services/voucher/index.js::sendVoucher`, «Enviar al Cliente» en Ventas) adjunta el PDF de la venta y, con la casilla de la spec 060, los documentos de proveedor PDF/imagen, con un tope de 35 MB.
- Los vouchers del proveedor viven en `vouchers_linea` (spec 061): hasta 5 por línea, de cualquier servicio.
- Un voucher de proveedor puede llevar tarifas netas o datos internos: el voucher de la venta, a propósito, no muestra el proveedor al cliente.

## Lo que falta decidir

- **Qué significa «enviar»:** ¿un correo automático al crear la venta (lo que dice el texto actual) o que esos vouchers vayan adjuntos cuando se pulse «Enviar al Cliente»?
- **Dónde se guarda la elección:** por línea (una columna en `detalle_venta`), por voucher (en `vouchers_linea`) o solo en el momento de enviar, con una casilla como la de la spec 060.
- **En qué servicios:** solo Tours y Cruceros (donde está el interruptor) o en todos, ahora que el detalle de la venta adjunta vouchers en cualquier servicio.
- **Tipos de archivo:** si un Word se envía o, como en la spec 060, solo PDF e imágenes.
- **Constancia:** si `vouchers_venta` registra qué vouchers salieron, como `incluyo_documentos` en la spec 060.
- **El texto de los formularios:** qué dice el interruptor cuando el envío no es automático.

## Cómo se comprobaría

Pendiente de las decisiones.
