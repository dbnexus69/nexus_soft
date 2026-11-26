# Plan — Spec 060, paquetes por proveedor

**Stack:** igual que el resto (Express 5, Prisma 6, CommonJS; React 19 + TS). Sin dependencias nuevas —
se reutiliza `multer`/`middleware/upload.js` para subir el archivo y el bucket `adjuntos` que ya existe
(`utils/almacenamiento.js`), igual que los vouchers de check-in.

## Mapa de archivos

### Backend

| Archivo | Responsabilidad |
|---|---|
| `backend/prisma/migrations/<ts>_paquetes_por_proveedor/migration.sql` | `CREATE TABLE documentos_proveedor` (RLS, FKs simple y compuesta con `proveedor_id`/`creado_por_id`, número visible, grants); `ALTER TABLE paquetes ADD origen, documento_proveedor_id` con su `CHECK` y FK `ON DELETE RESTRICT` (eso solo ya bloquea borrar un documento en uso) |
| `backend/prisma/schema.prisma` | `model documentos_proveedor`; `paquetes.origen`/`documento_proveedor_id` + relación; relaciones inversas en `proveedores`, `usuarios`, `empresas` |
| `backend/src/routes/config.routes.js` | 3 rutas nuevas bajo `/config/packages/documents`: `GET` (listar los de un proveedor), `POST` (subir uno), `DELETE /:id` — mismo permiso que ya protege `/config` |
| `backend/src/controllers/config.controller.js` | 3 acciones nuevas, delgadas, como el resto del controller |
| `backend/src/services/config.service.js` | `_documentosDeProveedor`, `_subirDocumentoProveedor`, `_borrarDocumentoProveedor` (usa `almacenamiento.js`, valida tipo/tamaño); `SECTION_MAP.packages` suma `origen`/`documentoProveedorId`/`documentoProveedorNombre` a `transform`/`listTransform`/`reverseTransform`; `getSection` aprende un filtro "libre" (sin lista cerrada de valores) para `proveedorId`, vía una relación, no solo una columna plana |
| `backend/src/schemas/config.schema.js` | `packages`: `origin: z.enum(['own','supplier'])`, y si es `supplier`, `supplierId`/`documentId` según se suba uno nuevo o se elija uno existente |
| `backend/src/services/quotes.service.js` | `sendQuote`: si alguna línea de la cotización es un `plan` con `packageId` de un paquete `supplier`, agrega su documento a `attachments` del correo (mismo mecanismo que ya usa para el PDF) |
| `backend/src/controllers/quotes.controller.js` / `services/quotes/index.js` | sin cambios — el adjunto se arma dentro de `sendQuote`, mismo lugar que hoy arma el PDF |

### Frontend

| Archivo | Responsabilidad |
|---|---|
| `frontend/src/types/index.tsx` | tipos para el documento de proveedor y el origen del paquete |
| `frontend/src/api/config.ts` (o donde viva `api/config`) | `listPackageDocuments(supplierId)`, `uploadPackageDocument(supplierId, file)`, `deletePackageDocument(id)` |
| `frontend/src/components/config/catalogs.tsx` | `packages`: columna "Proveedor" (vacía si es propio); filtro por proveedor en la lista |
| `frontend/src/components/config/ConfigForms.tsx` (`case 'packages'`) | toggle Propio/Por proveedor arriba de "Información Básica"; en `supplier`, oculta transporte/alojamiento/servicios/asistencia médica y muestra selector de proveedor + selector/subida de documento (componente nuevo, reusa el patrón de `VoucherField.tsx`) |
| `frontend/src/components/sales/forms/PlanForm.tsx` | si la línea tiene `packageId` y el paquete de origen es `supplier` con documento, botón "Ver documento del paquete" (solo lectura, pide la URL firmada y la abre) |

## Decisiones técnicas que no están en `spec.md`

- **El bloqueo de borrado es la propia FK (`ON DELETE RESTRICT`), no una comprobación a mano.** Igual
  que cualquier otra referencia del catálogo — Postgres responde con el error de clave foránea, que el
  `errorHandler` ya traduce a un mensaje legible (como pasa hoy si intentas borrar un proveedor en uso).
- **El documento se sube con `multer` + `almacenamiento.js`, al bucket `adjuntos`** (igual que los
  documentos de check-in), no una tabla/bucket nueva — el bucket ya acepta pdf/jpg/jpeg/png/doc/docx.
- **El filtro por proveedor en `getSection` necesita un pequeño cambio genérico**, no uno hardcodeado
  para `packages`: hoy `filtros` solo compara contra una lista cerrada de valores (`type` en medios de
  pago). Se agrega una variante "libre" (cualquier valor, sin lista) que además soporta una ruta con
  punto hacia una relación (`documento_proveedor.proveedor_id`), reusando el mismo split que ya usa
  `buscarEn`.
- **El adjunto del correo de la cotización reusa `sendQuote`, no un endpoint aparte.** No hace falta
  tocar `services/quotes/index.js` ni el controller: el documento se añade al array `attachments` que ya
  arma `emailService.sendEmail`, en el mismo punto donde hoy se agrega el PDF.
- **`PlanForm.tsx` pide la URL firmada al vuelo**, no la trae precargada con el resto del formulario: es
  un botón de "ver", no un dato que viaje en el `WizardFormData` — evita que una URL firmada de 5 minutos
  quede vieja si el formulario está abierto un rato.
