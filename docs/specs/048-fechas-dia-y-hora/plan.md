# Fechas con día y hora por separado (spec 048)

## Context

Casi todas las fechas viajan hoy como un solo instante ISO en hora universal (`toISOString()` en `catalog/products.js`, y los `Date` de Prisma que `res.json` serializa). El navegador tiene que adivinar si es «solo un día» (guardado a medianoche UTC) o «un momento con hora», y convertirlo a Bogotá: de ahí la rama `T00:00:00` de `formatDate` y su colisión (un momento a las 19:00:00.000 de Bogotá se ve como del día siguiente). Los tramos de los tiquetes ya se envían bien: `date` + `time` en hora de Bogotá (`formatColombiaDate`/`formatColombiaTime`, `catalog/products.js:65-92`), y nunca han tenido el problema.

Decisión del usuario: llevar ese criterio a **todas** las fechas, **en los dos sentidos** (lo que devuelve el servidor y lo que envían los formularios), **por partes, ventas primero**.

## Contrato (igual para entrada y salida)

- **Un momento** = dos campos en hora de Bogotá: el día `AAAA-MM-DD` y la hora `HH:mm`. La hora toma el nombre del día cambiando `Date` por `Time` (`startDate`/`startTime`, `flightDepartureDate`/`flightDepartureTime`, `pickupDate`/`pickupTime`); sin sufijo `Date` se añade `Time` (`date`/`time`; `dateTime` del restaurante pasa a `date`/`time`).
- **Un día sin hora** = solo el día `AAAA-MM-DD` (nacimiento, vigencias del seguro, vencimientos de pasaporte, fechas estimadas de viaje, viaje de mascota, fecha límite del crédito, paradas del crucero, que ya lo son).
- La base no cambia: los momentos siguen siendo instantes y los días, medianoche UTC. Convierte solo el servidor, con `utils/fechas.js` (`enHoraColombia(día, hora)` al guardar; `fechaEnColombia` y una `horaEnColombia` nueva al devolver; el día de un campo sin hora sale con `toISOString().slice(0, 10)`).
- **Compatibilidad:** al guardar, el servidor sigue aceptando el formato anterior (instante con zona `-05:00`, o `AAAA-MM-DD` suelto) para borradores y cotizaciones guardadas antes; `enHoraColombia` ya lo admite.

## Fase 1 — Ventas (y cotizaciones, que comparten los formularios)

### Backend
- `src/utils/fechas.js`: `horaEnColombia(instante) → 'HH:mm'` (con `hourCycle: 'h23'`, sin el «24:00»); y un ayudante `momentoAPartes(instante) → { day, time }`.
- **Salida de servicios** (`src/catalog/products.js`, `PRODUCT_TRANSFORMS`): cada `?.toISOString()` de un momento pasa a día + hora de Bogotá; los de solo día, a `AAAA-MM-DD`. Reusar `formatColombiaDate`/`formatColombiaTime` (cambiar `formatColombiaTime` a `hourCycle: 'h23'`).
- **Salida de la venta**: `sales.service.js::_saleHeader` (`date`+`time` de `creado_at`; `registeredAt`+`registeredTime`; `creditDueDate` como día; pagos `date`+`time`; `lastVoucherSent`), `salesList.js` (`creadoAt` → `date`+`time`; `fechaPago` de los pagos), `ventasCartera.js` (fecha de la venta, `nextDueDate` y vencimientos como día, `lastPaymentDate`+hora), `stats.service.js` (ventas recientes y desglose de IVA), `saleCorrection/index.js::listCorrections` (`at`).
- **Entrada de servicios** (`src/schemas/products.schema.js`, `src/services/saleProducts.js`): cada momento se valida como `xDate` (día que exista, regla de `common.schema.js::dayOnly`) + `xTime` (`HH:mm`, 00–23/00–59) y se guarda con `enHoraColombia(x.xDate, x.xTime)`; los momentos que hoy usan `fecha()` (hotel, finca, auto, tour, convención, restaurante, simcard, check-in, fechas del plan) pasan a `enHoraColombia`. Los días sin hora siguen con `fecha()`. Tramos: `legs[].date`+`time` y `arrivalDate`+`arrivalTime` (ya se leen así en `tramos()`).
- **Corrección** (`saleProducts.js::form` de cada categoría y `lineToForm`): `instante()` se cambia por día + hora; `dia()` sigue. `saleCorrection/rules.js` compara los campos nuevos del tramo (`date`, `time`, `arrivalDate`, `arrivalTime`).
- **Cotizaciones** (`quotes.service.js`, `services/quotes/template.js`): `detalle_cotizacion.detalle` guarda el objeto del formulario; al leer una guardada con el formato anterior se normaliza a día + hora (un ayudante en `fechas.js`, `aPartesSiCombinada`), para el PDF y para `convertToSale`.

### Frontend
- `components/sales/forms/ticket/DateTimePicker.tsx`: props `date`, `time`, `onChange(date, time)` en vez de un solo ISO; el recuadro de hora devuelve `HH:mm`. Las ~20 llamadas en los 16 formularios (`forms/*.tsx`) pasan dos campos.
- `types/index.tsx` y `wizardData.ts`: los campos `xTime` nuevos y `INITIAL_*`; borradores antiguos con un ISO combinado se parten al cargarlos (`normalizeDraft` de `NewSaleWizard.tsx`).
- Mostrar: `utils/formatters.ts` gana `formatDayTime(day, time)` (sin cálculo de zona); `formatDate` con un `AAAA-MM-DD` ya muestra el día escrito. Pantallas: `SalesTable`, `SaleDetailModal`, `SalePaymentsModal`, `credit/*` (cartera), `detail/serviceShapes.tsx`, `IvaBreakdownModal`, el dashboard de ventas recientes, `CorrectServiceModal`.
- `NewSaleWizard.tsx` y `Quotes.tsx`: envían los campos separados.

### Pruebas (fase 1)
- Sin BD: `test:correccion-venta` (ida y vuelta de las 16 categorías con día + hora; `lineToForm` sin `instante`), `test:validaciones` (día y hora válidos, inexistentes, `24:00`, formato anterior aceptado), `check:prisma`, `pnpm build`.
- Con BD y permiso: `test:correccion-venta-api`, `test:vuelos-api`, `test:iva-opcional`, `test:venta-fecha-anterior`, `test:ventas-filtros`, `test:cotizacion-imagenes`, `test:revision-039` (convertir cotización), `test:aislamiento-api`; ajustar sus aserciones de fechas al contrato nuevo.
- Navegador (con permiso): crear una venta con servicios con hora, verla en listado/detalle/cartera; convertir una cotización antigua; corregir un servicio.

## Fase 2 — El resto (spec aparte, después de cerrar la 1)

Vuelos y check-ins (`flights.service.js`, ya separa los tramos; revisar `mapearTramo`, `vuelosDePlan`, calendario de cruceros), comisiones (`commissions.service.js`: liquidaciones y ventas del comisionista), clientes, usuarios y responsables (`birthDate`, `createdAt`, `lastLogin`), estadísticas restantes y `companies`. Mismo contrato. Al terminar, se quita la rama `T00:00:00` de `formatDate`/`formatDateTime` (ya no llegarán instantes ambiguos).

## Documentación
`docs/specs/048-fechas-dia-y-hora/` (`spec.md`, `plan.md`, `tasks.md`); `backend/CLAUDE.md` (regla del contrato de fechas, junto a «Días de Bogotá»).
