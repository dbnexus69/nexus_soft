#!/usr/bin/env node
/**
 * Validación de tiquetes (spec 076): cada campo, con sus casos válidos, inválidos y de borde.
 * `pnpm test:ticket-validation`
 *
 * Sin BD ni servidor: `config/db` se sustituye por la base de mentira de `support/fakeDb.js`, que responde
 * los catálogos de aquí (aerolíneas, proveedores, aeropuertos, planes, clientes) con sus estados. Se prueban:
 * - el esquema de formato (`schemas/products.schema.js`), venta directa y cotización;
 * - `precargarCatalogos` (que trae estado e ids de cada catálogo);
 * - `validarTiquetes` (existencia, estado, obligatorios de venta directa, plan de la aerolínea, escalas y vuelta).
 *
 * Lo que no prueba: la escritura de las filas (`saleProducts.js`) ni la base real (RLS, FKs).
 */
const assert = require('node:assert/strict');
// Primero la base de mentira: sustituye `config/db` antes de cargar los servicios.
const { reset, log, tx, porLlamada } = require('./support/fakeDb');

const productValidation = require('../src/services/productValidation');
const { validarTiquetes, precargarCatalogos } = productValidation;
const { esquemaDeCategoria } = require('../src/schemas/products.schema');
const { escribirProductos } = require('../src/services/saleProducts');

// ── Catálogos de prueba ─────────────────────────────────────────────────────────────────────────
const AEROLINEAS = [
  { id: 1, nombre: 'Avianca', status: 'active' },
  { id: 2, nombre: 'Latam', status: 'active' },
  { id: 3, nombre: 'Viva', status: 'inactive' },
];
const PROVEEDORES = [
  { id: 10, nombre: 'Hotel X', status: 'active' },
  { id: 11, nombre: 'Viejo', status: 'inactive' },
];
const AEROPUERTOS = [
  { id: 100, codigo_iata: 'BOG', status: 'active' },
  { id: 101, codigo_iata: 'MDE', status: 'active' },
  { id: 102, codigo_iata: 'CTG', status: 'inactive' },
];
const PLANES = [
  { id: 200, tipo_tarifa: 'Basic', aerolinea_id: 1, aerolineas: { nombre: 'Avianca' } },
  { id: 201, tipo_tarifa: 'Light', aerolinea_id: 2, aerolineas: { nombre: 'Latam' } },
];
const persona = (status, deleted_at = null) => ({ status, deleted_at, documento: '123', tipos_documento: { abreviatura: 'CC' } });
const CLIENTES = [
  { id: 7, persona_id: 70, deleted_at: null, personas: persona('active') },        // activo
  { id: 8, persona_id: 80, deleted_at: null, personas: persona('inactive') },      // persona desactivada
  { id: 9, persona_id: 90, deleted_at: new Date('2026-01-01'), personas: persona('active') }, // dado de baja
  { id: 10, persona_id: 100, deleted_at: null, personas: persona('active', new Date('2026-01-01')) }, // persona borrada
];

function reiniciar(extra = {}) {
  reset({
    'aerolineas.findMany': () => AEROLINEAS,
    'proveedores.findMany': () => PROVEEDORES,
    'aeropuertos.findMany': () => AEROPUERTOS,
    'politicas_equipaje.findMany': () => PLANES,
    'clientes.findMany': (args) => CLIENTES.filter(c => (args?.where?.id?.in || []).includes(c.id)),
    ...extra,
  });
}

const catalogos = async (body = {}) => { reiniciar(); return precargarCatalogos(body); };

/** Los errores de validación (`[]` si pasa). `exigirReserva` true = venta directa (por defecto). */
function detalles(ticketData, cat, opciones) {
  try {
    validarTiquetes(ticketData, cat, opciones);
    return [];
  } catch (e) {
    assert.equal(e.statusCode, 422, `debe ser 422, no ${e.statusCode}: ${e.message}`);
    return e.details;
  }
}
const campos = (lista) => lista.map(d => d.field);

// ── Un tiquete válido de venta directa; cada caso cambia una cosa ───────────────────────────────
const VALIDO = () => ({
  airlineId: 1,
  supplierId: 10,
  flightMode: 'one_way',
  supplierCost: 1500,
  ta: 200,
  passengers: [{ clientId: 7, esTitular: true, nroReserva: 'ABC123', nroTiquete: '1234567890' }],
  legs: [{ originId: 100, destinationId: 101, flightNumber: 'AV123', date: '2026-02-28', arrivalDate: '2026-02-28' }],
});

let pasados = 0;
let fallados = 0;
const cuenta = { total: 0 };

/** Un caso: aplica `cambio` al tiquete válido y espera `esperado` (lista de fragmentos que deben aparecer en los campos o mensajes). */
async function caso(nombre, cambio, esperado, opciones = {}) {
  cuenta.total++;
  const t = VALIDO();
  const datos = cambio(t) || t;
  const cat = await catalogos({ ticketData: [datos] });
  const errores = detalles([datos], cat, opciones);
  try {
    if (esperado === 'ok') assert.deepEqual(errores, [], `debe pasar: ${JSON.stringify(errores)}`);
    else {
      assert.ok(errores.length > 0, 'debe fallar y no falla');
      const texto = errores.map(d => `${d.field} ${d.message}`).join(' | ');
      for (const fragmento of esperado) assert.ok(texto.includes(fragmento), `falta "${fragmento}" en: ${texto}`);
    }
    pasados++;
    console.log(`  ✓ ${nombre}`);
  } catch (e) {
    fallados++;
    console.log(`  ✗ ${nombre}\n      ${e.message}`);
  }
}

// Esquema: un caso de formato sobre `ticket`, con los datos del tiquete válido.
function esquema(nombre, cambio, esperado, { relajado = false } = {}) {
  cuenta.total++;
  const t = VALIDO();
  const datos = cambio(t) || t;
  const r = esquemaDeCategoria('ticket', { relajado }).safeParse(datos);
  try {
    if (esperado === 'ok') assert.ok(r.success, `debe pasar: ${r.success ? '' : r.error.issues.map(i => i.path.join('.') + ' ' + i.message).join(' | ')}`);
    else {
      assert.ok(!r.success, 'debe fallar y no falla');
      const texto = r.error.issues.map(i => `${i.path.join('.')} ${i.message}`).join(' | ');
      for (const fragmento of esperado) assert.ok(texto.includes(fragmento), `falta "${fragmento}" en: ${texto}`);
    }
    pasados++;
    console.log(`  ✓ ${nombre}`);
  } catch (e) {
    fallados++;
    console.log(`  ✗ ${nombre}\n      ${e.message}`);
  }
}

/** El valor que el esquema devuelve para un campo (para comprobar las conversiones). */
function transformado(nombre, cambio, campo, valorEsperado) {
  cuenta.total++;
  const t = VALIDO();
  const datos = cambio(t) || t;
  const r = esquemaDeCategoria('ticket').safeParse(datos);
  try {
    assert.ok(r.success, `debe pasar: ${r.success ? '' : r.error.issues.map(i => i.message).join(' | ')}`);
    const real = campo.split('.').reduce((o, k) => (o === undefined ? undefined : o[k]), r.data);
    assert.deepEqual(real, valorEsperado, `${campo} debe valer ${JSON.stringify(valorEsperado)} y vale ${JSON.stringify(real)}`);
    pasados++;
    console.log(`  ✓ ${nombre}`);
  } catch (e) {
    fallados++;
    console.log(`  ✗ ${nombre}\n      ${e.message}`);
  }
}

(async () => {
  console.log('\nValidación de tiquetes (spec 076)\n');

  console.log('Importes (costo del proveedor y ganancia):');
  const COSTO = (valor) => (t) => ({ ...t, supplierCost: valor });
  const TA = (valor) => (t) => ({ ...t, ta: valor });
  transformado('«1.500,75» se guarda como 1500.75', COSTO('1.500,75'), 'supplierCost', 1500.75);
  transformado('«1.500» se lee como mil quinientos (punto de miles)', COSTO('1.500'), 'supplierCost', 1500);
  transformado('«1.500.000» se lee como un millón quinientos mil', COSTO('1.500.000'), 'supplierCost', 1500000);
  transformado('«1500» se lee como 1500', COSTO('1500'), 'supplierCost', 1500);
  transformado('«0» vale cero', COSTO('0'), 'supplierCost', 0);
  transformado('«0,5» vale medio', COSTO('0,5'), 'supplierCost', 0.5);
  transformado('«0,50» con dos decimales', COSTO('0,50'), 'supplierCost', 0.5);
  transformado('número JSON 0 vale cero', COSTO(0), 'supplierCost', 0);
  transformado('número JSON 1500.75 con dos decimales', COSTO(1500.75), 'supplierCost', 1500.75);
  transformado('ganancia «200,25» se guarda como 200.25', TA('200,25'), 'ta', 200.25);
  transformado('ganancia 0 vale cero', TA(0), 'ta', 0);
  esquema('costo negativo «-1» no vale', COSTO('-1'), ['supplierCost']);
  esquema('costo número negativo no vale', COSTO(-5), ['supplierCost']);
  esquema('costo «1.5» (punto como decimal) no vale', COSTO('1.5'), ['supplierCost']);
  esquema('costo «1,234» (tres decimales) no vale', COSTO('1,234'), ['supplierCost']);
  esquema('costo «1.500,755» (tres decimales) no vale', COSTO('1.500,755'), ['supplierCost']);
  esquema('costo «01» (cero a la izquierda) no vale', COSTO('01'), ['supplierCost']);
  esquema('costo con espacios no vale', COSTO(' 1500'), ['supplierCost']);
  esquema('costo con letras no vale', COSTO('abc'), ['supplierCost']);
  esquema('costo número con tres decimales no vale', COSTO(1.005), ['supplierCost']);
  esquema('costo vacío es obligatorio', COSTO(''), ['supplierCost', 'obligatorio']);
  esquema('costo ausente es obligatorio', (t) => { delete t.supplierCost; return t; }, ['supplierCost']);
  esquema('ganancia negativa no vale', TA('-200'), ['ta']);
  esquema('ganancia vacía es obligatoria', TA(''), ['ta', 'obligatoria']);
  esquema('ganancia ausente es obligatoria', (t) => { delete t.ta; return t; }, ['ta']);
  esquema('ganancia con formato malo no vale', TA('2,5,0'), ['ta']);
  esquema('cotización: costo vacío es opcional', (t) => ({ ...t, supplierCost: '' }), 'ok', { relajado: true });
  esquema('cotización: ganancia mal escrita sigue fallando', TA('-1'), ['ta'], { relajado: true });

  console.log('\nIds de catálogo (aerolínea, proveedor, aeropuertos, plan, cliente):');
  const ID = (campo, valor) => (t) => ({ ...t, [campo]: valor });
  esquema('aerolínea como texto de dígitos «1» se convierte', ID('airlineId', '1'), 'ok');
  transformado('aerolínea «2» se guarda como 2', ID('airlineId', '2'), 'airlineId', 2);
  esquema('aerolínea 0 no vale', ID('airlineId', 0), ['airlineId', 'no es un id válido']);
  esquema('aerolínea -1 no vale', ID('airlineId', -1), ['airlineId']);
  esquema('aerolínea 1.5 no vale', ID('airlineId', 1.5), ['airlineId']);
  esquema('aerolínea «abc» no vale', ID('airlineId', 'abc'), ['airlineId']);
  esquema('aerolínea null es «sin elegir» (lo marca la validación de venta)', ID('airlineId', null), 'ok');
  esquema('proveedor «10» se convierte', ID('supplierId', '10'), 'ok');
  esquema('proveedor «01» no vale', ID('supplierId', '01'), ['supplierId']);
  transformado('origen 100 llega como número', (t) => ({ ...t, legs: [{ ...t.legs[0], originId: '100' }] }), 'legs.0.originId', 100);
  esquema('origen con texto no numérico no vale', (t) => ({ ...t, legs: [{ ...t.legs[0], originId: 'BOG' }] }), ['legs.0.originId']);
  esquema('cliente del pasajero «abc» no vale', (t) => ({ ...t, passengers: [{ ...t.passengers[0], clientId: 'abc' }] }), ['passengers.0.clientId']);
  transformado('cliente «7» se guarda como 7', (t) => ({ ...t, passengers: [{ ...t.passengers[0], clientId: '7' }] }), 'passengers.0.clientId', 7);

  console.log('\nReserva (titular y otros pasajeros):');
  const RESERVA = (valor) => (t) => ({ ...t, passengers: [{ ...t.passengers[0], nroReserva: valor }] });
  esquema('reserva de 3 caracteres vale', RESERVA('ABC'), 'ok');
  esquema('reserva de 8 caracteres vale', RESERVA('ABCDEFGH'), 'ok');
  esquema('reserva de 2 caracteres no vale', RESERVA('AB'), ['nroReserva']);
  esquema('reserva de 9 caracteres no vale', RESERVA('ABCDEFGHI'), ['nroReserva']);
  esquema('reserva en minúsculas no vale', RESERVA('abc123'), ['nroReserva']);
  esquema('reserva con espacios no vale', RESERVA('AB 123'), ['nroReserva']);
  esquema('reserva con guion no vale', RESERVA('ABC-12'), ['nroReserva']);
  esquema('reserva vacía en un pasajero es opcional', RESERVA(''), 'ok');
  esquema('reserva solo espacios se trata como vacía (opcional en un pasajero)', RESERVA('   '), 'ok');
  esquema('reserva «  ABC123 » con espacios alrededor pasa', RESERVA('  ABC123 '), 'ok');
  transformado('reserva «  ABC123 » se guarda recortada', RESERVA('  ABC123 '), 'passengers.0.nroReserva', 'ABC123');
  transformado('número de vuelo «AV123 » se guarda recortado', (t) => ({ ...t, legs: [{ ...t.legs[0], flightNumber: 'AV123 ' }] }), 'legs.0.flightNumber', 'AV123');
  transformado('número de tiquete «1234567890 » se guarda recortado', (t) => ({ ...t, passengers: [{ ...t.passengers[0], nroTiquete: ' 1234567890 ' }] }), 'passengers.0.nroTiquete', '1234567890');

  console.log('\nNúmero de tiquete (titular, otros pasajeros y tramos):');
  const TIQ = (valor) => (t) => ({ ...t, passengers: [{ ...t.passengers[0], nroTiquete: valor }] });
  esquema('tiquete de 6 caracteres vale', TIQ('123456'), 'ok');
  esquema('tiquete de 16 caracteres vale', TIQ('1234567890123456'), 'ok');
  esquema('tiquete alfanumérico vale', TIQ('ABC123'), 'ok');
  esquema('tiquete de 5 caracteres no vale', TIQ('12345'), ['nroTiquete']);
  esquema('tiquete de 17 caracteres no vale', TIQ('12345678901234567'), ['nroTiquete']);
  esquema('tiquete en minúsculas no vale', TIQ('abc123'), ['nroTiquete']);
  esquema('tiquete con espacio no vale', TIQ('12345 6'), ['nroTiquete']);
  esquema('tiquete vacío en otro pasajero es opcional', TIQ(''), 'ok');
  const TIQ_TRAMO = (valor) => (t) => ({ ...t, legs: [{ ...t.legs[0], ticketNumber: valor }] });
  esquema('tiquete del tramo de 6 caracteres vale', TIQ_TRAMO('123456'), 'ok');
  esquema('tiquete del tramo de 5 caracteres no vale', TIQ_TRAMO('12345'), ['legs.0.ticketNumber']);
  esquema('tiquete del tramo de 16 caracteres vale', TIQ_TRAMO('ABCDEFGHIJKLMNOP'), 'ok');
  esquema('tiquete del tramo de 17 caracteres no vale', TIQ_TRAMO('ABCDEFGHIJKLMNOPQ'), ['legs.0.ticketNumber']);
  esquema('tiquete del tramo vacío es opcional', TIQ_TRAMO(''), 'ok');

  console.log('\nAsiento por tramo:');
  const ASIENTO = (valor) => (t) => ({ ...t, passengers: [{ ...t.passengers[0], asientos: [{ tramo: 1, asiento: valor }] }] });
  esquema('asiento «12A» vale', ASIENTO('12A'), 'ok');
  esquema('asiento de 1 carácter vale', ASIENTO('1'), 'ok');
  esquema('asiento de 4 caracteres vale', ASIENTO('12AB'), 'ok');
  esquema('asiento de 5 caracteres no vale', ASIENTO('12ABC'), ['asiento']);
  esquema('asiento vacío no vale', ASIENTO(''), ['asiento']);
  esquema('asiento «12a» en minúsculas se acepta (se pasa a mayúsculas)', ASIENTO('12a'), 'ok');
  esquema('asiento « 12A » con espacios se acepta', ASIENTO(' 12A '), 'ok');
  transformado('asiento «12a» queda como «12A»', ASIENTO('12a'), 'passengers.0.asientos.0.asiento', '12A');
  transformado('asiento « 3b » queda como «3B» sin espacios', ASIENTO(' 3b '), 'passengers.0.asientos.0.asiento', '3B');
  esquema('asiento con guion no vale', ASIENTO('1-A'), ['asiento']);

  console.log('\nNúmero de vuelo del tramo:');
  const VUELO = (valor) => (t) => ({ ...t, legs: [{ ...t.legs[0], flightNumber: valor }] });
  esquema('vuelo de 3 caracteres vale', VUELO('AV1'), 'ok');
  esquema('vuelo de 6 caracteres vale', VUELO('AV1234'), 'ok');
  esquema('vuelo de 2 caracteres no vale', VUELO('AV'), ['legs.0.flightNumber']);
  esquema('vuelo de 7 caracteres no vale', VUELO('AV12345'), ['legs.0.flightNumber']);
  esquema('vuelo en minúsculas no vale', VUELO('av123'), ['legs.0.flightNumber']);
  esquema('vuelo con espacio no vale', VUELO('AV 12'), ['legs.0.flightNumber']);
  esquema('vuelo con guion no vale', VUELO('AV-12'), ['legs.0.flightNumber']);
  esquema('vuelo vacío pasa el esquema (lo exige la venta)', VUELO(''), 'ok');

  console.log('\nFechas de salida y de llegada del tramo:');
  const FECHA = (campo, valor) => (t) => ({ ...t, legs: [{ ...t.legs[0], [campo]: valor }] });
  esquema('fecha real vale', FECHA('date', '2026-02-28'), 'ok');
  esquema('29 de febrero de un año bisiesto vale', FECHA('date', '2028-02-29'), 'ok');
  esquema('29 de febrero de un año no bisiesto no vale', FECHA('date', '2027-02-29'), ['legs.0.date']);
  esquema('30 de febrero no vale', FECHA('date', '2026-02-30'), ['legs.0.date']);
  esquema('mes 13 no vale', FECHA('date', '2026-13-01'), ['legs.0.date']);
  esquema('formato con barras no vale', FECHA('date', '2026/02/28'), ['legs.0.date']);
  esquema('fecha sin ceros a la izquierda no vale', FECHA('date', '2026-2-8'), ['legs.0.date']);
  esquema('fecha con hora no vale (solo el día)', FECHA('date', '2026-02-28T10:00:00'), ['legs.0.date']);
  esquema('fecha de llegada inválida no vale', FECHA('arrivalDate', '2026-02-31'), ['legs.0.arrivalDate']);
  esquema('fecha de salida vacía es opcional', FECHA('date', ''), 'ok');
  esquema('fecha de llegada ausente es opcional', (t) => { delete t.legs[0].arrivalDate; return t; }, 'ok');
  esquema('fecha pasada se acepta', FECHA('date', '2020-01-01'), 'ok');
  esquema('fecha de llegada pasada se acepta', FECHA('arrivalDate', '2019-12-31'), 'ok');

  const VIEJO = (t) => ({ ...t, legs: [{ ...t.legs[0], date: '2026-12-30T06:40:00-05:00', arrivalDate: '2026-12-30T00:00:00.000Z', ticketNumber: 'abc123' }] });
  esquema('cotización: tramo de antes (instante ISO y tiquete en minúsculas) pasa', VIEJO, 'ok', { relajado: true });
  esquema('venta: ese mismo tramo sigue fallando', VIEJO, ['legs.0.date', 'legs.0.arrivalDate', 'legs.0.ticketNumber']);
  esquema('cotización: fecha imposible con hora sigue fallando', FECHA('date', '2026-02-30T00:00:00.000Z'), ['legs.0.date'], { relajado: true });
  const [tramoViejo] = esquemaDeCategoria('ticket', { relajado: true }).parse(VIEJO(VALIDO())).legs;
  assert.deepEqual([tramoViejo.date, tramoViejo.time, tramoViejo.arrivalDate, tramoViejo.arrivalTime], ['2026-12-30', '06:40', '2026-12-29', '19:00'],
    'el instante se parte en día y hora de Bogotá, como al leer la cotización');

  console.log('\nValidación de venta directa (catálogos):');
  await caso('tiquete válido pasa', () => null, 'ok');
  await caso('sin aerolínea → obligatoria', (t) => ({ ...t, airlineId: null }), ['airlineId', 'Falta la aerolínea']);
  await caso('aerolínea inexistente → no existe', (t) => ({ ...t, airlineId: 999 }), ['airlineId', 'no existe']);
  await caso('aerolínea desactivada → desactivada', (t) => ({ ...t, airlineId: 3 }), ['airlineId', 'desactivad']);
  await caso('aerolínea activa de otro id pasa', (t) => ({ ...t, airlineId: 2 }), 'ok');
  await caso('sin proveedor → obligatorio', (t) => ({ ...t, supplierId: null }), ['supplierId', 'Falta el proveedor']);
  await caso('proveedor inexistente → no existe', (t) => ({ ...t, supplierId: 999 }), ['supplierId', 'no existe']);
  await caso('proveedor desactivado → desactivado', (t) => ({ ...t, supplierId: 11 }), ['supplierId', 'desactivad']);

  console.log('\nPasajeros:');
  await caso('sin pasajeros → al menos uno', (t) => ({ ...t, passengers: [] }), ['passengers', 'al menos un pasajero']);
  await caso('titular sin cliente → lo elige', (t) => ({ ...t, passengers: [{ ...t.passengers[0], clientId: null }] }), ['passengers.0.clientId', 'Elige el cliente']);
  await caso('cliente inexistente → no existe', (t) => ({ ...t, passengers: [{ ...t.passengers[0], clientId: 999 }] }), ['clientId', 'no existe']);
  await caso('cliente con persona desactivada → desactivado', (t) => ({ ...t, passengers: [{ ...t.passengers[0], clientId: 8 }] }), ['clientId', 'desactivad']);
  await caso('cliente dado de baja → desactivado', (t) => ({ ...t, passengers: [{ ...t.passengers[0], clientId: 9 }] }), ['clientId', 'desactivad']);
  await caso('cliente con persona borrada → desactivado', (t) => ({ ...t, passengers: [{ ...t.passengers[0], clientId: 10 }] }), ['clientId', 'desactivad']);
  await caso('titular sin reserva → obligatoria', (t) => ({ ...t, passengers: [{ ...t.passengers[0], nroReserva: '' }] }), ['nroReserva', 'obligatorio']);
  await caso('titular sin tiquete → obligatorio', (t) => ({ ...t, passengers: [{ ...t.passengers[0], nroTiquete: '' }] }), ['nroTiquete', 'obligatorio']);
  await caso('titular sin tiquete (null) → obligatorio', (t) => ({ ...t, passengers: [{ ...t.passengers[0], nroTiquete: null }] }), ['nroTiquete', 'obligatorio']);
  await caso('sin esTitular, el primero es el titular', (t) => ({ ...t, passengers: [{ clientId: 7, nroReserva: '', nroTiquete: '1234567890' }] }), ['passengers.0.nroReserva']);
  await caso('otro pasajero sin cliente → lo elige o lo quita', (t) => ({ ...t, passengers: [...t.passengers, { clientId: null, nroReserva: '', nroTiquete: '' }] }), ['passengers.1.clientId', 'Elige el cliente']);
  await caso('otro pasajero con el cliente del titular (sin reserva propia) → ya viaja', (t) => ({ ...t, passengers: [...t.passengers, { clientId: 7, nroReserva: '', nroTiquete: '' }] }), ['passengers.1.clientId', 'ya viaja en este tiquete']);
  await caso('otro pasajero con cliente desactivado no pasa', (t) => ({ ...t, passengers: [...t.passengers, { clientId: 8, nroReserva: '', nroTiquete: '' }] }), ['passengers.1.clientId', 'desactivad']);
  await caso('dos pasajeros con el mismo cliente → el segundo no pasa', (t) => ({ ...t, passengers: [...t.passengers, { clientId: 7, nroReserva: '', nroTiquete: '' }] }), ['passengers.1.clientId', 'ya viaja en este tiquete']);
  await caso('tres veces el mismo cliente → el segundo y el tercero fallan', (t) => ({ ...t, passengers: [...t.passengers, { clientId: 7 }, { clientId: 7 }] }), ['passengers.1.clientId', 'passengers.2.clientId', 'ya viaja']);
  await caso('titular sin reserva propia pero con reservationNumber del tiquete → pasa', (t) => ({ ...t, reservationNumber: 'XYZ789', passengers: [{ ...t.passengers[0], nroReserva: '' }] }), 'ok');
  await caso('titular sin reserva ni a nivel de tiquete → obligatoria', (t) => ({ ...t, passengers: [{ ...t.passengers[0], nroReserva: '' }] }), ['nroReserva', 'obligatorio']);
  await caso('asiento en un tramo que no existe → 422 con su tramo',(t) => ({ ...t, passengers: [{ ...t.passengers[0], asientos: [{ tramo: 3, asiento: '12A' }] }] }), ['tramo', 'solo tiene 1 tramo']);
  await caso('asiento en el tramo 1 pasa', (t) => ({ ...t, passengers: [{ ...t.passengers[0], asientos: [{ tramo: 1, asiento: '12A' }] }] }), 'ok');

  console.log('\nTramos (origen, destino, vuelo, aerolínea del tramo):');
  const TRAMO = (cambio) => (t) => ({ ...t, legs: [{ ...t.legs[0], ...cambio }] });
  await caso('tiquete sin tramos → pide al menos un trayecto', (t) => ({ ...t, legs: [] }), ['legs', 'Debe haber al menos un trayecto']);
  await caso('tiquete sin legs ni outboundStops (ausentes) → pide al menos un trayecto', (t) => ({ ...t, legs: undefined }), ['legs', 'al menos un trayecto']);
  await caso('solo vuelta (sin ida ni escalas de ida) → pide al menos un trayecto', (t) => ({ ...t, legs: [], flightMode: 'round_trip', returnLeg: { originId: 101, destinationId: 100, flightNumber: 'AV456' } }), ['legs', 'al menos un trayecto']);
  await caso('origen sin id → obligatorio', TRAMO({ originId: null }),['originId', 'Falta el aeropuerto de origen']);
  await caso('origen inexistente → no existe', TRAMO({ originId: 999 }), ['originId', 'no existe']);
  await caso('origen desactivado → desactivado', TRAMO({ originId: 102 }), ['originId', 'desactivad']);
  await caso('destino sin id → obligatorio', TRAMO({ destinationId: null }), ['destinationId', 'Falta el aeropuerto de destino']);
  await caso('destino desactivado → desactivado', TRAMO({ destinationId: 102 }), ['destinationId', 'desactivad']);
  await caso('vuelo vacío → obligatorio', TRAMO({ flightNumber: '' }), ['flightNumber', 'obligatorio']);
  await caso('vuelo ausente → obligatorio', TRAMO({ flightNumber: undefined }), ['flightNumber', 'obligatorio']);
  await caso('aerolínea del tramo inexistente → no existe', TRAMO({ airlineId: 999 }), ['airlineId', 'no existe']);
  await caso('aerolínea del tramo desactivada → desactivada', TRAMO({ airlineId: 3 }), ['airlineId', 'desactivad']);
  await caso('aerolínea del tramo activa pasa', TRAMO({ airlineId: 2 }), 'ok');
  await caso('sin aerolínea de tramo pasa (la del tiquete)', TRAMO({ airlineId: null }), 'ok');
  await caso('origen y destino iguales se aceptan (no hay regla de ruta)', TRAMO({ destinationId: 100 }), 'ok');
  await caso('tramo con origen y destino ambos inactivos da dos errores', TRAMO({ originId: 102, destinationId: 102 }), ['originId', 'destinationId']);

  console.log('\nPlan de equipaje (de la aerolínea):');
  await caso('plan sin id pasa', (t) => ({ ...t, baggagePlanId: null }), 'ok');
  await caso('plan de la aerolínea del tiquete pasa', (t) => ({ ...t, baggagePlanId: 200 }), 'ok');
  await caso('plan de otra aerolínea no pasa', (t) => ({ ...t, airlineId: 2, baggagePlanId: 200 }), ['baggagePlanId', 'no es de esa aerolínea']);
  await caso('plan inexistente no pasa', (t) => ({ ...t, baggagePlanId: 999 }), ['baggagePlanId', 'no existe']);
  await caso('plan del tramo de su propia aerolínea pasa', TRAMO({ airlineId: 2, baggagePlanId: 201 }), 'ok');
  await caso('plan del tramo sin aerolínea del tramo: se compara con la del tiquete', TRAMO({ airlineId: null, baggagePlanId: 201 }), ['baggagePlanId', 'no es de esa aerolínea']);
  await caso('plan de tramo inexistente no pasa', TRAMO({ baggagePlanId: 999 }), ['baggagePlanId', 'no existe']);

  await caso('venta: plan por texto que no existe → 422', (t) => ({ ...t, baggagePlan: 'Avianca - Nada' }), ['baggagePlanId', 'no existe en el catálogo']);
  await caso('venta: plan de tramo por texto que no existe → 422', TRAMO({ baggagePlan: 'Avianca - Nada' }), ['legs.0.baggagePlanId', 'no existe en el catálogo']);
  await caso('venta: plan por texto que existe pasa', (t) => ({ ...t, baggagePlan: 'Avianca - Basic' }), 'ok');

  console.log('\nEscalas y vuelta:');
  await caso('escalas de ida declaradas sin tramos → requeridas', (t) => ({ ...t, hasStops: true, outboundStops: [] }), ['outboundStops', 'Escalas de ida']);
  await caso('escalas de ida con su tramo pasan', (t) => ({ ...t, hasStops: true, outboundStops: [{ originId: 101, destinationId: 100, flightNumber: 'AV999' }] }), 'ok');
  await caso('ida y vuelta sin vuelta → requerido', (t) => ({ ...t, flightMode: 'round_trip' }), ['returnLeg', 'Vuelo de vuelta']);
  await caso('ida y vuelta con vuelta pasa', (t) => ({ ...t, flightMode: 'round_trip', returnLeg: { originId: 101, destinationId: 100, flightNumber: 'AV456', date: '2026-03-05', arrivalDate: '2026-03-05' } }), 'ok');
  await caso('vuelta con escalas declaradas sin tramos → requeridas', (t) => ({ ...t, flightMode: 'round_trip', returnLeg: { originId: 101, destinationId: 100, flightNumber: 'AV456' }, returnHasStops: true, returnStops: [] }), ['returnStops', 'Escalas de vuelta']);
  await caso('solo ida no exige vuelta', (t) => ({ ...t, flightMode: 'one_way', returnLeg: undefined }), 'ok');
  await caso('vuelta con origen desactivado → desactivado', (t) => ({ ...t, flightMode: 'round_trip', returnLeg: { originId: 102, destinationId: 100, flightNumber: 'AV456' } }), ['returnLeg.originId', 'desactivad']);

  console.log('\nCotizaciones (no es venta directa: solo lo que se manda):');
  const COT = { exigirReserva: false };
  await caso('cotización sin aerolínea pasa', (t) => ({ ...t, airlineId: null }), 'ok', COT);
  await caso('cotización sin proveedor pasa', (t) => ({ ...t, supplierId: null }), 'ok', COT);
  await caso('cotización sin pasajeros pasa', (t) => ({ ...t, passengers: [] }), 'ok', COT);
  await caso('cotización con pasajero sin cliente pasa', (t) => ({ ...t, passengers: [{ clientId: null }] }), 'ok', COT);
  await caso('cotización sin reserva ni tiquete del titular pasa', (t) => ({ ...t, passengers: [{ ...t.passengers[0], nroReserva: '', nroTiquete: '' }] }), 'ok', COT);
  await caso('cotización sin vuelo del tramo pasa', TRAMO({ flightNumber: '' }), 'ok', COT);
  await caso('cotización sin escalas declaradas pasa', (t) => ({ ...t, hasStops: true, outboundStops: [] }), 'ok', COT);
  await caso('cotización con aerolínea inexistente sigue fallando', (t) => ({ ...t, airlineId: 999 }), ['airlineId', 'no existe'], COT);
  await caso('cotización con cliente desactivado sigue fallando', (t) => ({ ...t, passengers: [{ clientId: 8 }] }), ['clientId', 'desactivad'], COT);
  await caso('cotización con origen desactivado sigue fallando', TRAMO({ originId: 102 }), ['originId', 'desactivad'], COT);
  await caso('cotización: código de aeropuerto que no existe (dato viejo) falla', (t) => ({ ...t, legs: [{ origin: 'XXX', destination: 'MDE', flightNumber: 'AV123' }] }), ['origin', 'no existe en el catálogo'], COT);
  await caso('cotización: código de aeropuerto existente (dato viejo) pasa', (t) => ({ ...t, legs: [{ origin: 'BOG', destination: 'MDE', flightNumber: 'AV123' }] }), 'ok', COT);

  console.log('\nVarios errores a la vez:');
  await caso('todo mal a la vez: cada error con su campo', (t) => ({ ...t, airlineId: null, supplierId: 999, passengers: [{ clientId: null, nroReserva: '', nroTiquete: '' }], legs: [{ ...t.legs[0], originId: 999, flightNumber: '' }] }),
    ['airlineId', 'supplierId', 'passengers.0.clientId', 'nroReserva', 'nroTiquete', 'originId', 'flightNumber']);

  console.log('\nCatálogos (precargarCatalogos):');
  cuenta.total++;
  try {
    const cat = await catalogos({ ticketData: [VALIDO()] });
    assert.ok(cat.aerolineasPorId.get(3).status === 'inactive', 'trae el estado de las aerolíneas');
    assert.ok(cat.proveedoresPorId.get(11).status === 'inactive', 'trae el estado de los proveedores');
    assert.equal(cat.aeropuertosPorId.get(100).status, 'active', 'trae el estado de los aeropuertos');
    assert.equal(cat.planesPorId.get(200), 1, 'el plan 200 es de la aerolínea 1');
    assert.equal(cat.clientesPorId.get(7).personas.status, 'active', 'trae el cliente con el estado de su persona');
    const consultas = log.filter(l => /clientes\.findMany/.test(l)).length;
    assert.equal(consultas, 1, 'pide los clientes una sola vez');
    pasados++;
    console.log('  ✓ trae estado, ids y clientes en una sola consulta');
  } catch (e) {
    fallados++;
    console.log(`  ✗ precargarCatalogos\n      ${e.message}`);
  }

  console.log('\nEscritura de los tiquetes (las filas que se guardan):');
  // Lo que `escribirProductos` manda a la base, capturado por tabla. Pasa por los mismos catálogos que la venta.
  async function escribirTiquete(tiquete, personas = []) {
    const capturado = {};
    const guardar = (tabla) => async (args) => {
      capturado[tabla] = [...(capturado[tabla] || []), ...(args?.data || [])];
      return { count: (args?.data || []).length };
    };
    const body = { ticketData: [tiquete] };
    reiniciar({
      'detalle_venta.createMany': guardar('detalle_venta'),
      'prod_tiqueteria.createMany': guardar('prod_tiqueteria'),
      'tramos_vuelo.createMany': guardar('tramos_vuelo'),
      'pasajeros_detalle.createMany': guardar('pasajeros_detalle'),
      'personas.createMany': guardar('personas'),
      // La precarga no encuentra la persona nueva; la lectura tras crearla sí (dos llamadas, dos respuestas).
      'personas.findMany': porLlamada([], personas),
    });
    const cat = await precargarCatalogos(body);
    await escribirProductos(tx, {
      ventaId: 'V1', body, catalogos: cat, tarjetaDe: () => null,
      planEquipajeId: (v) => productValidation.planEquipajeId(v, cat), tipoDocumento: () => null,
    });
    return capturado;
  }
  const PERSONAS_NUEVAS = [{ id: 555, documento: '999' }];
  async function escrito(nombre, tiquete, comprobar, personas = PERSONAS_NUEVAS) {
    cuenta.total++;
    try {
      comprobar(await escribirTiquete(tiquete, personas));
      pasados++;
      console.log(`  ✓ ${nombre}`);
    } catch (e) {
      fallados++;
      console.log(`  ✗ ${nombre}\n      ${e.message}`);
    }
  }
  const tiqueteBase = (extra = {}) => ({ ...VALIDO(), ...extra });
  const unica = (lista, nombre) => { assert.equal(lista.length, 1, `${nombre}: debe haber una fila`); return lista[0]; };

  await escrito('aerolínea por id: gana al nombre si no coinciden', tiqueteBase({ airlineId: 2, airline: 'Avianca' }),
    (f) => assert.equal(unica(f.prod_tiqueteria, 'tiquete').aerolineaId, 2));
  await escrito('aerolínea solo por nombre (dato viejo) se resuelve', tiqueteBase({ airlineId: undefined, airline: 'Latam' }),
    (f) => assert.equal(unica(f.prod_tiqueteria, 'tiquete').aerolineaId, 2));
  await escrito('proveedor por id: gana al nombre', tiqueteBase({ supplierId: 10, supplier: 'Viejo' }),
    (f) => assert.equal(unica(f.detalle_venta, 'línea').proveedor_id, 10));
  await escrito('proveedor solo por nombre (dato viejo) se resuelve', tiqueteBase({ supplierId: undefined, supplier: 'Hotel X' }),
    (f) => assert.equal(unica(f.detalle_venta, 'línea').proveedor_id, 10));
  await escrito('origen y destino por id: ganan al código', tiqueteBase({ legs: [{ ...VALIDO().legs[0], origin: 'MDE', originId: 100, destination: 'BOG', destinationId: 101 }] }),
    (f) => {
      const tramo = unica(f.tramos_vuelo, 'tramo');
      assert.equal(tramo.aeropuerto_origen_id, 100);
      assert.equal(tramo.aeropuerto_destino_id, 101);
    });
  await escrito('aerolínea del tramo por id', tiqueteBase({ legs: [{ ...VALIDO().legs[0], airlineId: 2 }] }),
    (f) => assert.equal(unica(f.tramos_vuelo, 'tramo').aerolinea_id, 2));
  await escrito('sin aerolínea de tramo, la del tiquete', tiqueteBase({}),
    (f) => assert.equal(unica(f.tramos_vuelo, 'tramo').aerolinea_id, 1));
  await escrito('plan del tramo por id', tiqueteBase({ legs: [{ ...VALIDO().legs[0], airlineId: 2, baggagePlanId: 201 }] }),
    (f) => assert.equal(unica(f.tramos_vuelo, 'tramo').plan_equipaje_id, 201));
  await escrito('sin plan de tramo, el plan del tiquete', tiqueteBase({ baggagePlanId: 200 }),
    (f) => {
      assert.equal(unica(f.prod_tiqueteria, 'tiquete').planEquipajeId, 200);
      assert.equal(unica(f.tramos_vuelo, 'tramo').plan_equipaje_id, 200);
    });
  await escrito('plan del tiquete por id se guarda en el tiquete', tiqueteBase({ baggagePlanId: 200 }),
    (f) => assert.equal(unica(f.prod_tiqueteria, 'tiquete').planEquipajeId, 200));
  await escrito('pasajero con cliente: su persona, sin crear otra', tiqueteBase({}),
    (f) => {
      assert.equal(unica(f.pasajeros_detalle, 'pasajero').persona_id, 70, 'la persona del cliente 7');
      assert.equal(f.personas, undefined, 'no crea persona para un cliente existente');
    });
  await escrito('pasajero sin cliente: persona por documento (como antes)',
    tiqueteBase({ passengers: [{ name: 'Luis Gil', docType: 'CC', docNumber: '999', esTitular: true, nroReserva: 'ABC123', nroTiquete: '1234567890' }] }),
    (f) => {
      assert.equal(f.personas[0].documento, '999', 'crea la persona nueva');
      assert.equal(unica(f.pasajeros_detalle, 'pasajero').persona_id, 555);
    });
  await escrito('dos pasajeros, uno con cliente y otro sin: cada uno a su persona', tiqueteBase({
    passengers: [
      { clientId: 7, esTitular: true, nroReserva: 'ABC123', nroTiquete: '1234567890' },
      { name: 'Luis Gil', docType: 'CC', docNumber: '999', esTitular: false, nroReserva: '', nroTiquete: '' },
    ],
  }), (f) => {
    const [a, b] = f.pasajeros_detalle;
    assert.equal(a.persona_id, 70);
    assert.equal(b.persona_id, 555);
    assert.equal(f.personas.length, 1, 'solo la persona sin cliente se crea');
  });
  await escrito('los datos del pasajero (reserva, tiquete, titular) se guardan', tiqueteBase({}),
    (f) => {
      const p = unica(f.pasajeros_detalle, 'pasajero');
      assert.equal(p.es_titular, true);
      assert.equal(p.nro_reserva, 'ABC123');
      assert.equal(p.nro_tiquete, '1234567890');
    });

  console.log(`\n  ${pasados}/${cuenta.total} casos correctos`);
  if (fallados) {
    console.log(`\n  ✗ ${fallados} casos fallan.\n`);
    process.exit(1);
  }
  console.log('\n  ✓ la validación de tiquetes cumple las reglas de la spec 076.\n');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
