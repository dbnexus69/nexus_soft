# Spec 060 — Tareas

Orden pensado para que cada bloque se pueda comprobar antes del siguiente. Las tareas con BD, migraciones o `db:generate` piden permiso antes de ejecutarse.

## Base de datos

- [x] T1. Migración `20261125120000_paquetes_por_proveedor`: tabla `documentos_proveedor` (RLS, default de `empresa_id`, disparador de `numero`, FKs compuestas a `proveedores` y `usuarios`, `GRANT` a `app_nexus`), `paquetes.origen` + `paquetes.documento_proveedor_id` con sus `CHECK`, `prod_planes.documento_proveedor_id` y `vouchers_venta.incluyo_documentos`. Modelos en `schema.prisma`. Revisar el SQL de `prisma migrate diff` antes de aplicar. Hecha (2026-11-25): SQL comparado con `migrate diff` entre el esquema anterior y el nuevo, sin conexión; `prisma validate` correcto. Sin aplicar.
- [x] T2. Aplicada en local con `prisma migrate deploy`, `pnpm db:generate` y `pnpm check:prisma` sin problemas (2026-11-25, con permiso).

## Backend

- [x] T3. Recurso de documentos: servicio, controller, esquemas Zod y rutas `GET`/`POST`/`DELETE /config/supplier-documents` con `config.view`/`config.edit`; tipo y tamaño, subida con limpieza si falla, 409 `IN_USE` y borrado lógico. Más `GET /config/supplier-documents/:id/download` (URL firmada).
- [x] T4. ~~`GET /uploads/:fichero`~~ descartada: esa ruta no es accesible desde el frontend. La reemplaza la descarga con URL firmada de T3.
- [x] T5. Catálogo de paquetes: esquema con `origin`/`supplierDocumentId`, `reverseTransform` por origen con el proveedor tomado del documento, 409 al cambiar el origen de un paquete vendido, `transform`/`listTransform` con `origin` y `supplierDocument`, proveedor sin depender del hotel, filtro `origin`.
- [x] T6. Línea de paquete de la venta: `packageType` validado en `EXTRAS.plan`; `createSale` deriva tipo y documento del paquete del catálogo antes de la transacción; `fila`/`form` de `plan` con `documento_proveedor_id`/`supplierDocument`; la corrección conserva o vuelve a derivar el documento.
- [x] T7. Voucher: `GET /sales/:id/supplier-documents`; `send-voucher` con `includeSupplierDocuments` (solo `true`), tope de 35 MB y `incluyo_documentos`; `GET /sales/:id/voucher` con los enlaces de los documentos.
- [x] T8. Sin BD: `pnpm test:voucher-plantilla` correcto, `pnpm test:correccion-venta` 145/145 con los casos de la spec 060 y `pnpm check:prisma` sin problemas (2026-11-25).

## Frontend

- [x] T9. Configuración › Paquetes: selector de origen, bloque «Documento del proveedor» (elegir o subir), origen bloqueado si el paquete se vendió, columna y filtro «Origen». Diseño con `ui-ux-pro-max`. Corrige de paso el fallo previo de editar un paquete desde la fila ligera.
- [x] T10. `PlanForm.tsx`: control Propio / Por proveedor, secciones ocultas en «Por proveedor», ficha del documento con «Descargar», `handleSelectPackage` según el origen. `validateStep.ts`: voucher opcional en `supplier`.
- [x] T11. Diálogo del voucher en `Sales.tsx`: casilla «Incluir documentos del proveedor» cuando hay alguno enviable, envío con la bandera, enlaces de descarga dentro del diálogo.
- [x] T12. Detalle de la venta: el documento con «Descargar» en la línea de paquete «Por proveedor».
- [x] T13. `pnpm build` en `frontend/` correcto, `test:config-sections` correcto y `pnpm test:sale-wizard` correcto con el caso nuevo de la rama `supplier` (2026-11-25).

## Comprobación con BD y en el navegador

- [x] T14. `pnpm test:paquetes-proveedor` 45/45 y `pnpm test:aislamiento` («Todo aislado») contra la base local (2026-11-25). `aislamiento.js` cuenta 74 claves compuestas y 11 disparadores de numeración: ya fallaba antes de esta spec (esperaba 62 y había 68 por las specs 042, 045, 047 y los medios de pago); se puso al día con el desglose.
- [x] T15. Revisión en el navegador por el usuario (2026-11-25).

## Cierre

- [x] T16. Documentación: `backend/CLAUDE.md` (regla vigente), `docs/architecture/ventas.md`, fila de `docs/specs/README.md`, `.claude/rules/testing.md` y el script en `backend/package.json` (2026-11-25).

## Auditoría (2026-11-25)

- [x] A1. Borrado de un documento a la vez que se asocia (verificado contra la base local con dos transacciones simultáneas y las funciones reales: asociando primero, el borrado espera ~0,9 s y responde 409 `IN_USE`; borrando primero, la asociación espera y responde 409 `SUPPLIER_DOCUMENT_DELETED`): el borrado bloquea la fila (`FOR UPDATE`) antes de contar usos, y crear o editar un paquete, vender y corregir la bloquean (`FOR SHARE`, `supplierDocuments.service.js::lockLiveSupplierDocuments`) y la comprueban vigente en la transacción que escribe; si se borró, 409 `SUPPLIER_DOCUMENT_DELETED`. `createItem` del catálogo pasa a escribir en una transacción. No queda como prueba automática: fue una comprobación puntual.
- [x] A3. Cambiar a «Por proveedor» vacía hotel, transporte y sus fechas en el formulario, y el servidor los descarta en una línea `supplier` (`saleProducts.js::withoutSupplierStay`), así que no genera vuelos ni check-ins ocultos. `test:correccion-venta` 145/145 con 2 casos nuevos.
- [x] A4. Cotizaciones fuera de alcance: `PlanForm` no muestra el selector ni el documento con `cotizando`, y un paquete por proveedor se toma en una cotización como antes.
- [x] A5. Subir un documento y cambiar de proveedor a la vez: el selector se bloquea mientras sube y una respuesta de otro proveedor no se elige.
- [x] A6. Terminar una subida de documento deshacía lo editado mientras tanto (nombre, destino): el callback del selector en `ConfigForms.tsx` actualiza sobre el estado vigente (`setFormData(current => …)`, igual `setErrors`). `tsc`, `test:config-sections` y `git diff --check` correctos.
- [x] A7. Anterior a esta spec, corregido a pedido del usuario: `ProductFormsModal.tsx` mezclaba los cambios de cada formulario sobre `form.<lista>` del render en curso, así que un `onChange` tras un `await` (p. ej. `PlanForm::handleSelectPackage`) pisaba lo editado mientras tanto en ese servicio. Ahora los 16 formularios usan `updateItem`, que mezcla sobre la lista vigente, y el `set` de las tres pantallas que montan el modal (asistente, cotizaciones y corrección) acepta una función (`wizardData.ts::SetField`/`resolveField`; `FijarCampo` pasa a llamarse `SetField`). `tsc`, `test:sale-wizard`, `test:config-sections` y `test:quotes-hook` correctos (2026-11-25); sin prueba automática de la carrera.
- [x] A8. Una subida o un borrado que responde después de cerrar el formulario escribía en el formulario abierto en ese momento (otro paquete): `SupplierDocumentPicker` marca si sigue montado y no toca nada tras desmontarse (subir, borrar y descargar). `tsc` y `git diff --check` correctos.
- [x] A9. El documento de un paquete por proveedor pasa a ser opcional (pedido del usuario): el CHECK solo lo prohíbe en un paquete propio, el esquema ya no lo exige, el proveedor elegido se guarda aunque no haya documento (`supplierId`) y el selector tiene «Sin documento».
- [x] A10. Un documento puede ser una cotización con tarifas netas o una muestra del paquete (aclaración del usuario): quien lo sube marca si se puede enviar al cliente (`documentos_proveedor.enviable_al_cliente`, por defecto no; `PATCH /config/supplier-documents/:id` lo cambia; un Word no, 422). A9 y A10 van en la migración `20261125140000_ajustes_del_documento_de_paquete`, aplicada en local; `check:prisma` y `test:paquetes-proveedor` correctos (2026-11-25).
- [x] A11. Auditoría (2026-11-25): al editar un paquete con documento de un proveedor, elegir otro y pasar por «Propio», el selector volvía a mostrar el proveedor del documento anterior mientras se guardaba el nuevo. Ahora manda el proveedor vigente del formulario (`initialSupplierId`, también `null`) y elegir otro proveedor suelta el documento anterior. Y el fixture de `test:correccion-venta` marca el documento como enviable y cubre el sin marcar (146/146). `tsc`, `test:config-sections` y `test:paquetes-proveedor` correctos.
