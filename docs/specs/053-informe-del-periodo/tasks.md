# Tareas — Informe del periodo

- [x] T1. `utils/fechas.js::previousPeriod` y `pnpm test:previous-period` (sin BD).
- [x] T2. `stats.service.js::getPeriodReport`, controller y ruta `GET /stats/report` con `authorize` y `validateQuery(dateRangeSchema)`.
- [x] T3. Retirar `/stats/top-clients`, `/stats/asesor-performance` y `/stats/category-distribution` (rutas, controllers, servicios).
- [x] T4. `DashboardLayout.tsx` guarda el rango y pinta el selector; `useDashboardRange()`; `Dashboard.tsx` lo usa.
- [x] T5. `api/stats.ts`: `getPeriodReport` y tipos; fuera los tres envoltorios viejos.
- [x] T6. `usePeriodReport` con descarte de respuestas tardías.
- [x] T7. `KpiTile`, `RankingTable`, `ShareBars` y la nueva `StatsView`, sin Recharts.
- [x] T8. `pnpm test:period-report` (jsdom) y `pnpm test:previous-period`; `tsc` y `pnpm build`.
- [x] T9. `pnpm test:estadisticas-api` con la base local, autorizada por el usuario: 19 comprobaciones correctas tras la corrección de abajo.
- [x] T10. Documentos vivos, `frontend/CLAUDE.md`, `.claude/rules/testing.md` e índice.
- [x] T11. Revisión en navegador: confirmada por el usuario (2026-11-21).

## Verificación

2026-11-21, todo con la memoria limitada (`systemd-run`, 512 MB; el build de Vite con 1,5 GB):

- Backend: `test:previous-period` y `check:prisma` correctos. `check:prisma` pidió revisar el SQL armado en variables de `getPeriodReport`: solo junta texto fijo y marcadores `$n`, y quedó registrado en `SQL_EN_VARIABLE_PERMITIDO` con su motivo.
- Frontend: `tsc`, `test:period-report`, `test:sidebar`, `test:config-sections`, `test:page-header` y `pnpm build` correctos (persiste el aviso de chunks mayores de 500 kB). `test:period-report` falla si se quita el descarte de respuestas tardías de `usePeriodReport`.
- Revisión en navegador: confirmada por el usuario.

Decisiones al implementar: el informe es un solo endpoint con cuatro consultas en una `transaccion`; los rankings muestran cada valor escrito en vez de tooltips; el error del informe ofrece «Reintentar» (el botón Actualizar del sidebar no recarga esta pestaña); sin ventas, el ticket promedio es «—».

## Fecha que no existe (2026-11-21)

La primera corrida de `test:estadisticas-api` falló en una comprobación: `dateFrom=2026-02-31` devolvía 200. `dateRangeSchema` valida con `fechaQuery`, que acepta todo lo que entienda `Date`, así que el día se corría en silencio al 3 de marzo. El archivo ya tenía `dayQuery` (estricto) pero ese esquema no lo usaba.

- [x] Primero se añadió un esquema estricto aparte para `/stats/*`. A petición del usuario se extendió a todas las rutas: `common.schema.js::dateRangeSchema` valida ahora cada fecha con `dayQuery` y se retiraron `fechaQuery` y el duplicado. Lo usan `/stats/*` (`dashboard`, `report`, `credit-breakdown`, `iva`), `/flights`, `/flights/checkins`, `/flights/cruises-calendar` y `/commissions/settlements`. Todos sus llamadores del frontend envían días `AAAA-MM-DD` o nada, y los formatos de `test:vuelos-api`, `test:revision-039` y `test:aislamiento-api` siguen siendo válidos (comprobado con el esquema; esas suites no se ejecutaron). Ahora se rechazan `2026-02-31` y `2026`.

Segunda y tercera corrida (tras extender el esquema): todas las comprobaciones correctas. `check:prisma`, `test:previous-period` y `test:validaciones` correctos. `test:vuelos-api` contra la base local, autorizada por el usuario: 47 comprobaciones correctas con el esquema estricto.
