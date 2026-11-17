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

1. **Ventas antiguas o incompletas** (pasajero sin documento, tramo sin aerolínea, tiquete de antes de la spec 012 con `asiento` y sin `asientos`). Abrir la corrección no revienta. Guardar sin tocar nada una venta que cumple las reglas de hoy no cambia ninguna fila ni deja historial (`changed: false`); una a la que le falta algo que hoy se exige da 422 con el campo, aunque no se haya tocado (decisión del usuario: se completa al corregir). → T3 y T5.
2. **Céntimos.** Con una venta de 100.00 pagada por completo, bajar la TA en 0.01 se rechaza; subirla deja la venta «abonado». Se compara con `aCentimos`, nunca con flotantes crudos. → T4.
3. **Un servicio hijo de un paquete** conserva `parentDetalleId`, y corregir el paquete no toca sus hijos. → T5.
4. **Un pago registrado entre abrir y guardar** da 409 por versión, aunque el pago no toque la línea. → T5.
5. **Ver todas, corregir solo las propias:** un asesor con `sales.view = all` y `sales.correct = own` recibe 403 en la venta de otro, no 404. → T5.
6. **El estado de check-in del tiquete no se pisa.** La `fila` del tiquete escribe `checkin_status: 'pendiente'` (es para la creación). Al actualizar `prod_tiqueteria` se quita esa clave y, tras tocar los tramos, se llama a `recalcularProducto`. Un tiquete con todos los tramos realizados sigue «realizado» tras corregir su número de vuelo. → T5.
7. **Un tramo ajeno no se toca.** Un `id` de tramo de otra venta de la misma agencia (la RLS lo deja pasar) da 422 y no cambia nada; `update` y `deleteMany` filtran siempre por `prod_tiqueteria_id`. → T5.
8. **El precio sale de la TA.** `lineToForm` no devuelve `total` ni `subtotal`: `precioProducto` tomaría ese valor en vez de costo + TA + IVA, y cambiar la TA no cambiaría el precio. → T3 y T5.
9. **Los asientos siguen a su tramo.** Quitar el tramo 1 (pendiente) de un tiquete cuyo tramo 2 está realizado: el tramo 2 pasa a `orden = 1`, sus asientos pasan a `tramo: 1`, y no hay violación de bloqueo. → T3, T4 y T5.
10. **Un check-in a la vez que la corrección.** La corrección bloquea `prod_tiqueteria` (`FOR UPDATE`, el mismo cerrojo que `recalcularProducto`) antes de calcular el bloqueo, para no leer un tramo como pendiente mientras otro lo marca realizado. → T5.

---

### Tarea 1: Permiso `correct` en ventas

**Archivos:**
- Modificar: `backend/src/utils/alcancePermisos.js` (`SCOPED_ACTIONS.sales`), `backend/src/services/roles.service.js` (`MODULE_ACTIONS.sales`, `ETIQUETAS_ACCION`, `ORDEN_ACCIONES`), `backend/src/middleware/authorize.js` (`ADMIN_PERMISSIONS.sales.correct = 'all'`; `ROLE_DEFAULT_PERMISSIONS.<asesor|freelancer|…>.sales.correct = 'none'` en todos los roles que lo declaren).
- Modificar: `frontend/src/types/index.tsx` (`SCOPED_ACTIONS.sales`, `RolePermissions.sales.correct: Alcance`, `DEFAULT_*_PERMISSIONS`), `frontend/src/context/PermissionsContext.tsx` (sin envoltorio nuevo: se usa `scopeOf('sales', 'correct')`), `frontend/src/components/users/PermissionsGrid.tsx` (subfila de las acciones extra).
- Crear: `backend/tests/sale-correction.js`, script `test:correccion-venta` en `backend/package.json` (suite sin BD, crece en T3 y T4).

**Interfaces:**
- Produce: la acción `correct` del módulo `sales` con alcance `all|own|none`; etiqueta «Corregir servicios». **No** entra en `ORDEN_ACCIONES`: esa lista son las columnas de la tabla, comunes a todos los módulos (`PermissionsGrid` pinta «—» donde un módulo no tiene la acción), y una quinta columna quedaría vacía en nueve módulos. En su lugar, `getSchema()` da a cada módulo, además de `actions`, una lista `extraActions: [{ key, label, type }]` con las acciones de `MODULE_ACTIONS[modulo]` que no están en `ORDEN_ACCIONES` (hoy solo `sales.correct`, `type: 'scope'`). `PermissionsGrid` pinta cada una como una subfila sangrada «↳ Corregir servicios» bajo su módulo, con el mismo selector `Alcance` y el mismo `maximo` (el alcance de «Ver»). El guardado no cambia: `PUT /roles/:rol/permissions` ya recorre `MODULE_ACTIONS` (`roles.service.js:241`); confírmalo, y que la pantalla manda el valor de `correct` dentro de `sales`.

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
- [ ] **Paso 5:** cambios del frontend; `cd frontend && pnpm build` → sin errores de tipos. Añade a la suite un caso sobre `getSchema()`: ningún módulo tiene `correct` en `actions`, `sales.extraActions` es `[{ key: 'correct', … type: 'scope' }]` y los demás módulos tienen `extraActions` vacío. La tabla sigue con cuatro columnas; la subfila se revisa en navegador en la T6 (con permiso).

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
  - `lineRows(entry, item, ctx, { detalleId, ownId }) -> { line, own, legs, people }`. Es pura: es el cuerpo del bucle de `escribirProductos` sin resolver personas (`people` = la salida de `entry.personas(item)`). Cada tramo toma su id de `leg.id` si lo trae, y uno nuevo si no; no se pasan ids por posición, porque `tramos()` se salta los tramos incompletos y la posición dejaría de coincidir. `escribirProductos` pasa a usarla sin cambiar lo que escribe (en la creación ningún tramo trae `id`).
  - Asientos por tramo: `lineToForm` añade a cada asiento el `legId` de su tramo (`{ tramo, asiento, legId }`). `lineRows` convierte cada asiento con `legId` al `orden` que ese tramo tiene ahora (y descarta los de un tramo que ya no está); un asiento sin `legId` (creación, o un tramo nuevo) conserva su `tramo`. `asientosDe` deja pasar `legId` solo hasta esa conversión: nunca se guarda en `pasajeros_detalle.asientos`.
  - `lineToForm(slug, loaded) -> object`. `loaded` es la línea de `detalle_venta` cargada con el include de `catalog/products.js::PRODUCT_INCLUDES[slug]` más `pasajeros_detalle: { include: { personas: { include: { tipos_documento: true } } } }`, `proveedores` y `tarjetas_agencia`. Devuelve el mismo objeto que acepta `body[<campo>][i]` al crear, con estas claves extra:
    - `lineId` (id de `detalle_venta`).
    - Cada tramo lleva su `id` y su `checkinStatus`.
    - Cada pasajero lleva su documento tal como está guardado.
    - `supplierPaymentMethod` = id de la tarjeta.
    - `supplier` / `supplierName` = nombre del proveedor, según `entry.proveedor`.
    - Fechas: los días como `AAAA-MM-DD` de Bogotá y las horas como `HH:mm` de Bogotá (usa `formatColombiaDate`/`formatColombiaTime` de `catalog/products.js`, exportándolas).
    - Dinero: `ta`, `supplierCost` e `incluyeIva`; **nunca** `total` ni `subtotal` (foco 8).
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
    - Asientos (foco 9): tiquete de 3 tramos con asientos en los tres; quitar el tramo 1 del formulario de `lineToForm` → `lineRows` deja dos tramos con `orden` 1 y 2 y los asientos de los antiguos tramos 2 y 3 en `tramo` 1 y 2; ninguno queda con `legId`.
    - `lineToForm` de cualquier categoría no tiene `total` ni `subtotal`, y `datosFinancieros` de su salida da el mismo `subtotal` que la fila cargada.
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
    - Un tramo bloqueado que falta o cambió en algún dato (`legs.1.date`: «El tramo 2 tiene el check-in realizado: devuélvelo a pendiente para corregirlo»). Los tramos se emparejan por `id`, no por posición: moverse de posición (porque se quitó o agregó otro tramo) no es un cambio.
    - Los vuelos de un sentido bloqueado de un plan (las fechas de ida o de regreso).
    - Con `passengersLocked`: pasajeros agregados o quitados (por documento, o por posición si no hay documento), o un asiento cambiado de un tramo bloqueado (comparado por `legId`, no por `tramo`).
    - Un `id` de tramo que no está entre los tramos cargados de la línea (`legs.2.id`: «Ese tramo no pertenece a este tiquete»).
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
    - Tramo 2 `realizado`; quitar el tramo 1 → ninguna violación (foco 9). Cambiar el asiento de un pasajero en el tramo 2 → violación.
    - Un tramo con un `id` que no es de la línea → violación (foco 7).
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
     - En un tiquete, bloquea `prod_tiqueteria` con `FOR UPDATE` (el cerrojo de `recalcularProducto`) antes de leer los tramos (foco 10).
     - Carga la línea, calcula `before = lineToForm`, `lock = lockState` y aplica `lockViolations` → 422.
     - Calcula `rowsBefore = lineRows(before)` y `rowsAfter = lineRows(item)` con el mismo `ownId` y `detalleId`.
     - **Si hubo cambios se decide comparando las filas** (`rowsBefore` frente a `rowsAfter`), no los formularios: el formulario de la pantalla trae `''` donde la base tiene `null`, claves propias de la interfaz y valores por defecto, y compararlo tal cual dejaría historial falso. Si las filas son iguales, no escribe nada y devuelve `changed: false`.
     - El historial se calcula después de escribir: se relee la línea con el mismo include dentro de la transacción y se compara `formDiff(before, lineToForm(releída))`. Los dos lados salen de la base por la misma conversión, así que solo aparece lo que de verdad cambió.
     - Si no:
       - `detalle_venta.update` (financieros, `linea`, proveedor, tarjeta; nunca `parentDetalleId`).
       - `<tabla>.update({ where: { detalle_venta_id } })` con `own`, **sin `checkin_status`** (foco 6). No se borra: los tramos cuelgan de ella, y las columnas de check-in del plan quedan fuera de `fila`.
       - Tramos: `updateMany({ where: { id, prod_tiqueteria_id } })` por cada uno (nunca `update` solo por id; foco 7), `create` para los nuevos y `deleteMany({ where: { prod_tiqueteria_id, id: { notIn }, checkin_status: { notIn: LOCKED_CHECKIN } } })` de los que faltan. Luego `recalcularProducto`.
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
  16. Tiquete con todos los tramos `realizado`: corregir su `observations` → 200 y `prod_tiqueteria.checkin_status` sigue `realizado` (foco 6).
  17. Un `id` de tramo de la otra venta de la agencia → 422, y ese tramo no cambia (foco 7).
  18. Subir la TA en 100 → `subtotal` de la línea sube en 119 (con IVA) y el total de la venta igual (foco 8).
  19. Tramo 2 `realizado`, quitar el tramo 1 → 200; el tramo 2 conserva id, check-in y documentos, queda con `orden = 1`, y los asientos de los pasajeros en ese tramo pasan a `tramo: 1` (foco 9).
  20. Un tiquete sin reserva del titular (insertado a mano, como una venta antigua) guardado sin cambios → 422 con el campo (foco 1).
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
  - `frontend/src/components/sales/wizard/ProductFormsModal.tsx`, `forms/TicketForm.tsx` y `forms/PlanForm.tsx`: prop opcional `lock?: { legIds: string[]; planDirections: string[]; passengersLocked: boolean }`. Los campos bloqueados quedan de solo lectura y aparece el aviso «Check-in realizado: devuélvelo a pendiente para corregirlo». Con `passengersLocked` se ocultan agregar y quitar pasajero, y los asientos de los tramos bloqueados. Un tramo bloqueado no tiene botón de quitar.
  - `ProductFormsModal`, con una prop `correcting?: boolean`: oculta el selector del paquete al que se liga el servicio (`linkedToPlanIndex`, líneas ~116–146), el «agregar servicio incluido» del paquete (~204) y el cambio a otro formulario (`onSwitchForm`).
  - `forms/TicketForm.tsx`, asientos (foco 9): al escribir un asiento se guarda también el `legId` del tramo (si el tramo tiene `id`), y el valor mostrado se busca por `legId` cuando lo hay y por `tramo` si no. Así un asiento no salta de tramo al quitar uno anterior. En la creación ningún tramo tiene `id` y todo sigue como hoy.
- Crear: `frontend/src/components/sales/CorrectServiceModal.tsx`:
  - Arma un `WizardFormData` con `INITIAL_FORM` y solo `[key]: [item]`, y renderiza `ProductFormsModal` con `activeIdx = 0` y `lock`.
  - «Guardar» llama a `correctLine` con `version`.
  - Si la respuesta es 409, muestra el aviso y el botón «Recargar».
  - Con `voucherSent`, muestra «El voucher ya se envió al cliente: reenvíalo si hace falta».
  - Muestra los 422 por campo, como el asistente (incluye los de una venta antigua a la que le falta algo; foco 1).
  - Antes de enviar, si algún tramo que traía `id` ya no está en el formulario y tenía documentos de check-in (`lock`/`item` lo dicen; agrégalo al GET si hace falta, p. ej. `hasCheckinDocs` por tramo), pide confirmación: «Se borrará el tramo X con sus documentos de check-in». Pasa al cambiar de «ida y vuelta» a «solo ida» (`TicketForm.tsx:384` borra `returnLeg`) o al quitar un tramo.

- [ ] **Paso 1:** implementa. Los textos van tal como los fija la spec.
- [ ] **Paso 2:** `cd frontend && pnpm build` → sin errores.
- [ ] **Paso 3:** pide permiso para la revisión en navegador. Casos:
  - Corregir la fecha de un tramo.
  - Tramo bloqueado.
  - Aviso de voucher.
  - 409 con dos pestañas.
  - Historial.
  - Asesor sin permiso, que no ve el botón.
  - Matriz de permisos: la subfila «↳ Corregir servicios» bajo Ventas, limitada por «Ver», y que se guarda.
  - Quitar un tramo anterior a otro con asientos: los asientos no saltan.
  - Pasar a «solo ida» con un regreso que tiene documentos: aviso antes de guardar.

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
