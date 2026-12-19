/**
 * Corregir un servicio de una venta (spec 045): el recorrido de `correctLine` sin BD. Base de mentira
 * (`support/fakeDb.js`) con una línea de restaurante guardada en memoria; el esquema, `lineRows`, `lineToForm`
 * y las reglas son los reales.
 *
 * Las reglas sueltas (bloqueos por check-in, dinero, `formDiff`, tramos y asientos) están en
 * `test:correccion-venta`; aquí, que `correctLine` las aplica en orden: alcance, cerrojo antes de leer, versión
 * (409), anulada, sin cambios no escribe, la cabecera contra lo abonado y la comisión, desmarca la revisión y
 * guarda el historial (sin usuario si suplanta). Tiquetes con check-in, paquetes y la RLS siguen en
 * `test:correccion-venta-api`.
 */
const assert = require('node:assert/strict');
const { reset, falla, nada, log, enOrden } = require('./support/fakeDb');
const { lineRows, lineToForm, CATEGORY_BY_SLUG, rowsContext } = require('../src/services/saleProducts');
const { esquemaDeCategoria } = require('../src/schemas/products.schema');
require('../src/services/saleTotals').recalcularVenta = async (tx) => tx.ventas.update({ where: { id: 1 }, data: { recalculada: true } });
const correction = require('../src/services/saleCorrection');

const cat = CATEGORY_BY_SLUG.restaurant;
const formulario = { reservationName: 'Mesa Prueba', peopleCount: 2, supplierCost: 1000, ta: 500 };

// La línea guardada, en la forma en que la devuelve la base: las filas de `lineRows` con sus includes.
function lineaGuardada(form = formulario) {
  const datos = esquemaDeCategoria('restaurant').parse(form);
  const rows = lineRows(cat, datos, rowsContext({}, { tarjetaDe: () => null, planEquipajeId: () => null }), { detalleId: 'd1', ownId: 'r1', keepLegIds: true });
  return { ...rows.line, id: 'd1', categoria: 'restaurant', proveedores: null, [cat.tabla]: { ...rows.own, id: 'r1', detalle_venta_id: 'd1' }, pasajeros_detalle: [] };
}

// Una venta con esa línea. `cabecera` es lo que respondería el recálculo; `venta` sobrescribe la fila.
function escenario({ venta = {}, cabecera = { monto_total: 1595, monto_pagado_credito: 0, ta_total: 500 }, abonado = null } = {}) {
  const linea = lineaGuardada();
  const fila = { id: 1, version: 3, status: 'credito', usuario_id: 1, is_reviewed: true, monto_comision_bruto: 0, deleted_at: null, ...venta };
  const caso = { escrito: {} };
  reset({
    'ventas.findFirst': () => fila,
    'detalle_venta.findFirst': ({ select }) => (select ? { categoria: 'restaurant' } : linea),
    'vouchers_venta.count': () => 0,
    'detalle_venta.update': ({ data }) => { caso.escrito.linea = data; Object.assign(linea, data); return linea; },
    'prod_restaurantes.update': ({ data }) => { caso.escrito.propia = data; Object.assign(linea[cat.tabla], data); return {}; },
    'ventas.update': ({ data }) => {
      if (data.recalculada) return cabecera;
      caso.escrito.venta = data;
      return { ...fila, ...data, version: fila.version + 1 };
    },
    'detalle_venta.findMany': () => [{ ...linea, creado_at: new Date(), proveedores: null }],
    'sale_payment_allocations.groupBy': () => (abonado ? [{ detalle_venta_id: 'd1', _sum: abonado }] : []),
    'correcciones_venta.create': ({ data }) => { caso.escrito.historial = data; return { id: 1 }; },
  });
  return caso;
}
const alcance = { user: { id: 1, nombre: 'Ana Admin' }, permissionScope: 'all' };
const corregir = (item, version = 3, a = alcance) => correction.correctLine(1, 'd1', { version, item }, a);
const comoForm = () => lineToForm('restaurant', lineaGuardada());

(async () => {
  // ── Sin cambios: no escribe nada ──────────────────────────────────────────────────────────────
  escenario();
  const igual = await corregir(comoForm());
  assert.equal(igual.changed, false, 'guardar sin cambios: changed false');
  nada(/\.update$|correcciones_venta/, 'y no escribe ni deja historial');

  // ── Un cambio: cerrojo, escritura, recálculo, revisión e historial ────────────────────────────
  let caso = escenario();
  const r = await corregir({ ...comoForm(), reservationName: 'Mesa Corregida' });
  assert.equal(r.changed, true);
  assert.equal(caso.escrito.propia.nombre_reserva, 'Mesa Corregida', 'escribe la fila de la categoría');
  enOrden(['BEGIN', /^tx:raw: SELECT id FROM ventas WHERE id = \? FOR UPDATE$/, 'tx:ventas.findFirst', 'tx:prod_restaurantes.update', 'tx:correcciones_venta.create', 'COMMIT'],
    'el cerrojo antes de leer, y todo en la transacción');
  assert.equal(r.version, 4, 'responde la versión nueva');
  assert.deepEqual(caso.escrito.venta, { is_reviewed: false }, 'desmarca la revisión');
  const h = caso.escrito.historial;
  assert.ok(h.usuario_id === 1 && h.autor_nombre === 'Ana Admin' && h.estaba_revisada === true && h.categoria === 'restaurant', JSON.stringify(h));
  assert.ok(h.cambios.some(c => c.campo === 'reservationName'), 'el historial guarda qué cambió');

  caso = escenario();
  await corregir({ ...comoForm(), reservationName: 'Otra' }, 3, { ...alcance, suplantando: true });
  assert.equal(caso.escrito.historial.usuario_id, null, 'suplantando, el historial va sin usuario (el id es de otra agencia)');

  // ── Versión, anulada, alcance y validación ────────────────────────────────────────────────────
  escenario();
  await assert.rejects(() => corregir({ ...comoForm(), reservationName: 'X' }, 2), (e) => e.statusCode === 409 && e.code === 'SALE_VERSION_CONFLICT',
    'otra versión (un pago entre abrir y guardar): 409');
  nada(/\.update$/, 'y no escribe');
  escenario({ venta: { status: 'anulado' } });
  await falla(() => corregir({ ...comoForm(), reservationName: 'X' }), 400, 'anulada', 'una venta anulada no se corrige: 400');
  await falla(() => correction.getLineForCorrection(1, 'd1', alcance), 400, 'anulada', 'ni se abre: 400');
  escenario({ venta: { usuario_id: 2 } });
  await falla(() => corregir(comoForm(), 3, { user: { id: 1 }, permissionScope: 'own' }), 403, null, 'la venta de otro asesor: 403');
  escenario();
  await assert.rejects(() => corregir({ ...comoForm(), ta: -5 }), (e) => e.statusCode === 422 && e.details?.some(d => d.field === 'item.ta'),
    'un dato inválido: 422 con item.<campo>');

  // ── Dinero: la cabecera contra lo abonado y la comisión ───────────────────────────────────────
  escenario({ cabecera: { monto_total: 900, monto_pagado_credito: 1000, ta_total: 400 } });
  await falla(() => corregir({ ...comoForm(), supplierCost: 400 }), 400, null, 'el total por debajo de lo abonado: 400');
  nada('tx:correcciones_venta.create', 'y no deja historial');
  escenario({ venta: { monto_comision_bruto: 300 }, cabecera: { monto_total: 1295, monto_pagado_credito: 0, ta_total: 200 } });
  await falla(() => corregir({ ...comoForm(), ta: 200 }), 400, null, 'la TA por debajo de la comisión: 400');
  escenario({ abonado: { supplier_amount: 1000, agency_amount: 0 } });
  await falla(() => corregir({ ...comoForm(), supplierCost: 600 }), 400, null, 'el costo por debajo de lo ya abonado al proveedor (069): 400');

  // ── Abrir la corrección ───────────────────────────────────────────────────────────────────────
  escenario();
  const abierta = await correction.getLineForCorrection(1, 'd1', alcance);
  assert.ok(abierta.version === 3 && abierta.category === 'restaurant' && abierta.item.reservationName === 'Mesa Prueba', JSON.stringify(abierta));

  console.log('sale-correction-flow: todo en verde');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
