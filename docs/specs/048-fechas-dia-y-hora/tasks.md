# Tareas — Spec 048

Leyenda: `[x]` hecho · `[~]` hecho, con algo por confirmar · `[ ]` pendiente

## Fase 1 — Ventas y cotizaciones

- [x] F1.1 `utils/fechas.js`: hora de Bogotá y partes de un momento; normalizar el formato anterior.
- [x] F1.2 Salida: servicios (`catalog/products.js`), cabecera, listado, cartera, estadísticas de ventas e historial de correcciones.
- [x] F1.3 Entrada: esquemas y `saleProducts.js` (día + hora); corrección (`lineToForm`, reglas).
- [x] F1.4 PDF: voucher y cotización (`voucher/sections.js`).
- [x] F1.5 Frontend: `DateTimePicker` de dos campos, los 16 formularios, borradores antiguos, pantallas que muestran fechas.
- [~] F1.6 Pruebas sin BD y, con permiso, con BD y navegador. Suites con BD en verde; revisión en navegador en curso, hasta ahora cumple (usuario, 2026-11-20).

## Fase 2 — El resto

- [ ] F2 Vuelos, comisiones, clientes, usuarios, responsables, estadísticas y empresas; quitar la rama `T00:00:00` del frontend; unificar cómo se guarda un día sin hora (hoy, servicios a medianoche UTC y liquidaciones a medianoche de Bogotá; decisión del usuario, 2026-11-20, spec 049).

## Registro

| Fecha | Tarea | Qué pasó |
|---|---|---|
| 2026-11-20 | — | Plan aprobado. Decisiones del usuario: todas las fechas con día y hora aparte; en los dos sentidos; por partes, ventas primero. |
| 2026-11-20 | F1.1–F1.5 | Hecho. Backend: `utils/fechas.js` (`bogotaTime`, `bogotaParts`, `storedDay`, `momentFields`, `splitLegacyMoment`, `splitLegacyItem`, y `dbInstant`, que trata como UTC un instante de la base que llega sin zona desde `json_build_object`); salida de los 27 campos de los servicios (18 momentos, 9 días), cabecera, pagos, voucher enviado, listado, cartera, desglose de IVA (`fecha` + `hora`), vencimiento más antiguo e historial de correcciones (`at` → `date`/`time`); entrada con `hora` (`HH:mm`, 00–23/00–59) en el esquema y `enHoraColombia(día, hora)` al guardar, aceptando el formato anterior; `lineToForm` con día + hora; reglas de bloqueo con las horas; cotizaciones guardadas partidas al leer; PDF con `fechaHora(día, hora)` y el mismo texto que antes. Frontend: `DateTimePicker` con `date`/`time`/`onChange(día, hora)` y sus 24 usos; tipos `…Time`; `formatDayTime`; borradores anteriores partidos en `borradorAlDia`; `validarPaso.ts` rearma el instante con `at(día, hora)`; vencimientos en días contra el hoy de Bogotá (`credit/aging.ts`, que antes podía decir «mañana» un día de más). Corrido: `test:correccion-venta` (136), `test:validaciones` (399), `test:voucher-plantilla`, `check:prisma`, `pnpm build`. Pruebas de API ajustadas al contrato (`registeredDate`; corregir la hora de una escala es `outboundStops.0.time`). Aviso, fuera de esta spec: `validarPaso.ts` rechaza fechas pasadas en hotel, paquete, check-in, SIM, auto, finca, convención y restaurante, lo que choca con cargar ventas antiguas (spec 047). |
| 2026-11-20 | F1.6 | El usuario corrió las suites de API contra la base local, todas en verde. Pendiente: revisión en navegador. |

| 2026-11-20 | Revisión de hallazgos | Corregido `DateTimePicker`: al seleccionar un día sin hora previa toma 12:00 y conserva una hora explícita, incluida 00:00. Se elimina el ternario redundante. En un campo sin mínimo, una entrada incompleta se limpia con aviso sin dejar una hora artificial. El bloqueo de servicios históricos registrado arriba se resuelve por decisión expresa del usuario en la revisión de la spec 047; se conservan sus seis exclusiones. |

| 2026-11-20 | Verificación de la revisión | `pnpm build` y comprobación de los callbacks reales del selector (5 casos, incluidos día sin hora → 12:00 y hora explícita 00:00) en verde. No se abrió el navegador. |

| 2026-11-20 | Hora en detalle de hotel | El servidor ya devuelve `startTime` y `endTime`; el rango de presentación descartaba ambas horas. `serviceShapes.tsx` pasa esas horas al rango del hotel en resumen y detalle. Comprobado con las funciones reales: 21/11/2026, 12:00 p. m. – 22/11/2026, 12:00 p. m., además de medianoche, horas distintas, solo días y extremos vacíos. `pnpm build` en verde. |
