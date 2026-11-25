# Spec 060 — Plan

Una migración, un recurso nuevo en el backend (documentos de proveedor), cambios en el catálogo de paquetes, en la línea de paquete de la venta y en el envío y la descarga del voucher. En el frontend: el formulario de paquetes de Configuración, `PlanForm.tsx` con su validación y el diálogo del voucher de `Sales.tsx`. Los identificadores nuevos van en inglés; tablas y columnas, en español.

## Base de datos (una migración, `20261125120000_paquetes_por_proveedor`)

- Tabla `documentos_proveedor`: `id`, `numero` (disparador `app_asignar_numero()`), `proveedor_id` obligatorio, `nombre` (lo que se ve en el selector, ej. «Tarifario Hotel X 2027»), `archivo` (`/uploads/<fichero>` del bucket `adjuntos`, mismo formato que `detalle_venta.voucher_url`), `nombre_original`, `tipo_mime`, `tamano_bytes`, `creado_por_id` nulable, `creado_at`, `deleted_at`, `empresa_id` con su default. `@@unique([id, empresa_id])`, `@@unique([empresa_id, numero])`, `@@index([empresa_id, proveedor_id])`. FK compuesta `(proveedor_id, empresa_id) → proveedores(id, empresa_id)` y `(creado_por_id, empresa_id) → usuarios(id, empresa_id)` con `SET NULL` sobre `creado_por_id` solamente (mismo patrón que `paquetes.creado_por_id`). Política RLS por `app_empresa_actual()` y `GRANT` a `app_nexus`, copiando la migración más reciente que creó una tabla de negocio.
- `paquetes`: `origen TEXT NOT NULL DEFAULT 'own'` con `CHECK (origen IN ('own','supplier'))` (texto y no enum para usar los mismos valores que `prod_planes.tipo_paquete`, que es texto), y `documento_proveedor_id INT` con FK compuesta a `documentos_proveedor`. `CHECK ((origen = 'supplier') = (documento_proveedor_id IS NOT NULL))`: un paquete por proveedor siempre tiene documento y uno propio nunca.
- `prod_planes`: `documento_proveedor_id INT` con FK compuesta. Es la copia de la decisión 10: la venta no depende del documento que tenga el paquete hoy.
- `vouchers_venta`: `incluyo_documentos BOOLEAN NOT NULL DEFAULT false`, para que conste si el cliente recibió los documentos del proveedor.
- Ninguna FK nueva es `ON DELETE CASCADE` ni `SET NULL` hacia el documento: el borrado es lógico y la regla de uso vive en el servicio.
- Flujo de `.claude/rules/database.md`: `prisma migrate diff`, revisar el SQL, aplicar en local solo con permiso. `pnpm db:generate` también pide permiso.

## Backend

### Documentos de proveedor (`services/supplierDocuments.service.js`, controller y rutas bajo `/config/supplier-documents`)

- `GET /config/supplier-documents?supplierId=` (`config.view`): los vigentes de ese proveedor, del más reciente al más antiguo, con `id`, `numero`, `name`, `fileName`, `mimeType`, `size`, `createdAt`, `sendable` (PDF/JPG/PNG). Sin paginar: son pocos por proveedor. `supplierId` obligatorio y validado con Zod (422).
- `POST /config/supplier-documents` (`config.edit`, `upload.single('file')` del middleware del proyecto, nunca Multer directo): campos `supplierId` y `name`. Comprueba tipo (PDF, JPG, PNG, DOC, DOCX por MIME y extensión) y tamaño (10 MB), que el proveedor exista y esté vigente, sube con `almacenamiento.subir('adjuntos', nombreUnico(file), …)`, crea la fila y, si la escritura falla, borra el archivo (patrón de `products.controller.js::uploadVoucher`). 201 con `id`, `numero`, `name`.
- `DELETE /config/supplier-documents/:id` (`config.edit`): dentro de `transaccion`, cuenta `paquetes` vigentes (`deleted_at: null`) y `prod_planes` que lo usan; si hay alguno, 409 `IN_USE` con el mismo mensaje que `config.service.js::deleteItem`. Si no, pone `deleted_at` y borra el archivo del bucket. 204.
- No hay `PUT`: un documento no se edita (decisión 9).
- `GET /config/supplier-documents/:id/download` (`config.view`): URL firmada de 5 minutos que el navegador baja con el nombre original, para un documento vigente. Es la única descarga suelta: la usan Configuración, el formulario de la venta y su detalle. **Cambio sobre la primera versión del plan:** se pensó servirlo por `GET /uploads/:fichero`, pero esa ruta no es accesible desde el frontend (no está en los rewrites de Vercel ni en el proxy de Vite, y ninguna pantalla la usa).

### Catálogo de paquetes (`services/config.service.js`, `schemas/config.schema.js`)

- Esquema `packages`: `origin` (`own`/`supplier`, por defecto `own`) y `supplierDocumentId` entero; `superRefine`: obligatorio con `supplier`, prohibido con `own` (422 con el campo).
- `reverseTransform`: con `supplier`, escribe `origen` y `documento_proveedor_id`, no crea hotel, vuelo, tarifas ni asistencia médica, deja `servicios_incluidos`/`no_incluido` vacíos y escribe `paquete_proveedor` con el `proveedor_id` del documento leído en el servidor (nunca el que mande el navegador). Comprueba que el documento exista y esté vigente (422 si no).
- Al editar: si el origen cambia y el paquete tiene `prod_planes`, 409 (decisión 13). Si cambia sin ventas, `_borrarRelacionesDePaquete` ya limpia las secciones del origen anterior.
- `transform`: añade `origin` y `supplierDocument` (`utils/supplierDocument.js::supplierDocumentToApi` más `supplier`), y `accommodation.supplier` cae al proveedor de `paquete_proveedor` aunque no haya hotel (antes solo salía si existía `paquete_hotel`). `include` y `listSelect` traen `origen`; `listTransform` devuelve `origin`.
- `filtros: { origin: { campo: 'origen', valores: ['own', 'supplier'] } }`, el mecanismo que ya usa Medios de pago.

### Línea de paquete de la venta (`schemas/products.schema.js`, `services/saleProducts.js`, `services/sales.service.js`)

- `EXTRAS.plan` valida `packageType: z.enum(['own','supplier'])` opcional. Hoy pasa sin validar por el `passthrough`.
- Antes de la transacción de `createSale` (como `_validarTiquetes`), para cada `planData` con `packageId`: se lee el paquete y el servidor decide `packageType` = origen del paquete y `documento_proveedor_id` = documento del paquete. Sin `packageId`, vale el `packageType` del navegador y no hay documento. El navegador nunca manda el id del documento.
- `saleProducts.js`: la `fila` de `plan` escribe `documento_proveedor_id` desde lo que resolvió el paso anterior, y el `form` (`lineToForm`) devuelve `supplierDocument` (`name`, `mimeType`, `sendable`) para el detalle y la corrección.
- Corrección (spec 045): conserva `documento_proveedor_id` salvo que cambie el `packageId`, en cuyo caso se vuelve a derivar del paquete. `pnpm test:correccion-venta` hace la ida y vuelta de la categoría `plan` con `packageType` y documento.
- Leído en el código: vuelos y check-in filtran `prod_planes` por fechas de vuelo dentro del rango (`flights.service.js:402`), así que una línea `supplier` sin fechas de vuelo no aparece en Vuelos. No requiere cambios.

### Voucher (`services/voucher/index.js`, `controllers/sales.controller.js`, `routes/sales.routes.js`)

- El PDF del voucher no cambia: la salida `supplier` de `sections.js` ya existe.
- `GET /sales/:id/supplier-documents` (`sales.view`, misma comprobación de propiedad que el voucher): los documentos de las líneas de la venta, sin repetir, con `name`, `mimeType`, `sendable`. Lo pide el diálogo al abrirse para saber si muestra la casilla.
- `POST /sales/:id/send-voucher` acepta cuerpo `{ includeSupplierDocuments }`, validado con Zod; **solo `true` incluye** (mismo criterio que `viaEmail` en cotizaciones). Con `true`, `enviarVoucher` lee del bucket `adjuntos` los documentos enviables y los agrega a `attachments` con su `nombre_original`. Si voucher + documentos superan 35 MB (margen bajo el límite de Resend), 400 con un mensaje claro y no se envía nada. `vouchers_venta.incluyo_documentos` queda en `true` solo si se adjuntaron.
- `GET /sales/:id/voucher?includeSupplierDocuments=true` devuelve además `supplierDocuments: [{ name, fileName, url }]` con URLs firmadas de 5 minutos (`almacenamiento.firmar` con nombre de descarga). Funciones renombradas al inglés al tocarlas: `urlDeDescarga` → `getDownloadUrl`, `enviarVoucher` → `sendVoucher`.

## Frontend

- **Configuración › Paquetes: fallo previo corregido de paso.** El detalle y la edición usaban la fila ligera del listado (sin hotel, vuelo, incluidos, asistencia ni proveedor) y el servidor rehace las secciones con lo que recibe, así que editar un paquete y guardar las borraba. Ahora `Config.tsx` pide `GET /config/packages/:id` antes de abrir el detalle o el formulario.
- **Configuración › Paquetes** (`components/config/ConfigForms.tsx`, `SupplierDocumentPicker.tsx`, `PackageDocumentCard.tsx`, `catalogs.tsx`): selector Propio / Por proveedor al inicio del formulario. Con «Por proveedor» solo quedan Nombre, Destino y el bloque «Documento del proveedor»: proveedor (selector del catálogo) y, debajo, los documentos de ese proveedor para elegir uno, o «Subir nuevo» (archivo + nombre, sube al momento y queda elegido). Un paquete ya vendido muestra el origen sin poder cambiarlo (`unused` del detalle). Cada documento de la lista se puede descargar y borrar (el servidor rechaza el que está en uso). Columna «Origen» en la lista y filtro por origen. `ui-ux-pro-max` al diseñarlo.
- **Venta, formulario del paquete** (`components/sales/forms/PlanForm.tsx`): control segmentado Propio / Por proveedor sobre el formulario. Con «Por proveedor» se ocultan Hotel y Transporte; quedan nombre del plan, adultos y menores, el bloque financiero, pasajeros y observaciones; si la línea viene del catálogo, una ficha con el documento y «Descargar» (`components/sales/SupplierDocumentChip.tsx`). `handleSelectPackage` pone `packageType` según `pkg.origin`, toma el proveedor de `pkg.accommodation.supplier` y no copia hotel ni vuelo para un paquete `supplier`. Elegir un paquete del catálogo fija el tipo; para cambiarlo hay que quitar el paquete.
- `components/sales/wizard/validateStep.ts`: en la rama `supplier`, el voucher de la reserva deja de ser obligatorio (decisión 11).
- **Diálogo del voucher** (`pages/Sales.tsx`): al abrirse pide `GET /sales/:id/supplier-documents`. Si hay alguno enviable, muestra la casilla «Incluir documentos del proveedor» (desmarcada). Enviar manda la bandera; Descargar abre el PDF como hoy y, con la casilla, lista los enlaces de los documentos dentro del mismo diálogo (no abre varias pestañas: el navegador bloquearía las ventanas emergentes).
- **Detalle de la venta** (`components/sales/detail/serviceShapes.tsx`): la línea de paquete `supplier` muestra el documento con «Descargar» (la misma ficha), también si es Word.
- Renombrar al inglés los identificadores en español de las funciones que se toquen (regla del `CLAUDE.md` raíz).

## Pruebas

- Sin BD: `pnpm check:prisma`, `pnpm test:voucher-plantilla` (ya cubría la línea `supplier`; el PDF no cambia), `pnpm test:correccion-venta`, `pnpm test:sale-wizard` (la rama `supplier` avanza sin voucher), `pnpm build` y `test:config-sections` en `frontend/`.
- Con BD y permiso: suite nueva `tests/supplier-packages-api.js` (`pnpm test:paquetes-proveedor`) sobre `tests/montaje.js`, con `EMAIL_SIMULADO=1`: subir, listar por proveedor, reutilizar en dos paquetes, rechazar el documento de otro proveedor, 409 al borrar en uso y borrado lógico sin uso, 409 al cambiar el origen de un paquete vendido, venta que deriva tipo y documento del paquete, documento conservado tras cambiar el del paquete, envío con y sin la bandera, enlaces de descarga, `/uploads` con alcance `own` y aislamiento entre dos agencias. Además `pnpm test:aislamiento` con la tabla nueva.

## Documentación al terminar

`backend/CLAUDE.md` (cambiar la línea «Pendiente de diseño» por la regla vigente), el documento vivo correspondiente en `docs/architecture/`, la fila de `docs/specs/README.md` y la suite nueva en `.claude/rules/testing.md` y `backend/package.json`.
