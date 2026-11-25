# Plan — Spec 063

## Base de datos

Migración nueva `20261126120000_un_solo_campo_de_vouchers`. No se reescriben las migraciones de la 060: ya están aplicadas en las bases locales y en el historial de `feat-bayrol`. Orden:

1. `paquetes`: `DROP CONSTRAINT paquetes_origen_documento_check` y las dos FK del documento (simple y compuesta con empresa); `DROP INDEX paquetes_documento_proveedor_id_idx`; `DROP COLUMN documento_proveedor_id`. Se quedan `origen` y `paquetes_origen_check`.
2. `prod_planes`: las dos FK, el índice y `DROP COLUMN documento_proveedor_id`. Se queda `tipo_paquete`.
3. `vouchers_venta`: `DROP COLUMN incluyo_documentos`. Se queda `incluyo_vouchers_reserva`.
4. `DROP TABLE documentos_proveedor`. Arrastra su disparador de número, su política RLS, sus índices y sus GRANT. La función `app_asignar_numero()` es compartida y se queda.

Después: `schema.prisma` sin el modelo ni las relaciones (`empresas`, `proveedores`, `usuarios`, `paquetes`, `prod_planes`), y `prisma generate` / `check:prisma`. Los archivos que quedaron en el Storage local quedan huérfanos. Solo existen en local, así que no se limpian.

## Backend

- Se borran `utils/supplierDocument.js`, `services/supplierDocuments.service.js`, `controllers/supplierDocuments.controller.js` y `schemas/supplierDocuments.schema.js`, y sus rutas en `routes/config.routes.js`.
- `services/config.service.js` (paquetes): sin `include` ni salida `supplierDocument`; la rama `supplier` guarda nombre, destino y `paquete_proveedor` a partir de `supplierId`; fuera `lockLiveSupplierDocuments`. Se quedan `filtros.origin` y `_assertPackageOriginKept`.
- `schemas/config.schema.js`: fuera `supplierDocumentId` y su regla.
- `saleProducts.js`, `productValidation.js`, `sales.service.js`, `saleCorrection/index.js`, `catalog/products.js`: fuera la copia, el bloqueo y la salida del documento. Se queda la derivación de `tipo_paquete` a partir del paquete y `withoutSupplierStay`. El proveedor del paquete se expone desde `paquete_proveedor` para que el formulario lo precargue.
- `services/voucher/index.js`: fuera `supplierDocumentsOf`, `listSaleSupplierDocuments` y la opción `includeSupplierDocuments`; `extraFilesOf` reúne solo vouchers; no se escribe `incluyo_documentos`. `sales.schema.js`, `sales.controller.js` y `sales.routes.js`: fuera `includeSupplierDocuments` y `GET /sales/:id/supplier-documents`.

## Frontend

- Se borran `SupplierDocumentPicker.tsx`, `PackageDocumentCard.tsx` y `SupplierDocumentChip.tsx`, y en `api/config.ts`, `api/sales.ts` y `api/index.ts` las funciones de documentos. En `types/index.tsx` se quita `SupplierDocument` y se conserva `PackageOrigin`.
- `ConfigForms.tsx`: el paquete «Por proveedor» pide nombre, destino y proveedor (`select` de proveedores). `pages/Config.tsx`: su detalle muestra el proveedor.
- `PlanForm.tsx`: fuera el chip; el proveedor se precarga del paquete. Se añade el campo de vouchers.
- Un solo componente de vouchers múltiples: `VoucherField` con `multiple` pasa a usar `addVoucherFiles` (5 archivos, 5 MB) y el texto «Hasta 5 archivos · PDF, imagen o Word · 5 MB». Tours y Cruceros reemplazan su bloque copiado por ese componente, y Paquete lo estrena. `NewSaleWizard.subirVouchers` ya recorre todos los productos, así que no cambia.
- `pages/Sales.tsx`: una sola casilla `VoucherExtraOption` y enlaces sin agrupar por tipo. `detail/LineVouchers.tsx`: el título pasa a «Vouchers». `detail/serviceShapes.tsx`: fuera el documento.

## Pruebas

- `tests/supplier-packages-api.js`: se reescribe en torno a lo que queda: el origen del paquete, el bloqueo de origen, la línea `supplier` sin estadía, y el envío y la descarga con `includeReservationVouchers`. Fuera los casos de documentos. El nombre del script en `package.json` se mantiene.
- `tests/sale-correction.js`: fuera el fixture de documentos (`enviable_al_cliente`).
- `tests/aislamiento.js`: nuevos totales de FK compuestas y disparadores, recontados contra la base tras la migración.
- Se corren, con permiso para la base local: `test:paquetes-proveedor`, `test:correccion-venta`, `test:aislamiento`, `test:sale-wizard`, `test:config-sections`, `check:prisma`, y `tsc` en el frontend.

## Documentación

Specs 060 y 062: una nota al inicio que remite a esta. Además: `docs/specs/README.md`, `docs/architecture/ventas.md`, `infraestructura-y-calidad.md`, `backend/CLAUDE.md` y `.claude/rules/security.md`, quitando las menciones al documento del proveedor.
