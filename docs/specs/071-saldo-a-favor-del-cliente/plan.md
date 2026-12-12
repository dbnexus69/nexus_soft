# Plan — Spec 071

## Datos

`client_credit_movements`: `client_id` → `clientes` (restrict), `amount` (Float, puede ser negativo), `origin_payment_id` → `pagos_venta` nulo (set null si se borra el abono origen — ver Reglas), `destination_payment_id` → `pagos_venta` nulo (idem), `created_by_id` → `usuarios` nulo, `created_at`, `empresa_id` con RLS `empresa_aislada` y clave ajena compuesta donde haga falta. Índices por `client_id` y por `empresa_id`. `CHECK` de que `origin_payment_id` y `destination_payment_id` no estén los dos a la vez en la misma fila (un movimiento es de un tipo o del otro, nunca los dos). Nombre en inglés, como `sale_drafts`/`sale_payment_allocations`.

## Backend

- `services/paymentAllocations.js::checkAllocations`: relajar de `suma === monto` a `suma <= monto` en los dos llamadores (alta y cobro) — hoy el reparto parcial (`allowUnallocated`) solo existía para ventas antiguas sin desglose y solo al cobrar (069, T10); con esta spec, cualquier venta puede quedar parcialmente repartida, en los dos sitios. Devolver también `sinAplicar = monto - suma` para que el llamador decida qué hacer con eso.
- `services/clientCredit.js` (nuevo): `saldoDisponible(tx, clientId)` (`SUM(amount)`, con filas bloqueadas si se usa dentro de una transacción de cobro); `generarSaldo(tx, { clientId, paymentId, amount, actorId })`; `aplicarSaldo(tx, { clientId, saleId, amount, allocations, actorId })` — crea el `pagos_venta` destino (reparto obligatorio, igual que un abono normal) y el movimiento negativo; `revertirPorAbonoOrigenBorrado` / `revertirPorAbonoDestinoBorrado`, usados desde `deletePayment`.
- `sales.service.js::createSale` y `::registerPayment`: tras `allocatePayment`, si `sinAplicar > 0`, llamar a `generarSaldo` con el cliente de la venta (`ventas.cliente_id`) — dentro de la misma transacción.
- `POST /sales` (abonos del alta) y `POST /sales/:id/payments`: aceptan un abono cuyo origen es saldo en vez de plata nueva — `source: { type: 'credit', clientId }` en vez de `method`/`reference`. El monto de ese abono no puede superar el saldo disponible de `clientId` (`saldoDisponible`, con la fila de `clientes` bloqueada igual que `bloquearVenta`). El reparto es obligatorio igual que cualquier abono (069).
- `deletePayment`: si el abono tiene `origin_payment_id` en algún movimiento de saldo que **ya se usó**, bloquear el borrado (igual criterio que "lo que ya se usa no se borra" de `config.service.js`). Si el saldo generado por ese abono no se ha usado, borrar también su movimiento. Si el abono es el **destino** de un movimiento (se pagó con saldo), borrarlo revierte: el movimiento negativo se borra y el saldo vuelve a estar disponible.
- `GET /clients/:id/credit`: `{ available, movements: [...] }` — saldo disponible y su historial (de dónde salió cada peso, a dónde fue), para la ficha del cliente.
- `GET /clients?search=`: ya existe, se reutiliza para buscar "de qué cliente sale el saldo" al cobrar (igual que ya se busca un cliente en el asistente).
- Esquemas (`sales.schema.js`): el nuevo `source` por abono, con la misma validación de alcance que ya tienen `clientId`/`asesorId`.

## Frontend

- `PaymentAllocationEditor.tsx`: ya no exige que lo repartido sume el monto completo; muestra en vivo «Sin aplicar: $X → pasará al saldo a favor de [cliente]» cuando `sinAplicar > 0`, en vez de bloquear con un error.
- Un abono puede elegir su origen: plata nueva (como hoy: método + referencia) o saldo de un cliente — un selector simple arriba del método de pago, que al elegir "Saldo a favor" cambia el campo de método por un buscador de cliente (reusa el mismo combobox de cliente del asistente) y muestra su saldo disponible, con el monto capado a eso.
- Esto aplica en los tres sitios donde ya se cobra (spec 069, decisión 3): el asistente (paso «Pago»), `SalePaymentsModal.tsx` y `credit/CollectPaymentDialog.tsx` (cartera).
- Ficha del cliente (`ClientDetailPanel` o como se llame en esta rama): sección «Saldo a favor» con el disponible y su historial (de qué venta vino, en qué venta se usó), de solo lectura.
- `usePaymentLines`/`allocationLines.ts` (nombres de esta rama a confirmar al implementar): la validación de "reparto completo" pasa a advertencia informativa, no a bloqueo.

## Fuera de este plan

- Migración: se escribe y se aplica en una tarea de implementación aparte, con permiso expreso (no en esta fase de diseño).
- Pruebas: una suite nueva sin BD para `clientCredit.js` (puro) y los casos nuevos de `test:payment-allocations`/`test:payment-allocation-rules`; con BD, extender `test:revision-039`/`test:correccion-venta-api` con el caso de saldo generado/consumido/borrado. Se detalla en `tasks.md` al implementar.
