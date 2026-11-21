# Plan — Filtros del listado de cotizaciones

1. Backend: `services/quotes/listWhere.js::quoteListWhere` arma el `where` (alcance, estado, vencimiento y búsqueda); `listQuotes` lo usa para filas y conteo; el controlador pasa `expiresFrom`/`expiresTo`; `listQuotesQuerySchema` valida búsqueda y días con `dayOnly`.
2. Frontend: `Quotes.tsx` amplía el texto del buscador y añade el rango de vencimiento con `DatePicker`, con los mismos límites cruzados y el mismo aviso que Ventas, sin tope en hoy. `useQuotes.fetchQuotes` acepta los dos parámetros.
3. Pruebas sin BD: `pnpm test:quote-filters` (el `where` y el esquema), `pnpm check:prisma` y `pnpm build` del frontend. La prueba por la API real con BD queda para cuando el usuario la autorice.
