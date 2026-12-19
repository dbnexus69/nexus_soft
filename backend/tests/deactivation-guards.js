/**
 * Bajas y bloqueos (spec 075): desactivar un cliente o un deudor, dar de baja a un comisionista,
 * borrar una cotización y que una venta no use un cliente o deudor inactivo ni un comisionista dado
 * de baja (ni le suba la comisión a uno ya dado de baja).
 * Sin BD ni servidor: `config/db` se sustituye por la base de mentira de `support/fakeDb.js`.
 * Comprueba las reglas, el orden (bloqueo → suma → escritura) y que todo vaya en la transacción;
 * la espera real entre dos transacciones a la vez es de PostgreSQL y no se prueba aquí.
 */
const assert = require('node:assert/strict');
// Primero la base de mentira: sustituye `config/db` antes de cargar los servicios.
const { tx, log, rawCalls, reset: reiniciar, porLlamada, falla, indice, enOrden, nada } = require('./support/fakeDb');

// Sin recálculo real: el de `updateSale` lee pagos y líneas, que aquí no importan.
require('../src/services/saleTotals').recalcularVenta = async () => {};

const { ensureNoDebt } = require('../src/services/pendingDebt');
const clientsService = require('../src/services/clients.service');
const commissionsService = require('../src/services/commissions.service');
const responsablesService = require('../src/services/responsables.service');
const quotesService = require('../src/services/quotes.service');
const salesService = require('../src/services/sales.service');
const { lockActiveParties } = salesService;
const { statusResponsableSchema, updateResponsableSchema } = require('../src/schemas/responsables.schema');

(async () => {
  // ── ensureNoDebt ──────────────────────────────────────────────────────────────────────────────
  reiniciar({ raw: () => [{ deuda: '59500' }] });
  await falla(() => ensureNoDebt('cliente', 21), 400, 'el cliente tiene una deuda de $59.500', 'cliente con deuda: 400 con la cifra');
  assert.match(log[0], /WHERE v\.cliente_id = \? AND v\.status IN \('credito', 'abonado', 'prestamo'\)/, 'mira cliente_id y los tres estados con deuda');
  assert.match(log[0], /SUM\(app_sale_pending_balance\(v\.monto_total, v\.monto_pagado_credito\) \+ CASE WHEN v\.status = 'prestamo' THEN COALESCE\(\(SELECT s\.recibido_prestamo_pendiente FROM app_saldos_venta\(v\.id\) s\), 0\) ELSE 0 END\)/,
    'al cliente también le suma lo recibido prestado sin reponer');

  reiniciar({ raw: () => [{ deuda: '1000' }] });
  await falla(() => ensureNoDebt('responsable', 3), 400, 'el responsable tiene una deuda', 'deudor con deuda: 400');
  assert.match(log[0], /WHERE v\.responsable_id = \?/, 'mira responsable_id');
  assert.ok(!log[0].includes('app_saldos_venta'), 'al deudor no le cuenta el préstamo: es deuda del cliente');

  for (const deuda of [null, '0']) {
    reiniciar({ raw: () => [{ deuda }] });
    await ensureNoDebt('cliente', 21);
  }
  reiniciar({ raw: () => [] });
  await ensureNoDebt('cliente', 21);

  reiniciar({ raw: () => [{ deuda: '5' }] });
  await falla(() => ensureNoDebt('cliente', 21, tx), 400, null, 'con tx también bloquea');
  assert.ok(log[0].startsWith('tx:raw'), 'con tx, la suma va por la transacción');

  // ── Clientes: desactivar ──────────────────────────────────────────────────────────────────────
  const clienteFila = (status, extra = {}) => ({ id: 21, persona_id: 7, creado_por_id: 1, personas: { status }, ...extra });
  // El cliente leído antes de la transacción y su estado releído dentro, con la fila bloqueada.
  const cli = (status, extra, dentro = status) => ({ 'clientes.findUnique': () => clienteFila(status, extra), 'personas.findUnique': () => ({ status: dentro }) });

  reiniciar({ ...cli('active'), raw: (sql) => (sql.includes('SUM') ? [{ deuda: '59500' }] : []) });
  await falla(() => clientsService.toggleClientStatus(21, {}, 'inactive'), 400, 'deuda', 'cliente con deuda no se desactiva');
  nada('tx:personas.update', 'con deuda no se escribe el estado');

  reiniciar({ ...cli('active'), raw: () => [{ deuda: null }] });
  assert.deepEqual(await clientsService.toggleClientStatus(21, {}, 'inactive'), { status: 'inactive' });
  enOrden(['BEGIN', /^tx:raw: SELECT id FROM clientes WHERE id = \? FOR UPDATE$/, /^tx:raw: SELECT SUM/, 'tx:personas.update', 'COMMIT'],
    'sin deuda: bloqueo, suma y escritura, en la transacción');
  nada('personas.update', 'el estado no se escribe fuera de la transacción');

  reiniciar({ ...cli('active'), raw: () => [{ deuda: null }] });
  await clientsService.toggleClientStatus(21, {});
  assert.ok(indice(/FOR UPDATE/) >= 0, 'sin cuerpo, el contrario de activo es desactivar: también comprueba');

  reiniciar({ ...cli('inactive'), raw: () => [{ deuda: '99' }] });
  assert.deepEqual(await clientsService.toggleClientStatus(21, {}, 'active'), { status: 'active' });
  nada(/SUM/, 'activar no suma deuda');

  reiniciar({ ...cli('inactive'), raw: () => [{ deuda: '99' }] });
  await clientsService.toggleClientStatus(21, {}, 'inactive');
  nada(/SUM/, 'ya inactivo: no vuelve a comprobar');

  // El estado se decide con la fila bloqueada: si otro lo activó entretanto, desactivar sí comprueba la deuda.
  reiniciar({ ...cli('inactive', {}, 'active'), raw: (sql) => (sql.includes('SUM') ? [{ deuda: '5' }] : []) });
  await falla(() => clientsService.toggleClientStatus(21, {}), 400, 'deuda', 'sin cuerpo y activado entretanto: desactiva y comprueba');
  nada('tx:personas.update', 'con deuda no escribe');
  reiniciar(cli('active', {}, 'inactive'));
  assert.deepEqual(await clientsService.toggleClientStatus(21, {}), { status: 'active' }, 'sin cuerpo y desactivado entretanto: lo activa');
  nada(/SUM/, 'y no suma');

  reiniciar({ 'clientes.findUnique': () => null });
  await falla(() => clientsService.toggleClientStatus(99, {}, 'inactive'), 404, null, 'cliente inexistente: 404');

  reiniciar(cli('active', { creado_por_id: 2 }));
  await falla(() => clientsService.toggleClientStatus(21, { permissionScope: 'own', user: { id: 1 } }, 'inactive'), 403, null,
    'cliente de otro asesor con alcance propio: 403');
  nada(/raw/, 'el 403 va antes de bloquear');

  // ── Comisionistas: dar de baja ────────────────────────────────────────────────────────────────
  reiniciar({ 'comisionistas.findFirst': () => null });
  await falla(() => commissionsService.deleteAgent(5), 404, null, 'comisionista inexistente o ya de baja: 404');

  reiniciar({ 'comisionistas.findFirst': () => ({ id: 5 }), raw: (sql) => (sql.includes('pendiente') ? [{ pendiente: '120000' }] : []) });
  await falla(() => commissionsService.deleteAgent(5), 400, 'en comisiones pendientes de liquidar', 'con comisiones pendientes no se da de baja');
  nada('tx:comisionistas.update', 'con pendientes no se escribe la baja');
  assert.ok(log.some(l => l.includes("v.status <> 'anulado'") && l.includes('comision_liquidada = false')),
    'la suma usa VENTA_CON_COMISION_PENDIENTE');

  let baja;
  reiniciar({ 'comisionistas.findFirst': () => ({ id: 5 }), raw: () => [{ pendiente: '0' }], 'comisionistas.update': (args) => { baja = args; } });
  await commissionsService.deleteAgent(5);
  enOrden(['BEGIN', /^tx:raw: SELECT id FROM comisionistas WHERE id = \? FOR UPDATE$/, /^tx:raw: .*pendiente/s, 'tx:comisionistas.update', 'COMMIT'],
    'sin pendientes: bloqueo, suma y baja, en la transacción');
  assert.ok(baja.data.deleted_at instanceof Date && baja.data.status === 'Inactivo', 'baja lógica, no borrado');

  // ── Deudores: desactivar ──────────────────────────────────────────────────────────────────────
  const deudorFila = (status, extra = {}) => ({ id: 3, persona_id: 8, creado_por_id: 1, status, ...extra });

  reiniciar({ 'responsables.findUnique': () => deudorFila('active'), raw: (sql) => (sql.includes('SUM') ? [{ deuda: '1000' }] : []) });
  await falla(() => responsablesService.setStatus(3, 'inactive', {}), 400, 'el responsable tiene una deuda', 'deudor con deuda no se desactiva');
  nada('tx:responsables.update', 'con deuda no se escribe el estado');

  reiniciar({ 'responsables.findUnique': () => deudorFila('active'), raw: () => [{ deuda: null }] });
  assert.deepEqual(await responsablesService.setStatus(3, 'inactive', {}), { id: 3, status: 'inactive' });
  enOrden(['BEGIN', /^tx:raw: SELECT id FROM responsables WHERE id = \? FOR UPDATE$/, /^tx:raw: SELECT SUM/, 'tx:responsables.update', 'COMMIT'],
    'sin deuda: bloqueo, suma y escritura, en la transacción');
  nada('responsables.update', 'el estado no se escribe fuera de la transacción');

  reiniciar({ 'responsables.findUnique': () => deudorFila('inactive'), raw: () => [{ deuda: '99' }] });
  await responsablesService.setStatus(3, 'active', {});
  nada(/SUM/, 'activar un deudor no suma deuda');

  reiniciar({ 'responsables.findUnique': porLlamada(deudorFila('inactive'), { status: 'active' }), raw: (sql) => (sql.includes('SUM') ? [{ deuda: '7' }] : []) });
  await falla(() => responsablesService.setStatus(3, 'inactive', {}), 400, 'deuda', 'leído inactivo pero activado entretanto: comprueba la deuda');

  reiniciar({ 'responsables.findUnique': porLlamada(deudorFila('active'), { status: 'inactive' }), raw: (sql) => (sql.includes('SUM') ? [{ deuda: '7' }] : []) });
  await responsablesService.setStatus(3, 'inactive', {});
  nada(/SUM/, 'leído activo pero ya desactivado por otro: no vuelve a sumar la deuda');

  reiniciar({ 'responsables.findUnique': () => deudorFila('active', { creado_por_id: 2 }) });
  await falla(() => responsablesService.setStatus(3, 'inactive', { permissionScope: 'own', user: { id: 1 } }), 403, null,
    'deudor de otro usuario con alcance propio: 403');

  // Spec 033 (antes en `aislamiento-api`): el cambio de estado solo acepta el estado y responde { id, status };
  // un PUT con solo el estado no toca la persona (nombres ni tipo de documento) y responde solo lo pedido.
  assert.ok(statusResponsableSchema.safeParse({ status: 'inactive' }).success);
  assert.ok(!statusResponsableSchema.safeParse({ status: 'borrado' }).success, 'un estado que no existe: 422');
  assert.ok(!statusResponsableSchema.safeParse({ status: 'active', firstName: 'Otro' }).success, 'el estado no acepta otros campos: 422');
  assert.ok(!statusResponsableSchema.safeParse({}).success, 'sin estado: 422');

  const ficha = { id: 3, firstName: 'Juan Carlos', lastName: 'Pérez Gómez', name: 'Juan Carlos Pérez Gómez', docTypeId: 1, docType: 'CC', docNumber: '1098765432', status: 'active', deudaTotal: 0 };
  responsablesService.getResponsableById = async () => ficha;
  let persona;
  reiniciar({ 'responsables.findUnique': () => ({ ...deudorFila('inactive'), personas: { documento: '1098765432' } }), 'personas.update': (args) => { persona = args; } });
  const soloEstado = await responsablesService.updateResponsable(3, updateResponsableSchema.parse({ status: 'active' }), {});
  assert.deepEqual(soloEstado, { id: 3, status: 'active' }, 'un PUT con solo el estado responde { id, status }');
  assert.ok(!('tipo_documento_id' in persona.data), 'un PUT con solo el estado no borra el tipo de documento');
  assert.ok(['nombres', 'apellidos', 'documento'].every(k => persona.data[k] === undefined), 'ni toca nombres ni documento');
  nada(/SUM/, 'activar por PUT no suma deuda');

  reiniciar({ 'responsables.findUnique': () => ({ ...deudorFila('active'), personas: { documento: '1098765432' } }) });
  const renombrado = await responsablesService.updateResponsable(3, updateResponsableSchema.parse({ firstName: 'Juan Carlos', lastName: 'Pérez Gómez' }), {});
  assert.deepEqual(Object.keys(renombrado).sort(), ['firstName', 'id', 'lastName', 'name'], 'un PUT de nombres responde id y nombres, sin documento ni deuda');
  nada('tx:responsables.update', 'un PUT sin estado no reescribe el estado leído antes (podía deshacer un cambio de otro)');
  nada(/FOR UPDATE/, 'ni bloquea al deudor');

  reiniciar({ 'responsables.findUnique': () => ({ ...deudorFila('active'), personas: { documento: '1098765432' } }), raw: (sql) => (sql.includes('SUM') ? [{ deuda: '1000' }] : []) });
  await falla(() => responsablesService.updateResponsable(3, { status: 'inactive' }, {}), 400, 'deuda', 'desactivar por PUT con deuda: 400');
  enOrden(['BEGIN', /^tx:raw: SELECT id FROM responsables WHERE id = \? FOR UPDATE$/, /^tx:raw: SELECT SUM/], 'desactivar por PUT también bloquea y suma en la transacción');
  nada('tx:personas.update', 'con deuda no escribe nada');

  // ── Cotizaciones: borrar ──────────────────────────────────────────────────────────────────────
  for (const estado of ['aceptada', 'rechazada']) {
    reiniciar({ 'cotizaciones.findFirst': () => ({ id: 9, estado, usuario_id: 1 }) });
    await falla(() => quotesService.deleteQuote(9, {}), 400, 'aceptada o rechazada', `${estado}: no se borra`);
    nada(/cotizaciones\.update/, `${estado}: no escribe`);
  }

  let borrado;
  reiniciar({ 'cotizaciones.findFirst': () => ({ id: 9, estado: 'borrador', usuario_id: 1 }), 'cotizaciones.updateMany': (args) => { borrado = args; return { count: 1 }; } });
  await quotesService.deleteQuote(9, {});
  assert.deepEqual(borrado.where.estado, { notIn: ['aceptada', 'rechazada'] }, 'el estado va dentro del mismo UPDATE');
  assert.equal(borrado.where.deleted_at, null);
  assert.ok(borrado.data.deleted_at instanceof Date, 'borrado lógico');

  reiniciar({ 'cotizaciones.findFirst': () => ({ id: 9, estado: 'enviada', usuario_id: 1 }), 'cotizaciones.updateMany': () => ({ count: 0 }) });
  await falla(() => quotesService.deleteQuote(9, {}), 400, 'aceptada o rechazada', 'aceptada entre la lectura y el borrado: 400');

  reiniciar({ 'cotizaciones.findFirst': () => ({ id: 9, estado: 'borrador', usuario_id: 2 }) });
  await falla(() => quotesService.deleteQuote(9, { permissionScope: 'own', user: { id: 1 } }), 403, null, 'de otro asesor: 403');

  // ── Ventas: cliente activo y comisionista sin baja ────────────────────────────────────────────
  const partes = ({ estadoCliente = 'active', cliente = true, agente = { deleted_at: null }, deudor = { status: 'active' } } = {}) => ({
    raw: (sql) => (sql.includes('JOIN personas') ? (cliente ? [{ status: estadoCliente }] : []) : []),
    'comisionistas.findFirst': () => agente,
    'responsables.findFirst': () => deudor,
  });

  reiniciar(partes());
  await lockActiveParties(tx, { clientId: 21, agentId: 5 });
  enOrden([/^tx:raw: SELECT id FROM clientes WHERE id = \? FOR SHARE$/, /^tx:raw: .*JOIN personas/, /^tx:raw: SELECT id FROM comisionistas WHERE id = \? FOR SHARE$/, 'tx:comisionistas.findFirst'],
    'comparte el bloqueo y lee el estado después, primero el cliente y luego el comisionista');

  reiniciar(partes({ estadoCliente: 'inactive' }));
  await falla(() => lockActiveParties(tx, { clientId: 21 }), 400, 'El cliente está inactivo', 'cliente inactivo: 400');
  reiniciar(partes({ cliente: false }));
  await falla(() => lockActiveParties(tx, { clientId: 21 }), 400, 'El cliente no existe', 'cliente borrado: 400');
  reiniciar(partes({ agente: { deleted_at: new Date() } }));
  await falla(() => lockActiveParties(tx, { agentId: 5 }), 400, 'El comisionista fue eliminado', 'comisionista de baja: 400');
  reiniciar(partes({ agente: null }));
  await falla(() => lockActiveParties(tx, { agentId: 5 }), 400, 'El comisionista no existe', 'comisionista inexistente: 400');
  reiniciar(partes({ deudor: { status: 'inactive' } }));
  await falla(() => lockActiveParties(tx, { responsableId: 3 }), 400, 'El responsable está inactivo', 'deudor inactivo: 400');
  enOrden([/^tx:raw: SELECT id FROM responsables WHERE id = \? FOR SHARE$/, 'tx:responsables.findFirst'], 'el deudor también comparte el bloqueo antes de leerse');
  reiniciar(partes({ deudor: null }));
  await falla(() => lockActiveParties(tx, { responsableId: 3 }), 400, 'El responsable no existe', 'deudor borrado: 400');
  reiniciar(partes());
  await lockActiveParties(tx, {});
  assert.equal(log.length, 0, 'sin cliente ni comisionista no hace nada');

  // createSale: el cliente inactivo se rechaza dentro de la transacción, antes de crear nada.
  const asesor = { user: { id: 1 } };
  reiniciar({
    ...partes({ estadoCliente: 'inactive' }),
    'clientes.findFirst': () => ({ id: 21 }), 'usuarios.findFirst': () => ({ id: 1 }),
  });
  await falla(() => salesService.createSale({ clientId: 21, asesorId: 1 }, asesor), 400, 'El cliente está inactivo', 'venta nueva con cliente inactivo: 400');
  enOrden(['BEGIN', /^tx:raw: SELECT id FROM clientes WHERE id = \? FOR SHARE$/], 'createSale bloquea al cliente dentro de la transacción');
  nada(/ventas\.create/, 'no llega a crear la venta');

  reiniciar({
    ...partes({ agente: { deleted_at: new Date() } }),
    'clientes.findFirst': () => ({ id: 21 }), 'usuarios.findFirst': () => ({ id: 1 }), 'comisionistas.findFirst': (args) =>
      (args?.select?.deleted_at ? { deleted_at: new Date() } : { id: 5 }),
  });
  await falla(() => salesService.createSale({ clientId: 21, asesorId: 1, commissionAgentId: 5 }, asesor), 400, 'El comisionista fue eliminado',
    'venta nueva con comisionista de baja: 400');
  nada(/ventas\.create/, 'no llega a crear la venta');

  reiniciar({
    ...partes({ deudor: { status: 'inactive' } }),
    'clientes.findFirst': () => ({ id: 21 }), 'usuarios.findFirst': () => ({ id: 1 }),
  });
  await falla(() => salesService.createSale({ clientId: 21, asesorId: 1, responsableId: 3 }, { user: { id: 1 }, responsablesView: 'all' }), 400,
    'El responsable está inactivo', 'venta nueva con deudor inactivo: 400');
  nada(/ventas\.create/, 'no llega a crear la venta');

  // updateSale: solo comprueba lo que cambia.
  const venta = { id: 40, usuario_id: 1, cliente_id: 21, comisionista_id: 5, status: 'pagado', comision_liquidada: false,
    ta_total: 100000, monto_total: 100000, monto_pagado_credito: 100000, es_credito: false, fecha_vence_credito: null,
    monto_comision_bruto: 0, porcentaje_retencion_comision: 0, monto_comision_neto: 0, responsable_id: 3 };
  const edicion = (extra) => ({
    ...partes({ estadoCliente: 'inactive', agente: { deleted_at: new Date() } }),
    'ventas.findFirst': () => venta, 'ventas.findUnique': () => ({ status: 'pagado', monto_total: 100000 }),
    'clientes.findFirst': () => ({ id: 21 }), 'comisionistas.findFirst': (args) => (args?.select?.deleted_at ? { deleted_at: new Date() } : { id: 5 }),
    ...extra,
  });

  reiniciar(edicion());
  await salesService.updateSale(40, { observations: 'nota', clientId: 21, commissionAgentId: 5, responsableId: 3, commissionAgentAmount: 0 }, asesor);
  nada(/FOR SHARE/, 'sin cambiar cliente, deudor ni comisionista ni subir la comisión, la venta se sigue editando');
  assert.ok(indice('tx:ventas.update') >= 0, 'y se guarda');

  reiniciar(edicion({ 'clientes.findFirst': () => ({ id: 22 }) }));
  await falla(() => salesService.updateSale(40, { clientId: 22 }, asesor), 400, 'El cliente está inactivo', 'pasar la venta a un cliente inactivo: 400');
  nada('tx:ventas.update', 'no se guarda');

  reiniciar(edicion());
  await falla(() => salesService.updateSale(40, { commissionAgentId: 6 }, asesor), 400, 'El comisionista fue eliminado', 'asignar un comisionista de baja: 400');
  nada('tx:ventas.update', 'no se guarda');

  reiniciar(edicion({ 'responsables.findFirst': (args) => (args?.select?.status ? { status: 'inactive' } : { creado_por_id: 1 }) }));
  await falla(() => salesService.updateSale(40, { responsableId: 4 }, { ...asesor, responsablesView: 'all' }), 400, 'El responsable está inactivo', 'pasar la venta a un deudor inactivo: 400');
  nada('tx:ventas.update', 'no se guarda');

  reiniciar(edicion());
  await falla(() => salesService.updateSale(40, { commissionAgentAmount: 50000 }, asesor), 400, 'El comisionista fue eliminado',
    'subirle la comisión a un comisionista de baja: 400');
  enOrden(['BEGIN', /^tx:raw: SELECT id FROM comisionistas WHERE id = \? FOR SHARE$/], 'bloquea al comisionista de la venta');
  nada('tx:ventas.update', 'no se guarda');

  reiniciar(edicion());
  await salesService.updateSale(40, { commissionAgentId: null }, asesor);
  nada(/FOR SHARE/, 'quitarle el comisionista a la venta sí se puede');

  // ── Cobro que repone préstamos: bloquea todas las ventas juntas y en orden ascendente (spec 073) ──
  reiniciar({
    'ventas.findFirst': porLlamada({ id: 20, usuario_id: 1, deleted_at: null }, null),
    raw: (sql) => (sql.includes('FROM balance_loans') ? [{ id: 10 }, { id: 5 }] : []),
  });
  await falla(() => salesService.registerPayment(20, { amount: 1 }, asesor), 404, null, 'se corta tras bloquear (la venta de mentira no existe dentro)');
  const bloqueadas = rawCalls.filter(c => /FROM ventas WHERE id = \? FOR UPDATE/.test(c.sql)).map(c => Number(c.params[0]));
  assert.deepEqual(bloqueadas, [5, 10, 20], 'origenes y destino, en orden ascendente, antes de leer la venta');
  enOrden([/FROM balance_loans/, /FROM ventas WHERE id = \? FOR UPDATE/, 'tx:ventas.findFirst'], 'primero los préstamos, luego los cerrojos, luego la lectura');

  // Un préstamo que entra entre la lectura y el cerrojo deja su venta fuera del orden: 409, nunca un bloqueo mutuo.
  reiniciar({
    'ventas.findFirst': () => ({ id: 20, usuario_id: 1, deleted_at: null }),
    raw: ((prestamos) => (sql) => (sql.includes('FROM balance_loans') ? prestamos() : []))(porLlamada([{ id: 10 }], [{ id: 10 }, { id: 5 }])),
  });
  await falla(() => salesService.registerPayment(20, { amount: 1 }, asesor), 409, 'Vuelve a registrarlo', 'préstamo nuevo durante el cobro: 409');
  nada(/tx:ventas\.findFirst/, 'no sigue con el cobro');

  // ── Reponer con saldo: la fuente no puede ser la venta que prestó (spec 071) ──
  const { registrarDevolucion } = require('../src/services/cashReceipts');
  const devolucion = (ventaFuenteId) => {
    reiniciar({
      'balance_loans.findUnique': () => ({ id: 1, origen: 'venta', venta_origen_id: 10, venta_destino_id: 20, estado: 'vigente' }),
      'ventas.findUnique': () => ({ cliente_id: 21, deleted_at: null }),
    });
    return registrarDevolucion(tx, { prestamoId: 1, fuente: 'saldo', monto: 100, ventaFuenteId });
  };
  await falla(() => devolucion(10), 400, 'misma venta que hizo el préstamo', 'reponer con el saldo de la venta que prestó: 400');
  nada(/cash_receipts\.create/, 'no registra la devolución');
  try { await devolucion(11); } catch (e) { assert.ok(!/misma venta que hizo el préstamo/.test(e.message), 'otra venta del cliente sí puede ser la fuente'); }
  assert.ok(indice('tx:cash_receipts.create') >= 0, 'con otra venta del mismo cliente, la devolución se registra');

  console.log('deactivation-guards: todo en verde');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
