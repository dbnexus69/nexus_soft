/**
 * Una lista ya ordenada, corta y completa a la vez (spec 053): si tiene más de `max` filas, se quedan las
 * `max - 1` primeras y el resto se suma en una fila final. Cortar con `LIMIT` hacía que los porcentajes se
 * calcularan solo sobre lo visible: con siete métodos de pago de diez ventas cada uno, los seis mostrados
 * decían 17 % cuando cada uno era el 14 % del periodo.
 */
function foldIntoOthers(rows, max, { countKey = 'sales', label = 'Otros métodos' } = {}) {
  if (rows.length <= max) return rows;
  const rest = rows.slice(max - 1).reduce((sum, row) => sum + Number(row[countKey]), 0);
  return [...rows.slice(0, max - 1), { name: label, [countKey]: rest }];
}

const UNREGISTERED_LABEL = 'Sin método registrado';

/**
 * Las ventas del periodo por método de pago principal, sumando el periodo entero (spec 053). Recibe filas
 * `{ name, sales, registered }` ordenadas; las de `registered: false` son ventas sin método principal (el
 * sistema permite guardarlas). Antes un `JOIN` las dejaba fuera: con una venta en efectivo y otra sin método,
 * Efectivo salía al 100 % cuando era el 50 %. Van en su propia fila, siempre al final y nunca dentro de «Otros
 * métodos», porque no son un método más; la lista no pasa de `max` filas.
 */
function paymentShares(rows, max) {
  const methods = rows.filter(row => row.registered).map(({ name, sales }) => ({ name, sales: Number(sales) }));
  const unregistered = rows.filter(row => !row.registered).reduce((sum, row) => sum + Number(row.sales), 0);
  if (!unregistered) return foldIntoOthers(methods, max);
  return [...foldIntoOthers(methods, max - 1), { name: UNREGISTERED_LABEL, sales: unregistered }];
}

module.exports = { foldIntoOthers, paymentShares, UNREGISTERED_LABEL };
