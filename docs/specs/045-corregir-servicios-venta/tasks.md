# Tareas — Spec 045

Leyenda: `[x]` hecho · `[~]` hecho, con algo por confirmar · `[ ]` pendiente

**Estado (2026-11-17).** Spec y plan escritos; implementación sin empezar.

## T1 · Permiso `correct` en ventas `[ ]`

Acción con alcance en backend y frontend; admin `all`, el resto `none` por defecto; suite sin BD `test:correccion-venta`.

## T2 · Migración: versión de la venta e historial `[ ]`

`ventas.version` con trigger y tabla `correcciones_venta` con RLS. No se aplica sin permiso.

## T3 · Conversión ida y vuelta de un servicio `[ ]`

`lineRows` y `lineToForm` en `saleProducts.js` para las 16 categorías; `escribirProductos` sin cambio de comportamiento; `roundTripDirections` a `utils/flightDirections.js`.

## T4 · Reglas puras de la corrección `[ ]`

`saleCorrection/rules.js`: bloqueos de check-in, dinero en céntimos, diferencias.

## T5 · Servicio, rutas y prueba de API `[ ]`

`GET /sales/:id/products/:lineId/correction`, `PUT /sales/:id/products/:lineId`, `GET /sales/:id/corrections`; suite `test:correccion-venta-api` (con permiso).

## T6 · Pantalla de corrección e historial `[ ]`

«Corregir» en cada servicio, modal con el formulario del asistente, bloqueos visibles, 409, aviso de voucher, historial.

## T7 · Documentación y cierre `[ ]`

`backend/CLAUDE.md`, reglas de pruebas y seguridad, nota en la spec 002 T8.

## Registro

| Fecha | Tarea | Qué pasó |
|---|---|---|
| 2026-11-17 | — | Spec escrita y aprobada tras `/brainstorming`. Decisiones del usuario: permiso nuevo por rol con alcance (opcional por agencia vía la matriz); se corrigen datos e importes, sin agregar ni quitar servicios; ventas pagadas sí se corrigen, anuladas no; corregir quita la marca de revisada; tramo con check-in realizado o cancelado bloqueado (y pasajeros del tiquete); se agregan y quitan pasajeros; el nombre de una persona existente no se cambia desde la venta; historial visible para quien ve la venta; corrección servicio por servicio desde el detalle; enfoque A (mismo código que la creación). |
| 2026-11-17 | — | Plan escrito. Decisiones del plan: versión por trigger (`BEFORE UPDATE` en `ventas`), así ningún camino de escritura actual tiene que tocarla; `usuario_id` del historial nulo durante una suplantación, con `autor_nombre`; la fila de la categoría se actualiza, no se borra (de ella cuelgan los tramos, y el check-in del plan vive en ella). |
| 2026-11-17 | — | Revisión del plan contra el código. Corregido: la `fila` del tiquete pisaba `checkin_status` (se quita al actualizar y se llama a `recalcularProducto`); los tramos se actualizaban por un id del cliente sin filtrar por tiquete (ahora `prod_tiqueteria_id` en todo `update`/`deleteMany`, 422 si no es suyo); los ids de tramo iban por posición (ahora `leg.id`); `changed` se decide comparando filas, no formularios; `lineToForm` nunca devuelve `total`/`subtotal`; se bloquea `prod_tiqueteria` antes de leer el check-in; el formulario oculta el enlace a paquete y agregar servicios incluidos. Decisiones del usuario: los asientos siguen a su tramo por id (se pueden agregar y quitar tramos antes de uno bloqueado); una venta antigua incompleta se completa al corregir (422 aunque no se toque); cambiar el tipo de vuelo se permite con aviso si se borra un tramo con documentos; «Corregir servicios» va como subfila bajo Ventas en la matriz, no como quinta columna. |
