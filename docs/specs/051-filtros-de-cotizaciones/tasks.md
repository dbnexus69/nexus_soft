# Tareas — Filtros del listado de cotizaciones

- [x] `quoteListWhere` con búsqueda por cliente, nombre y número visible, y rango de vencimiento en días UTC.
- [x] `listQuotes`, controlador y `listQuotesQuerySchema` (búsqueda de hasta 100 caracteres, `expiresFrom`/`expiresTo` con `dayOnly` y rango ordenado).
- [x] Frontend: buscador «cliente, nombre o número» y rango «Vence desde / Hasta» en Cotizaciones.
- [x] `pnpm test:quote-filters`, sin BD.
- [x] Revisión: `useQuotes` recarga con los filtros activos y descarta respuestas tardías; `pnpm test:quotes-hook` (jsdom, API simulada) lo comprueba y falla con el hook anterior.
- [x] Revisión: `DatePicker` acepta `id`; «Vence desde/hasta» y el «Desde/Hasta» de Ventas usan `<label htmlFor>`.
- [x] Segunda revisión: la recarga toma la página vigente al terminar la acción, no la del inicio; `test:quotes-hook` cubre la secuencia y falla con la versión anterior.
- [x] Comprobado con memoria limitada: `test:quote-filters`, `check:prisma`, `test:quotes-hook` y `pnpm build`.
- [x] 2026-11-20: `pnpm test:quote-filters-api` con la BD local (dos agencias y un asesor): búsqueda por nombre, cliente y número con y sin `#`, vencimiento de un día y abierto por cada lado, sin vencimiento fuera del rango, filtros combinados con el total, 422 por campo, alcance del asesor y aislamiento entre agencias; 23 comprobaciones correctas y agencias desmontadas.
- [ ] Revisión visual en navegador, pendiente de autorización.
