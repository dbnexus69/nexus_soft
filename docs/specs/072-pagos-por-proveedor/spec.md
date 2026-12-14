# Spec 072 — Pagos detallados y abonos por proveedor

**Estado: implementada (2026-12-14), pendiente de revisión en pantalla.** · **Toca la base compartida:** no (solo lectura) · **Rama:** `feat-bayrol` · **Relacionadas:** 069 (reparto de abonos), 071 (saldos, préstamos y devoluciones)

## Qué y por qué

El detalle de una venta mostraba de cada pago solo el método, la fecha y el monto, y desde la 071 las aplicaciones salían «Sin método»: `GET /sales/:id` no leía el método ni la referencia del ingreso que las financia. Tampoco se veía a qué proveedor fue cada parte. En «Abonos», para pagarle a un proveedor había que buscar sus servicios entre todos los de la venta.

## Decisiones (usuario, 2026-12-14)

1. El proveedor de cada parte es el del servicio (`detalle_venta.proveedor_id`): cada servicio tiene uno solo, así que no se guarda nada nuevo ni hay migración.
2. «Abonos» (registrar un abono y aplicar el saldo sin aplicar) ofrece «Pagar a»: se elige un proveedor y el reparto muestra solo sus servicios. «Todos los servicios» deja el editor como antes. El selector solo aparece si la venta tiene servicios de más de un proveedor; el asistente y el cobro desde la cartera no lo llevan.
3. En el detalle de la venta y en «Abonos registrados», cada pago muestra en una línea método, fecha y hora, referencia, de dónde salió el dinero (préstamo de otra venta, por su número visible) y cuánto fue a cada proveedor y a la agencia. Al desplegarlo se ve el reparto por servicio: servicio y ruta, proveedor, parte al proveedor y parte a la agencia.

## Suposición declarada

Al elegir un proveedor se quitan los montos ya escritos en servicios de otros proveedores, con un aviso, para no enviar nada que no se ve.

## Contrato

- `GET /sales/:id` y `GET /sales/:id/payments` devuelven cada pago con la misma forma (`sales.service.js::paymentResponse`): `id`, `date`, `time`, `amount`, `method`, `reference`, `source` (`ingreso` | `prestamo` | `legado`), `loanFromSale` y `allocations`.
- Cada parte del reparto suma `categoryLabel`, `route`, `supplierId` y `supplierName` (`null` si el servicio no tiene proveedor).
- `GET /sales/:id/payment-lines` suma `supplierId` a cada servicio.
