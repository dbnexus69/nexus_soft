/**
 * Destinos de preferencia del cliente (spec 017) sin BD. Base de mentira (`support/fakeDb.js`) con los
 * esquemas, el middleware `validate` y el servicio reales.
 *
 * Hasta 5, de 2 a 60 caracteres, el último es el reciente; un repetido pasa a reciente; un destino que la
 * agencia ya tiene escrito de otra forma toma esa escritura; editar sin `destinations` no los toca; el filtro
 * va por el reciente y, con `destinationAll`, por cualquiera, con el mismo `where` para la cuenta y las filas;
 * las sugerencias juntan escrituras y ponen primero la más usada, sin alcance por asesor. Que las sugerencias
 * no salgan de la agencia es de la RLS: sigue en `test:aislamiento-api`.
 */
const assert = require('node:assert/strict');
const { reset, log, nada, captura } = require('./support/fakeDb');
const { pasaPor, camposCon422 } = require('./support/middleware');
const { validate, validateQuery } = require('../src/middleware/validate');
const { updateClientSchema, listClientsQuerySchema, destinationsQuerySchema } = require('../src/schemas/clients.schema');
const clientsService = require('../src/services/clients.service');

const destinosDe = async (schema, destinations) => {
  const r = await pasaPor(validate(schema), { body: { destinations } });
  return r.next ? { lista: r.req.validatedBody.destinations } : { campos: camposCon422(r) };
};

// Edita un cliente con lo que la agencia ya tiene escrito (`existentes`, el más antiguo primero) y devuelve lo escrito.
async function editar(body, existentes = []) {
  const escrito = {};
  reset({
    'clientes.findUnique': () => ({ id: 5, persona_id: 50, creado_por_id: 1, personas: { id: 50 } }),
    'cliente_destinos.findMany': captura(escrito, 'busqueda', existentes.map(destino => ({ destino }))),
    'cliente_destinos.createMany': captura(escrito, 'filas', { count: 0 }),
    'clientes.update': captura(escrito, 'cliente', {}),
  });
  const r = await pasaPor(validate(updateClientSchema), { body });
  assert.ok(r.next, `el cuerpo pasa el esquema: ${JSON.stringify(r.body)}`);
  await clientsService.updateClient(5, r.req.validatedBody, { permissionScope: 'all' });
  return escrito;
}

(async () => {
  // ── El esquema: hasta 5, de 2 a 60 caracteres, normalizados ───────────────────────────────────
  assert.deepEqual(await destinosDe(updateClientSchema, ['Cartagena', ' Medellín ', 'San Andrés']), { lista: ['Cartagena', 'Medellín', 'San Andrés'] },
    'tres destinos, recortados y en orden');
  assert.equal((await destinosDe(updateClientSchema, ['Cartagena', 'Medellín', 'San Andrés', 'Cusco', 'Madrid'])).lista?.length, 5, 'cinco valen');
  assert.ok((await destinosDe(updateClientSchema, ['Aa', 'Bb', 'Cc', 'Dd', 'Ee', 'Ff'])).campos?.includes('destinations'), 'un sexto: 422 en destinations');
  assert.ok((await destinosDe(updateClientSchema, ['Cali', 'B'])).campos?.includes('destinations.1'), 'uno de 1 carácter: 422 en destinations.1');
  assert.ok((await destinosDe(updateClientSchema, ['Cali', 'x'.repeat(61)])).campos?.includes('destinations.1'), 'uno de 61: 422');
  assert.deepEqual(await destinosDe(updateClientSchema, ['Cartagena', 'Medellín', 'cartagena']), { lista: ['Medellín', 'cartagena'] },
    'un repetido con otras mayúsculas no duplica: queda en su última aparición, la reciente');

  // ── Escribir: el reciente es el último y toma la escritura que ya tiene la agencia ────────────
  let escrito = await editar({ destinations: ['Medellín', 'San Andrés', 'Cusco', 'Madrid', 'cartagena'] }, ['Cartagena']);
  assert.deepEqual(escrito.filas.data.map(f => [f.destino, f.orden]),
    [['Medellín', 1], ['San Andrés', 2], ['Cusco', 3], ['Madrid', 4], ['Cartagena', 5]], 'en orden y con la escritura existente');
  assert.equal(escrito.cliente.data.destino_reciente, 'Cartagena', 'el reciente es el último');
  assert.ok(log.indexOf('tx:cliente_destinos.deleteMany') < log.indexOf('tx:cliente_destinos.createMany')
    && log.indexOf('tx:clientes.update') < log.indexOf('COMMIT'), 'reemplaza la lista en una transacción');

  escrito = await editar({ destinations: ['mADRID'] }, ['Madrid', 'madrid']);
  assert.equal(escrito.cliente.data.destino_reciente, 'Madrid', 'con dos escrituras, la más antigua');

  await editar({ phone: '3001234567' });
  nada(/cliente_destinos/, 'editar sin destinations no los toca');

  escrito = await editar({ destinations: [] });
  assert.equal(escrito.cliente.data.destino_reciente, null, 'una lista vacía los borra todos');
  nada('tx:cliente_destinos.createMany', 'sin filas nuevas');

  // ── El filtro de la lista: el mismo `where` para la cuenta y las filas ────────────────────────
  const filtro = async (query) => {
    const r = await pasaPor(validateQuery(listClientsQuerySchema), { query });
    if (!r.next) return { campos: camposCon422(r) };
    const vistos = {};
    reset({ 'clientes.count': captura(vistos, 'count', 0), 'clientes.findMany': captura(vistos, 'filas', []) });
    await clientsService.listClients({
      pagination: { page: 1, perPage: 10, skip: 0 }, permissionScope: 'all', user: { id: 1 },
      destination: query.destination, destinationAll: query.destinationAll === 'true',
    });
    assert.deepEqual(vistos.count.where, vistos.filas.where, 'la cuenta y las filas comparten el where');
    return vistos.count.where;
  };
  assert.deepEqual(await filtro({ destination: 'carta' }), { destino_reciente: { contains: 'carta', mode: 'insensitive' } }, 'por defecto, el reciente');
  assert.deepEqual(await filtro({ destination: 'cusco', destinationAll: 'true' }),
    { cliente_destinos: { some: { destino: { contains: 'cusco', mode: 'insensitive' } } } }, 'con destinationAll, cualquiera');
  {
    const vistos = {};
    reset({ 'clientes.count': captura(vistos, 'count', 0), 'clientes.findMany': captura(vistos, 'filas', []) });
    await clientsService.listClients({ pagination: { page: 1, perPage: 10, skip: 0 }, permissionScope: 'own', user: { id: 9 }, destination: 'cusco', destinationAll: true });
    assert.equal(vistos.count.where.creado_por_id, 9, 'un asesor con alcance propio solo filtra entre sus clientes');
  }
  assert.deepEqual(await filtro({ destination: 'x'.repeat(61) }), { campos: ['destination'] }, 'filtro de 61 caracteres: 422 en destination');
  assert.deepEqual(await filtro({ destinationAll: 'si' }), { campos: ['destinationAll'] }, 'destinationAll solo true o false');

  // ── Sugerencias: juntan escrituras, la más usada primero, sin alcance por asesor ──────────────
  const pedido = {};
  reset({
    'cliente_destinos.groupBy': captura(pedido, 'args', [
      { destino: 'Cusco', _count: { destino: 3 } }, { destino: 'Cartagena', _count: { destino: 2 } }, { destino: 'cusco', _count: { destino: 1 } },
    ]),
  });
  const sugerencias = await clientsService.suggestDestinations('c');
  assert.deepEqual(sugerencias, ['Cusco', 'Cartagena'], 'la más usada primero y sin repetir escrituras');
  assert.deepEqual(pedido.args.where, { destino: { contains: 'c', mode: 'insensitive' } }, 'busca por el texto');
  assert.ok(!('cliente_id' in pedido.args.where) && !JSON.stringify(pedido.args.where).includes('creado_por'), 'sin alcance por asesor');
  assert.deepEqual(camposCon422(await pasaPor(validateQuery(destinationsQuerySchema), { query: { search: 'x'.repeat(61) } })), ['search'],
    'una búsqueda de 61 caracteres: 422');

  console.log('client-destinations: todo en verde');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
