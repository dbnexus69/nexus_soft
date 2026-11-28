# Tareas — Spec 060

Leyenda: `[x]` hecho · `[~]` hecho, con algo por confirmar · `[ ]` pendiente

**Estado (2026-11-28).** Implementada y aplicada en la base local (T10 corrige las migraciones para una base nueva). Probada en pantalla, con
ajustes tras la primera prueba (T8) y tras el merge con `feat-bayrol` (T9).

## T1 · Schema y migración (backend) `[x]`

`documentos_proveedor` (RLS, FKs simple y compuesta, grants, número visible); `paquetes.origen`/
`documento_proveedor_id` con su `CHECK` y FK `ON DELETE RESTRICT`. La migración da por existente
`paquetes.origen`, que en la base local de Darío venía de una migración de `feat-bayrol` que el merge retiró;
desde T10 la crea `20261126110000_origen_del_paquete` (ver `NOTA.md` junto a la migración).

## T10 · Migraciones que arman una base nueva `[x]`

Tras el merge (2026-11-28), una base nueva no se podía armar: `20261126120000_paquetes_por_proveedor` le pone
un `CHECK` a `paquetes.origen` sin crearla, y la migración de `feat-bayrol` que la creaba
(`20261125120000_paquetes_por_proveedor`) se retiró en el merge. `prisma migrate deploy` se detenía con
«column "origen" does not exist» (reproducido en una base vacía). La «base compartida» que mencionaba la
nota de la migración ya no existe: desde la spec 038 cada uno usa su base local en Docker y producción va
aparte.

`20261126110000_origen_del_paquete`, ordenada antes, crea la columna y su `CHECK` solo si no existen
(idempotente: en una base que ya la tiene no hace nada). Comprobado: una base vacía aplica las 51
migraciones y queda igual que `schema.prisma` en paquetes, documentos y tarifas (`migrate diff`, solo el
ruido conocido de `empresa_id` y de las claves ajenas `RESTRICT`); la base local de `feat-bayrol`, que
tenía otras migraciones de paquetes, se rehízo desde cero con `local:preparar`. Producción no se tocó.

## T2 · Documentos de proveedor: subir, listar, borrar (backend) `[x]`

Rutas y servicio en `config.routes.js`/`config.controller.js`/`config.service.js`, con el mismo permiso
de `/config`. Sube al bucket `adjuntos` vía `almacenamiento.js`. Incluye `GET .../documents/:id/url`
(URL firmada bajo `/api/v1`, no `/uploads/:fichero` — esa ruta no tiene rewrite de Vercel ni proxy de
Vite, el navegador nunca llega a ella).

## T3 · El catálogo de Paquetes aprende el origen (backend) `[x]`

`SECTION_MAP.packages` en `config.service.js`: `transform`/`listTransform`/`reverseTransform` con
`origin`/`documentId`; `config.schema.js` valida el origen (el documento quedó opcional, T8). Filtro
"libre" por proveedor en `getSection`.

## T4 · Envío del documento con la cotización (backend) `[x]`

`quotes.service.js::sendQuote` agrega el documento del paquete a los adjuntos del correo cuando
`viaEmail` y la línea viene de un paquete `supplier`.

## T5 · Formulario de Paquetes en Configuración (frontend) `[x]`

Toggle Propio/Por proveedor; en `supplier` oculta las secciones de detalle y muestra proveedor +
documento (nuevo o de los ya subidos). Columna y filtro por proveedor en la lista.

## T6 · Botón de solo lectura en Ventas (frontend) `[x]`

`PlanForm.tsx`: si la línea tiene `packageId` de un paquete `supplier`, botón "Ver documento del
paquete" cuando hay documento (URL firmada al vuelo, sin prellenar nada).

## T7 · Verificación `[x]`

`node --check` de los archivos de backend tocados, `pnpm check:prisma`, `pnpm build` del frontend.
Migración aplicada con permiso. Probado en pantalla por el usuario.

## T8 · Ajustes tras la primera prueba en pantalla `[x]`

A pedido del usuario:
- **Documento opcional** y **bloque financiero de "Por proveedor" igual al de una venta real**
  (Costo Proveedor, Ganancia, IVA — `paquete_tarifas` suma `costo_proveedor`/`ta`/`incluye_iva`) en vez
  de la tarifa por persona que usa "Propio". Migración nueva (`20261127120000_ajustes_paquetes_por_proveedor`),
  aplicada.
- **Modal de detalle de un paquete, rediseñado** — el anterior (bloques de colores, una tarjeta morada
  de tarifas) no encajaba con el resto de la interfaz ("sin adornos", specs 052/064). Ahora usa filas
  `dt`/`dd` con línea divisoria, igual que `CatalogDetailModal`, y cambia de contenido según el origen.
- **En Cotizaciones, un paquete "Por proveedor" ya no pide nada para llenar** — ver decisión 12b del
  spec: se reemplaza el formulario completo por una ficha de solo lectura con los datos del catálogo y
  un selector para cambiar de paquete. En Ventas sigue el formulario completo (decisión 12, sin cambios).
- Verificación de que "Propio" comparte campos con el formulario real de venta: **se encontró que no
  comparten casi ninguno** (ver el spec para el detalle) — queda pendiente, es un tema aparte de esta
  spec, a decidir con el usuario. **Resuelto en T9** (el bloque financiero, que era lo que no calzaba).

## T9 · Tras el merge con `feat-bayrol`, y mejoras pedidas en pantalla `[x]`

El merge de `feat-bayrol` (25 commits, specs 061-066 suyas) se resolvió a favor de esta spec en todo
lo de paquetes — su propio último commit ya reconocía esta como la versión correcta. Verificación y
ajustes posteriores, a pedido del usuario:

- **Build roto por el merge, corregido**: `DataContext.tsx` perdió `addConfigItem`/`updateConfigItem`/
  `deleteConfigItem` sin conflicto textual (esta rama no había tocado esa región); se restauraron.
  `docs/specs/README.md` y `frontend/CLAUDE.md` tenían la spec 066 documentada como adoptada cuando en
  realidad se descartó junto con la 065 — corregido.
- **Paquete "Propio" sin tarifa por persona**: ahora usa el mismo bloque financiero (costo proveedor,
  ganancia, IVA) que "Por proveedor" — resuelve el pendiente de T8. `PlanForm.tsx` autocompleta ese
  precio al elegir el paquete, para cualquier origen.
- **El voucher de la cotización muestra el documento**: embebido si es imagen (grande, acotado para
  que quepa en la primera página), solo el nombre si no. La ficha del paquete en el PDF muestra solo
  el nombre del plan (sin "2 adultos" ni "Tipo de paquete" inventados, campos que esa línea nunca
  pidió). Los servicios adicionales enlazados (`linkedToPlanIndex`) se cuelgan del paquete en el PDF,
  igual que en una venta, en vez de ir en su propia sección — ver detalle técnico en `backend/CLAUDE.md`.
- **Limpieza al borrar un paquete**: su documento (archivo del bucket incluido) se borra con él si
  ningún otro paquete lo sigue usando. Borrar un documento directo ya borra también el archivo.
- **Se quitó `conTipoDelPaquete`**, colado sin conflicto en el merge (su spec 065, descartada): le
  bajaba `packageType: 'supplier'` a la línea al convertir una cotización en venta, aflojando la
  validación del asistente — la conversión vuelve a pedir el formulario completo a mano, como se
  decidió en la decisión 12 de este spec.
- **Fix aparte, no de esta spec pero descubierto al revisarla**: el modal "Ver detalles" del catálogo
  de Paquetes usaba la fila de la lista en vez de pedir el item completo — nunca mostraba documento,
  vuelo ni alojamiento, para ningún paquete. Corregido (`Config.tsx::abrirDetalleDePaquete`).
- El documento, cuando es una imagen, ahora se ve como miniatura grande (no solo un botón para
  abrirlo) tanto en Ventas como en este modal.

`pnpm build`, `pnpm check:prisma` y `node --check` de los archivos tocados, en verde. Probado con
datos sintéticos (sin servidor ni BD) para el PDF: documento imagen/no imagen, paquete "propio"
vs. "por proveedor", servicios enlazados y sueltos. No se aplicó ninguna migración.

---

## Registro

| Fecha | Tarea | Qué pasó |
|---|---|---|
| 2026-11-26 | — | Diseño vía `/brainstorming`, corregido tras ver la implementación más amplia de `feat-bayrol` (que sí tocaba Ventas): esta versión se acota a Configuración y Cotizaciones. `prod_planes.paqueteId` ya existente resultó alcanzar para la vista de solo lectura en Ventas, sin columna nueva. |
| 2026-11-26/27 | T1-T7 | Implementada, migración aplicada con permiso en la base local de Darío (esta fila decía «la base compartida»; ver T10) (ajustada para no chocar con `paquetes.origen`, que ya existía ahí de un intento anterior en `feat-bayrol`). `check:prisma` y `pnpm build` en verde. |
| 2026-11-27 | T8 | A pedido del usuario, tras la primera prueba en pantalla: documento opcional, bloque financiero de "Por proveedor" igual al de una venta real (nueva migración), modal de detalle rediseñado sin los bloques de colores, y la cotización ya no pide llenar nada para un paquete "Por proveedor". Se verificó además si "Propio" comparte campos con el formulario real de venta: casi no los comparte — queda como pendiente aparte. |
| 2026-11-28 | T9 | Tras el merge con `feat-bayrol`: fix del build, doc corregida, "Propio" con el mismo bloque financiero que "Por proveedor" (resuelve el pendiente de T8), voucher con el documento embebido y sin "2 adultos" inventados, servicios adicionales colgados del paquete en el PDF, limpieza del documento al borrar un paquete, se quitó `conTipoDelPaquete` (colado del merge, aflojaba Ventas), y fix aparte del modal de detalle del catálogo (pedía la fila de la lista, no el item completo). Sin migración. |
| 2026-11-28 | T10 | `20261126110000_origen_del_paquete`: una base nueva no se podía armar porque nada creaba `paquetes.origen`. Probado en una base vacía y en la base local rehecha. |
