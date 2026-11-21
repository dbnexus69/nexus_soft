/**
 * `where` del listado de cotizaciones (spec 051). Función pura, sin Prisma, para que filas y conteo
 * compartan el mismo objeto y para probarla sin base (`pnpm test:cotizaciones-filtros`).
 */

/** Un número visible (`12` o `#12`): se compara con `numero`, nunca con el `id` global. */
function visibleNumber(text) {
  const match = /^#?\s*(\d{1,9})$/.exec(text);
  return match ? Number(match[1]) : null;
}

/** Medianoche UTC del día `AAAA-MM-DD`, desplazada `extraDays` días. */
function utcDay(day, extraDays = 0) {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, date + extraDays));
}

/**
 * `fecha_vencimiento` se guarda como medianoche UTC del día escrito (se lee con `storedDay`), así que el
 * rango se arma con días UTC, no con los de Bogotá de `rangoDeDias`: con ellos, el día escrito caería fuera.
 * Ambos extremos incluidos. Una cotización sin vencimiento no entra en un rango.
 */
function expiryRange(expiresFrom, expiresTo) {
  if (!expiresFrom && !expiresTo) return null;
  return {
    ...(expiresFrom ? { gte: utcDay(expiresFrom) } : {}),
    ...(expiresTo ? { lt: utcDay(expiresTo, 1) } : {}),
  };
}

/**
 * @param {object} filters
 * @param {string} [filters.search] Cliente (nombres o apellidos), nombre de la cotización o su número visible.
 * @param {string} [filters.status] Estado guardado.
 * @param {string} [filters.expiresFrom] Día `AAAA-MM-DD`, ya validado por `listQuotesQuerySchema`.
 * @param {string} [filters.expiresTo] Día `AAAA-MM-DD`, ya validado.
 * @param {number|null} [filters.ownerId] Solo las de este asesor (alcance `own`); `null` para todas.
 */
function quoteListWhere({ search, status, expiresFrom, expiresTo, ownerId = null } = {}) {
  const text = typeof search === 'string' ? search.trim() : '';
  const number = text ? visibleNumber(text) : null;
  const range = expiryRange(expiresFrom, expiresTo);
  return {
    deleted_at: null,
    ...(ownerId ? { usuario_id: ownerId } : {}),
    ...(status ? { estado: status } : {}),
    ...(range ? { fecha_vencimiento: range } : {}),
    ...(text ? {
      OR: [
        { nombre: { contains: text, mode: 'insensitive' } },
        { clientes: { personas: { OR: [
          { nombres: { contains: text, mode: 'insensitive' } },
          { apellidos: { contains: text, mode: 'insensitive' } },
        ] } } },
        ...(number !== null ? [{ numero: number }] : []),
      ],
    } : {}),
  };
}

module.exports = { quoteListWhere };
