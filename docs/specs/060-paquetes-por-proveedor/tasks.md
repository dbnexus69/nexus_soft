# Tareas — Spec 060

Leyenda: `[x]` hecho · `[~]` hecho, con algo por confirmar · `[ ]` pendiente

**Estado (2026-11-27).** Implementada y aplicada contra la base compartida. Probada en pantalla, con
ajustes tras la primera prueba (T8).

## T1 · Schema y migración (backend) `[x]`

`documentos_proveedor` (RLS, FKs simple y compuesta, grants, número visible); `paquetes.origen`/
`documento_proveedor_id` con su `CHECK` y FK `ON DELETE RESTRICT`. La base compartida ya tenía
`paquetes.origen` de un intento anterior en `feat-bayrol` (ver nota en la migración); la migración no lo
repite, solo agrega lo que faltaba.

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
  spec, a decidir con el usuario.

---

## Registro

| Fecha | Tarea | Qué pasó |
|---|---|---|
| 2026-11-26 | — | Diseño vía `/brainstorming`, corregido tras ver la implementación más amplia de `feat-bayrol` (que sí tocaba Ventas): esta versión se acota a Configuración y Cotizaciones. `prod_planes.paqueteId` ya existente resultó alcanzar para la vista de solo lectura en Ventas, sin columna nueva. |
| 2026-11-26/27 | T1-T7 | Implementada, migración aplicada con permiso contra la base compartida (ajustada para no chocar con `paquetes.origen`, que ya existía ahí de un intento anterior en `feat-bayrol`). `check:prisma` y `pnpm build` en verde. |
| 2026-11-27 | T8 | A pedido del usuario, tras la primera prueba en pantalla: documento opcional, bloque financiero de "Por proveedor" igual al de una venta real (nueva migración), modal de detalle rediseñado sin los bloques de colores, y la cotización ya no pide llenar nada para un paquete "Por proveedor". Se verificó además si "Propio" comparte campos con el formulario real de venta: casi no los comparte — queda como pendiente aparte. |
