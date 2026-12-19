/**
 * Planes de equipaje y su uso desde los paquetes del catálogo (specs 039 y 067), sin BD. Base de mentira
 * (`support/fakeDb.js`) con los esquemas de `config.schema.js` y `config.service.js` reales.
 *
 * Aerolínea y plan por id, repetidos sin distinguir mayúsculas, los estados de cada pieza (lo no incluido pierde su
 * detalle y editar sin estado conserva el guardado), el paquete con su aerolínea y su plan, y no borrar lo que se
 * usa. Que un plan común lo vean todas las agencias, que lo frene un paquete de otra agencia (P2003, la clave
 * ajena) y que `_` no sea comodín en el `ILIKE` son de PostgreSQL: siguen en `test:baggage-api`.
 */
const assert = require('node:assert/strict');
const { reset, falla, nada, log, captura } = require('./support/fakeDb');
const { ESQUEMAS, ESQUEMAS_ALTA } = require('../src/schemas/config.schema');
const configService = require('../src/services/config.service');

const campos = (r) => (r.success ? [] : r.error.issues.map(i => i.path.join('.')));
const STATUSES = { personalItemStatus: 'included', carryOnStatus: 'extra_cost', checkedBagStatus: 'included' };
const fallaEnCampo = async (fn, campo, mensaje) => {
  await assert.rejects(fn, (e) => e.statusCode === 422 && e.details?.some(d => d.field === campo), mensaje);
};

(async () => {
  // ── Esquema del plan ──────────────────────────────────────────────────────────────────────────
  assert.ok(campos(ESQUEMAS_ALTA.baggage.safeParse({ airline: 'Avianca', fareType: 'Basic', ...STATUSES })).includes('airlineId'),
    'solo con el nombre de la aerolínea: 422 en airlineId');
  assert.ok(campos(ESQUEMAS_ALTA.baggage.safeParse({ airlineId: 1, ...STATUSES })).includes('fareType'), 'sin tarifa: 422 en fareType');
  const sinEstados = campos(ESQUEMAS_ALTA.baggage.safeParse({ airlineId: 1, fareType: 'Basic' }));
  assert.ok(['personalItemStatus', 'carryOnStatus', 'checkedBagStatus'].every(c => sinEstados.includes(c)), 'al crear sin estados: 422 en las tres piezas');
  assert.ok(campos(ESQUEMAS_ALTA.baggage.safeParse({ airlineId: 1, fareType: 'Basic', ...STATUSES, carryOnStatus: 'quizas' })).includes('carryOnStatus'),
    'un estado desconocido: 422 en su campo');
  assert.ok(ESQUEMAS.baggage.safeParse({ airlineId: 1, fareType: 'Basic' }).success, 'al editar se puede guardar sin estado');
  const alta = ESQUEMAS_ALTA.baggage.parse({ airlineId: 1, fareType: '  Basic  ', ...STATUSES });
  assert.equal(alta.fareType, 'Basic', 'la tarifa llega recortada');

  // ── Alta del plan: la aerolínea existe y la tarifa no se repite en ella ───────────────────────
  let guardado = {};
  reset({ 'aerolineas.findUnique': () => null });
  await fallaEnCampo(() => configService.createItem('baggage', alta), 'airlineId', 'aerolínea que no existe: 422 en airlineId');
  nada(/politicas_equipaje\.create/, 'y no se guarda');

  reset({ 'aerolineas.findUnique': () => ({ id: 1 }), 'politicas_equipaje.findFirst': captura(guardado, 'duplicado', { id: 9 }) });
  await fallaEnCampo(() => configService.createItem('baggage', { ...alta, fareType: 'BASIC' }), 'fareType', 'la misma tarifa en mayúsculas: 422 en fareType');
  assert.deepEqual(guardado.duplicado.where, { aerolinea_id: 1, tipo_tarifa: { equals: 'BASIC', mode: 'insensitive' } },
    'busca el repetido en la misma aerolínea, sin distinguir mayúsculas');

  reset({
    'aerolineas.findUnique': () => ({ id: 1 }),
    'politicas_equipaje.create': ({ data }) => ({ id: 10, ...data, aerolineas: { nombre: 'Avianca' } }),
  });
  const creado = await configService.createItem('baggage', { ...alta, checkedBagStatus: 'not_included', checkedBag: '23 kg' });
  assert.ok(creado.airlineId === 1 && creado.airlineName === 'Avianca' && creado.fareType === 'Basic', `alta válida: ${JSON.stringify(creado)}`);
  assert.ok(creado.checkedBagStatus === 'not_included' && creado.checkedBag === null, 'lo no incluido pierde su detalle');

  // Al editar, sin el id propio no choca consigo mismo.
  guardado = {};
  reset({
    'aerolineas.findUnique': () => ({ id: 1 }),
    'politicas_equipaje.findUnique': () => ({ estado_articulo_personal: 'included', estado_equipaje_mano: 'extra_cost', estado_equipaje_bodega: 'not_included' }),
    'politicas_equipaje.findFirst': captura(guardado, 'duplicado', null),
    'politicas_equipaje.update': captura(guardado, 'update', { id: 10, aerolinea_id: 1, tipo_tarifa: 'Basic', aerolineas: { nombre: 'Avianca' } }),
  });
  await configService.updateItem('baggage', 10, ESQUEMAS.baggage.parse({ airlineId: 1, fareType: 'Basic', checkedBag: '23 kg' }));
  assert.deepEqual(guardado.duplicado.where.id, { not: 10 }, 'el repetido se busca sin el propio plan');
  assert.equal(guardado.update.data.estado_equipaje_bodega, 'not_included', 'editar sin el estado conserva el guardado');
  assert.equal(guardado.update.data.equipaje_bodega, null, '…y lo no incluido sigue sin detalle');

  // Una aerolínea repetida sin distinguir mayúsculas.
  reset({ 'aerolineas.findFirst': captura(guardado, 'aerolinea', { id: 2 }) });
  await fallaEnCampo(() => configService.createItem('airlines', { name: 'AVIANCA' }), 'name', 'otra aerolínea con el mismo nombre en mayúsculas: 422 en name');
  assert.deepEqual(guardado.aerolinea.where.nombre, { equals: 'AVIANCA', mode: 'insensitive' });

  // ── El paquete con su aerolínea y su plan, por id ─────────────────────────────────────────────
  const paquete = (flight) => ESQUEMAS.packages.parse({ name: 'Paquete', destination: 'Cartagena', flight: { transportType: 'Aereo', flightMode: 'one_way', ...flight } });
  const conCatalogo = (plan = { aerolinea_id: 1 }) => reset({
    'aerolineas.findUnique': ({ where }) => (where.id === 1 || where.id === 2 ? { id: where.id } : null),
    'politicas_equipaje.findUnique': () => plan,
    'paquetes.create': ({ data }) => { guardado.paquete = data; return { id: 3, ...data }; },
  });
  conCatalogo();
  await fallaEnCampo(() => configService.createItem('packages', paquete({ airline: 'Avianca' })), 'flight.airlineId', 'la aerolínea solo por nombre: 422');
  await fallaEnCampo(() => configService.createItem('packages', paquete({ airlineId: 99 })), 'flight.airlineId', 'una aerolínea que no existe: 422');
  conCatalogo(null);
  await fallaEnCampo(() => configService.createItem('packages', paquete({ airlineId: 1, baggagePlanId: 99 })), 'flight.baggagePlanId', 'un plan que no existe: 422');
  conCatalogo({ aerolinea_id: 2 });
  await fallaEnCampo(() => configService.createItem('packages', paquete({ airlineId: 1, baggagePlanId: 10 })), 'flight.baggagePlanId', 'un plan de otra aerolínea: 422');
  assert.ok(campos(ESQUEMAS.packages.safeParse({ name: 'P', destination: 'D', flight: { baggagePlanId: 'Avianca - Basic' } })).includes('flight.baggagePlanId'),
    'el plan como texto, la forma antigua: 422');

  conCatalogo({ aerolinea_id: 1 });
  guardado = {};
  await configService.createItem('packages', paquete({ airlineId: 1, baggagePlanId: 10 }));
  const vuelo = guardado.paquete.paquete_vuelo.create[0];
  assert.ok(vuelo.aerolinea_id === 1 && vuelo.plan_equipaje_id === 10, 'el paquete aéreo guarda aerolínea y plan por id');

  guardado = {};
  await configService.createItem('packages', paquete({ transportType: 'Terrestre', airline: 'Expreso Brasilia', baggagePlanId: 10 }));
  const terrestre = guardado.paquete.paquete_vuelo.create[0];
  assert.ok(terrestre.aerolinea_id === null && terrestre.plan_equipaje_id === null && terrestre.trayectos.company === 'Expreso Brasilia',
    'terrestre: la empresa como texto, sin aerolínea ni plan');

  // ── No se borra lo que se usa ─────────────────────────────────────────────────────────────────
  reset({ 'paquete_vuelo.count': () => 1, 'prod_tiqueteria.count': () => 2 });
  await assert.rejects(() => configService.deleteItem('baggage', 10),
    (e) => e.statusCode === 409 && e.code === 'IN_USE' && e.message.includes('paquetes (1)') && e.message.includes('tiquetes (2)')
      && !e.message.includes('inactivo'), 'en uso: 409 IN_USE que nombra lo que lo usa y no propone desactivar');
  nada(/politicas_equipaje\.delete/, 'y no se borra');
  reset({});
  await configService.deleteItem('baggage', 10);
  assert.ok(log.includes('tx:politicas_equipaje.delete'), 'sin usos, se borra');
  reset({ 'politicas_equipaje.delete': () => { throw Object.assign(new Error('FK'), { code: 'P2003' }); } });
  await falla(() => configService.deleteItem('baggage', 10), 409, 'quizá de otra agencia', 'lo frena la clave ajena de otra agencia: 409');

  console.log('baggage-catalog: todo en verde');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
