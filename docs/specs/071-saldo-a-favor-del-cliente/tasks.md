# Tareas — Spec 071, saldo a favor del cliente

Diseño aprobado por el usuario (2026-12-11); ninguna tarea empezada todavía. Requiere permiso expreso para migrar, levantar servicios o correr pruebas con BD, como siempre.

- [ ] T1 Migración (sin aplicar hasta tener permiso): tabla `client_credit_movements` (`schema.prisma` + SQL: RLS, clave ajena compuesta donde corresponda, índices, `CHECK` de que `origin_payment_id`/`destination_payment_id` no estén los dos a la vez, `GRANT` a `app_nexus`). `prisma validate` correcto.
- [ ] T2 Backend: `services/clientCredit.js` (`saldoDisponible`, `generarSaldo`, `aplicarSaldo`, reversión al borrar un abono). `paymentAllocations.js::checkAllocations` relajado a `suma <= monto`, devolviendo `sinAplicar`.
- [ ] T3 `sales.service.js`: `createSale` y `registerPayment` generan saldo cuando queda algo sin repartir; nuevo origen de abono `source: { type: 'credit', clientId }` en los dos; `deletePayment` revierte o bloquea según corresponda.
- [ ] T4 Endpoint `GET /clients/:id/credit` (disponible + historial). Esquemas (`sales.schema.js`) para el nuevo `source` del abono.
- [ ] T5 Suite sin BD para `clientCredit.js` (casos: genera saldo, aplica saldo, no deja aplicar más de lo disponible, revierte al borrar). Casos nuevos en `test:payment-allocations` (reparto parcial permitido) y `test:payment-allocation-rules` (frontend).
- [ ] T6 Frontend: `PaymentAllocationEditor.tsx` con el aviso de "sin aplicar"; selector de origen del abono (plata nueva / saldo de un cliente) en el asistente, `SalePaymentsModal.tsx` y `credit/CollectPaymentDialog.tsx`; sección «Saldo a favor» en la ficha del cliente. `pnpm build` correcto.
- [ ] T7 Con permiso: migración en local, `test:payment-allocations`, `test:payment-allocation-rules`, `test:revision-039`, `test:correccion-venta-api`, `test:aislamiento`/`test:aislamiento-api` (nueva tabla con clave compuesta).
- [ ] T8 Revisión en pantalla con el usuario: generar saldo al crear una venta y al abonar una existente, aplicarlo a la venta de otro cliente, y borrar un abono en los dos sentidos (origen y destino).
- [ ] T9 Documentación viva (`docs/architecture/ventas.md` y/o `dinero-e-iva.md`) y migración en producción, con permiso expreso para cada caso.

## Registro

| Fecha | Qué pasó |
|---|---|
| 2026-12-11 | Diseño discutido y aprobado por el usuario (varias rondas: mecanismo de generación, a quién se le puede aplicar, autorización del traspaso, y la corrección clave de que el disparador real es relajar la obligatoriedad del reparto de la spec 069, no un campo nuevo de "valor transferido"). Se documentó en spec.md/plan.md; sin implementar. |
