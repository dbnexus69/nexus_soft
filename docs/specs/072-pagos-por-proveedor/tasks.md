# Tareas — Spec 072, pagos detallados y abonos por proveedor

- [x] T1 Backend: `paymentAllocations.js` (proveedor y ruta en el reparto, `supplierId` en las líneas) y un solo `paymentResponse`/`PAYMENT_SELECT` en `sales.service.js` para el detalle y la lista de pagos. `check:prisma` correcto.
- [x] T2 Frontend: `utils/paymentAllocation.ts` (`suppliersOf`, `linesOfSupplier`, `onlySupplier`), «Pagar a» en `PaymentAllocationEditor.tsx` (`bySupplier`) y `payments/PaymentList.tsx` en el detalle de la venta y en «Abonos registrados». `pnpm build` y `test:payment-allocation-rules` correctos.
- [x] T3 `GET /sales/323` y `/sales/323/payments` devuelven el mismo pago (método «Transferencia», referencia, `source: ingreso`, proveedor «Accor» con su ruta) y `/payment-lines` trae `supplierId` (2026-12-14).
- [x] T4 `test:prestamos-api` y `test:revision-039` en verde (2026-12-14).
- [x] T5 Revisión en pantalla del detalle de la venta y de «Abonos» (el usuario, en producción, 2026-12-27).
- [x] T6 (2026-12-15) Origen «Préstamo de la T.A» en cada pago: `source: 'prestamo_ta'` en `paymentResponse` y su etiqueta en `PaymentList.tsx`. Depende de la 071 T11 y T12.

## Revisión de código (2026-12-14)

La revisión del commit encontró un fallo de esta spec y seis de la 071 (que llegó a esta rama con el merge de `feat-luna`). El usuario pidió corregirlos todos aquí.

- [x] R1 (072) La fila nueva de «Abonos registrados» salía «Sin proveedor» (y «Sin método» al aplicar el saldo): `registerPayment` devuelve el pago releído con `PAYMENT_SELECT`/`paymentResponse`, y el modal lo usa tal cual.
- [x] R2 (071) Revertir una devolución que la venta ya aplicó o prestó dejaba su sin aplicar negativo: `revertirDevolucion` responde 409 y deshace.
- [x] R3 (071) Devolver y revertir una devolución no bloqueaban la venta destino (ni la fuente de un traslado) antes de recalcularla: ahora `bloquearVentas` las incluye.
- [x] R4 (071) El abono sin repartir de una venta antigua sin desglose quedaba como ingreso sin aplicar y no contaba como pagado: vuelve la decisión 5a de la 069 (`noGapLeft`).
- [x] R5 (071) «Por cobrar» por proveedor contaba el reparto de préstamos revertidos: el CTE `abonado` filtra `pagos_venta.estado = 'vigente'`.
- [x] R6 (071) La API aceptaba prestar a una venta anulada, o desde o hacia una eliminada: `prestarSaldo` responde 400 (en la segunda revisión también desde una anulada, ver R12).
- [x] R7 (071) «Aplicar el saldo» cargaba el sin aplicar de toda la venta a un solo ingreso: el tope es lo que le queda a ese ingreso (`ingresoDisponibleMonto`), y el resto se aplica desde el siguiente.
- [x] R8 Casos 26 a 29 en `test:prestamos-api`. Verde: `test:prestamos-api`, `test:balances`, `test:revision-039`, `test:correccion-venta-api`, `test:aislamiento`, `test:aislamiento-api`, `test:credit-breakdown-api`, `check:prisma`, `test:payment-allocations`, `pnpm build`, `test:payment-allocation-rules`.

## Segunda revisión de código (2026-12-14)

- [x] R9 Aplicar un saldo sin reparto en una venta sin hueco (decisión del usuario: permitido). El modal de Abonos lo ofrece con un botón directo, sin editor de reparto.
- [x] R10 (071) `POST /cash-receipts/:id/anular` anulaba devoluciones saltándose las reglas de revertir: ahora solo anula ingresos `abono` (400).
- [x] R11 (071) `voidSale` comprobaba la regla 5 fuera de una transacción y sin bloquear la venta: ahora lo hace todo con la venta bloqueada. Tampoco se revierte una devolución si una venta del préstamo está anulada (409).
- [x] R12 (071) Una venta anulada ya no presta su saldo (antes R6 lo permitía): dejaba un préstamo pendiente en una venta anulada, lo que la regla 5 impide.
- [x] R13 (071) «Saldar todo» (`isTotal`) fallaba con saldo sin aplicar o prestado previo: registra lo que falta por recibir.
- [x] R14 Casos 30 a 34 en `test:prestamos-api`. Verde la misma batería de R8.

