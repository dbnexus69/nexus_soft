# Spec 074 — Corregir un abono ya aplicado

**Estado: implementada y verificada con `test:correccion-abonos-api` contra la base local (2026-12-15); sin confirmar `test:prestamos-api`/`test:revision-039`/`test:correccion-venta-api` ni revisión en pantalla (`tasks.md`, T9).** · **Toca la base compartida:** sí (migración: tres columnas de auditoría en `pagos_venta`, aplicada) · **Rama:** `feat-bayrol` · **Relacionadas:** 069 (reparto de abonos), 071 (saldos, préstamos y devoluciones), 072 (pagos detallados por proveedor), 073 (cobro con reposición automática de un préstamo)

## Qué y por qué

`deletePayment` se quitó a propósito en la spec 071: un abono aplicado no se borra. Pero nunca se construyó un reemplazo para **corregirlo** — solo existen caminos para anular un ingreso que todavía está **sin aplicar** (`anularIngreso`) y para revertir un **préstamo** (`revertirPrestamo`). Si un asesor registra mal un abono que el cliente sí transfirió y que YA se aplicó a algún servicio (monto, método, referencia o el reparto entre proveedor y agencia), ese error queda para siempre en `monto_pagado_credito` y en el estado de la venta — hoy la única forma de arreglarlo es una intervención manual directa en la base, caso por caso.

## Decisión (usuario, 2026-12-15)

Generalizar lo que ya existe para préstamos: una aplicación (`pagos_venta`) ya puede quedar `estado = 'revertido'` sin financiar ningún préstamo de por medio — `app_saldos_venta` y el reparto por servicio ya filtran por `estado = 'vigente'` en todos lados, así que revertir una aplicación normal (financiada por un ingreso, no por un préstamo) reutiliza esa misma maquinaria sin tocarla.

1. **Quién puede hacerlo**: el mismo alcance que anular un ingreso o revertir un préstamo hoy — permiso `sales.edit`, según su alcance (`own`/`all`). No es una acción exclusiva de admin.
2. **Cómo se corrige, en dos pasos** (no un flujo nuevo de edición): revertir la aplicación mal hecha (con motivo), y registrar el abono correcto aparte, con el editor de reparto que ya existe. Lo que queda «sin aplicar» tras revertir se resuelve con lo que ya existe (aplicarlo de nuevo con el reparto correcto, o anular el ingreso si el monto/método en sí estaba mal y volver a registrar uno nuevo).
3. **Visibilidad**: a diferencia de revertir un préstamo (un ajuste interno de la agencia, que hoy desaparece del historial), un abono revertido es plata que el cliente transfirió de verdad y se registró mal — queda **visible en el historial de pagos, tachado, con el motivo**, no desaparece como si nunca hubiera existido.

### Por qué esto alcanza para los cuatro tipos de error

- **Monto o método/referencia equivocados**: se revierte la aplicación (el ingreso vuelve a tener eso sin aplicar), se anula ese ingreso (ya es «sin usar»), se registra uno nuevo correcto.
- **Reparto equivocado** (el monto estaba bien, pero fue al servicio o al proveedor equivocado): se revierte la aplicación, se vuelve a aplicar ese mismo ingreso con el reparto correcto (`registerPayment({ ingresoId, allocations })`, ya existe).
- **Duplicado completo** (el cliente nunca transfirió eso): se revierte la aplicación y se anula el ingreso; no se registra nada nuevo.

### Restricciones

- No se puede revertir una aplicación financiada por un préstamo (`pagos_venta.prestamo_id IS NOT NULL`): para esa, ya existe `revertirPrestamo`. Mensaje claro, no un 500.
- No se puede revertir sobre una venta anulada (misma regla que ya impide registrar pagos sobre una venta anulada).
- Sin restricción de orden: a diferencia de revertir una devolución de préstamo (solo la más reciente), revertir una aplicación normal no tiene ese riesgo — el dinero aplicado nunca se pudo prestar a otra venta (los préstamos solo salen de lo *sin aplicar*), así que no hay forma de que revertir cualquiera de ellas, en cualquier orden, deje algo en negativo.

## Contrato

- `POST /payments/:id/revert`, body `{ motivo }` (obligatorio, igual que anular/revertir en todo el sistema) — no `/sales/:saleId/payments/:paymentId/revert` como se pensó al diseñar: se siguió el patrón ya existente de `/cash-receipts/:id/revert` y `/balance-loans/:id/revert` (un recurso propio por `id`, sin anidar bajo la venta; `authorize('sales', 'edit')`, sin comprobación de alcance propio/ajeno, igual que esos dos — el aislamiento entre agencias lo da RLS). 404 si el pago no es visible para la agencia (RLS); 400 si financia un préstamo o la venta está anulada; 409 si ya estaba revertido.
- La aplicación pasa a `estado: 'revertido'`, con `revertido_at`/`revertido_por_id`/`motivo_reversion` (columnas nuevas en `pagos_venta`, iguales a las que ya tienen `cash_receipts`/`balance_loans`). `revertirPrestamo` (`balanceLoans.js`) llena también estas tres columnas en el `pagos_venta` que revierte — antes no las llenaba porque no existían.
- `GET /sales/:id` y `GET /sales/:id/payments` dejan de filtrar por `estado = 'vigente'`: devuelven también los revertidos, con `reverted`/`revertedAt`/`revertReason`, para que el historial los muestre tachados. Sin el actor que revirtió en la respuesta (`revertido_por_id`): ningún otro audit trail de esta familia lo expone hoy con nombre, se mantuvo igual. Ningún cálculo de dinero cambia: `monto_pagado_credito`, `saldosVenta` y los repartos por servicio siguen sumando solo lo `vigente`, como ya hacían — el frontend (`SalePaymentsModal.tsx`, `SaleDetailContent.tsx`) también filtra los revertidos antes de sumar `payments` a mano.

## Decisiones previas (no se repiten aquí)

- Separar ingreso de aplicación, y que `pagos_venta` nunca se borra: spec 071.
- Reparto de un abono entre proveedor y agencia: spec 069.
