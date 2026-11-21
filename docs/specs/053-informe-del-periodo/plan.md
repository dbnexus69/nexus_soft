# Plan — Informe del periodo

Identificadores nuevos en inglés; los nombres de tablas y columnas siguen en español. Sin dependencias nuevas.

## 1. Periodo anterior (backend, sin BD)

`utils/fechas.js::previousPeriod(dateFrom, dateTo, today)`: recibe días `AAAA-MM-DD` y devuelve `{ current: { dateFrom, dateTo }, previous: { dateFrom, dateTo } }` con el periodo actual recortado a `today` (día de Bogotá) y el anterior según la regla de la spec (mismos días del mes anterior si empieza el día 1 y no cruza de mes; si no, el mismo número de días justo antes). Sin rango devuelve `null`. `tests/previous-period.js` (`pnpm test:previous-period`) cubre mes en curso, mes completo, febrero, bisiesto, cambio de año, «Últimos 7 días», un día suelto y rango futuro.

## 2. Servicio y ruta (backend)

`stats.service.js::getPeriodReport({ dateFrom, dateTo, permissionScope, user })`, dentro de `transaccion`:

- Cifras del periodo y del anterior en una sola consulta con `COUNT(*) FILTER` / `SUM(...) FILTER` por rango: ventas, facturado (`monto_total`), TA (`ta_total`). El ticket promedio se deriva al responder.
- Rankings del periodo actual, con el mismo filtro de fechas y de alcance: asesores (TA y ventas, 6), clientes (facturado y compras, 6) y métodos de pago principales (ventas, 6).
- Mismas condiciones que hoy: `deleted_at IS NULL`, `status <> 'anulado'`, `usuario_id` con alcance `own`. Parámetros posicionales, nunca interpolados.

Ruta `GET /stats/report` en `stats.routes.js` con `authorize('dashboard', 'view')` y `validateQuery(dateRangeSchema)`; controller `statsController.report`. Respuesta:

```json
{ "range": { "dateFrom", "dateTo" }, "previousRange": { "dateFrom", "dateTo" } | null,
  "summary": { "sales", "billed", "ta", "avgTicket" }, "previous": { ... } | null,
  "advisors": [{ "name", "ta", "sales" }], "clients": [{ "name", "total", "purchases" }],
  "paymentMethods": [{ "name", "sales" }] }
```

Se retiran `/stats/top-clients`, `/stats/asesor-performance`, `/stats/category-distribution`, sus controllers y sus servicios.

## 3. Rango compartido (frontend)

`DashboardLayout.tsx` pasa a guardar el rango (`useState` con `loadRangeSelection`/`chooseRange` de `utils/dashboardRange.ts`) y pinta el `Datepicker` en `actions` del `PageHeader`. Lo entrega a las pestañas con `<Outlet context={...} />` y un hook `useDashboardRange()` (`useOutletContext`). `Dashboard.tsx` deja de tener su propio selector y lee el rango del hook; su lógica de atajos (`presetFromLabel`) se mueve con el selector.

## 4. Nueva pestaña Estadísticas (frontend)

- `api/stats.ts`: `getPeriodReport(params)` y su tipo `PeriodReport`; fuera `getTopClients`, `getAsesorPerformance`, `getCategoryDistribution` y sus tipos (también de `api/index.ts`).
- `hooks/usePeriodReport.ts`: pide el informe con los parámetros del rango, guarda el último número de petición y descarta respuestas tardías; expone `{ report, isLoading, error }`.
- `pages/StatsView.tsx` reescrito con componentes pequeños en `components/dashboard/report/`: `KpiTile` (cifra, variación con flecha y texto, estado «sin datos del periodo anterior»), `RankingTable` (posición, nombre con barra en línea, columnas numéricas; filas enfocables con su detalle), `ShareBars` (barras horizontales con cantidad y porcentaje). Un solo color (`highlight`), cifras con `tabular-nums`, esqueletos al cargar y estados vacíos.
- El periodo comparado se escribe bajo las cifras: «frente a 1–21 oct 2026».

## 5. Pruebas

- Sin BD: `pnpm test:previous-period` (backend) y `pnpm test:period-report` (frontend, jsdom con la API simulada): cifras y variaciones, variación sin base, estados vacíos, cambio de rango y respuesta tardía descartada. `pnpm build` y `tsc`.
- Con BD (necesita permiso): `pnpm test:estadisticas-api` — dos agencias y un asesor; totales y rankings del periodo, periodo anterior, ventas anuladas y borradas fuera, alcance `own`, aislamiento entre agencias y 422 por fecha inválida.

## 6. Documentación

`docs/architecture/` (documento del área que describa el Dashboard; si no hay, `interfaz.md`), `frontend/CLAUDE.md` (rango compartido del Dashboard), `.claude/rules/testing.md` (suites nuevas) e índice de specs.
