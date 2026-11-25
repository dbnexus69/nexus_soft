# Spec 060 — Tareas

Orden pensado para que cada bloque se pueda comprobar antes del siguiente. Las tareas con BD, migraciones o `db:generate` piden permiso antes de ejecutarse.

## Base de datos

- [ ] T1. Migración `20261125120000_paquetes_por_proveedor`: tabla `documentos_proveedor` (RLS, default de `empresa_id`, disparador de `numero`, FKs compuestas a `proveedores` y `usuarios`, `GRANT` a `app_nexus`), `paquetes.origen` + `paquetes.documento_proveedor_id` con sus `CHECK`, `prod_planes.documento_proveedor_id` y `vouchers_venta.incluyo_documentos`. Modelos en `schema.prisma`. Revisar el SQL de `prisma migrate diff` antes de aplicar.
- [ ] T2. Aplicar en local y `pnpm db:generate` (con permiso). `pnpm check:prisma`.

## Backend

- [ ] T3. Recurso de documentos: servicio, controller, esquemas Zod y rutas `GET`/`POST`/`DELETE /config/supplier-documents` con `config.view`/`config.edit`; tipo y tamaño, subida con limpieza si falla, 409 `IN_USE` y borrado lógico.
- [ ] T4. `GET /uploads/:fichero`: ramas de `documentos_proveedor` (con `config.view`) y de `prod_planes` (con el alcance de `sales.view`).
- [ ] T5. Catálogo de paquetes: esquema con `origin`/`supplierDocumentId`, `reverseTransform` por origen con el proveedor tomado del documento, 409 al cambiar el origen de un paquete vendido, `transform`/`listTransform` con `origin` y `supplierDocument`, proveedor sin depender del hotel, filtro `origin`.
- [ ] T6. Línea de paquete de la venta: `packageType` validado en `EXTRAS.plan`; `createSale` deriva tipo y documento del paquete del catálogo antes de la transacción; `fila`/`form` de `plan` con `documento_proveedor_id`/`supplierDocument`; la corrección conserva o vuelve a derivar el documento.
- [ ] T7. Voucher: `GET /sales/:id/supplier-documents`; `send-voucher` con `includeSupplierDocuments` (solo `true`), tope de 35 MB y `incluyo_documentos`; `GET /sales/:id/voucher` con los enlaces de los documentos.
- [ ] T8. Sin BD: `pnpm check:prisma`, `pnpm test:voucher-plantilla` (caso de línea `supplier`), `pnpm test:correccion-venta` (ida y vuelta de `plan` con tipo y documento).

## Frontend

- [ ] T9. Configuración › Paquetes: selector de origen, bloque «Documento del proveedor» (elegir o subir), origen bloqueado si el paquete se vendió, columna y filtro «Origen». Diseño con `ui-ux-pro-max`.
- [ ] T10. `PlanForm.tsx`: control Propio / Por proveedor, secciones ocultas en «Por proveedor», ficha del documento con «Ver», `handleSelectPackage` según el origen. `validateStep.ts`: voucher opcional en `supplier`.
- [ ] T11. Diálogo del voucher en `Sales.tsx`: casilla «Incluir documentos del proveedor» cuando hay alguno enviable, envío con la bandera, enlaces de descarga dentro del diálogo.
- [ ] T12. Detalle de la venta: «Por proveedor» y el documento con «Ver» en la línea de paquete.
- [ ] T13. `pnpm build` en `frontend/` y `pnpm test:sale-wizard` (la rama `supplier` avanza sin voucher).

## Comprobación con BD y en el navegador

- [ ] T14. Suite `tests/supplier-packages-api.js` (`pnpm test:paquetes-proveedor`) con los casos del plan, y `pnpm test:aislamiento` con la tabla nueva (con permiso).
- [ ] T15. Revisión en el navegador por el usuario: los casos de «Cómo se comprobaría» de `spec.md`.

## Cierre

- [ ] T16. Documentación: `backend/CLAUDE.md`, `docs/architecture/`, fila de `docs/specs/README.md`, `.claude/rules/testing.md` y el script en `backend/package.json`.
