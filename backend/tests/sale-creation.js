/**
 * Alta de una venta y de una cotización sin BD: el IVA opcional por línea (spec 041) y la venta con fecha
 * anterior (spec 047). Base de mentira (`support/fakeDb.js`) con el esquema y el servicio reales; la suma de la
 * cabecera la contesta la base de mentira con las líneas que escribió el servicio, como haría PostgreSQL.
 *
 * Las reglas sueltas (el total que cuadra con su IVA, `datosFinancieros`, `resolveBackdate`) están en
 * `test:validaciones`; aquí, que `createSale`/`createQuote` las usan al escribir. Que la venta cuente en su día
 * en el listado depende del índice y la zona horaria de PostgreSQL: sigue en `test:venta-fecha-anterior`.
 */
const assert = require('node:assert/strict');
const { reset, falla, nada, log } = require('./support/fakeDb');
const { createSaleSchema } = require('../src/schemas/sales.schema');
const { createQuoteSchema } = require('../src/schemas/quotes.schema');
const salesService = require('../src/services/sales.service');
const quotesService = require('../src/services/quotes.service');
const { fechaEnColombia } = require('../src/utils/fechas');
const { PRODUCT_TRANSFORMS } = require('../src/catalog/products');

const sumar = (filas, campo) => filas.reduce((s, f) => s + Number(f[campo] || 0), 0);

// Una venta: guarda lo que escribe y contesta las sumas con lo escrito.
async function vender(extra = {}, alcance = { user: { id: 1 }, permissionScope: 'all' }, masManejadores = {}) {
  const escrito = { lineas: [], pagos: [], ingresos: [] };
  reset({
    'clientes.findFirst': () => ({ id: 1, persona_id: 10, personas: { status: 'active' } }),
    raw: (sql) => (sql.includes('SELECT p.status FROM clientes') ? [{ status: 'active' }] : []),
    'ventas.create': ({ data }) => { escrito.venta = data; return { id: 77, numero: 1, ...data }; },
    'detalle_venta.createMany': ({ data }) => { escrito.lineas.push(...data); return { count: data.length }; },
    // Las líneas, como las devolvería la base: con su id y sin nada abonado todavía.
    'detalle_venta.findMany': () => escrito.lineas.map(l => ({ ...l, creado_at: new Date(), proveedores: null })),
    'cash_receipts.create': ({ data }) => { escrito.ingresos.push(data); return { id: 500 + escrito.ingresos.length, ...data }; },
    'pagos_venta.create': ({ data }) => { escrito.pagos.push(data); return { id: 900 + escrito.pagos.length, ...data }; },
    'pagos_venta.createMany': ({ data }) => { escrito.pagos.push(...data); return { count: data.length }; },
    'ventas.findFirst': () => ({ id: 77, status: 'credito' }),
    'detalle_venta.aggregate': () => ({ _sum: {
      subtotal: sumar(escrito.lineas, 'subtotal'), ta: sumar(escrito.lineas, 'ta'),
      costo_proveedor: sumar(escrito.lineas, 'costo_proveedor'), iva: sumar(escrito.lineas, 'iva'),
    } }),
    'pagos_venta.aggregate': () => ({ _sum: { monto: sumar(escrito.pagos, 'monto') } }),
    'ventas.update': ({ data }) => { escrito.cabecera = data; return { id: 77, numero: 1, cliente_id: 1, creado_at: escrito.venta.creado_at || new Date(), ...data }; },
    ...masManejadores,
  });
  const body = createSaleSchema.parse({
    clientId: 1, total: 1, status: 'credito', creditDueDate: '2027-12-31',
    restaurantData: [{ reservationName: 'Prueba', peopleCount: 2, supplierCost: 1000, ta: 500 }], ...extra,
  });
  escrito.respuesta = await salesService.createSale(body, alcance);
  return escrito;
}

(async () => {
  // ── IVA opcional por línea, en una venta ──────────────────────────────────────────────────────
  // TA 500 + costo 1000 → IVA 95; TA 1000 + costo 2000 sin IVA → 0. Total: 1595 + 3000 = 4595.
  const CON_IVA = { reservationName: 'Con IVA', peopleCount: 2, supplierCost: 1000, ta: 500 };
  const SIN_IVA = { reservationName: 'Sin IVA', peopleCount: 2, supplierCost: 2000, ta: 1000, incluyeIva: false };
  let v = await vender({ restaurantData: [CON_IVA, SIN_IVA] });
  const [con, sin] = v.lineas;
  assert.ok(con.iva === 95 && con.incluye_iva === true, `la línea con IVA guarda 95 y el interruptor: ${JSON.stringify(con)}`);
  assert.ok(sin.iva === 0 && sin.incluye_iva === false, `la línea sin IVA guarda 0 y el interruptor apagado: ${JSON.stringify(sin)}`);
  assert.equal(v.cabecera.iva_total, 95, 'la cabecera suma solo el IVA de la línea que lo lleva');
  assert.equal(v.cabecera.monto_total, 4595, 'el total es costo + TA + IVA de cada línea');
  assert.equal(v.respuesta.total, 4595, 'y es el que responde, no el `total` del cuerpo');
  // Al leerla de vuelta (`GET /sales/:id/products/restaurant`), cada servicio trae su interruptor.
  const leer = PRODUCT_TRANSFORMS.restaurant;
  const leidas = [];
  for (const l of v.lineas) leer({ ...l, prod_restaurantes: { id: l.id } }, [], leidas);
  assert.deepEqual(leidas.map(l => l.incluyeIva), [true, false], 'la venta devuelve el interruptor de cada servicio');

  // ── IVA opcional por línea, en una cotización ─────────────────────────────────────────────────
  const hotel = (ta, extra = {}) => ({ hotelName: 'Hotel Test', destination: 'San Andrés', supplierCost: 0, ta, ...extra });
  const cot = {};
  reset({
    'cotizaciones.create': ({ data }) => ({ id: 5, numero: 1, estado: 'borrador', ...data }),
    'detalle_cotizacion.createMany': ({ data }) => { cot.lineas = data; return { count: data.length }; },
    'cotizaciones.findFirst': () => ({ id: 5, numero: 1, estado: 'borrador', detalle_cotizacion: cot.lineas, creado_at: new Date() }),
    'cotizaciones.findUnique': () => ({ id: 5, numero: 1, estado: 'borrador', detalle_cotizacion: cot.lineas, creado_at: new Date() }),
  });
  await quotesService.createQuote(createQuoteSchema.parse({ hotelData: [hotel(100000), hotel(200000, { incluyeIva: false })] }), { user: { id: 1 }, permissionScope: 'all' });
  const porTa = (ta) => cot.lineas.find(l => Number(l.ta) === ta);
  assert.equal(porTa(100000).iva, 19000, 'la línea con IVA lo calcula');
  assert.ok(porTa(200000).iva === 0 && porTa(200000).incluye_iva === false, 'la línea sin IVA queda en 0 con el interruptor apagado');
  assert.equal(porTa(200000).detalle.incluyeIva, false, 'y el formulario lo recupera al reabrirla');

  // ── Venta con fecha anterior ──────────────────────────────────────────────────────────────────
  const hace = (n) => fechaEnColombia(new Date(Date.now() - n * 86400000));
  const conPermiso = { user: { id: 7 }, permissionScope: 'all', canBackdate: true };
  const saleDate = hace(40);
  const payDate = hace(20);
  const reparto = (monto) => [{ lineRef: { field: 'restaurantData', index: 0 }, supplierAmount: Math.min(monto, 1000), agencyAmount: Math.max(0, monto - 1000) }];
  v = await vender({ saleDate, payments: [{ amount: 300, allocations: reparto(300) }, { amount: 200, date: payDate, allocations: reparto(200) }] }, conPermiso);
  assert.equal(fechaEnColombia(v.venta.creado_at), saleDate, 'la venta queda en el día elegido');
  assert.equal(v.venta.creado_at.toISOString().slice(11, 16), '17:00', 'a las 12:00 de Bogotá');
  assert.equal(v.venta.fecha_ajustada_por_id, 7, 'y guarda quién la cargó con fecha anterior');
  assert.ok(!('registrada_at' in v.venta), 'la carga real (registrada_at) la pone la base, no el servicio');
  assert.deepEqual(v.ingresos.map(i => fechaEnColombia(i.fecha)), [saleDate, payDate],
    'el ingreso sin fecha toma la de la venta; el que la trae, la conserva');
  assert.deepEqual(v.pagos.map(p => fechaEnColombia(p.fecha_pago)), [saleDate, payDate], 'y su aplicación, la misma');

  await falla(() => vender({ saleDate }, { user: { id: 8 }, permissionScope: 'all' }), 403, null, 'sin el permiso: 403');
  nada(/ventas\.create/, 'y no escribe nada');

  v = await vender({ payments: [{ amount: 100, allocations: reparto(100) }] });
  assert.ok(!('creado_at' in v.venta) && !('fecha_ajustada_por_id' in v.venta), 'sin saleDate, la fecha la pone la base y no hay ajuste');
  v = await vender({ saleDate: fechaEnColombia(new Date()) });
  assert.ok(!('fecha_ajustada_por_id' in v.venta), 'saleDate de hoy sin el permiso: no es fecha anterior');

  // ── Completar un borrador (spec 068) ──────────────────────────────────────────────────────────
  let borrado;
  await vender({ draftId: 12 }, { user: { id: 4 }, permissionScope: 'all' }, { 'sale_drafts.deleteMany': (args) => { borrado = args; return { count: 1 }; } });
  assert.deepEqual(borrado.where, { id: 12, user_id: 4 }, 'borra el borrador, solo si es de quien registra la venta');
  const i = log.indexOf('tx:sale_drafts.deleteMany');
  assert.ok(i > log.indexOf('BEGIN') && i > log.indexOf('tx:ventas.create') && i < log.indexOf('COMMIT'),
    'dentro de la transacción de la venta: si la venta falla, el borrador sigue');
  await falla(() => vender({ draftId: 12 }, { user: { id: 4 }, permissionScope: 'all' }, { 'sale_drafts.deleteMany': () => ({ count: 0 }) }), 409, null,
    'uno ajeno o ya completado: 409, que deshace la venta');
  nada(/tx:detalle_venta\.createMany/, 'y no llega a escribir los servicios');
  await vender();
  nada(/sale_drafts/, 'una venta sin borrador no toca los borradores');

  // ── Comisión (revisión 039, H7): el neto lo calcula el servidor y el bruto no pasa de la TA ───
  const comision = { commissionAgentId: 3, commissionAgentAmount: 100, commissionAgentRetentionPercentage: 10, commissionAgentNetPayment: 999999 };
  const conComisionista = {
    'comisionistas.findFirst': () => ({ id: 3 }),
    raw: (sql) => (sql.includes('SELECT p.status FROM clientes') ? [{ status: 'active' }] : sql.includes('FROM comisionistas') ? [{ deleted_at: null }] : []),
  };
  v = await vender(comision, undefined, conComisionista);
  assert.equal(v.venta.monto_comision_neto, 90, 'el neto lo calcula el servidor, no el que manda el navegador');
  await falla(() => vender({ ...comision, commissionAgentAmount: 501 }, undefined, conComisionista), 400, 'comisión', 'un bruto mayor que la TA: 400, que deshace la venta');

  // ── Un abono con un método que no existe (H12): 400 antes de escribir nada ───────────────────
  await falla(() => vender({ payments: [{ amount: 1, method: 999999, allocations: reparto(1) }] }, undefined, { 'metodos_pago.findFirst': () => null }),
    400, 'no existe', 'un método de pago inexistente: 400');
  nada(/ventas\.create|cash_receipts|pagos_venta/, 'y no guarda la venta ni el pago');

  // ── Convertir una cotización (H19): solo una aceptada y sin venta, en la misma transacción ───
  let enlace;
  const cotizacion = (count) => ({ 'cotizaciones.updateMany': (args) => { enlace = args; return { count }; } });
  await vender({ quoteId: 8 }, { user: { id: 4 }, permissionScope: 'all' }, cotizacion(1));
  assert.deepEqual(enlace.where, { id: 8, deleted_at: null, estado: 'aceptada', venta_id: null }, 'solo una aceptada, viva y sin venta');
  assert.deepEqual(enlace.data, { venta_id: 77 }, 'queda enlazada a la venta nueva');
  assert.ok(log.indexOf('tx:cotizaciones.updateMany') > log.indexOf('tx:ventas.create') && log.indexOf('tx:cotizaciones.updateMany') < log.indexOf('COMMIT'),
    'en la transacción de la venta');
  await falla(() => vender({ quoteId: 8 }, undefined, cotizacion(0)), 409, null, 'sin aceptar, ya convertida o borrada: 409, que deshace la venta');
  await vender({ quoteId: 8 }, { user: { id: 4 }, permissionScope: 'all', cotizacionesSoloPropias: true }, cotizacion(1));
  assert.equal(enlace.where.usuario_id, 4, 'con alcance propio en cotizaciones, solo las suyas');

  console.log('sale-creation: todo en verde');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
