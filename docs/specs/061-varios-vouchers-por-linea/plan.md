# Spec 061 — Plan

## Base de datos (`20261125130000_vouchers_de_linea`)

- Tabla `vouchers_linea`: `id`, `detalle_venta_id`, `archivo` (`/uploads/<fichero>`), `nombre_original`, `tipo_mime`, `tamano_bytes` (nulo en los copiados), `creado_por_id` nulable, `creado_at`, `empresa_id`. FKs compuestas a `detalle_venta(id, empresa_id)` y `usuarios(id, empresa_id)`, RLS forzada, `GRANT SELECT, INSERT, DELETE` a `app_nexus` (un voucher no se edita). Sin `numero`: se borra de verdad.
- Copia de `detalle_venta.voucher_url` a `vouchers_linea`, con el tipo deducido de la extensión y el nombre del objeto como nombre original (el real no se guardaba).
- `voucher_url` se marca obsoleta en `schema.prisma` y no se borra (decisión 6).

## Backend

- `controllers/products.controller.js` (el `PUT …/voucher` que reemplazaba se retira):
  - `POST /sales/:saleId/products/:detalleId/vouchers` (`sales.create`, `upload.single('file')`): la regla de venta de `getSale`, el producto de esa venta, máximo 5 (se cuenta antes de subir y otra vez al insertar con la línea bloqueada `FOR UPDATE`; 409 `VOUCHER_LIMIT`), y si la escritura falla se borra el archivo subido. 201 con el voucher.
  - `DELETE /sales/:saleId/products/:detalleId/vouchers/:voucherId` (`sales.create`, misma regla): borra la fila y el archivo. 204.
  - `GET /sales/:id/product-vouchers` (`sales.view`, `ventaVisible`): los de todas las líneas, para pintar el detalle en una petición.
  - `GET /sales/:id/product-vouchers/:voucherId/download` (`sales.view`, `ventaVisible`): URL firmada de 5 minutos con el nombre original.
- `routes/uploads.routes.js` y su montaje en `index.js` se retiran.
- Pruebas: `aislamiento-api.js` pasa a los endpoints nuevos (agencia, sesión, alcance del asesor, tope de 5, quitar) y `vuelos-api.js` comprueba el documento de check-in reemplazado mirando el bucket en vez de `/uploads`.

## Frontend

- `api/sales.ts`: `uploadProductVoucher` (ahora `POST`), `listProductVouchers`, `getProductVoucherUrl`, `deleteProductVoucher`; tipo `ProductVoucher` y `MAX_PRODUCT_VOUCHERS` en `types/index.tsx`.
- `NewSaleWizard.tsx::subirVouchers`: sube todos los vouchers de cada línea (hasta 5), no solo el primero.
- `forms/voucherFiles.ts::addVoucherFiles`: la lectura de archivos que Tours y Cruceros tenían duplicada, con el tope de 5 y los 5 MB por archivo.
- `detail/LineVouchers.tsx`: la lista de una línea con bajar, quitar y agregar. `ServiceRow` recibe `renderItemExtra` (la cotización no lo pasa) y `SaleDetailContent` pide los vouchers de la venta una vez y los reparte por línea; el permiso de agregar/quitar replica la regla del servidor.

## Documentación

`backend/CLAUDE.md`, `.claude/rules/security.md`, `README.md`, `docs/architecture/ventas.md` e `infraestructura-y-calidad.md` dejan de nombrar `/uploads` y el `PUT …/voucher`.
