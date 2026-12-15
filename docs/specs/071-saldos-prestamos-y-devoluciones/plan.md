# Plan de implementación — Spec 071 (saldos, préstamos entre ventas y devoluciones)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (ejecución en esta sesión, sin subagentes salvo que el usuario lo pida). Los pasos usan checkbox (`- [ ]`) para seguimiento. El estado de cada tarea se refleja también en `tasks.md`.

**Goal:** separar ingreso, aplicación y préstamo de dinero entre ventas, con devoluciones, reversiones y anulaciones que no borran nada.

**Architecture:** `pagos_venta` sigue siendo lo aplicado a servicios; el dinero recibido y no aplicado vive en `cash_receipts`; los préstamos entre ventas viven en `balance_loans`. Los cálculos de saldo, tope y validación viven en funciones almacenadas de PostgreSQL dentro de la migración; el backend solo las llama dentro de la transacción.

**Tech Stack:** PostgreSQL (funciones `plpgsql`, RLS), Prisma 6 y Express 5 (backend, JavaScript CommonJS); React 19, TypeScript y Tailwind (frontend); pruebas como scripts de Node con `node:assert/strict`, sin framework.

**Spec:** [spec.md](spec.md) (reglas de negocio, aprobadas el 2026-12-12). Este plan sigue sus reglas y no las cambia.

## Global Constraints

- Los cálculos de dinero (sin aplicar, prestado pendiente, pendiente de venta, saldo de cliente, topes y validaciones de cada operación) se hacen en la base, con funciones almacenadas de la migración. El backend no repite esa aritmética en JavaScript; si otro cálculo es más seguro o correcto en la base, también va a la base.
- Si la normalización de los datos exige otra base de datos, se crea. Eso se decide cuando aparezca la necesidad concreta, se registra en la spec y en `tasks.md`, y su plan propio cubre cómo se conecta, cómo se mantiene la atomicidad entre dos bases y cómo se aplica la RLS.
- Montos con dos decimales. Las columnas nuevas son `NUMERIC(14,2)`; las funciones redondean con `ROUND(..., 2)`.
- Tope por venta: `aplicado + sinAplicar + prestadoPendiente <= monto_total`, validado en cada ingreso, aplicación, préstamo, traslado y devolución.
- Sin aplicar, prestado y pendiente no se guardan: se calculan. Solo cuentan filas con `estado = 'vigente'`.
- Nada se borra: toda corrección es una reversión (`revertido`) o una anulación (`anulado`).
- Motivo obligatorio en reversiones y anulaciones: texto de 3 a 255 caracteres, con espacios de los lados quitados (el mismo criterio que `voidSaleSchema`).
- Cada operación corre en `prisma.transaccion`, bloquea las ventas que toca con `bloquearVenta` en orden ascendente de id, y llama a las funciones después del cerrojo.
- Errores de dinero: las funciones lanzan `RAISE EXCEPTION` con un SQLSTATE de la clase `SA` (`SA400` para reglas de negocio, `SA409` para conflictos de estado). El backend traduce esos códigos a 400 y 409 con el mensaje de la base.
- Multitenencia: toda tabla nueva lleva `empresa_id` con RLS `empresa_aislada` y claves ajenas compuestas con `(id, empresa_id)`, como `sale_payment_allocations` (migración `20261207120000_sale_payment_allocations`). Las funciones son `SECURITY INVOKER`, para que la RLS se aplique.
- Cualquier asesor de la empresa puede operar con cualquier cliente y venta de su empresa. No hay alcance `own` en estas operaciones.
- Los comandos que tocan BD, levantan servicios o abren el navegador requieren permiso expreso del usuario. Los commits solo se hacen si el usuario los pide.

## Review Focus

1. Devolución mayor que el pendiente después de devoluciones parciales previas. Debe rechazarse con `SA400`. Prueba en la tarea 2.
2. Préstamo o aplicación de saldo sobre una venta sin pendiente, o por más del sin aplicar disponible. Debe rechazarse con `SA400`. Prueba en la tarea 2.
3. Reversión de una devolución que no es la más reciente del préstamo. Debe rechazarse con `SA409`. Prueba en la tarea 4.
4. Centavos: `0,1 + 0,2` en la base debe dar exactamente `0.30`. Prueba en la tarea 2.
5. Ventas legadas (pagos sin `ingreso_id`): no deben restar del sin aplicar ni aparecer como ingreso. Prueba en la tarea 2.

---

## Arquitectura (resumen de lo aprobado)

Tabla `cash_receipts`: `id` uuid, `empresa_id`, `cliente_id` (quien pagó o de quién sale el dinero), `venta_id` (venta que retiene el dinero como sin aplicar), `tipo` (`abono` | `devolucion_prestamo` | `traslado_saldo`), `venta_origen_id` (solo `traslado_saldo`), `prestamo_id` (solo `devolucion_prestamo` y `traslado_saldo` de devolución), `monto NUMERIC(14,2) > 0`, `metodo_pago_id`, `referencia`, `fecha`, `estado` (`vigente` | `anulado`), `anulado_at`, `anulado_por_id`, `motivo_anulacion`, `creado_por_id`, `creado_at`. `CHECK` de que `venta_origen_id` solo aparece en `traslado_saldo` y `prestamo_id` solo en devolución o traslado.

Tabla `balance_loans`: `id` int, `empresa_id`, `venta_origen_id`, `venta_destino_id` (`CHECK` de que sean distintas), `monto NUMERIC(14,2) > 0`, `pago_id` (la aplicación en la venta destino), `estado` (`vigente` | `revertido`), `revertido_at`, `revertido_por_id`, `motivo_reversion`, `creado_por_id`, `creado_at`.

Cambios en `pagos_venta`: `ingreso_id` → `cash_receipts` (nulo en legado y en préstamos), `prestamo_id` → `balance_loans` (nulo salvo la aplicación que crea un préstamo), `estado` `vigente` | `revertido` con default `vigente`. Sin backfill: el legado cuenta como aplicado y no tiene sin aplicar.

Funciones almacenadas (en la migración):

- `saldos_venta(p_venta int) RETURNS TABLE(total, aplicado, sin_aplicar, prestado_pendiente, pendiente)`: cada cifra es una suma de filas vigentes, redondeada a dos decimales. `pendiente = total − aplicado`.
- `saldos_cliente(p_cliente int) RETURNS TABLE(disponible, pendiente_recuperar)`: suma de las cifras de sus ventas.
- `validar_tope_venta(p_venta int)`: `RAISE EXCEPTION` `SA400` si `aplicado + sin_aplicar + prestado_pendiente > total`.
- `validar_prestamo(p_origen int, p_destino int, p_monto numeric)`: rechaza origen = destino, monto > sin aplicar de origen, pendiente de destino = 0 o monto > pendiente de destino.
- `validar_devolucion(p_prestamo int, p_monto numeric)`: rechaza monto > pendiente del préstamo (original − devuelto vigente).
- `validar_anulacion_ingreso(p_ingreso uuid)`: rechaza si tiene aplicaciones o préstamos vinculados, o si `sin_aplicar − monto < 0`.
- `es_devolucion_mas_reciente(p_devolucion uuid) RETURNS boolean`.

Las funciones leen con `estado = 'vigente'` y `deleted_at IS NULL`.

Por cliente: saldo disponible = Σ `sin_aplicar` de sus ventas; pendiente de recuperar = Σ `prestado_pendiente` de sus ventas.

---

## Tareas

### Tarea 1: Migración, esquema Prisma y funciones almacenadas

**Files:**
- Create: `backend/prisma/migrations/20261212120000_saldos_prestamos/migration.sql` (tablas, columnas, RLS, grants y funciones)
- Modify: `backend/prisma/schema.prisma` (modelos `cash_receipts`, `balance_loans`; campos nuevos en `pagos_venta`)

**Interfaces:**
- Consumes: `pagos_venta` (`id` TEXT, `@@unique([id, empresa_id])`), `ventas` (`@@unique([id, empresa_id])`), `clientes`, `metodos_pago`, `usuarios`, `empresas`.
- Produces: tablas `cash_receipts` y `balance_loans`; `pagos_venta.ingreso_id`, `pagos_venta.prestamo_id`, `pagos_venta.estado`; las funciones de la arquitectura con esos nombres y firmas.

- [ ] **Paso 1: Escribir la migración** siguiendo el patrón de `20261207120000_sale_payment_allocations`: índices únicos `(id, empresa_id)`; columnas nuevas en `pagos_venta` con defaults que no cambian filas existentes; claves ajenas simples y compuestas; `CHECK`s de la arquitectura; RLS `ENABLE` + `FORCE` + `empresa_aislada`; `REVOKE ALL ... FROM anon, authenticated`; `GRANT` a `app_nexus` de las tablas y de sus secuencias; y, al final, las funciones de la lista (`CREATE OR REPLACE FUNCTION ... LANGUAGE plpgsql STABLE` para lectura, `VOLATILE` para validaciones que lanzan).
- [ ] **Paso 2: Actualizar `schema.prisma`** con los dos modelos y las columnas nuevas, con los mismos nombres de campo que la migración y `@@index([empresa_id])` en cada tabla.
- [ ] **Paso 3: Verificar** con `pnpm check:prisma` desde `backend/`. Esperado: sin errores de validación de esquema. Esta comprobación no toca BD.
- [ ] **Paso 4: Commit** solo si el usuario lo pide.

### Tarea 2: Pruebas de las funciones de saldo contra la base

**Files:**
- Create: `backend/tests/balances.js` (pruebas de las funciones, con la BD local)
- Modify: `backend/package.json` (añadir `"test:balances": "node tests/balances.js"`)

**Interfaces:**
- Consumes: las funciones de la tarea 1.
- Produces: el script `test:balances`, que siembra una empresa de prueba y llama a las funciones.

- [ ] **Paso 1: Escribir `tests/balances.js`** con `node:assert/strict`. Cada caso siembra su venta y sus filas en la BD local y comprueba el resultado de `saldos_venta`, `saldos_cliente`, `validar_*` y `es_devolucion_mas_reciente`. Casos, con los números de la spec:
  - Escenario 1: venta de 1.100.000 con ingreso de 800.000 y aplicación de 500.000 → `sin_aplicar = 300000`, `pendiente = 600000`.
  - Escenario 2: préstamo de 500.000 desde A → `sin_aplicar = 300000`, `prestado_pendiente = 500000`; B recibe aplicado 500.000.
  - Escenario 3: devolución de 200.000 → `prestado_pendiente = 300000`, `sin_aplicar = 500000`.
  - Escenario 4: devoluciones hasta completar 500.000 → `prestado_pendiente = 0`.
  - Escenario 6: `validar_prestamo` o `validar_tope_venta` con pendiente 0 → `SA400`.
  - Escenario 7: préstamo de 900.000 con sin aplicar de 800.000 → `SA400`.
  - Escenario 8: devolución de 400.000 con pendiente 300.000 → `SA400`; de 300.000 → pasa.
  - Review Focus 1: tras devolver 200.000 y 100.000 de 500.000, devolver 300.000 → pasa; 300.001 → `SA400`.
  - Review Focus 3: con dos devoluciones, revertir la antigua → `SA409`.
  - Review Focus 4: sumar `0.1 + 0.2` en la base da `0.30`.
  - Review Focus 5: una venta con pago legado (sin `ingreso_id`) tiene `sin_aplicar = 0`.
  - Tope: venta de 700.000 con sin aplicar 300.000 y prestado 500.000 → `validar_tope_venta` lanza `SA400`.
- [ ] **Paso 2: Ejecutar** `pnpm test:balances`. **Requiere permiso expreso** (BD local en Docker). Sin permiso, no se ejecuta; queda anotado en `tasks.md`. Esperado con la tarea 1 aplicada: PASS.
- [ ] **Paso 3: Commit** solo si el usuario lo pide.

### Tarea 3: Envoltorios del backend sobre las funciones

**Files:**
- Create: `backend/src/services/balances.js`

**Interfaces:**
- Consumes: funciones de la tarea 1, vía `tx.$queryRaw`.
- Produces:
  - `saldosVenta(tx, ventaId: number): Promise<{ total, aplicado, sinAplicar, prestadoPendiente, pendiente }>`.
  - `saldosCliente(tx, clienteId: number): Promise<{ disponible, pendienteRecuperar }>`.
  - `validarTope(tx, ventaId: number): Promise<void>`: llama a `validar_tope_venta`.

Cada función es una sola llamada a la base. El backend no suma ni compara importes en JavaScript.

- [ ] **Paso 1: Implementar** las tres funciones. Traducir `SA400` a `BadRequestError` (400) y `SA409` a `ConflictError` (409), con el mensaje de la base, en `errors/AppError.js` o en `balances.js`.
- [ ] **Paso 2: Verificar** con `pnpm check:prisma` y lectura del código. La prueba real llega con la tarea 2.
- [ ] **Paso 3: Commit** solo si el usuario lo pide.

### Tarea 4: Ingresos, devoluciones en efectivo y saldo, anulaciones y reversión de devoluciones

**Files:**
- Create: `backend/src/services/cashReceipts.js`

**Interfaces:**
- Consumes: `balances.js` (tarea 3), `bloquearVenta` (`services/saleTotals.js`).
- Produces:
  - `registrarIngreso(tx, { ventaId, clienteId, monto, metodoPagoId, referencia, actorId }): Promise<CashReceipt>`.
  - `registrarDevolucion(tx, { prestamoId, fuente: 'efectivo' | 'saldo', monto, metodoPagoId?, referencia?, ventaFuenteId?, actorId })`: en efectivo, un `cash_receipts` `devolucion_prestamo` con `venta_id` = origen del préstamo; con saldo, un `traslado_saldo` con `venta_origen_id = ventaFuenteId` y `venta_id` = origen del préstamo. Llama a `validar_devolucion` antes de insertar.
  - `anularIngreso(tx, { id, motivo, actorId })`: llama a `validar_anulacion_ingreso`, marca `anulado`.
  - `revertirDevolucion(tx, { id, motivo, actorId })`: llama a `es_devolucion_mas_reciente` y marca `anulado`.

- [ ] **Paso 1: Implementar** las cuatro funciones. Cada una bloquea las ventas que toca, en orden de id, antes de llamar a la base. Después de insertar, llama a `validar_tope_venta`, para que el tope se cumpla con la fila nueva ya visible.
- [ ] **Paso 2: Verificar** con `pnpm check:prisma` y lectura del código. La prueba con BD llega en la tarea 8.
- [ ] **Paso 3: Commit** solo si el usuario lo pide.

### Tarea 5: Préstamos entre ventas y su reversión

**Files:**
- Create: `backend/src/services/balanceLoans.js`

**Interfaces:**
- Consumes: `balances.js`, `cashReceipts.js` (tarea 4), `paymentAllocations.js` (`checkAllocations`, `allocatePayment`, `loadLineBalances`).
- Produces:
  - `prestarSaldo(tx, { ventaOrigenId, ventaDestinoId, monto, allocations, actorId }): Promise<BalanceLoan>`. Llama a `validar_prestamo`, crea el préstamo, crea la aplicación en destino (`pagos_venta` con `prestamo_id`, `monto` = suma del reparto), reparte con `allocatePayment` y valida el tope de ambas ventas.
  - `revertirPrestamo(tx, { id, motivo, actorId })`: rechaza con `SA409` si tiene devoluciones vigentes. Marca el préstamo `revertido` y la aplicación de destino `estado = 'revertido'`; sus `sale_payment_allocations` quedan fuera de los lectores por el filtro de la tarea 7.

- [ ] **Paso 1: Implementar** las dos funciones en una sola transacción cada una. Si algo falla, no queda nada.
- [ ] **Paso 2: Verificar** con `pnpm check:prisma` y lectura del código.
- [ ] **Paso 3: Commit** solo si el usuario lo pide.

### Tarea 6: Alta y cobro con ingreso y aplicación separados

**Files:**
- Modify: `backend/src/services/paymentAllocations.js` (`checkAllocations`: pasa de `suma === monto` a `suma <= monto`; sigue devolviendo el reparto limpio)
- Modify: `backend/src/services/sales.service.js` (`createSale`, bloque `filasPago` ~líneas 330-430; `registerPayment` ~líneas 680-760; `deletePayment` ~línea 779)
- Modify: `backend/src/schemas/sales.schema.js` (`registerPaymentSchema`: `ingresoId` opcional, uuid)
- Modify: `backend/src/routes/sales.routes.js` (quitar `DELETE /:saleId/payments/:paymentId`)

**Interfaces:**
- Consumes: `cashReceipts.registrarIngreso` (tarea 4).
- Produces: `registerPayment` acepta `amount` (ingreso) y `allocations` (aplicado, suma ≤ `amount`), o `ingresoId` para aplicar sin aplicar de la misma venta. `pagos_venta.monto` = suma del reparto. Un reparto vacío sigue siendo válido solo en el legado (`allowUnallocated`).

- [ ] **Paso 1: Escribir el caso en `tests/payment-allocations.js`** de que un reparto que suma menos que el monto es válido. Ejecutar `pnpm test:payment-allocations` desde `backend/`. Esperado: FAIL.
- [ ] **Paso 2: Relajar `checkAllocations`** a `suma <= monto` y devolver el reparto limpio. Ejecutar `pnpm test:payment-allocations`. Esperado: PASS.
- [ ] **Paso 3: Cambiar `createSale` y `registerPayment`** para crear primero el ingreso (`registrarIngreso`) por `amount` y después la aplicación por la suma del reparto, con `ingreso_id`. Ejecutar `pnpm check:prisma` y leer el diff.
- [ ] **Paso 4: Quitar `deletePayment` y su ruta.** Borrar un abono deja de existir; la sustitución son `anularIngreso` y `revertirPrestamo` (tarea 7 expone los endpoints).
- [ ] **Paso 5: Commit** solo si el usuario lo pide.

### Tarea 7: Lectores de `pagos_venta` y endpoints nuevos

**Files:**
- Modify: `backend/src/services/saleTotals.js:120` (`recalcularVenta`: solo `estado = 'vigente'`)
- Modify: `backend/src/services/sales.service.js:565`, `:591`, `:953` (detalle, listado de abonos y reparto: solo `vigente`)
- Modify: `backend/src/services/salesList.js:133` (SQL: `AND p.estado = 'vigente'`)
- Modify: `backend/src/services/ventasCartera.js:431` (SQL: `AND p.estado = 'vigente'`)
- Modify: `backend/src/services/paymentAllocations.js` (`loadLineBalances`: solo pagos vigentes)
- Create: `backend/src/schemas/balances.schema.js` (esquemas de préstamo, devolución, reversión y anulación; motivo 3 a 255)
- Create: `backend/src/controllers/balances.controller.js`
- Create: `backend/src/routes/balances.routes.js`
- Modify: `backend/src/routes/index.js` (montar `/balance-loans`, `/cash-receipts`, y `/clients/:id/saldos`, `/sales/:id/saldos`)
- Create: `backend/tests/balances-schemas.js` (sin BD: esquemas)
- Modify: `backend/package.json` (`"test:balances-schemas": "node tests/balances-schemas.js"`)

**Interfaces:**
- Produces endpoints:
  - `POST /api/v1/balance-loans` `{ ventaOrigenId, ventaDestinoId, monto, allocations }` → 201.
  - `POST /api/v1/balance-loans/:id/repayments` `{ monto, fuente, metodoPagoId?, referencia?, ventaFuenteId? }` → 201.
  - `POST /api/v1/balance-loans/:id/revert` `{ motivo }` → 200.
  - `POST /api/v1/cash-receipts/:id/anular` `{ motivo }` → 200.
  - `POST /api/v1/cash-receipts/:id/revert` `{ motivo }` → 200 (devolución más reciente).
  - `GET /api/v1/clients/:id/saldos` y `GET /api/v1/sales/:id/saldos` → 200 con `data` de `balances.js`.

Permisos: `authorize('sales', 'edit')` para escrituras y `authorize('sales', 'view')` para lecturas, igual que los pagos. Respuestas mínimas según `utils/respuestaMinima.js`.

- [ ] **Paso 1: Escribir `tests/balances-schemas.js`** (sin BD): un motivo de 2 caracteres falla; uno de 3 con espacios de los lados pasa, después de `trim`; `fuente` solo acepta `efectivo` o `saldo`; `ventaFuenteId` es obligatorio cuando `fuente` es `saldo`.
- [ ] **Paso 2: Ejecutar** `pnpm test:balances-schemas` desde `backend/`. Esperado: FAIL hasta crear el esquema.
- [ ] **Paso 3: Implementar** los esquemas, controlador, rutas, filtros de lectura y el mapeo de `SA400`/`SA409`. Ejecutar `pnpm test:balances-schemas` y `pnpm check:prisma`. Esperado: PASS.
- [ ] **Paso 4: Commit** solo si el usuario lo pide.

### Tarea 8: Pruebas de API con base de datos

**Files:**
- Create: `backend/tests/prestamos-api.js`
- Modify: `backend/tests/revision-039-api.js`, `backend/tests/sale-correction-api.js` (cambian los supuestos de abono borrado)
- Modify: `backend/package.json` (`"test:prestamos-api": "node tests/prestamos-api.js"`)

- [ ] **Paso 1: Escribir `tests/prestamos-api.js`** con los escenarios 1 a 12 de la spec sobre la API: préstamo, devoluciones parciales y completa, devolución de más (400), reversión con devoluciones (409 hasta revertirlas), anulación de ingreso usado (409), dos préstamos simultáneos sobre el mismo saldo (solo uno pasa), y que la devolución no genera un abono en la venta de quien devuelve.
- [ ] **Paso 2: Ejecutar** `pnpm test:prestamos-api`. **Requiere permiso expreso** (BD local en Docker).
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
- Produces: ningún endpoint nuevo; los componentes consumen las respuestas de `saldos_venta` y `saldos_cliente` expuestas por `balances.js`.

- [ ] **Paso 1: Actualizar `tests/payment-allocation-rules.cjs`** para el reparto parcial como advertencia. Ejecutar `pnpm test:payment-allocation-rules` desde `frontend/`. Esperado: FAIL.
- [ ] **Paso 2: Implementar** los componentes y cambios. Ejecutar `pnpm test:payment-allocation-rules` y `pnpm build`. Esperado: PASS en ambos.
- [ ] **Paso 3: Commit** solo si el usuario lo pide.

### Tarea 10: Verificación con permiso y documentación

**Files:**
- Modify: `docs/specs/071-saldos-prestamos-y-devoluciones/tasks.md` (marcar tareas)
- Modify: `docs/architecture/ventas.md`, `docs/architecture/dinero-e-iva.md`

- [ ] **Paso 1: Con permiso expreso**, aplicar la migración en local (`prisma migrate deploy` en local) y correr `test:balances`, `test:balances-schemas`, `test:payment-allocations`, `test:payment-allocation-rules`, `test:revision-039`, `test:correccion-venta-api`, `test:prestamos-api`, `test:aislamiento` y `test:aislamiento-api`. Esperado: todas en PASS; cualquier fallo se reporta tal cual.
- [ ] **Paso 2: Revisión en pantalla** con el usuario, los escenarios 1 a 12 de la spec.
- [ ] **Paso 3: Actualizar la documentación viva** en `docs/architecture/`.
- [ ] **Paso 4: Producción** solo con orden expresa del usuario, para cada paso. Nunca por cuenta propia.

---

## Cambio del 2026-12-15: préstamo desde la T.A (tareas 11 a 15)

Reglas en `spec.md` («Orden para cubrir a un proveedor», «Prestar de la T.A» y las decisiones y suposiciones del 2026-12-15). Las tareas 1 a 9 ya están implementadas; esto se suma con una migración nueva, sin editar las aplicadas.

### Tarea 11: Migración del préstamo de la T.A

**Files:**
- Create: `backend/prisma/migrations/20261215120000_prestamo_ta/migration.sql`
- Modify: `backend/prisma/schema.prisma` (`balance_loans.origen`, `venta_origen_id` opcional)

- [ ] **Paso 1:** `balance_loans.origen TEXT NOT NULL DEFAULT 'venta'` con `CHECK (origen IN ('venta', 'ta'))`; `venta_origen_id` pasa a admitir nulo; `balance_loans_ventas_distintas_check` se reemplaza por `(origen = 'venta' AND venta_origen_id IS NOT NULL AND venta_origen_id <> venta_destino_id) OR (origen = 'ta' AND venta_origen_id IS NULL)`. Las filas existentes quedan como `venta`.
- [ ] **Paso 2:** `app_ta_disponible_venta(p_venta)`: `ROUND(ta_total − Σ préstamos 'ta' vigentes a la venta + Σ sus devoluciones vigentes, 2)`, nunca menor que 0.
- [ ] **Paso 3:** `app_validar_prestamo_ta(p_venta, p_monto, p_parte_proveedor)`: `SA400` si el monto supera la T.A disponible, el pendiente de la venta, o si el reparto lleva parte a la agencia. `app_validar_prestamo` (origen venta) suma `SA400` si `app_ta_disponible_venta(destino) > 0` («primero se presta de la T.A»).
- [ ] **Paso 4:** `app_saldos_venta`: las devoluciones de un préstamo `ta` (sus `cash_receipts` llevan `venta_id` = la venta destino, porque la columna es obligatoria) no suman en `recibido` ni en `sin_aplicar`; `prestado_pendiente` sigue siendo solo de préstamos `venta` en los que la venta es origen. El estado `prestamo` de la venta destino (migración `20261212130000`) también cubre lo pendiente con la T.A.
- [ ] **Paso 5:** `pnpm check:prisma`.

### Tarea 12: Backend

- [ ] `balanceLoans.js::prestarSaldo` recibe `origen: 'venta' | 'ta'`; con `ta` no hay `ventaOrigenId`, bloquea solo la venta destino y llama a `app_validar_prestamo_ta`. `cashReceipts.js::registrarDevolucion` y `revertirDevolucion` aceptan préstamos `ta`. `balances.schema.js`: `origen` obligatorio y `ventaOrigenId` solo con `venta`. `GET /sales/:id/saldos` suma `taDisponible`.

### Tarea 13: Pruebas

- [ ] `tests/balances.js` y `tests/prestamos-api.js`: préstamo de la T.A dentro del tope y por encima (`SA400`); préstamo entre ventas bloqueado con T.A disponible y permitido con la T.A agotada; reparto con parte a la agencia rechazado; devolución que repone la T.A sin crear sin aplicar; reversión; aislamiento entre agencias. Con BD local: **requiere permiso expreso**.

### Tarea 14: Frontend

- [ ] `LoanDialog.tsx`: «De dónde sale», con «T.A de la venta» por defecto y su disponible; «Otra venta» deshabilitada, con el motivo, mientras haya T.A disponible. El reparto del préstamo de la T.A solo muestra la parte al proveedor (y «Pagar a», de la 072). `RepaymentDialog.tsx` muestra «Origen: T.A». `SaleBalancePanel.tsx` muestra la T.A disponible. `pnpm build`.

### Tarea 15: Spec 072

- [ ] `paymentResponse` (`sales.service.js`): `source` suma `prestamo_ta` y `PaymentList.tsx` lo muestra como «Préstamo de la T.A». Ver `072-pagos-por-proveedor/tasks.md`.

---

## Decisiones tomadas en este plan

- Las cuatro decisiones abiertas de la versión anterior se toman con la propuesta: el sin aplicar es de la venta; `NUMERIC(14,2)` en tablas nuevas; se permite prestar entre ventas del mismo cliente; sin backfill del legado.
- Los cálculos de dinero van a funciones almacenadas de PostgreSQL. Consecuencia: `test:balances` necesita la BD local y ya no es una prueba sin base de datos. Las pruebas sin base quedan solo para los esquemas.
- Si la normalización exige otra base de datos, se crea, pero solo cuando aparezca una necesidad concreta. Entonces se escribe su propio plan, porque entre dos bases la atomicidad no la da una sola transacción.
- El motivo de reversión y anulación usa el criterio de `voidSaleSchema`: 3 a 255 caracteres.
- Los commits no se hacen sin petición del usuario, por la regla del proyecto.
