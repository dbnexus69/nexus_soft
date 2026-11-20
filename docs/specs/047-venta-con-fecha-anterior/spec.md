# 047 — Registrar una venta con fecha anterior

Estado: cerrada (2026-11-20): implementada y comprobada por el usuario; la migración se aplica en producción al pasar `feat-bayrol` a `main` · 2026-11-20 · origen: brainstorming con el usuario.

## Por qué

Se van a pasar al sistema ventas de meses anteriores (carga histórica), una a una, por el asistente de Nueva Venta. Cada una debe contar en el mes en que ocurrió —listado, filtros por fecha, dashboard, ventas recientes y cartera— y no en el día de la carga. Hoy una venta tiene una sola fecha, `ventas.creado_at`, que pone la base al insertarla, y nada permite elegirla; los abonos quedan siempre con la fecha del registro.

## Objetivos

1. **Permiso sí/no** «Ventas › Registrar con fecha anterior» (`sales.backdate`): admin y superadmin lo tienen; asesor y freelancer no, por defecto. En la matriz, subfila bajo Ventas.
2. **Solo al crear la venta**, en el asistente: campo «Fecha de la venta», visible solo con el permiso. Sin el permiso todo sigue igual.
3. **Solo días pasados o de hoy** (día de Bogotá), sin límite hacia atrás. Hoy o sin campo = comportamiento actual.
4. **Abonos:** con fecha anterior, cada abono toma por defecto la fecha de la venta y es editable por abono, entre la fecha de la venta y hoy.
5. **Registro de la carga real:** la venta guarda cuándo se cargó de verdad (`registrada_at`) y quién le puso la fecha anterior (`fecha_ajustada_por_id`); se ve en el detalle de la venta.
6. **Servicios históricos (revisión aprobada el 2026-11-20):** solo con el permiso y `saleDate` anterior a hoy en Bogotá se retira el mínimo actual de los momentos de hotel, paquete, check-in, SIM, auto, finca, convención y restaurante, y de los selectores de tiquete y tour. Se conserva el orden entre fechas de cada servicio. En ventas de hoy o sin fecha, cotizaciones y correcciones se conserva el comportamiento anterior.
7. **Fecha antes de los productos:** «Fecha de la venta» se elige en Cliente (paso 1), para que Productos (paso 2) pueda validar una carga histórica. El aviso y la acción de quitar fechas de un borrador sin permiso también están en Cliente; `saleDate` de hoy, sin abonos fechados, no genera aviso.

## No objetivos

- Cambiar la fecha de una venta ya creada.
- Importar ventas desde un archivo.
- Quitar el mínimo «hoy» de los seis campos que lo tienen (vencimiento del pasaporte y fecha de viaje en visa; vencimiento del pasaporte en migración; fecha de viaje en pasaporte y mascota; fecha límite del crédito): decisión del usuario, quedan como están.

## Efectos aceptados

- Los vuelos de tiquetes antiguos aparecen en vuelos y check-in como pendientes.
- El número de venta sigue el orden de carga, no el de la fecha.

## Enfoques considerados

- **A. La fecha elegida en `ventas.creado_at`, más `registrada_at` y `fecha_ajustada_por_id`** — elegido. Todo lo que ya lee `creado_at` (listado, filtros, dashboard, ventas recientes, cartera) sigue la fecha nueva sin tocar consultas; las columnas nuevas conservan el momento real de la carga.
- **B. Columna `fecha_venta` y cambiar cada informe para leerla.** Significado más limpio, pero hay que cambiar cada consulta que usa `creado_at`; olvidar una deja la venta en el mes de la carga sin que nadie lo note.
- **C. La fecha en una tabla aparte.** Mismo riesgo que B, sin ventaja.

## Decisiones del constructor

- Campo nuevo `saleDate` en `POST /sales`; no se usa el `date` de cabecera que el asistente ya manda (la fecha del navegador) y que hoy se ignora.
- `creado_at` y `fecha_pago` de una venta con fecha anterior quedan a las 12:00 de Bogotá del día elegido.
- Sin el permiso, `saleDate` anterior a hoy es 403; fecha futura, 422. Un `payments[].date` fuera de [fecha de la venta, hoy], o en una venta de hoy, es 422.
- `fecha_ajustada_por_id` es nulo durante una suplantación (regla de FKs compuestas).
