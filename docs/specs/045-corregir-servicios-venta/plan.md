# Corregir los servicios de una venta — Plan de implementación

> **Para quien ejecute:** usa superpowers:executing-plans (o subagent-driven-development si el usuario autoriza subagentes) tarea por tarea. El avance se marca en `tasks.md`.

**Objetivo:** que quien tenga el permiso «Ventas › Corregir servicios» corrija un servicio de una venta no anulada con las mismas validaciones y la misma conversión que al crearla, dejando historial.

**Arquitectura:** enfoque A de la spec. La conversión formulario → filas de `saleProducts.js` se parte por línea (`lineRows`) y gana su inversa (`lineToForm`). Un servicio nuevo, `services/saleCorrection/`, carga la línea en forma de formulario, aplica las reglas puras (bloqueos de check-in, dinero, diferencias) y reescribe la línea dentro de una `transaccion` con la venta bloqueada. La venta lleva `version`, que sube con un trigger en cada `UPDATE`, para detectar ediciones simultáneas. El frontend reutiliza `ProductFormsModal` con un solo servicio.

**Stack:** Express 5, Prisma 6, CommonJS (backend); React 19, TypeScript (frontend).

**Spec:** `docs/specs/045-corregir-servicios-venta/spec.md` (léela entera antes de empezar).

## Restricciones globales

- Sin commits, push, servidores, navegador ni pruebas con BD sin permiso expreso del usuario. La migración se escribe pero no se aplica en ninguna base sin permiso; en producción, solo por orden expresa.
- Sin subagentes salvo que el usuario lo autorice.
- Identificadores y archivos nuevos en inglés; tablas y columnas en español. Comentarios, mensajes y textos de interfaz en español.
- Las escrituras corren en `prisma.transaccion` (contexto `app.empresa_id`, RLS); nunca `prisma.$transaction` a pelo. Lee `.claude/rules/database.md` antes de la T2.
- Respuesta mínima (`utils/respuestaMinima.js`) y errores con `AppError`: 422 de validación con `error.details: [{ field, message }]`, 400 de regla, 403 de alcance, 404, 409 de concurrencia.
- Una acción con alcance se declara a la vez en `utils/alcancePermisos.js::SCOPED_ACTIONS`, `roles.service.js::MODULE_ACTIONS`, `authorize.js` (`ADMIN_PERMISSIONS`, `ROLE_DEFAULT_PERMISSIONS`) y `frontend/src/types/index.tsx` (`SCOPED_ACTIONS`, `RolePermissions`, los tres `DEFAULT_*_PERMISSIONS`).
- `escribirProductos` (creación de ventas) no cambia de comportamiento.

## Foco de revisión

Lo que la spec implica y ninguna prueba obvia cubre; cada punto tiene su prueba en la tarea indicada:

1. **Ventas antiguas o incompletas** (pasajero sin documento, tramo sin aerolínea, tiquete de antes de la spec 012 con `asiento` y sin `asientos`). Abrir la corrección no revienta, y guardar sin tocar nada no cambia ninguna fila ni deja historial (`changed: false`). → T3 y T5.
2. **Céntimos.** Con una venta de 100.00 pagada por completo, bajar la TA en 0.01 se rechaza; subirla deja la venta «abonado». Se compara con `aCentimos`, nunca con flotantes crudos. → T4.
3. **Un servicio hijo de un paquete** conserva `parentDetalleId`, y corregir el paquete no toca sus hijos. → T5.
4. **Un pago registrado entre abrir y guardar** da 409 por versión, aunque el pago no toque la línea. → T5.
5. **Ver todas, corregir solo las propias:** un asesor con `sales.view = all` y `sales.correct = own` recibe 403 en la venta de otro, no 404. → T5.

---

### Tarea 1: Permiso `correct` en ventas

**Archivos:**
- Modificar: `backend/src/utils/alcancePermisos.js` (`SCOPED_ACTIONS.sales`), `backend/src/services/roles.service.js` (`MODULE_ACTIONS.sales`, `ETIQUETAS_ACCION`, `ORDEN_ACCIONES`), `backend/src/middleware/authorize.js` (`ADMIN_PERMISSIONS.sales.correct = 'all'`; `ROLE_DEFAULT_PERMISSIONS.<asesor|freelancer|…>.sales.correct = 'none'` en todos los roles que lo declaren).
- Modificar: `frontend/src/types/index.tsx` (`SCOPED_ACTIONS.sales`, `RolePermissions.sales.correct: Alcance`, `DEFAULT_*_PERMISSIONS`), `frontend/src/context/PermissionsContext.tsx` (sin envoltorio nuevo: se usa `scopeOf('sales', 'correct')`).
- Crear: `backend/tests/sale-correction.js`, script `test:correccion-venta` en `backend/package.json` (suite sin BD, crece en T3 y T4).

**Interfaces:**
- Produce: la acción `correct` del módulo `sales` con alcance `all|own|none`; etiqueta «Corregir servicios»; columna nueva al final de `ORDEN_ACCIONES` (`['view','create','edit','delete','correct']`), que solo aparece en ventas.

- [ ] **Paso 1: prueba que falla.** En `tests/sale-correction.js` (mismo estilo que `validaciones.js`: `comprobar(descripcion, condicion)`, sale con 1 si hay fallos):
  - `SCOPED_ACTIONS.sales` incluye `'correct'`.
  - `MODULE_ACTIONS.sales` incluye `'correct'` (exportarlo si no lo está).
  - `ADMIN_PERMISSIONS.sales.correct === 'all'`.
  - `ROLE_DEFAULT_PERMISSIONS.asesor.sales.correct === 'none'` y lo mismo para freelancer.
  - `leerValor('sales','correct','true') === 'all'` y `leerValor('sales','correct','xyz') === 'none'`.
  - `getEffectivePermissions({ role: 'asesor', permisos_rol: [] }).permissions.sales.correct === 'none'`. Confirma la forma exacta de `user` en `authorize.js` antes de escribir este caso.
- [ ] **Paso 2:** `cd backend && pnpm test:correccion-venta` → falla en los seis casos.
- [ ] **Paso 3:** implementa los cambios del backend.
- [ ] **Paso 4:** `pnpm test:correccion-venta` y `pnpm test:reglas-espejo` → pasan.
- [ ] **Paso 5:** cambios del frontend; `cd frontend && pnpm build` → sin errores de tipos. La matriz de roles muestra la columna «Corregir servicios» solo en Ventas. Verifícalo leyendo cómo la pantalla pinta `GET /roles/meta` (o como se llame el endpoint de `roles.service.js:192`), sin abrir el navegador.

### Tarea 2: Migración — versión de la venta e historial

**Archivos:**
- Crear: `backend/prisma/migrations/20261117120000_correcciones_venta/migration.sql`.
- Modificar: `backend/prisma/schema.prisma` (`ventas.version`, modelo `correcciones_venta` y las relaciones inversas en `ventas`, `detalle_venta`, `usuarios`, `empresas`).

**Interfaces:**
- Produce:
  - `ventas.version INT NOT NULL DEFAULT 1`. El trigger `BEFORE UPDATE` (`NEW.version := OLD.version + 1`) la sube en todo `UPDATE` de la venta, venga de donde venga, así que ningún camino de escritura actual tiene que tocarla.
  - Tabla `correcciones_venta`:
    - `id` (serial)
    - `venta_id` (int, FK compuesta con `empresa_id`)
    - `detalle_venta_id` (text, FK compuesta)
    - `usuario_id` (int **nullable**: `null` durante una suplantación, según `.claude/rules/security.md`)
    - `autor_nombre` (text not null, el nombre de quien corrigió al momento)
    - `categoria` (`ProductCategory`)
    - `estaba_revisada` (bool not null)
    - `cambios` (jsonb not null, `[{ campo, antes, despues }]`)
    - `creado_at` (timestamptz default now())
    - `empresa_id` (con el mismo default que las demás)
  - Índices: `(venta_id)` y `(empresa_id)`.
  - RLS `ENABLE` + `FORCE`, política `empresa_aislada`, `REVOKE` a anon y authenticated, `GRANT SELECT, INSERT` a `app_nexus` (sin UPDATE ni DELETE: el historial no se reescribe). Copia el patrón de `20261116120000_cruceros/migration.sql`.

- [ ] **Paso 1:** escribe la migración y el esquema.
- [ ] **Paso 2:** `cd backend && pnpm check:prisma` → sin hallazgos. `npx prisma validate` solo si no toca la base.
- [ ] **Paso 3:** pide permiso al usuario para aplicarla en la base local (`prisma migrate deploy` contra Docker) y `pnpm db:generate`. Sin permiso, deja la tarea en `[~]` con eso pendiente.

### Tarea 3: Conversión ida y vuelta de un servicio

**Archivos:**
- Crear: `backend/src/utils/flightDirections.js`, con `roundTripDirections(legs)`. Es `direccionesDeUnIdaYVuelta` movida tal cual desde `flights.service.js`, que pasa a importarla; así la prueba sin BD no carga Prisma.
- Modificar: `backend/src/services/saleProducts.js`.
- Prueba: `backend/tests/sale-correction.js`.

**Interfaces:**
- Produce, exportado de `saleProducts.js`:
  - `CATEGORY_BY_SLUG`: la entrada de `CATEGORIAS` por `categoria`.
  - `lineRows(entry, item, ctx, { detalleId, ownId, tramoIds }) -> { line, own, legs, people }`. Es pura: es el cuerpo del bucle de `escribirProductos` sin ids aleatorios forzados (`tramoIds[i]` se usa si llega) y sin resolver personas (`people` = la salida de `entry.personas(item)`). `escribirProductos` pasa a usarla sin cambiar lo que escribe.
  - `lineToForm(slug, loaded) -> object`. `loaded` es la línea de `detalle_venta` cargada con el include de `catalog/products.js::PRODUCT_INCLUDES[slug]` más `pasajeros_detalle: { include: { personas: { include: { tipos_documento: true } } } }`, `proveedores` y `tarjetas_agencia`. Devuelve el mismo objeto que acepta `body[<campo>][i]` al crear, con estas claves extra:
    - `lineId` (id de `detalle_venta`).
    - Cada tramo lleva su `id` y su `checkinStatus`.
    - Cada pasajero lleva su documento tal como está guardado.
    - `supplierPaymentMethod` = id de la tarjeta.
    - `supplier` / `supplierName` = nombre del proveedor, según `entry.proveedor`.
    - Fechas: los días como `AAAA-MM-DD` de Bogotá y las horas como `HH:mm` de Bogotá (usa `formatColombiaDate`/`formatColombiaTime` de `catalog/products.js`, exportándolas).
  - Tiquetes. Los tramos se reparten como los arma el formulario, y su orden concatenado (`legs`, `outboundStops`, `returnLeg`, `returnStops`) es igual a `orden`:
    - `one_way`: `legs = [primero]` y `outboundStops = resto`.
    - `round_trip`: la ida (según `roundTripDirections`) va en `legs[0]` + `outboundStops`; el regreso, en `returnLeg` + `returnStops`.
  - Los planes no devuelven `includedProducts`: un hijo se corrige como su propia línea.

- [ ] **Paso 1: pruebas que fallan.** Un objeto de formulario de ejemplo por categoría (las 16), con todos los campos que escribe su `fila` y una `ctx` falsa (mapas fijos de aeropuertos, aerolíneas y planes de equipaje). Por cada una:
  - `rows1 = lineRows(...)`.
  - Construye `loaded` desde `rows1` con las relaciones falsas que el include traería.
  - `rows2 = lineRows(entry, lineToForm(slug, loaded), ctx, mismosIds)`.
  - `comprobar('<slug> ida y vuelta', deepEqual(rows1, rows2))`.
  - Casos extra de tiquete:
    - `round_trip` con 3 tramos de ida y 1 de regreso → `returnLeg` es el cuarto.
    - `one_way` con 2 escalas.
    - Un pasajero de antes de la spec 012 (`asiento` sin `asientos`) → `lineToForm` no lanza (foco 1).
    - Un pasajero sin documento → `docNumber: ''`, sin lanzar.
- [ ] **Paso 2:** `pnpm test:correccion-venta` → fallan (no existen `lineRows` ni `lineToForm`).
- [ ] **Paso 3:** implementa:
  - `lineRows`, y `escribirProductos` usándola.
  - Cada `entry` de `CATEGORIAS` gana `form(own, loaded)`, la inversa de `fila`, junto a ella, para que quien cambie una cambie la otra.
  - `lineToForm`.
  - Mueve `roundTripDirections`.
- [ ] **Paso 4:** `pnpm test:correccion-venta`, `pnpm test:validaciones` y `pnpm check:prisma` → pasan.
- [ ] **Paso 5:** comprueba que `escribirProductos` no cambió. Llámala con un `tx` falso que guarde los `createMany` para un cuerpo con las 16 categorías (dos tiquetes, un plan con un hijo). Compara lo guardado con `lineRows` por elemento, salvo los ids. Déjalo como caso de la suite.

### Tarea 4: Reglas puras de la corrección

**Archivos:**
- Crear: `backend/src/services/saleCorrection/rules.js`.
- Prueba: `backend/tests/sale-correction.js`.

**Interfaces:**
- Produce:
  - `LOCKED_CHECKIN = ['realizado', 'cancelado']`.
  - `lockState(slug, loaded) -> { legIds: string[], planDirections: ('ida'|'regreso')[], passengersLocked: boolean }`:
    - Tiquete: los tramos con estado en `LOCKED_CHECKIN`.
    - Plan: `checkin_status_ida` / `_regreso`.
    - `passengersLocked` vale si hay algo bloqueado.
  - `lockViolations(slug, before, after, lock) -> [{ field, message }]`:
    - Un tramo bloqueado que falta o cambió en algún campo (`legs.1.date`: «El tramo 2 tiene el check-in realizado: devuélvelo a pendiente para corregirlo»).
    - Los vuelos de un sentido bloqueado de un plan (las fechas de ida o de regreso).
    - Con `passengersLocked`: pasajeros agregados o quitados (por documento, o por posición si no hay documento), o un asiento cambiado de un tramo bloqueado.
  - `moneyViolations({ total, paid, taTotal, grossCommission }) -> string[]` con céntimos (`aCentimos`): total < pagado y TA < bruto.
  - `formDiff(before, after) -> [{ campo, antes, despues }]`, con rutas legibles (`legs.0.date`, `passengers.1.docNumber`). Ignora `lineId`, `id` de tramo y `checkinStatus`.

- [ ] **Paso 1: pruebas que fallan.**
  - Bloqueo:
    - Tiquete con el tramo 1 `realizado`: cambiar `legs[0].date` → una violación con campo `legs.0.date`.
    - Cambiar `returnLeg.date` → ninguna.
    - Agregar un pasajero → violación.
    - Cambiar el `nroTiquete` de un pasajero → ninguna.
    - Tramo `cancelado` → igual que `realizado`.
    - Plan con `checkin_status_ida = 'realizado'`: cambiar `flightDepartureDate` → violación; cambiar `flightReturnDate` → ninguna.
  - Dinero:
    - `{ total: 99.99, paid: 100, taTotal: 50, grossCommission: 0 }` → una (foco 2).
    - `{ total: 100, paid: 100, … }` → ninguna.
    - `{ taTotal: 9.99, grossCommission: 10 }` → una.
  - Diferencias:
    - Mismo objeto → `[]`.
    - Cambiar fecha y TA → dos entradas con antes y después.
- [ ] **Paso 2:** `pnpm test:correccion-venta` → fallan.
- [ ] **Paso 3:** implementa `rules.js`.
- [ ] **Paso 4:** `pnpm test:correccion-venta` → pasan.

### Tarea 5: Servicio, rutas y prueba de API

**Archivos:**
- Crear: `backend/src/services/saleCorrection/index.js`.
- Modificar:
  - `backend/src/schemas/sales.schema.js`: `correctLineSchema = z.object({ version: z.coerce.number().int().min(1), item: z.object({}).passthrough() })`.
  - `backend/src/controllers/sales.controller.js`: `getLineForCorrection`, `correctLine`, `listCorrections`, con `alcanceDe(req)`.
  - `backend/src/routes/sales.routes.js`, antes de `/:id/products/:category`:
    - `GET /:id/products/:lineId/correction` (`sales.correct`).
    - `PUT /:id/products/:lineId` (`sales.correct`, `validate(correctLineSchema)`).
    - `GET /:id/corrections` (`sales.view`).
    - Antes de declararlas, confirma que no chocan con `/:id/products/:category`. Una categoría nunca es un uuid; si Express las confunde, usa el sufijo `/correction` en las dos rutas de la línea.
  - `backend/src/services/sales.service.js`: `_saleHeader` expone `version`.
- Prueba: crear `backend/tests/sale-correction-api.js` y el script `test:correccion-venta-api` (montaje común `tests/montaje.js`; **solo con permiso**).

**Interfaces:**
- `getLineForCorrection(saleId, lineId, alcance) -> { saleId, version, status, category, item, lock, voucherSent }`:
  - Usa `ventaVisible(..., { paraEscribir: true })`.
  - La línea tiene que ser de la venta (404 si no).
  - Venta anulada → 400.
- `correctLine(saleId, lineId, { version, item }, alcance, user) -> { id: lineId, saleId, status, version, changed, voucherSent }`. Pasos:
  1. Valida `item` con `esquemaDeCategoria(slug)` (422 con campos prefijados `item.`), `precargarCatalogos({ [responseKey]: [item] })`, `validarTiquetes` y `validarPersonas`, y resuelve la tarjeta igual que `createSale`. Si `tarjetaDe` de `sales.service.js` hay que compartirlo, extráelo a `productValidation.js` como `supplierCardId(item, catalogos)`.
  2. Dentro de `prisma.transaccion`:
     - `bloquearVenta`.
     - Relee la venta: `version` distinta → 409 `SALE_VERSION_CONFLICT` («Esta venta cambió mientras la editabas, recárgala»); anulada → 400; `esDeOtro` → 403.
     - Carga la línea, calcula `before = lineToForm`, `lock = lockState` y aplica `lockViolations` → 422.
     - Calcula `lineRows` con `ownId`, `detalleId` y los ids de los tramos que llegan.
     - Si `formDiff(before, itemNormalizado)` está vacío, no escribe nada y devuelve `changed: false`.
     - Si no:
       - `detalle_venta.update` (financieros, `linea`, proveedor, tarjeta; nunca `parentDetalleId`).
       - `<tabla>.update({ where: { detalle_venta_id } })` con `own`. No se borra: los tramos cuelgan de ella, y las columnas de check-in del plan quedan fuera de `fila`.
       - Tramos: `update` por id, `create` para los nuevos y `deleteMany` de los que faltan y no están bloqueados.
       - Pasajeros: `deleteMany` y vuelta a crear, resolviendo personas como `escribirProductos` (sin `personas.update`; extrae su bloque de personas a `resolvePeople(tx, people, catalogos, tipoDocumento)` y úsalo en los dos sitios).
       - `recalcularVenta`; con los totales nuevos, `moneyViolations` → 400 (deshace todo).
       - `is_reviewed = false`.
       - Inserta en `correcciones_venta`: `usuario_id` es `null` si `req.suplantacion`, y `autor_nombre` viene de `user`.
  3. `voucherSent`: existe alguna fila de `vouchers_venta` de la venta.
- `listCorrections(saleId, alcance) -> [{ id, at, author, category, lineId, wasReviewed, changes }]`, de la más reciente a la más antigua.

- [ ] **Paso 1: prueba de API que falla** (escríbela; córrela solo con permiso). Datos de montaje:
  - Una agencia.
  - Admin; asesor A (`sales.view = all`, `correct = own`); asesor B sin `correct`.
  - Una venta de A con un tiquete de dos tramos y un hotel, un abono parcial y un comisionista.
  - Una venta de B pagada y revisada.
  - Un plan con un hotel hijo.

  Casos:
  1. Sin `correct` → 403.
  2. A corrige la venta de B → 403 (foco 5).
  3. GET de corrección → `item` y `version`.
  4. Corregir la fecha del tramo 2 → 200, `changed: true`, una entrada de historial con `legs.1.date`.
  5. Guardar el mismo `item` → `changed: false` y sin historial nuevo (foco 1).
  6. Check-in del tramo 1 marcado `realizado` por la API de vuelos, y cambiar su fecha → 422 `item.legs.0.date`. Devuelto a pendiente → 200, y el tramo conserva `checkin_docs`.
  7. Agregar un pasajero con el tramo 1 `realizado` → 422.
  8. TA por debajo de la comisión → 400 y la venta no cambia.
  9. Total por debajo de lo abonado → 400.
  10. Subir el total de la venta pagada de B (como admin) → `status: 'abonado'` y `isReviewed: false`.
  11. Versión vieja tras registrar un pago → 409 (foco 4).
  12. Corregir el hotel hijo del plan → conserva `parentDetalleId`, y el plan no cambia (foco 3).
  13. Venta anulada → 400.
  14. `GET /corrections` con un asesor que puede ver la venta → la lista.
  15. Una 2.ª agencia no ve ni corrige → 404.
- [ ] **Paso 2:** con permiso, `pnpm local:up`, `pnpm local:preparar` (con la T2 aplicada) y `pnpm test:correccion-venta-api` → fallan.
- [ ] **Paso 3:** implementa el servicio, el schema, el controller y las rutas.
- [ ] **Paso 4:** sin BD: `pnpm check:prisma` y `pnpm test:correccion-venta`. Con permiso: `pnpm test:correccion-venta-api`, `pnpm test:vuelos-api` (los tramos y el check-in no cambiaron), `pnpm test:iva-opcional` y `pnpm test:aislamiento-api` → pasan.

### Tarea 6: Pantalla de corrección e historial

**Archivos:**
- Modificar:
  - `frontend/src/hooks/useSales.ts`: `getLineForCorrection`, `correctLine`, `listCorrections`, con el cliente de API del hook.
  - `frontend/src/types/index.tsx`: `LineCorrection`, `CorrectionEntry` y `version` en `Sale`.
  - `frontend/src/components/sales/detail/ServiceRow.tsx`: prop `onCorrect?: (item) => void`, que pinta «Corregir» en cada servicio desplegado. Para el `lineId`, usa el `detalleId` que ya lleva cada item (compruébalo en `_loadProducts`); si no lo lleva, agrégalo en el backend como `detalleId`.
  - `frontend/src/components/sales/SaleDetailModal.tsx`:
    - `onCorrect` solo si `scopeOf('sales','correct')` es `all`, o `own` en venta propia, y la venta no está anulada.
    - Sección «Historial de correcciones» que carga `listCorrections` al desplegarse.
    - Recarga la venta y sus servicios tras guardar.
  - `frontend/src/components/sales/wizard/ProductFormsModal.tsx`, `forms/TicketForm.tsx` y `forms/PlanForm.tsx`: prop opcional `lock?: { legIds: string[]; planDirections: string[]; passengersLocked: boolean }`. Los campos bloqueados quedan de solo lectura y aparece el aviso «Check-in realizado: devuélvelo a pendiente para corregirlo». Con `passengersLocked` se ocultan agregar y quitar pasajero, y los asientos de los tramos bloqueados.
- Crear: `frontend/src/components/sales/CorrectServiceModal.tsx`:
  - Arma un `WizardFormData` con `INITIAL_FORM` y solo `[key]: [item]`, y renderiza `ProductFormsModal` con `activeIdx = 0` y `lock`.
  - «Guardar» llama a `correctLine` con `version`.
  - Si la respuesta es 409, muestra el aviso y el botón «Recargar».
  - Con `voucherSent`, muestra «El voucher ya se envió al cliente: reenvíalo si hace falta».
  - Muestra los 422 por campo, como el asistente.

- [ ] **Paso 1:** implementa. Los textos van tal como los fija la spec.
- [ ] **Paso 2:** `cd frontend && pnpm build` → sin errores.
- [ ] **Paso 3:** pide permiso para la revisión en navegador. Casos:
  - Corregir la fecha de un tramo.
  - Tramo bloqueado.
  - Aviso de voucher.
  - 409 con dos pestañas.
  - Historial.
  - Asesor sin permiso, que no ve el botón.

  Sin permiso, la tarea queda en `[~]`.

### Tarea 7: Documentación y cierre

**Archivos:**
- Modificar:
  - `backend/CLAUDE.md`: la frase «No se añaden, editan ni borran productos de una venta existente» pasa a «No se añaden ni borran servicios de una venta existente; se corrigen con `PUT /sales/:id/products/:lineId` (spec 045)», más una viñeta corta con las reglas de la 045.
  - `.claude/rules/testing.md`: las dos suites nuevas.
  - `.claude/rules/security.md`: la acción `correct` entre los puntos sincronizados, si hace falta.
  - `docs/specs/045-corregir-servicios-venta/spec.md` (estado) y `tasks.md` (registro).
  - Nota en `docs/specs/002-*/tasks.md` T8: la decisión de 2026-09-25 la reemplaza la spec 045.
- [ ] **Paso 1:** actualiza la documentación.
- [ ] **Paso 2:** `pnpm test:correccion-venta`, `pnpm test:validaciones`, `pnpm test:reglas-espejo`, `pnpm check:prisma` y `cd frontend && pnpm build` → pasan. Anota en `tasks.md` lo que se corrió y lo que quedó pendiente de permiso.
