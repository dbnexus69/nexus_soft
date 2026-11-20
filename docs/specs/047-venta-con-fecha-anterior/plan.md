# Registrar una venta con fecha anterior (spec 047)

## Context

Se van a pasar al sistema ventas de meses anteriores (carga histórica), una a una, por el asistente de Nueva Venta. Cada una debe contar en el mes en que ocurrió —listado, filtros por fecha, dashboard, ventas recientes y cartera— y no en el día de la carga. Hoy una venta tiene una sola fecha, `ventas.creado_at`, que pone la base al insertarla (`@default(now())`), y nada permite elegirla. Los abonos tampoco: `pagos_venta.fecha_pago` es siempre el momento del registro.

## Diseño (decisiones del usuario y propuestas aceptadas)

- **Permiso sí/no** «Ventas › Registrar con fecha anterior» (`sales.backdate`). Admin y superadmin lo tienen; asesor y freelancer no, por defecto. En la matriz es una subfila bajo Ventas (`extraActions`, como `sales.correct`), de tipo casilla.
- **Solo al crear la venta**, en el asistente: campo «Fecha de la venta», visible solo con el permiso. Sin el permiso, todo sigue igual (fecha de hoy).
- **Solo días pasados o de hoy** (día de Bogotá), sin límite hacia atrás. Hoy (o sin campo) = comportamiento actual.
- **Abonos:** con fecha anterior, cada abono toma por defecto la fecha de la venta y es editable por abono, entre la fecha de la venta y hoy.
- **Los seis campos con mínimo «hoy»** (visa, pasaporte, migración, mascota, fecha límite del crédito) **no cambian**: decisión del usuario.
- **Registro de la carga real:** la venta guarda cuándo se cargó de verdad y quién le puso la fecha anterior; se ve en el detalle.
- **Efectos aceptados:** los vuelos de tiquetes antiguos aparecen en vuelos y check-in como pendientes; el número de venta sigue el orden de carga.

## Enfoque elegido: A

La fecha elegida va en `ventas.creado_at`; todo lo que ya lo lee (listado `salesList.js`, `stats.service.js`, `ventasCartera.js`, cabecera `_saleHeader`) la sigue sin cambios. Columnas nuevas para no perder el momento real: `registrada_at` y `fecha_ajustada_por_id`. Descartados: B (columna `fecha_venta` y cambiar cada informe: más cambios y riesgo de olvidar una consulta) y una tabla aparte (mismo riesgo, sin ventaja).

## Implementación

0. **Documentación de la spec** (tras aprobar): `docs/specs/047-venta-con-fecha-anterior/` con `spec.md` (este diseño), `plan.md` y `tasks.md`.

1. **Permiso `sales.backdate`** (sí/no, no está en `SCOPED_ACTIONS`). Puntos sincronizados (`.claude/rules/security.md`):
   - `backend/src/services/roles.service.js`: `MODULE_ACTIONS.sales` + `'backdate'`, `ETIQUETAS_ACCION.backdate = 'Registrar con fecha anterior'`, `DEFAULT_ROLE_VALUES` (admin/superadmin `'true'`, asesor/freelancer `'false'`). `getSchema()` ya la da en `extraActions` (no está en `ORDEN_ACCIONES`). Ajustar el comentario de `MODULE_ACTIONS`: `backdate` no se exige con `authorize(...)` en una ruta, se lee en el servicio.
   - `backend/src/middleware/authorize.js`: `ADMIN_PERMISSIONS.sales.backdate = true`, `ROLE_DEFAULT_PERMISSIONS.{asesor,freelancer}.sales.backdate = false`.
   - `frontend/src/types/index.tsx`: `RolePermissions.sales.backdate: boolean` y los `DEFAULT_*_PERMISSIONS`. `PermissionsGrid.tsx` ya pinta una acción extra `boolean` como casilla.

2. **Migración** `backend/prisma/migrations/<fecha>_venta_con_fecha_anterior/migration.sql` y `schema.prisma`:
   - `ventas.registrada_at TIMESTAMP(3)`: añadir, `UPDATE ventas SET registrada_at = creado_at` (sube `version` de todas por el disparador; aceptable), luego `SET DEFAULT CURRENT_TIMESTAMP` y `NOT NULL`.
   - `ventas.fecha_ajustada_por_id INT NULL`, FK compuesta `(fecha_ajustada_por_id, empresa_id) → usuarios(id, empresa_id)`; nulo durante una suplantación (regla de seguridad).
   - Sin cambios de RLS ni GRANT (misma tabla).

3. **Backend: crear la venta** (`backend/src/services/sales.service.js::createSale`, schema `backend/src/schemas/sales.schema.js`):
   - `createSaleSchema`: `saleDate` opcional, día `AAAA-MM-DD` que exista (reusar la regla de `dayQuery` de `common.schema.js`, sin hora). `paymentSchema.date` pasa a la misma regla de día. **No** usar el `date` de cabecera que el asistente ya manda (`todayStr()` del navegador) y que hoy se ignora.
   - En `createSale`: si `saleDate` es anterior a hoy en Bogotá (`fechaEnColombia`/`diaDeColombia` de `utils/fechas.js`): exigir el permiso con `getEffectivePermissions(alcance.user).permissions.sales.backdate` (403 si no; el controller ya pasa `alcance`, patrón de `conResponsables` en `sales.controller.js`); `creado_at = enHoraColombia(saleDate, '12:00')`; `fecha_ajustada_por_id = alcance.suplantando ? null : user.id`. Fecha futura → 422 `saleDate`. Hoy o ausente → como ahora.
   - Abonos (`createMany` de `pagos_venta`): con fecha anterior, `fecha_pago = enHoraColombia(p.date || saleDate, '12:00')`; un `p.date` fuera de [saleDate, hoy] → 422 `payments.<i>.date`; un `p.date` sin venta con fecha anterior → 422 (no se fecha un abono de una venta de hoy).
   - `_saleHeader`: exponer `registeredAt` (`registrada_at`) y `backdatedBy` (nombre de `fecha_ajustada_por_id`, incluyendo la relación en la consulta de `getSaleById`).

4. **Frontend**
   - `frontend/src/components/sales/steps/Step1Client.tsx`: con `canDo('sales','backdate')` (vía `scopeOf('sales','backdate') === 'all'` de `PermissionsContext`), un `DatePicker` «Fecha de la venta» con `max = todayInBogota()` (`utils/formatters.ts`), sin mínimo. En `Step3Payment.tsx`, con fecha anterior, cada abono muestra un `DatePicker` de fecha, por defecto la de la venta, `min = saleDate`, `max = hoy`.
   - `frontend/src/components/sales/wizardData.ts`: `saleDate` en `WizardFormData`/`INITIAL_FORM` y `date` opcional en `PaymentData`.
   - `frontend/src/components/sales/NewSaleWizard.tsx`: enviar `saleDate` y `payments[].date` (sin tocar el `date: todayStr()` existente).
   - `frontend/src/components/sales/SaleDetailModal.tsx`: en «Cliente, asesor y finanzas», «Cargada el <fecha> por <nombre>» cuando la venta tiene fecha anterior (`backdatedBy`/`registeredAt`). Tipos en `types/index.tsx` (`Sale.registeredAt`, `Sale.backdatedBy`).

5. **Documentación**: `backend/CLAUDE.md` (viñeta: `creado_at` es la fecha de la venta; `registrada_at` la carga real; `sales.backdate`), `.claude/rules/testing.md` si se añade suite.

## Verificación

- Sin BD: `pnpm check:prisma`, `pnpm test:validaciones` (casos nuevos: `saleDate` y `payments[].date` válidos, inexistentes, futuros), `pnpm test:correccion-venta` (permisos: `backdate` en `MODULE_ACTIONS`/defaults y como `extraActions` boolean), `pnpm build` en `frontend/`.
- Con BD local y permiso: aplicar la migración (`npx prisma migrate deploy`, `pnpm db:generate`) y una suite de API nueva `test:venta-fecha-anterior` (montaje de `tests/montaje.js`): admin crea una venta del mes pasado con abonos → aparece en el filtro de ese mes y no en el de hoy, `registeredAt` es hoy y `backdatedBy` el admin; asesor sin permiso → 403; fecha futura → 422; abono antes de la venta o después de hoy → 422; `p.date` en venta de hoy → 422; sin `saleDate` → igual que hoy. Regresión: `test:ventas-filtros`, `test:iva-opcional`, `test:aislamiento-api`.
- Navegador (con permiso): el campo solo aparece con el permiso; la venta cargada sale en su mes en el dashboard y el listado; la subfila nueva en la matriz.
- Producción: la migración se aplica solo por orden expresa, antes de desplegar este código.
