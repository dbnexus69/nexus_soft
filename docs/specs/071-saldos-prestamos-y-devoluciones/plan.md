# Plan de implementación — Spec 071 (saldos, préstamos entre ventas y devoluciones)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (ejecución en esta sesión, sin subagentes salvo que el usuario lo pida). Los pasos usan checkbox (`- [ ]`) para seguimiento. El estado de cada tarea se refleja también en `tasks.md`.

**Goal:** separar ingreso, aplicación y préstamo de dinero entre ventas, con devoluciones, reversiones y anulaciones que no borran nada.

**Architecture:** `pagos_venta` sigue siendo lo aplicado a servicios; el dinero recibido y no aplicado vive en `cash_receipts`; los préstamos entre ventas viven en `balance_loans`. Sin aplicar, prestado y tope se calculan con sumas por venta, nunca con contadores guardados.

**Tech Stack:** Express 5, Prisma 6 y PostgreSQL con RLS (backend, JavaScript CommonJS); React 19, TypeScript y Tailwind (frontend); pruebas como scripts de Node con `node:assert/strict`, sin framework.

**Spec:** [spec.md](spec.md) (reglas de negocio, aprobadas el 2026-12-12). Este plan sigue sus reglas y no las cambia.

## Global Constraints

- Montos con dos decimales. Las columnas nuevas son `NUMERIC(14,2)`; las sumas se hacen en SQL con `ROUND(SUM(...)::numeric, 2)`; en JavaScript se comparan en centavos con `aCentimos` (`services/saleTotals.js`).
- Tope por venta: `aplicado + sinAplicar + prestadoPendiente <= monto_total`, validado en cada ingreso, aplicación, préstamo, traslado y devolución.
- Sin aplicar, prestado y pendiente no se guardan: se calculan. Solo cuentan filas con `estado = 'vigente'`.
- Nada se borra: toda corrección es una reversión (`revertido`) o una anulación (`anulado`).
- Motivo obligatorio en reversiones y anulaciones: texto de 3 a 255 caracteres, con espacios de los lados quitados (el mismo criterio que `voidSaleSchema`).
- Cada operación corre en `prisma.transaccion`, bloquea las ventas que toca con `bloquearVenta` en orden ascendente de id, y lee los importes después del cerrojo.
- Multitenencia: toda tabla nueva lleva `empresa_id` con RLS `empresa_aislada` y claves ajenas compuestas con `(id, empresa_id)`, como `sale_payment_allocations` (migración `20261207120000_sale_payment_allocations`).
- Cualquier asesor de la empresa puede operar con cualquier cliente y venta de su empresa. No hay alcance `own` en estas operaciones.
- Los comandos que tocan BD, levantan servicios o abren el navegador requieren permiso expreso del usuario. Los commits solo se hacen si el usuario los pide.

## Review Focus

1. Devolución mayor que el pendiente después de devoluciones parciales previas. Debe rechazarse. Prueba en la tarea 2.
2. Préstamo o aplicación de saldo sobre una venta sin pendiente, o por más del sin aplicar disponible. Debe rechazarse. Prueba en la tarea 2.
3. Reversión de una devolución que no es la más reciente del préstamo. Debe rechazarse. Prueba en la tarea 4.
4. Centavos: sumar 0,1 y 0,2 no debe dar 0,30000000000000004. Prueba en la tarea 2.
5. Ventas legadas (pagos sin `ingreso_id`): no deben restar del sin aplicar ni aparecer como ingreso. Prueba en la tarea 2.

---

## Arquitectura (resumen de lo aprobado)

Tabla `cash_receipts`: `id` uuid, `empresa_id`, `cliente_id` (quien pagó o de quién sale el dinero), `venta_id` (venta que retiene el dinero como sin aplicar), `tipo` (`abono` | `devolucion_prestamo` | `traslado_saldo`), `venta_origen_id` (solo `traslado_saldo`), `prestamo_id` (solo `devolucion_prestamo` y `traslado_saldo` de devolución), `monto NUMERIC(14,2) > 0`, `metodo_pago_id`, `referencia`, `fecha`, `estado` (`vigente` | `anulado`), `anulado_at`, `anulado_por_id`, `motivo_anulacion`, `creado_por_id`, `creado_at`. `CHECK` de que `venta_origen_id` solo aparece en `traslado_saldo` y `prestamo_id` solo en devolución o traslado.

Tabla `balance_loans`: `id` int, `empresa_id`, `venta_origen_id`, `venta_destino_id` (`CHECK` de que sean distintas), `monto NUMERIC(14,2) > 0`, `pago_id` (la aplicación en la venta destino), `estado` (`vigente` | `revertido`), `revertido_at`, `revertido_por_id`, `motivo_reversion`, `creado_por_id`, `creado_at`.

Cambios en `pagos_venta`: `ingreso_id` → `cash_receipts` (nulo en legado y en préstamos), `prestamo_id` → `balance_loans` (nulo salvo la aplicación que crea un préstamo), `estado` `vigente` | `revertido` con default `vigente`. Sin backfill: el legado cuenta como aplicado y no tiene sin aplicar.

Cálculos por venta `v`:

- `aplicado(v)` = Σ `pagos_venta.monto` vigentes de `v`.
- `sinAplicar(v)` = Σ `cash_receipts` vigentes con `venta_id = v` − Σ `pagos_venta` vigentes con `ingreso_id` cuyo ingreso es de `v` − Σ `cash_receipts` vigentes con `venta_origen_id = v` − Σ `balance_loans` vigentes con `venta_origen_id = v`.
- `prestadoPendiente(v)` = Σ `balance_loans` vigentes con `venta_origen_id = v` − Σ `cash_receipts` vigentes con `prestamo_id` de esos préstamos.

Por cliente: saldo disponible = Σ `sinAplicar` de sus ventas; pendiente de recuperar = Σ `prestadoPendiente` de sus ventas.

---

## Tareas

### Tarea 1: Migración y esquema Prisma

**Files:**
- Create: `backend/prisma/migrations/20261212120000_saldos_prestamos/migration.sql`
- Modify: `backend/prisma/schema.prisma` (modelos `cash_receipts`, `balance_loans`; campos nuevos en `pagos_venta`)

**Interfaces:**
- Consumes: `pagos_venta` (`id` TEXT, `@@unique([id, empresa_id])`), `ventas` (`@@unique([id, empresa_id])`), `clientes`, `metodos_pago`, `usuarios`, `empresas`.
- Produces: tablas `cash_receipts` y `balance_loans`; `pagos_venta.ingreso_id`, `pagos_venta.prestamo_id`, `pagos_venta.estado`.

- [ ] **Paso 1: Escribir la migración** siguiendo el patrón de `20261207120000_sale_payment_allocations`: `CREATE UNIQUE INDEX` de `(id, empresa_id)` en `cash_receipts` y `balance_loans`; columnas nuevas en `pagos_venta` con defaults que no cambian filas existentes (`estado DEFAULT 'vigente'`); claves ajenas simples y compuestas con `empresa_id`; `CHECK`s de la sección de arquitectura; RLS `ENABLE` + `FORCE` + `empresa_aislada`; `REVOKE ALL ... FROM anon, authenticated`; `GRANT SELECT, INSERT, UPDATE, DELETE ... TO app_nexus` y el `GRANT` de la secuencia de `balance_loans`.
- [ ] **Paso 2: Actualizar `schema.prisma`** con los dos modelos y las columnas nuevas, con los mismos nombres de campo que la migración y `@@index([empresa_id])` en cada tabla.
- [ ] **Paso 3: Verificar** con `pnpm check:prisma` desde `backend/`. Esperado: sin errores de validación ni de esquema. Esta comprobación no toca BD.
- [ ] **Paso 4: Commit** solo si el usuario lo pide.

### Tarea 2: Aritmética pura de saldos

**Files:**
- Create: `backend/src/services/balanceMath.js`
- Create: `backend/tests/balances.js`
- Modify: `backend/package.json` (añadir `"test:balances": "node tests/balances.js"`)

**Interfaces:**
- Produces:
  - `aCents(n: number): number` redondea a centavos (`Math.round(n * 100) / 100`).
  - `sinAplicar({ recibido, aplicadoDeIngresos, trasladosSalida, prestamosSalida }): number`.
  - `prestadoPendiente({ prestado, devuelto }): number`.
  - `cabeEnTope({ aplicado, sinAplicar, prestadoPendiente, total }): boolean`.
  - `puedePrestar({ sinAplicarOrigen, monto }): boolean` y `puedeAplicarA({ pendienteVenta, sinAplicarOrigen, monto }): boolean`.
  - `puedeDevolver({ pendiente, monto }): boolean` (`monto <= pendiente`, con centavos).
  - `esLaMasReciente({ devoluciones, devolucionId }): boolean`, donde `devoluciones` es la lista vigente ordenada por `creado_at` descendente.

El implementador escribe los cuerpos: son sumas y comparaciones en centavos. Todas las comparaciones pasan por `aCents`.

- [ ] **Paso 1: Escribir `tests/balances.js`** con `node:assert/strict`. Casos, con los números de la spec:
  - Escenario 1: `sinAplicar({ recibido: 800000, aplicadoDeIngresos: 500000, trasladosSalida: 0, prestamosSalida: 0 }) === 300000`.
  - Escenario 2: tras prestar 500.000 desde A, `sinAplicar({ recibido: 800000, aplicadoDeIngresos: 0, trasladosSalida: 0, prestamosSalida: 500000 }) === 300000` y `prestadoPendiente({ prestado: 500000, devuelto: 0 }) === 500000`.
  - Escenario 3: `prestadoPendiente({ prestado: 500000, devuelto: 200000 }) === 300000`; `sinAplicar({ recibido: 1000000, aplicadoDeIngresos: 0, trasladosSalida: 0, prestamosSalida: 500000 }) === 500000`.
  - Escenario 4: tras las tres devoluciones (200.000, 100.000 y 200.000), `prestadoPendiente({ prestado: 500000, devuelto: 500000 }) === 0`.
  - Escenario 6: `puedeAplicarA({ pendienteVenta: 0, sinAplicarOrigen: 800000, monto: 1 })` es `false`.
  - Escenario 7: `puedePrestar({ sinAplicarOrigen: 800000, monto: 900000 })` es `false`.
  - Escenario 8: `puedeDevolver({ pendiente: 300000, monto: 400000 })` es `false`, y `puedeDevolver({ pendiente: 300000, monto: 300000 })` es `true`.
  - Review Focus 1: después de devolver 200.000 y 100.000 de 500.000, `puedeDevolver({ pendiente: 200000, monto: 300000 })` es `false`.
  - Review Focus 3: `esLaMasReciente` solo acepta la devolución con `creado_at` mayor.
  - Review Focus 4: `aCents(0.1 + 0.2) === 0.3`.
  - Review Focus 5: `sinAplicar` ignora pagos sin ingreso, porque solo recibe `aplicadoDeIngresos`. Un caso con legado da el mismo resultado que sin legado.
  - Tope: `cabeEnTope({ aplicado: 0, sinAplicar: 300000, prestadoPendiente: 500000, total: 1100000 })` es `true`, y con `total: 700000` es `false`.
- [ ] **Paso 2: Ejecutar** `pnpm test:balances` desde `backend/`. Esperado: FAIL porque `balanceMath.js` no existe.
- [ ] **Paso 3: Implementar** `balanceMath.js` con las firmas de arriba.
- [ ] **Paso 4: Ejecutar** `pnpm test:balances`. Esperado: PASS, sin salida de error.
- [ ] **Paso 5: Commit** solo si el usuario lo pide.

### Tarea 3: Lectura de saldos desde la base

**Files:**
- Create: `backend/src/services/balances.js`

**Interfaces:**
- Consumes: `balanceMath.js` (tarea 2); `cash_receipts`, `balance_loans`, `pagos_venta` (tarea 1).
- Produces:
  - `saldosVenta(tx, ventaId: number): Promise<{ total, aplicado, sinAplicar, prestadoPendiente, pendiente, prestamos: [...] }>`, donde `pendiente = total − aplicado`.
  - `saldosCliente(tx, clienteId: number): Promise<{ disponible, pendienteRecuperar, ventas: [...] }>`.
  - `validarTope(tx, ventaId: number, cambio?: { aplicado?, sinAplicar?, prestadoPendiente? }): Promise<void>`: lanza `BadRequestError` si el tope no cabe.

Cada cifra sale de una consulta `SUM` con `ROUND(...::numeric, 2)`, en la forma descrita en la arquitectura. Los `WHERE` filtran `estado = 'vigente'` y `deleted_at IS NULL` en la venta.

- [ ] **Paso 1: Implementar** `balances.js` con las tres funciones. Sin test sin BD: su verificación real es la tarea 8.
- [ ] **Paso 2: Verificar** con `pnpm check:prisma` y lectura del código. No ejecutar contra BD sin permiso.
- [ ] **Paso 3: Commit** solo si el usuario lo pide.

### Tarea 4: Ingresos, devoluciones en efectivo y saldo, y anulaciones

**Files:**
- Create: `backend/src/services/cashReceipts.js`

**Interfaces:**
- Consumes: `balances.js` (tarea 3), `balanceMath.js` (tarea 2), `bloquearVenta` (`services/saleTotals.js`).
- Produces:
  - `registrarIngreso(tx, { ventaId, clienteId, monto, metodoPagoId, referencia, actorId }): Promise<CashReceipt>`.
  - `registrarDevolucion(tx, { prestamoId, fuente: 'efectivo' | 'saldo', monto, metodoPagoId?, referencia?, ventaFuenteId?, actorId })`: en efectivo crea un `cash_receipts` `devolucion_prestamo` con `venta_id` = origen del préstamo; con saldo crea un `traslado_saldo` con `venta_origen_id` = `ventaFuenteId` y `venta_id` = origen del préstamo.
  - `anularIngreso(tx, { id, motivo, actorId })`: solo si no tiene `pagos_venta` vinculados ni está en un préstamo, y si `sinAplicar(venta) − monto >= 0`.
  - `revertirDevolucion(tx, { id, motivo, actorId })`: solo si es la más reciente vigente del préstamo (`esLaMasReciente`).

- [ ] **Paso 1: Implementar** las cuatro funciones. Cada una bloquea las ventas que toca, en orden de id, antes de leer. Cada una valida el tope y rechaza con `BadRequestError` (400) con el mensaje en español de la spec.
- [ ] **Paso 2: Verificar** con `pnpm check:prisma` y lectura del código. La prueba con BD llega en la tarea 8.
- [ ] **Paso 3: Commit** solo si el usuario lo pide.

### Tarea 5: Préstamos entre ventas y su reversión

**Files:**
- Create: `backend/src/services/balanceLoans.js`

**Interfaces:**
- Consumes: `balances.js`, `balanceMath.js`, `cashReceipts.js` (tarea 4), `paymentAllocations.js` (`checkAllocations`, `allocatePayment`, `loadLineBalances`).
- Produces:
  - `prestarSaldo(tx, { ventaOrigenId, ventaDestinoId, monto, allocations, actorId }): Promise<BalanceLoan>`. Crea el préstamo, la aplicación en destino (`pagos_venta` con `prestamo_id`, `monto = suma del reparto`), el reparto por servicio con `allocatePayment` y valida el tope de ambas ventas. Rechaza `ventaOrigenId === ventaDestinoId`.
  - `revertirPrestamo(tx, { id, motivo, actorId })`: solo si no tiene devoluciones vigentes. Marca el préstamo `revertido`, marca la aplicación de destino `estado = 'revertido'` (sus `sale_payment_allocations` quedan fuera de los lectores por el filtro de la tarea 7), y devuelve el monto al sin aplicar de origen.

- [ ] **Paso 1: Implementar** las dos funciones en una sola transacción cada una. `revertirPrestamo` ejecuta todo en el mismo `tx`; si algo falla, no queda nada.
- [ ] **Paso 2: Verificar** con `pnpm check:prisma` y lectura del código.
- [ ] **Paso 3: Commit** solo si el usuario lo pide.

### Tarea 6: Alta y cobro con ingreso y aplicación separados

**Files:**
- Modify: `backend/src/services/paymentAllocations.js` (`checkAllocations`: pasa de `suma === monto` a `suma <= monto`; sigue devolviendo el reparto limpio)
- Modify: `backend/src/services/sales.service.js` (`createSale` ~líneas 330-430, bloque `filasPago`; `registerPayment` ~líneas 680-760; `deletePayment` ~línea 779)
- Modify: `backend/src/schemas/sales.schema.js` (`registerPaymentSchema`: añadir `ingresoId` opcional, uuid)
- Modify: `backend/src/routes/sales.routes.js` (quitar `DELETE /:saleId/payments/:paymentId`)

**Interfaces:**
- Consumes: `cashReceipts.registrarIngreso` (tarea 4).
- Produces: `registerPayment` acepta `amount` (ingreso) y `allocations` (aplicado, suma ≤ `amount`), o `ingresoId` para aplicar sin aplicar de la misma venta. `pagos_venta.monto` = suma del reparto. Un reparto vacío sigue siendo válido solo en el legado (`allowUnallocated`).

- [ ] **Paso 1: Escribir el caso en `tests/payment-allocations.js`** de que un reparto que suma menos que el monto es válido, y que su suma queda como `monto` del pago. Ejecutar `pnpm test:payment-allocations`. Esperado: FAIL.
- [ ] **Paso 2: Relajar `checkAllocations`** a `suma <= monto` y devolver el reparto limpio. Ejecutar `pnpm test:payment-allocations`. Esperado: PASS.
- [ ] **Paso 3: Cambiar `createSale` y `registerPayment`** para crear primero el ingreso (`registrarIngreso`) por `amount` y después la aplicación por la suma del reparto, con `ingreso_id`. Ejecutar `pnpm check:prisma` y leer el diff. La prueba con BD llega en la tarea 8.
- [ ] **Paso 4: Quitar `deletePayment` y su ruta.** Borrar un abono deja de existir. La sustitución es `anularIngreso` y `revertirPrestamo` (tarea 6 expone el endpoint, ver tarea 7).
- [ ] **Paso 5: Commit** solo si el usuario lo pide.

### Tarea 7: Lectores de `pagos_venta` y endpoints nuevos

**Files:**
- Modify: `backend/src/services/saleTotals.js:120` (`recalcularVenta`: solo `estado = 'vigente'`)
- Modify: `backend/src/services/sales.service.js:565`, `:591`, `:953` (detalle, listado de abonos y reparto: solo `vigente`)
- Modify: `backend/src/services/salesList.js:133` (SQL: `AND p.estado = 'vigente'`)
- Modify: `backend/src/services/ventasCartera.js:431` (SQL: `AND p.estado = 'vigente'`)
- Modify: `backend/src/services/paymentAllocations.js` (`loadLineBalances`: solo filas de pagos vigentes)
- Create: `backend/src/schemas/balances.schema.js` (esquemas de préstamo, devolución, reversión y anulación; motivo 3 a 255)
- Create: `backend/src/controllers/balances.controller.js`
- Create: `backend/src/routes/balances.routes.js`
- Modify: `backend/src/routes/index.js` (montar `/balance-loans`, `/cash-receipts`, y `/clients/:id/saldos`, `/sales/:id/saldos`)

**Interfaces:**
- Produces endpoints:
  - `POST /api/v1/balance-loans` `{ ventaOrigenId, ventaDestinoId, monto, allocations }` → 201.
  - `POST /api/v1/balance-loans/:id/repayments` `{ monto, fuente, metodoPagoId?, referencia?, ventaFuenteId? }` → 201.
  - `POST /api/v1/balance-loans/:id/revert` `{ motivo }` → 200.
  - `POST /api/v1/cash-receipts/:id/anular` `{ motivo }` → 200.
  - `POST /api/v1/cash-receipts/:id/revert` `{ motivo }` → 200 (devolución más reciente).
  - `GET /api/v1/clients/:id/saldos` y `GET /api/v1/sales/:id/saldos` → 200 con `data` de `balances.js`.

Permisos: `authorize('sales', 'edit')` para escrituras y `authorize('sales', 'view')` para lecturas, igual que los pagos. Respuestas mínimas según `utils/respuestaMinima.js`.

- [ ] **Paso 1: Añadir al test de la tarea 2** el parseo de los esquemas: un motivo de 2 caracteres falla; uno de 3 con espacios de los lados pasa, después de `trim`.
- [ ] **Paso 2: Ejecutar** `pnpm test:balances`. Esperado: FAIL hasta crear el esquema.
- [ ] **Paso 3: Implementar** los esquemas, controlador, rutas y filtros de lectura. Ejecutar `pnpm test:balances` y `pnpm check:prisma`. Esperado: PASS.
- [ ] **Paso 4: Commit** solo si el usuario lo pide.

### Tarea 8: Pruebas con base de datos

**Files:**
- Create: `backend/tests/prestamos-api.js`
- Modify: `backend/tests/revision-039-api.js`, `backend/tests/sale-correction-api.js` (cambian los supuestos de abono borrado)
- Modify: `backend/package.json` (`"test:prestamos-api": "node tests/prestamos-api.js"`)

- [ ] **Paso 1: Escribir `tests/prestamos-api.js`** con los escenarios 1 a 12 de la spec sobre la API: préstamo, devoluciones parciales y completa, devolución más de lo pendiente (400), reversión con devoluciones (409 hasta revertirlas), anulación de ingreso usado (409), dos préstamos simultáneos sobre el mismo saldo (solo uno pasa), y que la devolución no genera un abono en la venta de quien devuelve.
- [ ] **Paso 2: Ejecutar** `pnpm test:prestamos-api`. **Requiere permiso expreso del usuario** (BD local en Docker). Sin permiso, no se ejecuta; se deja anotado en `tasks.md`.
- [ ] **Paso 3: Ajustar** `test:revision-039` y `test:correccion-venta-api` a la nueva forma de borrar. Mismo requisito de permiso.
- [ ] **Paso 4: Commit** solo si el usuario lo pide.

### Tarea 9: Frontend

**Files:**
- Create: `frontend/src/components/sales/balances/SaleBalancePanel.tsx` (recibido, aplicado, sin aplicar, prestado pendiente de la venta)
- Create: `frontend/src/components/clients/ClientBalancePanel.tsx` (disponible y pendiente de recuperar, por venta)
- Create: `frontend/src/components/sales/balances/LoanDialog.tsx`, `RepaymentDialog.tsx`, `ReversalDialog.tsx` (motivo obligatorio y advertencia antes de confirmar)
- Modify: `frontend/src/components/sales/payments/PaymentAllocationEditor.tsx` (aviso «Sin aplicar: $X» en vez de bloquear cuando el reparto suma menos)
- Modify: `frontend/src/components/sales/SalePaymentsModal.tsx`, `frontend/src/components/sales/credit/CollectPaymentDialog.tsx`, asistente de venta (`frontend/src/components/sales/wizard/`) para usar el ingreso con aplicación parcial, y quitar el botón de borrar abono
- Modify: `frontend/src/components/sales/payments/usePaymentLines.ts`, `frontend/src/components/sales/wizard/allocationLines.ts` (la validación de reparto completo pasa a advertencia)
- Modify: `frontend/tests/payment-allocation-rules.cjs` (el reparto parcial ya no es error)

**Interfaces:**
- Consumes: endpoints de la tarea 7.
- Produces: no hay API nueva; los componentes consumen `saldosVenta` y `saldosCliente`.

- [ ] **Paso 1: Actualizar `tests/payment-allocation-rules.cjs`** para el reparto parcial como advertencia. Ejecutar `pnpm test:payment-allocation-rules` desde `frontend/`. Esperado: FAIL.
- [ ] **Paso 2: Implementar** los componentes y cambios. Ejecutar `pnpm test:payment-allocation-rules` y `pnpm build`. Esperado: PASS en ambos.
- [ ] **Paso 3: Commit** solo si el usuario lo pide.

### Tarea 10: Verificación con permiso y documentación

**Files:**
- Modify: `docs/specs/071-saldos-prestamos-y-devoluciones/tasks.md` (marcar tareas)
- Modify: `docs/architecture/ventas.md`, `docs/architecture/dinero-e-iva.md`

- [ ] **Paso 1: Con permiso expreso**, aplicar la migración en local (`prisma migrate deploy` en local) y correr `test:balances`, `test:payment-allocations`, `test:payment-allocation-rules`, `test:revision-039`, `test:correccion-venta-api`, `test:prestamos-api`, `test:aislamiento` y `test:aislamiento-api`. Esperado: todas en PASS; cualquier fallo se reporta tal cual.
- [ ] **Paso 2: Revisión en pantalla** con el usuario, los escenarios 1 a 12 de la spec.
- [ ] **Paso 3: Actualizar la documentación viva** en `docs/architecture/`.
- [ ] **Paso 4: Producción** solo con orden expresa del usuario, para cada paso. Nunca por cuenta propia.

---

## Decisiones tomadas en este plan

- Las cuatro decisiones abiertas de `plan.md` previo se toman con la propuesta: el sin aplicar es de la venta; `NUMERIC(14,2)` en tablas nuevas; se permite prestar entre ventas del mismo cliente; sin backfill del legado. Si el usuario quiere otra cosa, se ajusta antes de la tarea 1.
- El motivo de reversión y anulación usa el criterio de `voidSaleSchema`: 3 a 255 caracteres.
- Los commits no se hacen sin petición del usuario, por la regla del proyecto.
