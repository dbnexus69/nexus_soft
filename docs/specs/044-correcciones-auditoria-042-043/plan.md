# Plan — Spec 044, correcciones de la auditoría de cruceros y correo

> **Para quien ejecute:** se ejecuta tarea a tarea, en orden; cada paso es una casilla en `tasks.md`. Sin subagentes salvo que el usuario lo pida (`CLAUDE.md`).

**Objetivo:** cerrar los hallazgos de la auditoría que quedaron fuera de los bloqueantes ya corregidos: docs desactualizados, validación del crucero, adultos por defecto, calendario que oculta fallos y correos con HTML sin escapar y con la contraseña en claro.

**Arquitectura:** cambios locales en módulos que ya existen. La validación entra en `EXTRAS` de `products.schema.js` (la usan venta y cotización); la fila del crucero se arma en una función pura exportada de `saleProducts.js`; los eventos del calendario, en una función pura exportada de `flights.service.js`; el HTML de los 6 correos, en funciones puras de un archivo nuevo, `utils/emailTemplates.js`. Todo lo nuevo se prueba sin base.

**Stack:** Express 5, Prisma 6, CommonJS, Zod; React 19 + TS. Sin dependencias nuevas ni migraciones.

**Spec:** `docs/specs/044-correcciones-auditoria-042-043/spec.md`.

**Nombres:** desde T2 los archivos ya tienen su nombre en inglés; las tareas siguientes usan los nombres nuevos.

## Restricciones globales

- Identificadores nuevos en inglés; los que se toquen en español se renombran con todas sus referencias. Campos Prisma y del contrato de la API no se renombran.
- Comentarios, docs y textos de interfaz en español; `console.error` en inglés con etiqueta `SCREAMING_SNAKE_CASE`.
- No se edita `20261116120000_cruceros/migration.sql` ni se crea migración.
- Ninguna regla nueva cambia la validación de las otras categorías.
- Sin permiso: solo `pnpm check:prisma`, `pnpm test:validaciones`, `pnpm test:voucher-plantilla`, `pnpm test:reglas-espejo` (backend) y `pnpm build` (frontend). Nada con BD, servidor ni navegador.
- Commit solo si el usuario lo pide.
- Párrafos de los `.md` en una sola línea.

## Contrato de la fecha de una parada

`date` es vacío, un día `AAAA-MM-DD` o un día y hora `AAAA-MM-DDTHH:mm` / `AAAA-MM-DDTHH:mm:ss`, siempre hora de Bogotá, sin `Z` ni desfase. El día tiene que existir (año bisiesto incluido), la hora 00–23 y los minutos y segundos 00–59. El día de la parada es su parte `AAAA-MM-DD` tal cual: ni el calendario ni el voucher la pasan por `new Date`, que la leería en la zona del servidor (UTC en Render) y movería las horas cercanas a medianoche al día anterior.

## Riesgos a vigilar en la revisión

1. **Cotización a medio armar:** una parada sin puerto o sin fecha, y `adultsCount: ""` (el formulario lo manda así al vaciar el campo), pasan; solo se rechaza lo que está mal, no lo vacío. → T3.
2. **Hora cerca de medianoche:** `2026-12-01T00:30` y `2026-11-30T23:59` quedan en su día escrito, con el proceso en `TZ=UTC` y en `TZ=America/Bogota`. → T4 (la prueba corre el caso con las dos zonas).
3. **Nombre con `<`, `&` o comillas** (p. ej. «O'Brien & Hijos <SAS>») en cualquiera de los 6 correos: se ve literal y no rompe el HTML. → T5.
4. **Cruceros que no cargan:** los vuelos del mes se siguen viendo y el aviso no tapa el error de vuelos si los dos fallan. → revisión manual de T4.
5. **PDF guardado con el itinerario viejo:** con los mismos datos de venta o cotización, un voucher o PDF generado antes del cambio se reutilizaría por su huella. → T4 sube `TEMPLATE_VERSION` de las dos plantillas.
6. **Renombre incompleto:** un `require`/`import` con el nombre viejo solo falla al cargar ese módulo. → T2 lo comprueba con `grep` y cargando cada módulo.
7. **Hora de parada mostrada en un navegador fuera de Colombia:** `formatDate` del frontend lee una fecha con hora en la zona del navegador. No lo corrige esta spec (el formulario hoy solo guarda días); queda anotado. → ninguna tarea.

## Mapa de archivos

| Archivo | Cambio |
|---|---|
| `docs/specs/042-cruceros/spec.md` | decisión 3 y tabla: `{ port, date }` y el contrato de la fecha |
| `docs/specs/043-correo-transaccional/plan.md` | `sendQuoteSchema`; solo `true` manda correo; sin default en el frontend |
| `backend/src/schemas/products.schema.js` | `entero(min, max)`, `cruiseStopDate`, `EXTRAS.cruise` |
| `backend/src/services/ventaProductos.js` → `saleProducts.js` | renombre (T2); `cruiseRow` exportada; 2 adultos y 0 menores si no llegan |
| `backend/src/services/flights.service.js` | `cruiseCalendarEvents` exportada; `listCruiseCalendar` la usa; plantilla de check-in sale a `emailTemplates.js` |
| `backend/src/services/voucher/secciones.js` → `sections.js` | renombre (T2); `cruiseItinerary` muestra día y hora escritos, sin convertir |
| `backend/src/services/voucher/plantilla.js` → `template.js` y `backend/src/services/quotes/plantilla.js` → `template.js` | renombre (T2); `PLANTILLA_VERSION` → `TEMPLATE_VERSION`, voucher 6 → 7 y cotización 3 → 4 (T4) |
| `backend/src/services/{sales.service,quotes.service,perfilEmpresa.service}.js`, `voucher/index.js`, `quotes/index.js`, `backend/tests/voucher-plantilla.js`, `frontend/src/pages/Itineraries.tsx` | imports con los nombres nuevos (T2) |
| `frontend/src/components/itineraries/CalendarioVuelos.tsx` → `FlightCalendar.tsx` | renombre del archivo y del componente (T2); aviso si fallan los cruceros; límite de 3 y «+N más» con vuelos y cruceros juntos |
| `backend/src/utils/emailTemplates.js` (nuevo) | `escapeHtml` y las 6 plantillas |
| `backend/src/services/{voucher/index,quotes.service,users.service,auth.service}.js` | usan su plantilla de `emailTemplates.js`; bienvenida sin contraseña |
| `backend/tests/validaciones.js` | casos de crucero, fila, calendario y correo (sin BD) |
| `backend/CLAUDE.md`, `frontend/CLAUDE.md`, `.claude/rules/*.md`, `README.md` | nombres nuevos (T2); líneas de cruceros y de correo (T6) |

---

### T1 · Documentación de 042 y 043

**Archivos:** `docs/specs/042-cruceros/spec.md` (decisión 3, fila `itinerario` de la tabla), `docs/specs/043-correo-transaccional/plan.md` (filas 11-14).

- [x] 042: `{ puerto, fecha }` → `{ port, date }`, con el contrato de la fecha en una frase y la nota «corrección de la spec 044: son los nombres que guarda el formulario».
- [x] 043: `sendQuote(id, alcance, { viaEmail })` con default `false`; el controlador lee `req.validatedBody?.viaEmail === true` tras `validate(sendQuoteSchema)`; `api/quotes.ts` y `useQuotes.ts` reciben `viaEmail` sin default.
- [x] Comprobar: `grep -rn "puerto, fecha\|!== false\|viaEmail = true" docs/specs/042-cruceros docs/specs/043-correo-transaccional` no devuelve nada fuera de los registros de `tasks.md`.

### T2 · Renombre de archivos al inglés

**Archivos:** `git mv` de `backend/src/services/voucher/secciones.js` → `sections.js`, `backend/src/services/voucher/plantilla.js` → `template.js`, `backend/src/services/quotes/plantilla.js` → `template.js`, `backend/src/services/ventaProductos.js` → `saleProducts.js`, `frontend/src/components/itineraries/CalendarioVuelos.tsx` → `FlightCalendar.tsx`. Imports en `sales.service.js`, `quotes.service.js`, `perfilEmpresa.service.js`, `voucher/index.js`, `quotes/index.js`, `voucher/template.js`, `quotes/template.js`, `backend/tests/voucher-plantilla.js` y `frontend/src/pages/Itineraries.tsx`. Docs vivos: `backend/CLAUDE.md`, `frontend/CLAUDE.md`, `.claude/rules/*.md`, `README.md`.

**Interfaces:**
- Produce: los cinco módulos con su nombre nuevo y las mismas exportaciones; el componente se exporta como `FlightCalendar` (antes `CalendarioVuelos`). Nada más cambia de nombre en esta tarea.

- [x] Renombrar con `git mv` (conserva el historial) y actualizar cada import y el nombre del componente.
- [x] Actualizar los docs vivos; los registros de otras specs no se tocan.
- [x] Comprobar: `grep -rn "secciones'\|/plantilla'\|ventaProductos\|CalendarioVuelos" backend/src backend/tests backend/scripts frontend/src` no devuelve nada; `node -e "require('./src/services/sales.service'); require('./src/services/quotes.service'); require('./src/services/voucher'); require('./src/services/quotes')"` en `backend/` carga sin error.
- [x] Correr `pnpm test:voucher-plantilla`, `pnpm check:prisma` y `pnpm build` (frontend): en verde, sin cambios de comportamiento.

### T3 · Validación del crucero y fila guardada

**Archivos:** `backend/src/schemas/products.schema.js` (junto a `fecha`/`texto` y en `EXTRAS`), `backend/src/services/saleProducts.js` (entrada `cruiseData` y `module.exports`), `backend/tests/validaciones.js`.

**Interfaces:**
- Produce: `EXTRAS.cruise = { itinerary, nights, adultsCount, childrenCount }` (la recogen `esquemaDeCategoria('cruise')` y su variante `relajado`).
- Produce: `cruiseStopDate` (regla Zod de la fecha de parada) y `parseCruiseStopDate(value) → { day: 'AAAA-MM-DD', time: 'HH:mm' | null } | null`, `cruiseStopDate` en `products.schema.js` y `parseCruiseStopDate` en `utils/fechas.js`, compartida por esquema, calendario y voucher.
- Produce: `cruiseRow(cruise) → { naviera, nombre_barco, …, adultos_count, menores_count, … }`, exportada de `saleProducts.js`; la entrada `cruiseData` de `CATEGORIAS` usa `fila: cruiseRow`.

- [x] **Pruebas primero**, bloque «Crucero» en `validaciones.js`, con `const crucero = (extra, opciones) => esquemaDeCategoria('cruise', opciones).safeParse({ ta: 1000, supplierCost: 5000, ...extra })` y `campoDe`:
  - aceptan: `{}`; `{ itinerary: [] }`; `{ itinerary: [{ port: 'Miami', date: '2026-12-01' }, { port: '', date: '' }, {}] }`; `{ adultsCount: '' }`; `{ adultsCount: 1, childrenCount: 0, nights: 0 }`; `{ adultsCount: '2' }`; `{ nights: 365, adultsCount: 20, childrenCount: 20 }`; fechas `2028-02-29`, `2026-12-01T00:30`, `2026-12-01T23:59:59`.
  - rechazan, con el campo: `{ adultsCount: 0 }` → `adultsCount`; `{ adultsCount: 21 }`, `{ adultsCount: '21' }` → `adultsCount`; `{ adultsCount: 1.5 }` → `adultsCount`; `{ childrenCount: -1 }`, `{ childrenCount: 21 }` → `childrenCount`; `{ nights: 366 }`, `{ nights: '2147483648' }`, `{ nights: 'abc' }` → `nights`; fechas `2026-02-29`, `2026-02-30`, `2026-13-01`, `2026-12-01T24:00`, `2026-12-01T10:60`, `2026-12-01T10:00Z`, `2026-12-01T10:00-05:00`, `basura` → `itinerary.0.date`; `{ itinerary: [{ port: 'x'.repeat(121) }] }` → `itinerary.0.port`; `{ itinerary: Array(31).fill({}) }` → `itinerary`; `{ itinerary: 'Miami' }` → `itinerary`.
  - `{ adultsCount: 0 }` y `2026-02-30` también se rechazan con `{ relajado: true }`.
  - otra categoría no cambia: `esquemaDeCategoria('tour').safeParse({ ta: 1000, supplierCost: 5000, startDate: '2026-12-01T10:00:00Z' })` sigue pasando.
  - fila: `cruiseRow({})`, `cruiseRow({ adultsCount: null })` y `cruiseRow({ adultsCount: '' })` → `adultos_count: 2`, `menores_count: 0`; `cruiseRow({ adultsCount: 1 })` → `1`; `cruiseRow({ adultsCount: '2', childrenCount: '3' })` → `2` y `3` como números.
- [x] Correr `pnpm test:validaciones`: fallan los casos nuevos (hoy todo pasa por `passthrough` y `cruiseRow` no existe).
- [x] Implementar en `products.schema.js`:
  - `entero(min, max)`: unión string/number, nullable, optional; vacío pasa; si no, `Number.isInteger(Number(v)) && Number(v) >= min && Number(v) <= max`, mensaje «debe ser un número entero entre {min} y {max}».
  - `parseCruiseStopDate(value)`: regex `^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?$`; el día existe si `Date.UTC(a, m - 1, d)` devuelve el mismo año, mes y día; hora ≤ 23, minutos y segundos ≤ 59; si no, `null`.
  - `cruiseStopDate`: string nullable optional; vacío pasa; si no, `parseCruiseStopDate(v) !== null`, mensaje «no es un día válido (AAAA-MM-DD, con hora opcional de Bogotá)».
  - `EXTRAS.cruise = { itinerary: z.array(z.object({ port: texto(120), date: cruiseStopDate }).passthrough()).max(30, 'demasiadas paradas').nullable().optional(), nights: integer(0, 365).refine(v => v === undefined || (v !== null && v !== ''), 'omite las noches si no están informadas'), adultsCount: integer(1, 20), childrenCount: integer(0, 20) }`.
- [x] En `saleProducts.js`: `cruiseRow` con la fila actual, salvo `adultos_count` = `2` si `adultsCount` es `null`/`undefined`/`''`, si no `Number(...)`, y `menores_count` igual con `0`. Ya no hay `|| 1`.
- [x] Correr `pnpm test:validaciones` y `pnpm check:prisma`: en verde.

### T4 · Calendario de cruceros y día de la parada

**Archivos:** `backend/src/services/flights.service.js` (`listCruiseCalendar` y el bloque final de `module.exports`), `backend/src/services/voucher/sections.js` (`cruiseItinerary`), `backend/src/services/voucher/template.js` y `backend/src/services/quotes/template.js` (`TEMPLATE_VERSION`), `frontend/src/components/itineraries/FlightCalendar.tsx`, `backend/tests/validaciones.js`.

**Interfaces:**
- Consume: `parseCruiseStopDate` (T3).
- Produce: `cruiseCalendarEvents(cruise, { firstDay, lastDay }) → Array<{ id, type: 'ida'|'regreso', date, port, shipName, cruiseLine, clientName }>`, con `cruise` en la forma del `select` de `listCruiseCalendar` y `firstDay`/`lastDay` días `AAAA-MM-DD` o `null`. Exportada como `module.exports.cruiseCalendarEvents`.

- [x] **Pruebas primero**, bloque «Calendario de cruceros» en `validaciones.js`, con una fila `{ id: 'c1', nombre_barco: 'Wonder', naviera: 'RCL', itinerario: [...], detalle_venta: { ventas: { clientes: { personas: { nombres: 'Ana', apellidos: 'Ruiz' } } } } }`:
  - paradas `2026-12-01` y `2026-12-08`, rango `2026-12-01..2026-12-31` → `ida` el `2026-12-01` y `regreso` el `2026-12-08`, `clientName` «Ana Ruiz».
  - misma fila, rango `2026-11-01..2026-11-30` → ningún evento.
  - una sola parada → un evento, `ida`.
  - `2026-12-01T00:30` → `date: '2026-12-01'`; `2026-11-30T23:59` → `'2026-11-30'`.
  - parada sin `date` o inválida → se omite; itinerario vacío o no-array → `[]`.
  - el voucher: `cruiseItinerary([{ port: 'Miami', date: '2026-12-01T00:30' }])` === `'Miami (01/12/2026 00:30)'`.
- [x] Los casos de hora cerca de medianoche (calendario y voucher) se corren dos veces dentro del mismo archivo, con `process.env.TZ = 'UTC'` y luego `'America/Bogota'` (Node aplica el cambio en caliente; se restaura el valor original al final). Así el riesgo 2 se prueba en las dos zonas, en la CI y en cualquier sistema, sin tocar `package.json`.
- [x] Correr `pnpm test:validaciones`: falla porque `cruiseCalendarEvents` no existe y el voucher convierte la hora.
- [x] `cruiseCalendarEvents`: el día de cada parada es `parseCruiseStopDate(stop.date)?.day` (nunca `diaDeColombia`, que pasa una hora sin zona por la zona del servidor); con una sola parada, solo `ida`. `listCruiseCalendar` hace `cruises.flatMap(c => cruiseCalendarEvents(c, { firstDay, lastDay }))`.
- [x] `cruiseItinerary` (exportarla de `sections.js` para la prueba): con `parseCruiseStopDate`, pinta `DD/MM/AAAA` y, si hay hora, ` HH:mm`, sin convertir.
- [x] Subir la versión de las dos plantillas, renombrando la constante con sus referencias: `PLANTILLA_VERSION` → `TEMPLATE_VERSION`, voucher `6` → `7`, cotización `3` → `4`, con un comentario: «spec 044: cambia cómo se pinta el itinerario del crucero». Prueba en `voucher-plantilla.js`: `TEMPLATE_VERSION` del voucher `>= 7` y la de cotización `>= 4` (protege contra un revert que deje la caché vieja sin romperse en la próxima subida válida).
- [x] Correr `pnpm test:validaciones`, `pnpm test:voucher-plantilla` y `pnpm check:prisma`: en verde.
- [x] En `FlightCalendar.tsx`: estado `cruisesError: boolean`. La llamada de cruceros pasa a `.catch((err) => { console.error('[CRUISE_CALENDAR_FAILED]', err?.message); return null; })`; con `null`, `setMonthCruises([])` y `setCruisesError(true)`, si no `false`. Si `cruisesError && !errorCalendario`, un aviso informativo con el estilo del banner de error y el texto «No se pudieron cargar los cruceros de este mes.».
- [x] En la celda del día: `dayItems = [...dayFlights, ...item.cruises]` para el corte (`slice(0, 3)` si no está expandido) y para el botón (`dayItems.length > 3`, texto `+${dayItems.length - 3} más`). Cada elemento conserva su render actual.
- [x] Correr `pnpm build` en `frontend/`: sin errores.

### T5 · Plantillas de correo: HTML escapado y bienvenida sin contraseña

**Archivos:** `backend/src/utils/emailTemplates.js` (nuevo), `backend/src/services/voucher/index.js` (~129), `backend/src/services/quotes.service.js` (~390), `backend/src/services/users.service.js` (bienvenida ~348, cambio de contraseña ~517), `backend/src/services/auth.service.js` (~198), `backend/src/services/flights.service.js` (check-in ~1128), `backend/tests/validaciones.js`.

**Interfaces:**
- Produce, desde `emailTemplates.js`, todas devuelven el `html` como string:
  - `escapeHtml(value)`: `null`/`undefined` → `''`; escapa `& < > " '`.
  - `voucherEmailHtml({ agency, clientName })`
  - `quoteEmailHtml({ agency, clientName })`
  - `welcomeEmailHtml({ agency, firstName, email })`
  - `passwordChangedEmailHtml({ agency, firstName })`
  - `resetCodeEmailHtml({ agency, firstName, code, minutes })`
  - `checkinEmailHtml({ agency, travelerName, flight, date, time, pnr, hasAttachments })`
  - Los nombres de los parámetros son los de cada plantilla actual; el ejecutor ajusta la lista exacta a lo que hoy interpola cada una, sin agregar ni quitar datos (salvo la contraseña).

- [x] **Pruebas primero**, bloque «Correo» en `validaciones.js`, con `const raro = 'O\'Brien & Hijos <SAS> "x"'` y `const raroEscapado = 'O&#39;Brien &amp; Hijos &lt;SAS&gt; &quot;x&quot;'`:
  - `escapeHtml(raro) === raroEscapado`; `escapeHtml(null) === ''`; `escapeHtml(5) === '5'`.
  - cada una de las 6 plantillas, llamada con `raro` en todos sus campos de texto: contiene `raroEscapado` y no contiene `<SAS>`.
  - `welcomeEmailHtml({ agency: 'Moon', firstName: 'Ana', email: 'ana@x.co' })` contiene `ana@x.co` y «¿Olvidaste tu contraseña?», y no contiene `Contraseña:`.
  - `resetCodeEmailHtml` contiene el código y los minutos; `checkinEmailHtml` sin `flight`/`pnr` no pinta esas filas.
- [x] Correr `pnpm test:validaciones`: falla porque `emailTemplates.js` no existe.
- [x] Crear `emailTemplates.js`: mover cada plantilla tal cual, con `escapeHtml(...)` en cada dato que entra en el HTML. Los fragmentos condicionales (`${flight ? \`<li>…\` : ''}`) se quedan; se escapa el valor de dentro. `welcomeEmailHtml` conserva el diseño (encabezado oscuro, caja con el correo) y dice: la cuenta está lista; entra con este correo y la contraseña que te dio tu administrador; si no la tienes, usa «¿Olvidaste tu contraseña?» en la pantalla de inicio de sesión para crear una.
- [x] Cada servicio llama a su plantilla y deja igual `to`, `subject` y `attachments`. En `users.service.js::createUser`, `data.password` ya no llega a ninguna plantilla.
- [x] Correr `pnpm test:validaciones`, `pnpm test:voucher-plantilla` y `node --check` de los archivos tocados: en verde. Comprobar con `grep -n "html: \`" src/services -r` que ningún servicio arma ya HTML a mano.

### T6 · Cierre

- [x] `backend/CLAUDE.md`: en la línea del correo, que el HTML de todo correo vive en `utils/emailTemplates.js` y pasa por `escapeHtml`, y que la bienvenida nunca lleva la contraseña (spec 044). En la de cruceros, `EXTRAS.cruise` (≤ 30 paradas, contrato de la fecha de parada, noches 0–365, adultos 1–20 con 2 por defecto, menores 0–20).
- [x] Una línea por tarea en el registro de `tasks.md` de la 044 y una en los de la 042 y la 043 que apunte a esta spec.
- [x] Correr todas las comprobaciones permitidas: `pnpm check:prisma`, `pnpm test:validaciones`, `pnpm test:voucher-plantilla`, `pnpm test:reglas-espejo` (backend) y `pnpm build` (frontend).
- [x] Informar qué no se probó: el calendario en pantalla, el alcance `own` en ejecución (`test:vuelos-api` o una prueba nueva, con BD), y un envío real de correo (destinatario y adjuntos), que necesitan permiso.

## Resultado de ejecución

T1–T6 implementadas; evidencia en `tasks.md`. Comprobaciones sin BD correctas: Prisma, 264 validaciones, voucher, 785 comparaciones espejo y build. El build mantiene el aviso de chunks grandes. Sin pruebas con BD, revisión visual ni envíos reales; no se hicieron commits ni migraciones.

## Ajuste posterior aprobado

Se rechazan con 422 las noches explícitamente vacías y las claves extra de las paradas. Las cantidades de texto se recortan con `trim` antes de exigir dígitos, sin convertir exponentes, signos ni decimales. Omitir noches sigue permitido y adultos/menores conservan sus defaults. La función de fecha compartida vive en `utils/fechas.js`. Casos añadidos a `test:validaciones`, incluido el middleware 422, para venta y cotización; 337 comprobaciones correctas tras observar 34 fallos antes del cambio.
