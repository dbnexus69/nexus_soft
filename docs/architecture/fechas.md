# Fechas

Documento vivo: describe cómo se guardan, viajan, filtran y muestran hoy las fechas. Cada regla cita la spec de donde sale; la historia y el detalle están en esa spec. Separación definida en la [spec 049](../specs/049-documentos-vivos/spec.md).

Fuentes: specs [002](../specs/002-estabilizacion-multi-tenant/plan.md) (plan, decisión 13), [004](../specs/004-vuelos-y-checkin/spec.md), [016](../specs/016-filtros-de-ventas-sin-siigo/spec.md), [039](../specs/039-revision-de-logica-y-permisos/spec.md), [044](../specs/044-correcciones-auditoria-042-043/spec.md), [047](../specs/047-venta-con-fecha-anterior/spec.md) y [048](../specs/048-fechas-dia-y-hora/spec.md); diseño [vuelos-fechas-de-bogota-y-direccion](../designs/vuelos-fechas-de-bogota-y-direccion.md). El código vive en `backend/src/utils/fechas.js` y `frontend/src/utils/formatters.ts`.

## La zona es siempre Bogotá

- Toda fecha de negocio es de Bogotá (UTC-5 todo el año, sin horario de verano), sin depender de la zona del servidor ni del navegador. La conversión es una resta fija y no usa librería (002, decisión 13; `utils/fechas.js`).
- La conversión de zona la hace solo el servidor; el navegador muestra día y hora tal como llegan (048).
- Una fecha y hora sin zona se interpreta como hora de Bogotá (`enHoraColombia`); una con zona se respeta tal cual (002, 004).

## Dos clases de fecha

- **Un momento** (salida de un vuelo, fecha de una venta, un pago) se guarda como instante. Sale del servidor como dos campos en hora de Bogotá: el día `AAAA-MM-DD` y la hora `HH:mm`. La hora toma el nombre del día cambiando `Date` por `Time` (`startDate`/`startTime`; `date`/`time`) (048).
- **Un día sin hora** (vencimiento de un pasaporte, fecha límite del crédito, vigencia de un seguro) viaja solo como `AAAA-MM-DD` (048). Los de los servicios se guardan a medianoche UTC (`new Date('AAAA-MM-DD')`), y su día se lee en UTC (`storedDay`), porque leerlo en Bogotá daría el día anterior (045, 047, 048).
- La base no cambia de forma: los momentos siguen siendo instantes y los días, medianoche UTC (048, no objetivo).
- Al guardar, el servidor acepta también el formato anterior (instante con zona o `AAAA-MM-DD` suelto), para borradores y cotizaciones guardados antes de la 048 (048).

## Estado de la migración a día y hora (spec 048)

- **Fase 1, hecha y en revisión en navegador** (hasta ahora cumple, según el usuario, 2026-11-20): ventas y cotizaciones, que comparten los formularios, con sus PDF. Los 27 campos de los servicios (18 momentos y 9 días), la cabecera, los pagos, el listado, la cartera, el desglose de IVA y el historial de correcciones salen ya como día y hora. `DateTimePicker` tiene dos campos; al elegir un día sin hora previa toma las 12:00, y conserva una hora explícita, también las 00:00 (048).
- **Fase 2, pendiente:** vuelos, comisiones, clientes, usuarios, responsables, estadísticas y empresas. Al terminarla se quita del frontend la regla `T00:00:00`, y se unifica cómo se guarda un día sin hora: hoy los días de los servicios van a medianoche UTC y la fecha de una liquidación, a medianoche de Bogotá (048; decisión del usuario, 2026-11-20).
- **Mientras tanto, en el frontend**, `formatDate`/`formatDateTime` muestran un instante en hora de Bogotá, salvo un `AAAA-MM-DD` suelto o un valor a medianoche UTC (`T00:00:00`), que se muestran como el día escrito porque son días guardados a medianoche UTC. Por decisión del usuario se deja así hasta la fase 2: ningún momento real de una venta o un pago cae a esa hora (047, T4).

## Filtros por fecha

- Un filtro «desde / hasta» es de días de Bogotá, los dos extremos incluidos: `rangoDeDias` devuelve `[desde, hasta)` con `hasta` a la medianoche de Bogotá del día siguiente. Lo usan los vuelos, el listado de ventas y el dashboard (004, 016, 039 H18).
- El frontend manda días, no `toISOString()` de fechas locales (004, 039 H18).
- Un rango al revés o una fecha inválida en el listado de ventas da 422; la pantalla no deja elegirlos (016).

## Casos propios

- **Fecha de una venta con fecha anterior:** a las 12:00 de Bogotá del día elegido, para que no cruce a otro día; lo mismo sus abonos (047).
- **Fecha de una liquidación de comisiones:** se guarda a medianoche de Bogotá (`enHoraColombia`) y se lee con `fechaEnColombia` (002 T7). Es distinta de los días de los servicios (medianoche UTC); las dos formas se unifican en la fase 2 de la 048 (decisión del usuario, 2026-11-20).
- **Paradas de un crucero:** `date` es un día real `AAAA-MM-DD` o un día y hora `AAAA-MM-DDTHH:mm[:ss]` que se entiende siempre como hora de Bogotá, sin zona; una fecha inexistente o con zona da 422. El calendario usa la parte del día tal cual, y el voucher muestra la hora como se escribió (044; `parseCruiseStopDate`).
- **Vuelos:** el día de hoy y el estado vencido o urgente del check-in se calculan en hora de Bogotá (004).
- **Mínimo «hoy»:** las fechas de los servicios no admiten días pasados, salvo en una venta con fecha anterior y con permiso. Seis campos lo conservan siempre (047; detalle en [ventas](ventas.md)).

## Preguntas abiertas

Ninguna. Las tres que salieron al escribirlo las respondió el usuario el 2026-11-20 y están incorporadas arriba o en el estado de las specs.
