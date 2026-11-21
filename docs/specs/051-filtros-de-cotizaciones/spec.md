# 051 — Filtros del listado de cotizaciones

Fecha: 2026-11-20. Origen: el usuario pide que la barra de búsqueda de Cotizaciones busque también por nombre de la cotización e ID, y filtros de fecha de vencimiento como los de Ventas, en backend y frontend.

## Alcance

- `GET /quotes?search=` busca en el cliente (nombres o apellidos), en el nombre de la cotización y, si el texto es un número (`12` o `#12`), en el número visible de la agencia. El «ID» es `cotizaciones.numero`, el que muestra la tabla: el `id` global no se expone como número de negocio (`docs/designs/numeros-visibles-por-agencia.md`).
- `GET /quotes?expiresFrom=&expiresTo=` filtra por `fecha_vencimiento`, con días `AAAA-MM-DD` y los dos extremos incluidos. Las cotizaciones sin vencimiento quedan fuera cuando hay un rango.
- El frontend usa el buscador de `ListToolbar` y un rango «Vence desde / Hasta» como el de Ventas.

## Criterios

1. Filas y conteo comparten un único `where`, construido por una función pura (`services/quotes/listWhere.js`).
2. El número se compara exacto con `numero`; un texto con letras o de más de 9 cifras no busca por número.
3. `fecha_vencimiento` guarda la medianoche UTC del día escrito (se lee con `storedDay`), así que el rango usa días UTC y no los de Bogotá de `rangoDeDias`.
4. `listQuotesQuerySchema` responde 422 con el campo ante un día inexistente, un día con hora, un rango al revés o una búsqueda de más de 100 caracteres. Un día vacío equivale a no filtrar.
5. A diferencia de Ventas, el rango admite días futuros. El navegador no envía un rango al revés y muestra el aviso junto al campo.
6. El listado no pierde los filtros: crear, editar, borrar, duplicar, enviar y responder recargan con la búsqueda, el estado, el vencimiento y la página de la última petición, leídos al terminar la acción (crear y duplicar vuelven a la página 1), y una respuesta de una petición anterior se descarta sin tocar `loadingQuotes`.
7. Cada campo de fecha tiene su etiqueta visible asociada (`<label htmlFor>` con el `id` que acepta `DatePicker`); el rango de Ventas se corrige igual.
8. No cambian el alcance por asesor, los permisos, el estado `vencida` (calculado al leer) ni el resto del contrato.

No se modifica la spec 007 (de Darío).
