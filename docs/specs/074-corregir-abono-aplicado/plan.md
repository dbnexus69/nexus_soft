# Plan — Spec 074 (corregir un abono ya aplicado)

**Spec:** [spec.md](spec.md) (decisión aprobada el 2026-12-15). Este plan sigue esa decisión y no la cambia.

## Base de datos (migración nueva)

1. `ALTER TABLE pagos_venta ADD COLUMN revertido_at timestamptz, ADD COLUMN revertido_por_id integer, ADD COLUMN motivo_reversion text` — mismas tres columnas que ya tienen `cash_receipts` (anulación) y `balance_loans` (reversión). FK de `revertido_por_id` a `usuarios`, igual que las otras dos. `GRANT` a `app_nexus` (toda migración nueva lo necesita).
2. `CHECK` que exija las tres juntas con `estado = 'revertido'`, o las tres en `NULL` con `estado = 'vigente'` — igual al que ya tiene `balance_loans` (`balance_loans_estado_check`); `pagos_venta` hoy solo valida el valor de `estado`, no esta coherencia.
3. No hace falta tocar ninguna función de PostgreSQL: `app_saldos_venta` y el resto ya filtran por `estado = 'vigente'` donde corresponde — confirmar leyendo la migración `20261212120000_saldos_prestamos` antes de dar esto por sentado, no asumirlo.

## Backend

4. `cashReceipts.js::revertirAplicacion(tx, { pagoId, motivo, actorId })`: bloquea la venta del pago (`bloquearVenta`), valida que `estado === 'vigente'` (409 si no) y que `prestamo_id === null` (400 claro: «Esta aplicación financia un préstamo: revierte el préstamo, no el abono» — ya existe el mensaje equivalente en sentido inverso), que la venta no esté anulada (mismo mensaje que `registerPayment` usa hoy). Actualiza `estado`, `revertido_at`, `revertido_por_id`, `motivo_reversion`. Llama `recalcularVenta` al final, como toda operación de dinero.
5. `balanceLoans.js::revertirPrestamo` (línea ~114): el `pagos_venta.update` que ya hace pasa a llenar también `revertido_at`/`revertido_por_id`/`motivo_reversion` (ya tiene `motivo`/`actorId` en su propio alcance) — si no, quedaría una fila con `estado: 'revertido'` y las tres columnas nuevas en `NULL`, inconsistente con el `CHECK` del punto 2.
6. `POST /sales/:saleId/payments/:paymentId/revert` (`sales.routes.js`/`sales.controller.js`): mismo middleware que anular un ingreso (`authorize('sales', 'edit')` + `ventaVisible`/alcance de escritura). Body `{ motivo }` validado con Zod (obligatorio, no vacío — mismo patrón que `motivo` en anular/revertir en todo el sistema).
7. `PAYMENT_SELECT`/`paymentResponse` (`sales.service.js`): sumar `estado`, `revertidoAt`, `motivoReversion` a la forma del pago.
8. `GET /sales/:id` (línea ~654) y `GET /sales/:id/payments` (línea ~1112): quitar el filtro `estado: 'vigente'` — devuelven vigentes y revertidos. Ningún otro sitio que sume dinero cambia: la suma de `sale_payment_allocations` sigue filtrando por `pagos_venta.estado = 'vigente'` (regla ya vigente en todo el sistema), y `monto_pagado_credito`/`saldosVenta` nunca sumaron de esta lista, sino de sus propias consultas — confirmarlo leyendo `recalcularVenta` y `app_saldos_venta` antes de tocar nada, no asumirlo.

## Frontend

9. `types/index.tsx` (`PaymentRecord`): sumar `estado: 'vigente' | 'revertido'`, `revertidoAt`, `motivoReversion`.
10. **Importante, no opcional**: `SalePaymentsModal.tsx::totalPaidAmount` (`payments.reduce(...)`) y `SaleDetailContent.tsx::cifras.pagado` (mismo patrón, `pagos.reduce(...)`) hoy suman TODO lo que venga en `payments`/`sale.payments` sin mirar su estado — con el punto 8 ya sumarían también los revertidos, duplicando lo que ya estaba contado por otro lado y repitiéndose al registrar la corrección. Las dos sumas deben filtrar `p.estado !== 'revertido'` antes de reducir. Revisar si hay un tercer sitio que sume `payments`/`sale.payments` a mano que no haya salido en la búsqueda de este plan.
11. `sales/payments/PaymentList.tsx`: una fila con `estado === 'revertido'` se pinta tachada (monto y descripción), con una línea aparte mostrando el motivo y quién/cuándo la revirtió — mismo lugar donde hoy se pinta cada pago, sin un componente nuevo.
12. `SalePaymentsModal.tsx`: botón «Revertir» junto a cada fila vigente de la lista (no en las ya revertidas), con un diálogo de motivo (mismo patrón que `RepaymentDialog`/`ReversalDialog` de `sales/balances/`) que llama al endpoint del punto 6 y refresca pagos y saldos (`recargarLineas`/`refrescarSaldos`/`setBalancePanelKey`, igual que el resto de acciones de este modal).

## Pruebas

- Backend: nuevo `tests/correccion-abonos-api.js` (o sumar casos a `tests/prestamos-api.js`, a decidir al implementar) — revertir un abono con reparto, con lo revertido reapareciendo como sin aplicar, re-aplicarlo con el reparto correcto; revertir financia una línea distinta a la original y queda bien; 400 al revertir una aplicación de préstamo; 400 sobre venta anulada; 409 al revertir dos veces la misma; aislamiento entre agencias (404).
- Frontend: `pnpm build`; revisar a mano que `totalPaidAmount`/`cifras.pagado` no cuenten una fila revertida (puede no justificar un test de jsdom aparte si el cambio es solo un `.filter()`).
