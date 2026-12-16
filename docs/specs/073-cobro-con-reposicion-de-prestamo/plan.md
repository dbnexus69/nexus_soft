# Plan — Spec 073 (cobro con reposición automática de un préstamo recibido)

**Spec:** [spec.md](spec.md) (decisión aprobada el 2026-12-15). Este plan sigue esa decisión y no la cambia.

## Alcance

Un solo punto de cambio real: `registerPayment` (`backend/src/services/sales.service.js`). Todo lo demás reutiliza funciones que ya existen (`saldosVenta`, `prestamosDestinoVigentes`, `registrarDevolucion`) — sin tablas, columnas ni funciones de base nuevas.

## Backend

1. **Tope nuevo, solo si hay algo que reponer.** Donde hoy `registerPayment` valida `amount`/`isTotal` contra `pendiente` (vía `validarTope`, dentro de `registrarIngreso`), sumar `recibidoPrestamoPendiente` (de `saldosVenta`) al tope cuando sea mayor que 0. `isTotal` pasa a calcular `pendiente + recibidoPrestamoPendiente - sinAplicar - prestadoPendiente` en vez de solo `pendiente - sinAplicar - prestadoPendiente`.
2. **Reponer el resto, en orden.** Después de repartir el abono contra los servicios de la venta (como ya hace hoy), si el monto transferido excede lo repartido y la venta tiene préstamos recibidos vigentes con algo pendiente (`prestamosDestinoVigentes`, filtrando `pendiente > 0`), recorrerlos del más antiguo al más nuevo y llamar `registrarDevolucion` por cada uno con `fuente: 'efectivo'`, `monto: Math.min(restante, prestamo.pendiente)`, el mismo `metodoPagoId`/`referencia` del abono, hasta agotar el restante o los préstamos.
3. **Respuesta.** `registerPayment` suma al resultado cuánto (y sobre qué préstamo(s), por su id) se usó para reponer, para que la pantalla arme su aviso.
4. Nada de esto corre si `recibidoPrestamoPendiente` es 0: el camino de hoy queda intacto para el caso normal (la inmensa mayoría de los cobros).

## Frontend

5. `SalePaymentsModal.tsx`: cuando `saldos.recibidoPrestamoPendiente > 0`, el campo de monto muestra el tope combinado (`pendiente + recibidoPrestamoPendiente`) y una nota corta explicando que parte de lo transferido repondrá un préstamo recibido. El aviso de éxito, tras registrar, dice cuánto se aplicó a la venta y cuánto repuso el préstamo (de la respuesta del paso 3).
6. `credit/CollectPaymentDialog.tsx` (cobro desde Cartera): mismo tope y mismo aviso — es el otro punto que llama a `registerPayment` con plata nueva.
7. `NewSaleWizard.tsx`/`Step3Payment.tsx` no se tocan: una venta recién creada no puede tener un préstamo recibido todavía (spec 073, suposición declarada).

## Pruebas

- `tests/prestamos-api.js`: una venta recibe un préstamo (de la T.A. o de otra venta), se le cobra un monto que cubre su `pendiente` propio más una parte o el total del préstamo pendiente, en un solo `POST /sales/:id/payments`; se verifica que el préstamo quede repuesto (parcial o del todo) sin tocar `POST /balance-loans/:id/repayments` aparte. Un monto por encima de `pendiente + recibidoPrestamoPendiente` da 400. Con dos préstamos recibidos (T.A. y otra venta), el resto se reparte del más antiguo al más nuevo.
- `pnpm build` del frontend.
