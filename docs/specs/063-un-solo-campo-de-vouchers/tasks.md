# Tareas — Spec 063

- [x] **T1 Migración y Prisma.** `20261126120000_un_solo_campo_de_vouchers` según el plan; `schema.prisma` sin `documentos_proveedor`; `check:prisma`. Aplicar en local (requiere permiso).
- [x] **T2 Backend del catálogo.** Borrar el servicio, el controlador, el esquema, las rutas y el util de documentos; dejar los paquetes «Por proveedor» con nombre, destino y proveedor.
- [x] **T3 Backend de la venta.** Quitar el documento de `saleProducts`, `productValidation`, `sales.service`, `saleCorrection` y `catalog/products`; exponer el proveedor del paquete.
- [x] **T4 Voucher.** Quitar `includeSupplierDocuments`, la ruta `supplier-documents` y la columna `incluyo_documentos` del servicio y del esquema.
- [x] **T5 Frontend del catálogo.** Borrar el selector y la tarjeta; el formulario «Por proveedor» pide el proveedor; su detalle muestra el proveedor.
- [x] **T6 Campo de vouchers único.** `VoucherField` múltiple con `addVoucherFiles`; usarlo en Paquete, Tours y Cruceros; quitar el chip de `PlanForm`.
- [x] **T7 Envío y detalle.** Una casilla en «Opciones de Voucher»; el título «Vouchers» en el detalle; fuera los tipos y las funciones de API de documentos.
- [x] **T8 Pruebas.** Adaptar `supplier-packages-api`, `sale-correction` y `aislamiento`; correr las del plan (base local, con permiso) y `tsc`.
- [x] **T9 Documentación.** Notas en las specs 060 y 062, índice, documentos vivos y reglas.
- [x] **T10 Revisión en el navegador** (usuario, 2026-11-25): lo de «Cómo se comprobaría» en la spec.

## Notas de la implementación

- `aislamiento`: 70 claves compuestas (−4) y 10 disparadores de número (−1), recontados contra la base local tras la migración.
- `VoucherField` usa `addVoucherFiles` en los dos modos. Los diez formularios de un solo voucher ganan de paso el tope de 5 MB del servidor: antes leían cualquier tamaño y decían «Máx. 10MB».
- Paquete muestra el campo solo al vender: al cotizar no hay vouchers (spec 007) y al corregir no se ofrece, porque la corrección no sube archivos (se gestionan desde el detalle). Tours y Cruceros siguen mostrándolo al corregir (spec 062, fuera de alcance).
- Los PDF subidos como documentos de proveedor en la base local quedan huérfanos en el Storage local; en producción no hay ninguno.
