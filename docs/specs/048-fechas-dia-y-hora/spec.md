# 048 — Fechas con día y hora por separado

Estado: cerrada (2026-11-20): fases 1 y 2 implementadas y comprobadas por el usuario · origen: conversación tras la revisión de zonas horarias de la spec 047.

## Por qué

Casi todas las fechas viajan como un solo instante en hora universal, y el navegador tiene que adivinar si es «solo un día» (guardado a medianoche UTC) o «un momento con hora» y convertirlo a Bogotá. De ahí la rama `T00:00:00` de `formatDate` y su colisión: un momento a las 19:00:00.000 de Bogotá se muestra como del día siguiente. Los tramos de los tiquetes ya viajan como día y hora de Bogotá por separado y nunca tuvieron el problema.

## Objetivos

1. **Un momento** viaja como dos campos en hora de Bogotá: el día `AAAA-MM-DD` y la hora `HH:mm`. La hora toma el nombre del día cambiando `Date` por `Time` (`startDate`/`startTime`); sin sufijo `Date` se añade `Time` (`date`/`time`; el `dateTime` del restaurante pasa a `date`/`time`).
2. **Un día sin hora** viaja solo como `AAAA-MM-DD`.
3. **En los dos sentidos:** lo que devuelve el servidor y lo que envían los formularios al guardar.
4. **Por partes:** fase 1, ventas y cotizaciones (comparten los formularios) con sus PDF; fase 2, el resto (vuelos, comisiones, clientes, usuarios, responsables, estadísticas, empresas), y al final se quita la rama `T00:00:00` del frontend.

## No objetivos

- Cambiar cómo guarda la base las fechas: los momentos siguen siendo instantes y los días, medianoche UTC.

## Restricciones

- Compatibilidad al guardar y al leer: el servidor acepta el formato anterior (instante con zona, o `AAAA-MM-DD` suelto) para borradores y cotizaciones guardadas antes.
- La conversión de zona la hace solo el servidor (`utils/fechas.js`); el navegador muestra día y hora tal cual.
