/**
 * Comisionistas sin BD: editar uno (`PUT /commissions/agents/:id`) y los parámetros que pide su panel
 * (`?commissionAgentId=` de ventas y `?agentId=` de pagos). Base de mentira (`support/fakeDb.js`) y los
 * esquemas y el middleware `validate` reales. El acumulado, el resumen, liquidar y el aislamiento entre
 * agencias salen de SQL y de la RLS: siguen en `comisionistas-api.js`, con BD.
 */
const assert = require('node:assert/strict');
const { reset, falla, nada, log, rawCalls } = require('./support/fakeDb');
const { pasaPor, camposCon422 } = require('./support/middleware');
const { validate, validateQuery } = require('../src/middleware/validate');
const { updateAgentSchema, listSettlementsQuerySchema } = require('../src/schemas/commissions.schema');
const { listSalesQuerySchema } = require('../src/schemas/sales.schema');
const commissionsService = require('../src/services/commissions.service');

// Un comisionista guardado y lo que le hacen las escrituras: el servicio relee la fila al final.
function comisionista() {
  const fila = {
    id: 7, persona_id: 70, tipo: 'freelance', status: 'Activo', umbral_pago: 100000, banco: null, tipo_cuenta: null, numero_cuenta: null, deleted_at: null,
    personas: { id: 70, nombres: 'Cerca', apellidos: 'Comision', documento: '941000002', telefono: null, email: null, avatar_url: null, tipos_documento: { id: 1, abreviatura: 'CC' } },
  };
  const escrituras = [];
  reset({
    'comisionistas.findFirst': () => fila,
    'personas.findFirst': () => null,
    'tipos_documento.findFirst': () => ({ id: 1, abreviatura: 'CC', nombre: 'Cédula' }),
    'tipos_documento.findUnique': () => ({ id: 1, abreviatura: 'CC', nombre: 'Cédula' }),
    'personas.update': ({ data }) => { escrituras.push('persona'); Object.assign(fila.personas, data); },
    'comisionistas.update': ({ data }) => { escrituras.push('comisionista'); Object.assign(fila, data); },
  });
  return { fila, escrituras };
}

// El cuerpo pasa por el esquema real, como en la ruta, y llega al servicio ya limpio.
const editar = async (cuerpo) => {
  const r = await pasaPor(validate(updateAgentSchema), { body: cuerpo });
  if (!r.next) return { status: r.status, campos: camposCon422(r) };
  return { status: 200, data: await commissionsService.updateAgent(7, r.req.validatedBody) };
};

(async () => {
  // ── Parámetros del panel del comisionista ─────────────────────────────────────────────────────
  assert.deepEqual(camposCon422(await pasaPor(validateQuery(listSalesQuerySchema), { query: { commissionAgentId: 'abc' } })), ['commissionAgentId'],
    'ventas con commissionAgentId no numérico: 422 con el campo');
  assert.ok((await pasaPor(validateQuery(listSalesQuerySchema), { query: { commissionAgentId: '7' } })).next, 'un id numérico pasa');
  assert.deepEqual(camposCon422(await pasaPor(validateQuery(listSettlementsQuerySchema), { query: { agentId: 'abc' } })), ['agentId'],
    'pagos con agentId no numérico: 422 con el campo');
  assert.ok((await pasaPor(validateQuery(listSettlementsQuerySchema), { query: { agentId: '' } })).next, 'agentId vacío pasa');
  reset({ raw: (sql) => (sql.includes('COUNT') ? [{ total: 0 }] : []) });
  await commissionsService.listSettlements({ pagination: { page: 1, perPage: 10, skip: 0 }, agentId: '' });
  nada(/lc\.comisionista_id = \$/, 'y vacío no filtra por comisionista');
  reset({ raw: (sql) => (sql.includes('COUNT') ? [{ total: 0 }] : []) });
  await commissionsService.listSettlements({ pagination: { page: 1, perPage: 10, skip: 0 }, agentId: '7' });
  assert.ok(log.some(l => /lc\.comisionista_id = \$1/.test(l)), 'con un id, sí filtra');
  assert.ok(rawCalls.every(c => c.params[0] === 7), 'con el id como parámetro, no en el texto');

  // ── Editar: respuesta mínima con lo enviado, ya guardado y normalizado ────────────────────────
  let caso = comisionista();
  const conCuenta = await editar({
    name: 'cerca  editado', status: 'Inactivo', phone: '3001234567', email: 'cerca@prueba.local',
    banco: ' Davivienda ', tipoCuenta: 'Ahorros', numeroCuenta: '0012345678',
  });
  const r = conCuenta.data;
  assert.equal(conCuenta.status, 200);
  assert.deepEqual(r, {
    id: 7, name: 'Cerca Editado', status: 'Inactivo', phone: '3001234567', email: 'cerca@prueba.local',
    banco: 'Davivienda', tipoCuenta: 'Ahorros', numeroCuenta: '0012345678',
  }, 'responde lo enviado, guardado y normalizado; ni documento, ni acumulado, ni mínimo');
  assert.equal(caso.fila.banco, 'Davivienda', 'y lo guarda así');
  assert.ok(log.indexOf('BEGIN') < log.indexOf('tx:personas.update') && log.indexOf('tx:comisionistas.update') < log.indexOf('COMMIT'),
    'persona y comisionista en la misma transacción');

  // ── Vaciar los opcionales los borra ────────────────────────────────────────────────────────────
  caso = comisionista();
  Object.assign(caso.fila, { banco: 'Davivienda', tipo_cuenta: 'Ahorros', numero_cuenta: '0012345678' });
  Object.assign(caso.fila.personas, { telefono: '3001234567', email: 'cerca@prueba.local' });
  const vaciado = await editar({ phone: '', email: '', type: '', banco: '', tipoCuenta: '', numeroCuenta: '' });
  assert.equal(vaciado.status, 200);
  for (const campo of ['phone', 'email', 'type', 'banco', 'tipoCuenta', 'numeroCuenta']) {
    assert.equal(vaciado.data[campo], null, `vaciar ${campo}: vuelve en null`);
  }
  assert.ok(caso.fila.banco === null && caso.fila.numero_cuenta === null && caso.fila.personas.telefono === null && caso.fila.personas.email === null,
    'y queda borrado');
  assert.equal(caso.fila.personas.nombres, 'Cerca', 'sin tocar el nombre');

  // ── Número de cuenta: solo dígitos y hasta 20 ─────────────────────────────────────────────────
  caso = comisionista();
  assert.deepEqual(await editar({ numeroCuenta: '12-34' }), { status: 422, campos: ['numeroCuenta'] }, 'con guiones: 422 con el campo');
  assert.equal((await editar({ numeroCuenta: '1'.repeat(21) })).status, 422, 'de 21 dígitos: 422');
  assert.equal((await editar({ numeroCuenta: '1'.repeat(20) })).status, 200, 'de 20 dígitos sí');
  caso = comisionista();
  assert.equal((await editar({ status: 'Borrado' })).status, 422, 'un estado que no existe: 422');

  // ── El documento de otra persona: 400 con el campo y nada cambia ──────────────────────────────
  caso = comisionista();
  const otros = { 'personas.findFirst': () => ({ id: 99, documento: '941000001' }) };
  const { fila } = caso;
  reset({ 'comisionistas.findFirst': () => fila, ...otros });
  await assert.rejects(() => editar({ name: 'No Debe Quedar', docTypeId: 1, docNumber: '941000001' }),
    (e) => e.statusCode === 400 && e.details?.some(d => d.field === 'docNumber'), 'documento ajeno: 400 con el campo');
  nada(/\.update$/, 'y no escribe nada, tampoco el nombre');
  assert.equal(fila.personas.nombres, 'Cerca');

  // ── Uno que no existe (o ya dado de baja): 404 ────────────────────────────────────────────────
  reset({ 'comisionistas.findFirst': () => null });
  await falla(() => commissionsService.updateAgent(7, { name: 'Intruso' }), 404, null, 'no encontrado: 404');

  console.log('commission-agents: todo en verde');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
