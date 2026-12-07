# Plan — Spec 069

## Datos

`sale_payment_allocations`: `payment_id` → `pagos_venta` (cascada), `detalle_venta_id` → `detalle_venta` (restrict), `supplier_amount`, `agency_amount`, `empresa_id` con RLS `empresa_aislada` y claves ajenas compuestas. Único `(payment_id, detalle_venta_id)` y `CHECK` de partes no negativas con suma positiva. `pagos_venta` recibe el único `(id, empresa_id)` que exige la clave compuesta. Nombres en inglés, como `sale_drafts` (068).

## Backend

- `services/paymentAllocations.js`: `checkAllocations` (pura, probada sin BD en `test:payment-allocations`) y los accesos a datos (`loadLineBalances`, `writeAllocations`).
- `POST /sales`: cada abono lleva `allocations: [{ lineRef: { field, index }, supplierAmount, agencyAmount }]`; `field` es la lista del cuerpo (`ticketData`, `planData`…) e `index` su posición. El servidor lo traduce con el `_generatedId` que `escribirProductos` pone en cada producto.
- `POST /sales/:id/payments`: `allocations: [{ lineId, supplierAmount, agencyAmount }]`, obligatorio.
- `GET /sales/:id/payments` y el detalle: cada pago trae `allocations` (vacío = sin repartir).
- `GET /sales/:id/payment-lines`: los servicios con su costo, TA + IVA y lo abonado a cada parte.
- Corrección (045): `allocationViolations` en `saleCorrection/rules.js`.

## Frontend

- `components/sales/payments/PaymentAllocationEditor.tsx`: una fila por servicio con dos casillas; total repartido frente al monto; «Saldar todo».
- Asistente: `PaymentData.allocations` con `lineKey` (`<campo>:<índice>`); al cambiar los servicios se descartan los repartos que ya no casan. Validación en `validateStep.ts`, envío en `buildSalePayload.ts`.
- `SalePaymentsModal.tsx` y `credit/CollectPaymentDialog.tsx` piden las líneas a `payment-lines` y usan el editor.
