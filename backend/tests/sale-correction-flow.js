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

  // ── Tiquete guardado antes de la spec 076: pasajeros y catálogos sin cambios (corrección) ──────
  // La venta antigua no tiene `clientId` en sus pasajeros; corregir otro dato no debe pedirlo, pero un pasajero
  // nuevo o cambiado, o un aeropuerto cambiado o sin dato guardado, sí.
  const catTiquete = CATEGORY_BY_SLUG.ticket;
  const catalogosTiquete = {
    aeropuertos: new Map([['BOG', 100], ['MDE', 101]]),
    aeropuertosPorId: new Map([[100, { id: 100, codigo_iata: 'BOG' }], [101, { id: 101, codigo_iata: 'MDE' }]]),
    aerolineas: [{ id: 1, nombre: 'Avianca' }], proveedores: [{ id: 10, nombre: 'Hotel X' }],
    personas: new Map(), tarjetas: [], politicasEquipaje: new Map(), idsPoliticasEquipaje: new Set(), planesPorId: new Map(),
    clientesPorId: new Map(), tiposDocumento: new Map(), paquetes: new Map(),
  };
  const TIQUETE = {
    airlineId: 1, supplierId: 10, flightNumber: 'AV100', reservationNumber: 'ABC12345', ticketNumber: '1234567890123',
    flightMode: 'one_way', supplierCost: 1000, ta: 500, incluyeIva: true,
    legs: [{ date: '2027-03-01', arrivalDate: '2027-03-01', origin: 'BOG', destination: 'MDE', originId: 100, destinationId: 101,
      airlineId: 1, flightNumber: 'AV100', ticketNumber: '1234567890123', checkinStatus: 'pendiente' }],
    passengers: [
      { name: 'Ana Pérez', docType: 'CC', docNumber: '10011001', esTitular: true, nroReserva: 'ABC12345', nroTiquete: '1234567890123', clientId: null },
      { name: 'Luis Gómez', docType: 'CC', docNumber: '20022002', esTitular: false, clientId: null },
    ],
  };
  // La línea guardada, como la escribe `escribirProductos`: `lineRows` y la forma que devuelve la base.
  function lineaTiquete(form = TIQUETE, clientes = {}) {
    const datos = esquemaDeCategoria('ticket').parse(form);
    const ctx = rowsContext(catalogosTiquete, { tarjetaDe: () => null, planEquipajeId: () => null });
    const rows = lineRows(catTiquete, datos, ctx, { detalleId: 'd1', ownId: 't1', keepLegIds: true });
    const partir = (n) => { const [nombres, ...resto] = n.split(' '); return { nombres, apellidos: resto.join(' ') }; };
    return {
      ...rows.line, id: 'd1', categoria: 'ticket', proveedores: { nombre: 'Hotel X' },
      prod_tiqueteria: {
        ...rows.own, id: 't1', detalle_venta_id: 'd1', aerolineas: { nombre: 'Avianca' }, politicas_equipaje: null,
        tramos_vuelo: rows.legs.map(l => ({ ...l, aerolineas: { nombre: 'Avianca' }, politicas_equipaje: null,
          aeropuertos_tramos_vuelo_aeropuerto_origen_idToaeropuertos: { codigo_iata: 'BOG' },
          aeropuertos_tramos_vuelo_aeropuerto_destino_idToaeropuertos: { codigo_iata: 'MDE' } })),
      },
      pasajeros_detalle: rows.people.map((p, i) => ({
        id: `p${i}`, persona_id: i + 1, es_titular: Boolean(p.extra.es_titular), nro_reserva: p.extra.nro_reserva ?? null,
        nro_tiquete: p.extra.nro_tiquete ?? null, asientos: null,
        personas: { ...partir(p.name), documento: p.docNumber, tipos_documento: { abreviatura: p.docType },
          clientes: clientes[i] ? { id: clientes[i] } : null },
      })),
    };
  }
  function escenarioTiquete(linea, extra = {}) {
    const fila = { id: 1, version: 3, status: 'credito', usuario_id: 1, is_reviewed: true, monto_comision_bruto: 0, deleted_at: null };
    const caso = { escrito: {} };
    reset({
      'ventas.findFirst': () => fila,
      'detalle_venta.findFirst': ({ select }) => (select ? { categoria: 'ticket' } : linea),
      'vouchers_venta.count': () => 0,
      'aerolineas.findMany': () => [{ id: 1, nombre: 'Avianca', status: 'active' }],
      'proveedores.findMany': () => [{ id: 10, nombre: 'Hotel X', status: 'active' }],
      'aeropuertos.findMany': () => [{ id: 100, codigo_iata: 'BOG', status: 'active' }, { id: 101, codigo_iata: 'MDE', status: 'active' }],
      'tipos_documento.findMany': () => [{ id: 1, nombre: 'Cédula', abreviatura: 'CC' }],
      'clientes.findMany': () => [{ id: 7, persona_id: 1, deleted_at: null, personas: { status: 'active', deleted_at: null, documento: '10011001', tipos_documento: { abreviatura: 'CC' } } }],
      'detalle_venta.update': ({ data }) => { caso.escrito.linea = data; return linea; },
      'prod_tiqueteria.update': ({ data }) => { caso.escrito.propia = data; return {}; },
      'ventas.update': ({ data }) => {
        if (data.recalculada) return { monto_total: 1595, monto_pagado_credito: 0, ta_total: 500 };
        caso.escrito.venta = data;
        return { ...fila, ...data, version: fila.version + 1 };
      },
      'detalle_venta.findMany': () => [{ ...linea, creado_at: new Date() }],
      'sale_payment_allocations.groupBy': () => [],
      'correcciones_venta.create': ({ data }) => { caso.escrito.historial = data; return { id: 1 }; },
      ...extra,
    });
    return caso;
  }
  const comoTiquete = (linea) => lineToForm('ticket', linea);
  // Un formulario como el de una venta antigua: sin `clientId` en ningún pasajero.
  const sinClientId = (form) => ({ ...form, passengers: form.passengers.map(({ clientId, ...p }) => p) });
  const aCampo = (err) => (err.details || []).map(d => d.field).join(' ');

  // Cada caso parte de UNA línea guardada y de su formulario (los ids de tramo son aleatorios: no se mezclan).
  const desde = (form = TIQUETE, clientes = {}) => {
    const linea = lineaTiquete(form, clientes);
    return { tiq: escenarioTiquete(linea), form: comoTiquete(linea) };
  };

  // 1) Corregir otro dato sin mandar ningún clientId: pasa, y no reescribe los pasajeros.
  const a = desde();
  assert.equal(a.form.passengers[0].clientId, null, 'pasajero sin cliente guardado: clientId null');
  assert.equal(a.form.passengers[0].docNumber, '10011001', 'lineToForm trae el documento del pasajero');
  const cambioSinClientes = await correction.correctLine(1, 'd1', { version: 3, item: { ...sinClientId(a.form), observations: 'Cambio' } }, alcance);
  assert.equal(cambioSinClientes.changed, true, 'un pasajero sin cliente no cambiado: la corrección pasa');
  nada(/pasajeros_detalle/, 'y no reescribe los pasajeros');

  // 2) Un pasajero nuevo, sin cliente: falla con su campo.
  const b = desde();
  const nuevo = sinClientId(b.form);
  nuevo.passengers = [...nuevo.passengers, { name: 'Pedro Ruiz', docType: 'CC', docNumber: '30033003', esTitular: false }];
  await assert.rejects(() => correction.correctLine(1, 'd1', { version: 3, item: nuevo }, alcance),
    (e) => e.statusCode === 422 && aCampo(e).includes('item.passengers.2.clientId'), 'un pasajero nuevo sin cliente: 422 con su clientId');
  nada('tx:detalle_venta.update', 'y no escribe');

  // 3) Un pasajero guardado cuyo nombre cambió: ya es otro pasajero, falla con su clientId.
  const c = desde();
  const renombrado = sinClientId(c.form);
  renombrado.passengers[1] = { ...renombrado.passengers[1], name: 'Luis Gomez Ríos' };
  await assert.rejects(() => correction.correctLine(1, 'd1', { version: 3, item: renombrado }, alcance),
    (e) => e.statusCode === 422 && aCampo(e).includes('item.passengers.1.clientId'), 'un pasajero con nombre cambiado: 422 con su clientId');

  // 4) Un pasajero guardado CON cliente: lineToForm lo trae; sin él, también pasa (no cambió).
  const d = desde(TIQUETE, { 0: 7 });
  assert.equal(d.form.passengers[0].clientId, 7, 'lineToForm devuelve el clientId del pasajero que es cliente');
  const r4 = await correction.correctLine(1, 'd1', { version: 3, item: { ...d.form, observations: 'Cambio' } }, alcance);
  assert.equal(r4.changed, true, 'con el clientId que trae el formulario, pasa');
  const e4 = desde(TIQUETE, { 0: 7 });
  const r4b = await correction.correctLine(1, 'd1', { version: 3, item: { ...sinClientId(e4.form), observations: 'Cambio' } }, alcance);
  assert.equal(r4b.changed, true, 'sin clientId de un pasajero cliente no cambiado, pasa');

  // 5) El aeropuerto de destino guardado sin id (dato incompleto): hay que elegirlo.
  const linea5 = lineaTiquete();
  const tramo5 = linea5.prod_tiqueteria.tramos_vuelo[0];
  tramo5.aeropuerto_destino_id = null;
  tramo5.aeropuertos_tramos_vuelo_aeropuerto_destino_idToaeropuertos = null;
  const f = { tiq: escenarioTiquete(linea5), form: comoTiquete(linea5) };
  await assert.rejects(() => correction.correctLine(1, 'd1', { version: 3, item: { ...sinClientId(f.form), observations: 'x' } }, alcance),
    (e) => e.statusCode === 422 && aCampo(e).includes('item.legs.0.destinationId'), 'un id guardado null: 422, hay que elegirlo');

  // 6) El aeropuerto de destino cambiado y sin id: falla.
  const g = desde();
  const cambiadoSinId = sinClientId(g.form);
  cambiadoSinId.legs = [{ ...cambiadoSinId.legs[0], destination: 'CTG', destinationId: undefined }];
  await assert.rejects(() => correction.correctLine(1, 'd1', { version: 3, item: cambiadoSinId }, alcance),
    (e) => e.statusCode === 422 && aCampo(e).includes('item.legs.0.destinationId'), 'un aeropuerto cambiado sin id: 422');

  // 7) Un pasajero elegido por cliente se guarda como la persona de ese cliente (como al crear), venga o no con nombre.
  for (const [descripcion, elegido] of [
    ['con nombre y documento', { name: 'Marta Díaz', docType: 'CC', docNumber: '40044004', clientId: 8, esTitular: false }],
    ['solo con clientId', { clientId: 8, esTitular: false }],
  ]) {
    const linea = lineaTiquete();
    const escritas = {};
    escenarioTiquete(linea, {
      'clientes.findMany': () => [{ id: 8, persona_id: 80, deleted_at: null, personas: { status: 'active', deleted_at: null, documento: null, tipos_documento: null } }],
      'pasajeros_detalle.createMany': ({ data }) => { escritas.pasajeros = data; return { count: data.length }; },
      'personas.findMany': () => [{ id: 1, documento: '10011001' }],
    });
    const form = sinClientId(comoTiquete(linea));
    form.passengers = [form.passengers[0], elegido];
    await correction.correctLine(1, 'd1', { version: 3, item: form }, alcance);
    assert.equal(escritas.pasajeros?.length, 2, `cliente ${descripcion}: no se pierde`);
    assert.equal(escritas.pasajeros[1].persona_id, 80, `cliente ${descripcion}: es la persona del cliente`);
    nada(/personas\.create/, `cliente ${descripcion}: no crea otra persona`);
  }

  // 8) Lo que se desactivó después, o el proveedor que nunca hubo, no impide corregir; un id nuevo desactivado sí.
  const inactivos = {
    'aerolineas.findMany': () => [{ id: 1, nombre: 'Avianca', status: 'inactive' }],
    'proveedores.findMany': () => [{ id: 10, nombre: 'Hotel X', status: 'inactive' }],
    'aeropuertos.findMany': () => [100, 101, 102].map(id => ({ id, codigo_iata: { 100: 'BOG', 101: 'MDE', 102: 'CTG' }[id], status: 'inactive' })),
  };
  const conInactivos = (cambio, preparar = () => {}) => {
    const linea = lineaTiquete();
    preparar(linea);
    escenarioTiquete(linea, inactivos);
    return correction.correctLine(1, 'd1', { version: 3, item: cambio(sinClientId(comoTiquete(linea))) }, alcance);
  };
  assert.equal((await conInactivos(f8 => ({ ...f8, ta: 600 }))).changed, true, 'catálogos desactivados sin cambios: el precio se corrige');
  assert.equal((await conInactivos(f8 => ({ ...f8, ta: 600 }), l => { l.proveedor_id = null; l.proveedores = null; })).changed, true,
    'sin proveedor guardado: el precio se corrige');
  await assert.rejects(() => conInactivos(f8 => ({ ...f8, legs: [{ ...f8.legs[0], destinationId: 102, destination: 'CTG' }] })),
    (e) => e.statusCode === 422 && aCampo(e) === 'item.legs.0.destinationId', 'un aeropuerto nuevo desactivado: 422 solo en él');
  await assert.rejects(() => conInactivos(f8 => ({ ...f8, supplierId: null, supplier: '' })),
    (e) => e.statusCode === 422 && aCampo(e) === 'item.supplierId', 'quitar el proveedor guardado: 422');

  console.log('sale-correction-flow: todo en verde');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
