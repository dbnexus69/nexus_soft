const { z } = require('zod');

/**
 * Un día `AAAA-MM-DD` que exista, con hora opcional (`T23:59:59`, el formato anterior del filtro «hasta»).
 * Lo que se aceptaba antes (cualquier cosa que `Date` entendiera) dejaba pasar `2026-02-31`, que se corría en
 * silencio al 3 de marzo, y `2026`, que era el 31 de diciembre de 2025 en Bogotá. El reloj se valida (00–23, 00–59: `T24:00`
 * se corría al día siguiente); sin zona vale el día escrito (`diaDeColombia`), con zona su instante.
 */
const DAY_WITH_OPTIONAL_TIME = /^(\d{4})-(\d{2})-(\d{2})(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d)?)?$/;
const dayQuery = z.string().trim().refine((v) => {
  const m = DAY_WITH_OPTIONAL_TIME.exec(v);
  if (!m) return false;
  const [y, mo, d] = m.slice(1, 4).map(Number);
  const day = new Date(Date.UTC(y, mo - 1, d));
  return day.getUTCFullYear() === y && day.getUTCMonth() === mo - 1 && day.getUTCDate() === d;
}, 'No es una fecha válida: usa AAAA-MM-DD con un día que exista');

/**
 * Un día `AAAA-MM-DD` que exista, sin hora: la fecha de una venta cargada con fecha anterior y la de sus abonos
 * (spec 047). Vacío es «no puesto».
 */
const dayOnly = z.preprocess((v) => (v === '' || v === null ? undefined : v), z.string().trim().refine((v) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const [y, mo, d] = m.slice(1).map(Number);
  const day = new Date(Date.UTC(y, mo - 1, d));
  return day.getUTCFullYear() === y && day.getUTCMonth() === mo - 1 && day.getUTCDate() === d;
}, 'No es una fecha válida: usa AAAA-MM-DD con un día que exista').optional());

/**
 * Rango de fechas por query, usado por estadísticas, vuelos y comisiones (el listado de ventas tiene el suyo,
 * con `dayQuery`). Cada fecha tiene que ser un día que exista (`dayQuery`). Antes este esquema usaba
 * `fechaQuery`, que aceptaba cualquier cosa que `Date` entendiera: `2026-02-31` pasaba y el filtro se corría
 * en silencio al 3 de marzo (lo destapó la prueba de la spec 053).
 *
 * `passthrough` es obligatorio: este schema solo mira las dos fechas y el resto del query (page, perPage,
 * search, status...) tiene que seguir llegando.
 *
 * Comprueba además que el rango tenga sentido. Un `dateFrom` posterior al `dateTo` no es un error de base de
 * datos: devuelve cero filas en silencio y quien mira la pantalla no sabe por qué está vacía.
 */
const dateRangeSchema = z
  .object({ dateFrom: dayQuery.optional(), dateTo: dayQuery.optional() })
  .passthrough()
  .refine(
    q => !q.dateFrom || !q.dateTo || new Date(q.dateFrom) <= new Date(q.dateTo),
    { message: 'La fecha inicial no puede ser posterior a la final', path: ['dateFrom'] }
  );

/**
 * Un id por query (`?commissionAgentId=7`, `?agentId=7`): entero positivo; vacío es «no puesto». Sin esto,
 * `parseInt('abc')` llegaba al SQL como `NaN` y respondía 500 en vez de 422.
 */
const idQuery = z.preprocess((v) => (v === '' ? undefined : v), z.string().regex(/^[1-9]\d{0,9}$/, 'Debe ser un id numérico').optional());

module.exports = { dateRangeSchema, dayQuery, dayOnly, idQuery };
