# Tareas — Spec 048

Leyenda: `[x]` hecho · `[~]` hecho, con algo por confirmar · `[ ]` pendiente

## Fase 1 — Ventas y cotizaciones

- [x] F1.1 `utils/fechas.js`: hora de Bogotá y partes de un momento; normalizar el formato anterior.
- [x] F1.2 Salida: servicios (`catalog/products.js`), cabecera, listado, cartera, estadísticas de ventas e historial de correcciones.
- [x] F1.3 Entrada: esquemas y `saleProducts.js` (día + hora); corrección (`lineToForm`, reglas).
- [x] F1.4 PDF: voucher y cotización (`voucher/sections.js`).
- [x] F1.5 Frontend: `DateTimePicker` de dos campos, los 16 formularios, borradores antiguos, pantallas que muestran fechas.
- [x] F1.6 Pruebas sin BD y, con permiso, con BD y navegador. Suites con BD en verde; revisión en navegador hecha (usuario, 2026-11-20).

## Fase 2 — El resto

- [x] F2.1 Vuelos y check-ins: `checkinAt` → `checkinDate`/`checkinTime`, `canceledAt` → `canceledDate`/`canceledTime`.
- [x] F2.2 Clientes, usuarios y responsables: `birthDate` como día; `registrationDate`, `lastLogin` y creación como día + hora.
- [x] F2.3 Comisiones: liquidaciones y ventas del comisionista; cabecera de la cotización (pendiente de la fase 1).
- [x] F2.4 Empresas y estadísticas: `creadoAt`, suplantaciones, pendientes del dashboard.
- [x] F2.5 Quitar la rama `T00:00:00` de `formatDate`/`formatDateTime`; documentación.
- [x] F2.6 Con permiso: pruebas con BD (`test:aislamiento-api`, `test:revision-039`, `test:vuelos-api`, dashboard) y revisión en navegador de la fase 2.

Fuera de alcance (decisión del usuario, 2026-11-20): unificar cómo se guarda un día sin hora (servicios a medianoche UTC, liquidaciones a medianoche de Bogotá). Se deja como está y queda documentado; el «no objetivo» de la spec se mantiene.

## Registro

| Fecha | Tarea | Qué pasó |
|---|---|---|
| 2026-11-20 | — | Plan aprobado. Decisiones del usuario: todas las fechas con día y hora aparte; en los dos sentidos; por partes, ventas primero. |
| 2026-11-20 | F1.1–F1.5 | Hecho. Backend: `utils/fechas.js` (`bogotaTime`, `bogotaParts`, `storedDay`, `momentFields`, `splitLegacyMoment`, `splitLegacyItem`, y `dbInstant`, que trata como UTC un instante de la base que llega sin zona desde `json_build_object`); salida de los 27 campos de los servicios (18 momentos, 9 días), cabecera, pagos, voucher enviado, listado, cartera, desglose de IVA (`fecha` + `hora`), vencimiento más antiguo e historial de correcciones (`at` → `date`/`time`); entrada con `hora` (`HH:mm`, 00–23/00–59) en el esquema y `enHoraColombia(día, hora)` al guardar, aceptando el formato anterior; `lineToForm` con día + hora; reglas de bloqueo con las horas; cotizaciones guardadas partidas al leer; PDF con `fechaHora(día, hora)` y el mismo texto que antes. Frontend: `DateTimePicker` con `date`/`time`/`onChange(día, hora)` y sus 24 usos; tipos `…Time`; `formatDayTime`; borradores anteriores partidos en `borradorAlDia`; `validarPaso.ts` rearma el instante con `at(día, hora)`; vencimientos en días contra el hoy de Bogotá (`credit/aging.ts`, que antes podía decir «mañana» un día de más). Corrido: `test:correccion-venta` (136), `test:validaciones` (399), `test:voucher-plantilla`, `check:prisma`, `pnpm build`. Pruebas de API ajustadas al contrato (`registeredDate`; corregir la hora de una escala es `outboundStops.0.time`). Aviso, fuera de esta spec: `validarPaso.ts` rechaza fechas pasadas en hotel, paquete, check-in, SIM, auto, finca, convención y restaurante, lo que choca con cargar ventas antiguas (spec 047). |
| 2026-11-20 | F1.6 | El usuario corrió las suites de API contra la base local, todas en verde. Pendiente: revisión en navegador. |

| 2026-11-20 | Revisión de hallazgos | Corregido `DateTimePicker`: al seleccionar un día sin hora previa toma 12:00 y conserva una hora explícita, incluida 00:00. Se elimina el ternario redundante. En un campo sin mínimo, una entrada incompleta se limpia con aviso sin dejar una hora artificial. El bloqueo de servicios históricos registrado arriba se resuelve por decisión expresa del usuario en la revisión de la spec 047; se conservan sus seis exclusiones. |

| 2026-11-20 | Verificación de la revisión | `pnpm build` y comprobación de los callbacks reales del selector (5 casos, incluidos día sin hora → 12:00 y hora explícita 00:00) en verde. No se abrió el navegador. |

| 2026-11-20 | Hora en detalle de hotel | El servidor ya devuelve `startTime` y `endTime`; el rango de presentación descartaba ambas horas. `serviceShapes.tsx` pasa esas horas al rango del hotel en resumen y detalle. Comprobado con las funciones reales: 21/11/2026, 12:00 p. m. – 22/11/2026, 12:00 p. m., además de medianoche, horas distintas, solo días y extremos vacíos. `pnpm build` en verde. |
| 2026-11-20 | F2 | Decisiones del usuario: F1.6 hecha (revisión en navegador); la unificación de los días sin hora queda fuera de alcance; F2 por módulos. |
| 2026-11-20 | F2.1 | `flights.service.js` devuelve `checkinDate`/`checkinTime` y `canceledDate`/`canceledTime` con `momentFields` (tramos, vuelos de plan y respuestas de check-in, deshacer y cancelar); `ListaCheckin.tsx` los muestra con `formatDayTime`. El `+ 'T00:00:00'` de `FlightCalendar` se deja: solo saca el día de la semana de un `AAAA-MM-DD` en hora local, correcto en cualquier zona. Corrido: `pnpm build`, `momentFields` con nulo y con 00:30 UTC (19:30 del día anterior en Bogotá). |
| 2026-11-20 | F2.2 | `birthDate`/`birth_date` salen como día (`storedDay`) en clientes, usuarios, sesión (`auth.service.js`) y responsables; `registrationDate`/`registrationTime`, `lastLogin`/`lastLoginTime` y `creadoAt`/`creadoAtTime` con `momentFields`. Se quita `creado_at` de los usuarios: nadie lo leía y en el detalle salía siempre vacío (`usuario.creadoAt` no existía). Las respuestas mínimas de la spec 034 no cambian (lista blanca). Tipos del frontend con las horas nuevas; las pantallas ya muestran el día con `formatDate`. Corrido: `pnpm build`, `check:prisma`, ayudantes con valores de ejemplo. |
| 2026-11-20 | F2.3 | Comisiones ya estaba: la liquidación sale como día (`fechaEnColombia`, se guarda a medianoche de Bogotá) y las ventas del comisionista vienen de `listSales` (fase 1); se quita el `|| sale.creadoAt` muerto de `AgentDetailsModal`. Pendiente de la fase 1 encontrado en la cabecera de la cotización: `fechaVencimiento` sale como día (`storedDay`) y `creadoAt` como `creadoAt`/`creadoAtTime`. Error corregido: `estadoEfectivo` leía el vencimiento (medianoche UTC) con `fechaEnColombia`, el día anterior, y la cotización salía «vencida» en su último día válido. `duplicate` guardaba el vencimiento como `ahora + días` (con hora); ahora, como los demás días, a medianoche UTC del día de Bogotá. Las copias ya guardadas con hora se leen por su día UTC, que tras las 19:00 de Bogotá es el siguiente. Corrido: `pnpm build` y los ayudantes con valores de ejemplo. |
| 2026-11-20 | F2.4 | Empresas: `creadoAt`, `iniciadaAt`, `expiraAt` y `terminadaAt` (historial de suplantaciones y respuesta al suplantar) como día + hora; el frontend no los muestra. Dashboard: el próximo check-in crítico sale como `departure`/`departureTime` y se muestra con `formatDayTime`; «venció hace N días» cuenta contra el hoy de Bogotá (restar desde la medianoche UTC sumaba un día desde las 19:00). Error corregido en la tendencia mensual: agrupaba por mes y año UTC y tomaba el año del reloj del servidor (una venta del 31 de enero a las 20:00 de Bogotá contaba en febrero); ahora usa `creado_at` pasado a hora de Bogotá en SQL y el año de Bogotá. La consulta no se ha corrido contra una base. |
| 2026-11-20 | F2.5 | `formatDate` muestra un `AAAA-MM-DD` tal cual y cualquier otro valor (instante del formato anterior) en el día de Bogotá; sin la regla de medianoche, un instante a las 00:00 UTC ya no se muestra como del día siguiente. `formatDateTime` queda solo para valores del formato anterior (`formatDayTime`). Revisados los 30 usos de `formatDate`: todos reciben días. Las paradas de crucero (`AAAA-MM-DDTHH:mm` sin zona) muestran su día escrito. Corrido: `pnpm build`; los formateadores en Bogotá, Tokio, Honolulu y UTC (mismo resultado); `test:validaciones` (399), `test:correccion-venta` (136), `test:voucher-plantilla`, `check:prisma`. Pendiente (F2.6): pruebas con BD y navegador. |
| 2026-11-20 | F2.6 | Con permiso, contra la base local: `test:aislamiento-api`, `test:vuelos-api` y `test:revision-039`, en verde (las dos que piden `/stats/dashboard` ejecutan la tendencia mensual nueva). La conversión en SQL, comprobada en la base local: 2026-02-01 01:00 UTC da el mes 1 y 2026-01-01 03:00 UTC, el año 2025. Pendiente: revisión en navegador de la fase 2. |
| 2026-11-20 | Cierre | El usuario confirma la revisión en navegador de la fase 2 y cierra la spec. |
