#!/usr/bin/env node
/**
 * Filtros del listado de cotizaciones (spec 051). `pnpm test:quote-filters`
 *
 * No toca la base ni levanta el servidor: prueba el `where` puro que comparten filas y conteo, el esquema
 * de la consulta y que `listQuotes` lo use con el alcance del asesor (base de mentira, `support/fakeDb.js`).
 * Que la búsqueda no distinga mayúsculas y que otra agencia no vea nada es de PostgreSQL y la RLS: sigue en
 * `test:quote-filters-api`.
 */
const assert = require('node:assert/strict');
const { reset, captura } = require('./support/fakeDb');
const { quoteListWhere } = require('../src/services/quotes/listWhere');
const { listQuotesQuerySchema } = require('../src/schemas/quotes.schema');

const textFilter = text => ({ contains: text, mode: 'insensitive' });

// Sin filtros: solo las vivas, de todos los asesores.
assert.deepEqual(quoteListWhere(), { deleted_at: null });
assert.deepEqual(quoteListWhere({ search: '   ' }), { deleted_at: null }, 'Una búsqueda en blanco no filtra');

// Alcance propio y estado se conservan.
assert.deepEqual(quoteListWhere({ ownerId: 7, status: 'enviada' }), { deleted_at: null, usuario_id: 7, estado: 'enviada' });

// Texto: cliente o nombre de la cotización, sin número.
const byText = quoteListWhere({ search: ' Cartagena ' });
assert.deepEqual(byText.OR, [
  { nombre: textFilter('Cartagena') },
  { clientes: { personas: { OR: [{ nombres: textFilter('Cartagena') }, { apellidos: textFilter('Cartagena') }] } } },
]);

// Un número (con o sin #) también busca el número visible, nunca el id global.
for (const search of ['12', '#12', '# 12']) {
  const or = quoteListWhere({ search }).OR;
  assert.deepEqual(or[or.length - 1], { numero: 12 }, `«${search}» busca el número visible 12`);
  assert(!JSON.stringify(or).includes('"id"'), 'No se busca por id');
}
assert(!JSON.stringify(quoteListWhere({ search: '12a' }).OR).includes('numero'), 'Un texto con letras no es un número');
assert(!JSON.stringify(quoteListWhere({ search: '1234567890' }).OR).includes('numero'), 'Más de 9 cifras no cabe en numero');

// Vencimiento: días escritos guardados como medianoche UTC; los dos extremos incluidos.
assert.deepEqual(quoteListWhere({ expiresFrom: '2026-12-01', expiresTo: '2026-12-31' }).fecha_vencimiento, {
  gte: new Date('2026-12-01T00:00:00.000Z'),
  lt: new Date('2027-01-01T00:00:00.000Z'),
});
assert.deepEqual(quoteListWhere({ expiresFrom: '2026-12-01' }).fecha_vencimiento, { gte: new Date('2026-12-01T00:00:00.000Z') });
assert.deepEqual(quoteListWhere({ expiresTo: '2026-02-28' }).fecha_vencimiento, { lt: new Date('2026-03-01T00:00:00.000Z') });
const sameDay = quoteListWhere({ expiresFrom: '2026-12-24', expiresTo: '2026-12-24' }).fecha_vencimiento;
const stored = new Date('2026-12-24'); // como lo escriben createQuote y updateQuote
assert(stored >= sameDay.gte && stored < sameDay.lt, 'Un vencimiento del día buscado entra en el rango de ese día');

// Con alcance propio, la búsqueda y el vencimiento se suman al filtro del asesor: `OR` y `usuario_id` son
// claves hermanas (Prisma las combina con AND), así que buscar el número de otra persona no la muestra.
const scoped = quoteListWhere({ ownerId: 7, search: '#12', expiresFrom: '2026-12-01' });
assert.equal(scoped.usuario_id, 7, 'El alcance propio se conserva al buscar y filtrar');
assert(scoped.OR.every(condition => !('usuario_id' in condition)), 'El alcance no queda dentro del OR, donde una sola coincidencia bastaría');
assert.deepEqual(scoped.fecha_vencimiento, { gte: new Date('2026-12-01T00:00:00.000Z') });

// Esquema de la consulta.
const ok = query => listQuotesQuerySchema.safeParse(query).success;
const fieldOf = query => listQuotesQuerySchema.safeParse(query).error?.issues[0]?.path[0];
assert(ok({}));
assert(ok({ search: 'Ana', expiresFrom: '2026-12-01', expiresTo: '2026-12-31', status: 'enviada', page: '2' }));
assert(ok({ expiresFrom: '', expiresTo: '' }), 'Un día vacío es «sin filtro»');
assert(ok({ expiresFrom: '2026-12-05', expiresTo: '2026-12-05' }), 'Un rango de un solo día es válido');
assert.equal(fieldOf({ expiresFrom: '2026-02-31' }), 'expiresFrom', 'Un día que no existe es 422');
assert.equal(fieldOf({ expiresTo: '2026-12-01T10:00' }), 'expiresTo', 'El vencimiento no lleva hora');
assert.equal(fieldOf({ expiresFrom: '2026-12-10', expiresTo: '2026-12-01' }), 'expiresFrom', 'Rango al revés');
assert.equal(fieldOf({ search: 'x'.repeat(101) }), 'search', 'Búsqueda de más de 100 caracteres');

// El servicio: un mismo `where` para la cuenta y las filas, con el alcance del asesor.
(async () => {
  const quotesService = require('../src/services/quotes.service');
  const listar = async (alcance) => {
    const vistos = {};
    reset({ 'cotizaciones.count': captura(vistos, 'count', 0), 'cotizaciones.findMany': captura(vistos, 'filas', []) });
    await quotesService.listQuotes({ pagination: { page: 1, perPage: 10, skip: 0 }, search: '#12', expiresFrom: '2026-12-01', alcance });
    assert.deepEqual(vistos.count.where, vistos.filas.where, 'La cuenta y las filas comparten el where');
    return vistos.count.where;
  };
  const propio = await listar({ user: { id: 7 }, permissionScope: 'own' });
  assert.equal(propio.usuario_id, 7, 'Con alcance propio, solo las del asesor');
  assert.deepEqual(propio.OR.at(-1), { numero: 12 }, 'y la búsqueda sigue aplicándose');
  assert.ok(!('usuario_id' in await listar({ user: { id: 7 }, permissionScope: 'all' })), 'Con alcance total, de todos');
  console.log('Filtros de cotizaciones: búsqueda por cliente, nombre y número; vencimiento, validación y alcance, correctos.');
})().catch((err) => { console.error(err); process.exit(1); });
