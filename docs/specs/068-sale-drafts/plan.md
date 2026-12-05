# Plan — Spec 068, borradores de venta

## Base de datos

Migración `backend/prisma/migrations/20261205120000_sale_drafts/`, con el patrón de las tablas de inquilino (`20261126120000_paquetes_por_proveedor`):

- `sale_drafts`: `id`, `user_id`, `data` (JSONB), `client_name`, `total` y `services_count` (el resumen del listado, calculado al guardar para no leer el JSON de cada borrador), `created_at`, `updated_at` y `empresa_id`.
- FK compuesta `(user_id, empresa_id) → usuarios`, en cascada: borrar una cuenta no queda bloqueado por sus borradores ni los deja huérfanos.
- RLS forzada con `empresa_aislada`; `GRANT SELECT, INSERT, UPDATE, DELETE` a `app_nexus` (con DELETE: no hay número que conservar). Sin `numero`, disparador ni `deleted_at`.

## Backend: `src/services/saleDrafts/`

| Módulo | Responsabilidad |
|---|---|
| `repository.js` | Solo acceso a `sale_drafts`. Recibe el cliente (`prisma` o un `tx`); toda operación va filtrada por dueño. |
| `summary.js` | `summarizeDraft(data)`: cliente, total y servicios. Lo único del backend que conoce la forma del formulario del asistente. |
| `rules.js` | Reglas puras: tope de 20 (422) y no guardar suplantando (400). Una regla nueva entra aquí. |
| `service.js` | Casos de uso (listar, abrir, crear, editar, descartar). Recibe sus dependencias; las pruebas sin base le pasan un repositorio de mentira. Crear va en `transaccion`: cerrojo sobre el usuario, contar e insertar. |
| `consume.js` | `consumeSaleDraft(tx, id, userId)`: lo único que necesita `createSale`. Borra el borrador en la transacción de la venta; si no borra nada, 409. |
| `index.js` | Arma el servicio con las dependencias reales. |

Además: `controllers/saleDrafts.controller.js` (fino), `schemas/saleDrafts.schema.js` (`{ data }` objeto de hasta 512 KB, sin validar sus campos), rutas `GET/POST /sales/drafts` y `GET/PUT/DELETE /sales/drafts/:draftId` antes de `/:id` con `authorize('sales', 'create')`, y `draftId` en `createSaleSchema` y `createSale`.

Las respuestas llevan `version` (el instante de la última escritura en ms, opaco): con ella el navegador decide si su copia local de un borrador sigue valiendo.

## Frontend

| Módulo | Responsabilidad |
|---|---|
| `api/saleDrafts.ts` | Solo transporte. |
| `utils/saleDraftStorage.ts` | Solo la copia local (sustituye a `utils/borradoresVenta.ts`): una clave por venta en curso, qué copia abrir (`pickDraftToOpen`), quitar vouchers (`withoutFiles`) y olvidar las de un usuario al cerrar sesión. |
| `hooks/useSaleDrafts.ts` | Estado de la pestaña: cargar, abrir y descartar, sin que una respuesta tardía pise a la última. |
| `components/sales/drafts/SaleDraftsTable.tsx` | Presentación de la pestaña. |
| `components/sales/wizard/useSaveSaleDraft.ts` | «Guardar borrador»: crear la primera vez (y vaciar la copia de la venta nueva), reemplazar después. |
| `pages/Sales.tsx` | Pestaña «Borradores», confirmación de descartar y apertura del asistente con un borrador. |
| `components/sales/NewSaleWizard.tsx` | Prop `serverDraft`, botón «Guardar borrador» y `draftId` al finalizar. |

## Verificación

- Sin BD: `pnpm check:prisma`, `pnpm test:sale-drafts` (backend); `pnpm test:sale-draft-storage` y `pnpm build` (frontend).
- Con permiso: aplicar la migración en local, `pnpm db:generate`, `pnpm test:sale-drafts-api`, `test:aislamiento` y `test:revision-039`.
- En pantalla, con permiso: guardar un borrador sin cliente, verlo en la pestaña, abrirlo desde otra sesión, completarlo.
