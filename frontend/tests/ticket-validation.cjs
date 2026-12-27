/**
 * Venta directa de tiquetería (spec 076): el esquema del asistente (`validations/sales/ticketSchema.ts`) y el formato
 * de los importes (`ImporteInput.tsx::formatearImporte`). Casos válidos, inválidos y de borde por cada campo.
 * `pnpm test:ticket-validation`. Sin aplicación, navegador ni BD: TypeScript se compila al vuelo, React no se pinta.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

for (const extension of ['.ts', '.tsx']) {
  require.extensions[extension] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, file);
}
// `ImporteInput` importa el formulario de la interfaz (JSX y estilos); aquí solo se usa `formatearImporte`.
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request.endsWith('/ui/Form')) return { Input: () => null };
  return originalLoad.apply(this, arguments);
};

const { ticketSchema } = require(path.resolve(__dirname, '../src/validations/sales/ticketSchema.ts'));
const { formatearImporte } = require(path.resolve(__dirname, '../src/components/sales/forms/ticket/ImporteInput.tsx'));

let pasados = 0;
let fallados = 0;
let total = 0;

const VALIDO = () => ({
  airlineId: 1,
  airline: 'Avianca',
  supplierId: 10,
  supplier: 'Hotel X',
  flightMode: 'one_way',
  passengers: [{ clientId: 7, esTitular: true, nroReserva: 'ABC123', nroTiquete: '1234567890', docType: 'CC', docNumber: '123' }],
  legs: [{ originId: 100, destinationId: 101, origin: 'BOG', destination: 'MDE', flightNumber: 'AV123', date: '2026-02-28', arrivalDate: '2026-02-28', time: '06:00', arrivalTime: '07:00' }],
  supplierCost: 1500,
  ta: 200,
});

/** Un caso: aplica `cambio` al tiquete válido. `esperado` = 'ok' o los fragmentos de los mensajes de error. */
function caso(nombre, cambio, esperado, esquema = ticketSchema) {
  total++;
  const t = VALIDO();
  const datos = cambio(t) || t;
  const r = esquema.safeParse(datos);
  try {
    if (esperado === 'ok') {
      assert.ok(r.success, `debe pasar: ${r.success ? '' : r.error.issues.map(i => `${i.path.join('.')} ${i.message}`).join(' | ')}`);
    } else {
      assert.ok(!r.success, 'debe fallar y no falla');
      const texto = r.error.issues.map(i => `${i.path.join('.')} ${i.message}`).join(' | ');
      for (const fragmento of esperado) {
        // Un fragmento con «!» delante exige que el mensaje NO aparezca.
        if (fragmento.startsWith('!')) assert.ok(!texto.includes(fragmento.slice(1)), `no debe decir "${fragmento.slice(1)}": ${texto}`);
        else assert.ok(texto.includes(fragmento), `falta "${fragmento}" en: ${texto}`);
      }
    }
    pasados++;
    console.log(`  ✓ ${nombre}`);
  } catch (e) {
    fallados++;
    console.log(`  ✗ ${nombre}\n      ${e.message}`);
  }
}

const TITULAR = (extra) => (t) => ({ ...t, passengers: [{ ...t.passengers[0], ...extra }] });
const TRAMO = (extra) => (t) => ({ ...t, legs: [{ ...t.legs[0], ...extra }] });

console.log('\nVenta directa de tiquetería (spec 076)\n');

console.log('Aerolínea y proveedor (select por id):');
caso('caso válido completo pasa', () => null, 'ok');
caso('sin aerolínea (null) → falta la aerolínea', (t) => ({ ...t, airlineId: null }), ['airlineId', 'Falta la aerolínea']);
caso('aerolínea 0 no vale', (t) => ({ ...t, airlineId: 0 }), ['airlineId']);
caso('aerolínea negativa no vale', (t) => ({ ...t, airlineId: -3 }), ['airlineId']);
caso('aerolínea decimal no vale', (t) => ({ ...t, airlineId: 1.5 }), ['airlineId']);
caso('aerolínea como texto no vale (el select manda número)', (t) => ({ ...t, airlineId: '1' }), ['airlineId']);
caso('sin proveedor → falta el proveedor', (t) => ({ ...t, supplierId: null }), ['supplierId', 'Falta el proveedor']);
caso('proveedor 0 no vale', (t) => ({ ...t, supplierId: 0 }), ['supplierId']);
caso('plan de equipaje 0 no vale', (t) => ({ ...t, baggagePlanId: 0 }), ['baggagePlanId']);
caso('plan de equipaje sin elegir pasa', (t) => ({ ...t, baggagePlanId: null }), 'ok');
caso('modo de vuelo inválido no vale', (t) => ({ ...t, flightMode: 'multi' }), ['flightMode']);

console.log('\nImportes (costo del proveedor y ganancia):');
caso('costo 0 vale', (t) => ({ ...t, supplierCost: 0 }), 'ok');
caso('costo con dos decimales vale', (t) => ({ ...t, supplierCost: 1500.75 }), 'ok');
caso('costo vacío (null) → obligatorio', (t) => ({ ...t, supplierCost: null }), ['supplierCost', 'El costo del proveedor es obligatorio']);
caso('costo NaN (texto no válido, p. ej. «1.5») → mensaje de formato, no obligatorio', (t) => ({ ...t, supplierCost: NaN }), ['supplierCost', 'el importe debe ser número mayor o igual a 0', '!es obligatorio']);
caso('ganancia NaN → mensaje de formato, no obligatorio', (t) => ({ ...t, ta: NaN }), ['ta', 'el importe debe ser', '!La ganancia es obligatoria']);
caso('costo undefined → obligatorio', (t) => { const x = { ...t }; delete x.supplierCost; return x; }, ['supplierCost', 'El costo del proveedor es obligatorio']);
caso('costo negativo → obligatorio', (t) => ({ ...t, supplierCost: -1 }), ['supplierCost']);
caso('costo con tres decimales no vale', (t) => ({ ...t, supplierCost: 1.005 }), ['supplierCost']);
caso('costo como texto no vale (lo convierte el campo)', (t) => ({ ...t, supplierCost: '1.500' }), ['supplierCost']);
caso('ganancia 0 vale', (t) => ({ ...t, ta: 0 }), 'ok');
caso('ganancia null → la ganancia es obligatoria', (t) => ({ ...t, ta: null }), ['ta', 'La ganancia es obligatoria']);
caso('ganancia negativa no vale', (t) => ({ ...t, ta: -200 }), ['ta']);
caso('ganancia con tres decimales no vale', (t) => ({ ...t, ta: 2.125 }), ['ta']);

console.log('\nPasajeros (cliente por id, titular, reserva y tiquete):');
caso('sin pasajeros → al menos uno', (t) => ({ ...t, passengers: [] }), ['Debe haber al menos un pasajero']);
caso('titular sin cliente → lo elige', TITULAR({ clientId: null }), ['passengers.0.clientId', 'Elige el cliente']);
caso('cliente 0 no vale', TITULAR({ clientId: 0 }), ['passengers.0.clientId']);
caso('otro pasajero sin cliente → lo elige o lo quita', (t) => ({ ...t, passengers: [...t.passengers, { clientId: null, nroReserva: '', nroTiquete: '' }] }), ['passengers.1.clientId']);
caso('otro pasajero con cliente pasa', (t) => ({ ...t, passengers: [...t.passengers, { clientId: 8, nroReserva: '', nroTiquete: '' }] }), 'ok');
caso('dos pasajeros con el mismo cliente → falla en el segundo', (t) => ({ ...t, passengers: [...t.passengers, { clientId: 7, nroReserva: '', nroTiquete: '' }] }), ['passengers.1.clientId', 'Este cliente ya viaja en este tiquete']);
caso('dos pasajeros distintos pasan', (t) => ({ ...t, passengers: [...t.passengers, { clientId: 8, nroReserva: '', nroTiquete: '' }] }), 'ok');
caso('titular sin reserva → obligatoria', TITULAR({ nroReserva: '' }), ['passengers.0.nroReserva', 'reserva del titular es obligatorio']);
caso('titular con reserva solo espacios → obligatoria', TITULAR({ nroReserva: '   ' }), ['passengers.0.nroReserva']);
caso('reserva de 2 caracteres no vale', TITULAR({ nroReserva: 'AB' }), ['nroReserva', 'reserva lleva']);
caso('reserva de 3 caracteres vale', TITULAR({ nroReserva: 'ABC' }), 'ok');
caso('reserva de 8 caracteres vale', TITULAR({ nroReserva: 'ABCDEFGH' }), 'ok');
caso('reserva de 9 caracteres no vale', TITULAR({ nroReserva: 'ABCDEFGHI' }), ['nroReserva']);
caso('reserva en minúsculas no vale', TITULAR({ nroReserva: 'abc123' }), ['nroReserva']);
caso('titular sin tiquete → obligatorio', TITULAR({ nroTiquete: '' }), ['passengers.0.nroTiquete', 'tiquete del titular es obligatorio']);
caso('titular con tiquete null → obligatorio', TITULAR({ nroTiquete: null }), ['passengers.0.nroTiquete']);
caso('tiquete de 5 caracteres no vale', TITULAR({ nroTiquete: '12345' }), ['nroTiquete', 'tiquete lleva']);
caso('tiquete de 6 caracteres vale', TITULAR({ nroTiquete: '123456' }), 'ok');
caso('tiquete de 16 caracteres vale', TITULAR({ nroTiquete: '1234567890123456' }), 'ok');
caso('tiquete de 17 caracteres no vale', TITULAR({ nroTiquete: '12345678901234567' }), ['nroTiquete']);
caso('tiquete alfanumérico vale', TITULAR({ nroTiquete: 'AB12CD34' }), 'ok');
caso('tiquete en minúsculas no vale', TITULAR({ nroTiquete: 'ab12cd34' }), ['nroTiquete']);
caso('tiquete con espacio no vale', TITULAR({ nroTiquete: '12345 6' }), ['nroTiquete']);
caso('asiento 12A vale', (t) => ({ ...t, passengers: [{ ...t.passengers[0], asientos: [{ tramo: 1, asiento: '12A' }] }] }), 'ok');
caso('asiento de 5 caracteres no vale', (t) => ({ ...t, passengers: [{ ...t.passengers[0], asientos: [{ tramo: 1, asiento: '12ABC' }] }] }), ['asiento']);
caso('asiento en minúsculas no vale', (t) => ({ ...t, passengers: [{ ...t.passengers[0], asientos: [{ tramo: 1, asiento: '12a' }] }] }), ['asiento']);

console.log('\nTramos (aeropuertos por id, vuelo, fechas, aerolínea y plan del tramo):');
caso('origen sin id → falta el aeropuerto de origen', TRAMO({ originId: null }), ['originId', 'Falta el aeropuerto de origen']);
caso('origen 0 no vale', TRAMO({ originId: 0 }), ['originId']);
caso('destino sin id → falta el aeropuerto de destino', TRAMO({ destinationId: null }), ['destinationId', 'Falta el aeropuerto de destino']);
caso('vuelo de 2 caracteres no vale', TRAMO({ flightNumber: 'AV' }), ['flightNumber', 'vuelo lleva']);
caso('vuelo de 3 caracteres vale', TRAMO({ flightNumber: 'AV1' }), 'ok');
caso('vuelo de 6 caracteres vale', TRAMO({ flightNumber: 'AV1234' }), 'ok');
caso('vuelo de 7 caracteres no vale', TRAMO({ flightNumber: 'AV12345' }), ['flightNumber']);
caso('vuelo vacío no vale', TRAMO({ flightNumber: '' }), ['flightNumber']);
caso('vuelo en minúsculas no vale', TRAMO({ flightNumber: 'av123' }), ['flightNumber']);
caso('fecha de salida vacía es opcional', TRAMO({ date: '' }), 'ok');
caso('fecha de salida ausente es opcional', (t) => { const l = { ...t.legs[0] }; delete l.date; return { ...t, legs: [l] }; }, 'ok');
caso('fecha de salida 30 de febrero no vale', TRAMO({ date: '2026-02-30' }), ['legs.0.date', 'fecha debe ser']);
caso('fecha 29 de febrero bisiesto vale', TRAMO({ date: '2028-02-29' }), 'ok');
caso('fecha 29 de febrero no bisiesto no vale', TRAMO({ date: '2027-02-29' }), ['legs.0.date']);
caso('fecha con barras no vale', TRAMO({ date: '2026/02/28' }), ['legs.0.date']);
caso('fecha de llegada inválida no vale', TRAMO({ arrivalDate: '2026-13-01' }), ['legs.0.arrivalDate']);
caso('fecha de llegada vacía es opcional', TRAMO({ arrivalDate: '' }), 'ok');
caso('fecha pasada se acepta', TRAMO({ date: '2020-01-01', arrivalDate: '2019-12-31' }), 'ok');
caso('aerolínea del tramo 0 no vale', TRAMO({ airlineId: 0 }), ['legs.0.airlineId']);
caso('aerolínea del tramo sin elegir pasa', TRAMO({ airlineId: null }), 'ok');
caso('tiquete del tramo de 5 caracteres no vale', TRAMO({ ticketNumber: '12345' }), ['legs.0.ticketNumber']);
caso('tiquete del tramo de 6 caracteres vale', TRAMO({ ticketNumber: '123456' }), 'ok');
caso('tiquete del tramo vacío es opcional', TRAMO({ ticketNumber: '' }), 'ok');
caso('sin tramos → al menos uno', (t) => ({ ...t, legs: [] }), ['Debe haber al menos un trayecto']);

console.log('\nEscalas y vuelta:');
caso('escalas de ida declaradas sin tramos → requeridas', (t) => ({ ...t, hasStops: true, outboundStops: [] }), ['outboundStops', 'Escalas de ida requeridas']);
caso('escalas de ida con su tramo pasan', (t) => ({ ...t, hasStops: true, outboundStops: [{ ...t.legs[0] }] }), 'ok');
caso('ida y vuelta sin vuelta → requerido', (t) => ({ ...t, flightMode: 'round_trip' }), ['returnLeg', 'Vuelo de vuelta requerido']);
caso('ida y vuelta con vuelta pasa', (t) => ({ ...t, flightMode: 'round_trip', returnLeg: { ...t.legs[0], flightNumber: 'AV456' } }), 'ok');
caso('vuelta con escalas declaradas sin tramos → requeridas', (t) => ({ ...t, flightMode: 'round_trip', returnLeg: { ...t.legs[0] }, returnHasStops: true, returnStops: [] }), ['returnStops', 'Escalas de vuelta requeridas']);
caso('vuelta con origen sin id → falta el origen', (t) => ({ ...t, flightMode: 'round_trip', returnLeg: { ...t.legs[0], originId: null } }), ['returnLeg.originId', 'Falta el aeropuerto de origen']);
caso('solo ida no exige vuelta', (t) => ({ ...t, flightMode: 'one_way', returnLeg: undefined }), 'ok');

console.log('\nVarios errores a la vez:');
caso('todo mal: cada error con su campo', (t) => ({
  ...t, airlineId: null, supplierId: null, supplierCost: null, ta: null,
  passengers: [{ clientId: null, nroReserva: '', nroTiquete: '' }],
  legs: [{ ...t.legs[0], originId: null, flightNumber: '' }],
}), ['airlineId', 'supplierId', 'supplierCost', 'ta', 'passengers.0.clientId', 'nroReserva', 'nroTiquete', 'originId', 'flightNumber']);

console.log('\nFormato de los importes (lo que se muestra al salir del campo):');
const FORMATOS = [
  [0, '0'], [0.5, '0,5'], [1500, '1.500'], [1500.75, '1.500,75'], [1234567, '1.234.567'], [null, ''], [undefined, ''], [NaN, ''],
];
for (const [valor, esperado] of FORMATOS) {
  total++;
  try {
    assert.equal(formatearImporte(valor), esperado, `formatearImporte(${valor})`);
    pasados++;
    console.log(`  ✓ ${String(valor)} se muestra como «${esperado}»`);
  } catch (e) {
    fallados++;
    console.log(`  ✗ ${e.message}`);
  }
}

console.log('\nTiquete en el formulario (textos viejos, cambio de aerolínea, importes):');
const { completarIdsDeTiquetes, cambiarAerolineaDelTiquete, hayImporteInvalido } = require(path.resolve(__dirname, '../src/utils/ticketForm.ts'));
function comprobar(nombre, fn) {
  total++;
  try { fn(); pasados++; console.log(`  ✓ ${nombre}`); } catch (e) { fallados++; console.log(`  ✗ ${nombre}\n      ${e.message}`); }
}
const CATALOGOS = {
  airlines: [{ id: 1, name: 'Avianca' }, { id: 2, name: 'Latam' }],
  suppliers: [{ id: 10, name: 'Mayorista' }],
  airports: [{ id: 100, abbreviation: 'BOG' }, { id: 101, abbreviation: 'MDE' }],
  baggage: [{ id: 5, airlineId: 1, airlineName: 'Avianca', fareType: 'Basic' }],
};
const VIEJO = () => ({
  airline: 'avianca', supplier: 'Mayorista', baggagePlan: 'Avianca - Basic',
  legs: [{ origin: 'bog', destination: 'MDE', baggagePlan: '5' }],
  returnLeg: { origin: 'MDE', destination: 'BOG', airline: 'Latam' },
});
comprobar('un tiquete guardado con texto recibe sus ids', () => {
  const [t] = completarIdsDeTiquetes([VIEJO()], CATALOGOS);
  assert.deepEqual([t.airlineId, t.supplierId, t.baggagePlanId], [1, 10, 5]);
  assert.deepEqual([t.legs[0].originId, t.legs[0].destinationId, t.legs[0].baggagePlanId], [100, 101, 5]);
  assert.deepEqual([t.returnLeg.originId, t.returnLeg.destinationId, t.returnLeg.airlineId], [101, 100, 2]);
});
comprobar('sin nada que completar devuelve la misma lista', () => {
  const lista = completarIdsDeTiquetes([VIEJO()], CATALOGOS);
  assert.ok(completarIdsDeTiquetes(lista, CATALOGOS) === lista);
});
comprobar('texto desconocido o nombre repetido no se adivina', () => {
  const repetidas = { ...CATALOGOS, airlines: [{ id: 1, name: 'Avianca' }, { id: 3, name: 'Avianca' }] };
  const [t] = completarIdsDeTiquetes([{ airline: 'Avianca', supplier: 'Otro', legs: [] }], repetidas);
  assert.equal(t.airlineId, undefined);
  assert.equal(t.supplierId, undefined);
});
comprobar('un pasajero de antes recibe el cliente con su documento, si es único, activo y no repetido', () => {
  const clientes = [
    { id: 7, docType: 'CC', docNumber: '1020304050', status: 'active' },
    { id: 8, docType: 'CC', docNumber: '999', status: 'inactive' },
    { id: 9, docType: 'CE', docNumber: '555', status: 'active' }, { id: 10, docType: 'CE', docNumber: '555', status: 'active' },
  ];
  const pax = (docNumber, docType = 'CC', extra = {}) => ({ name: 'X', docType, docNumber, ...extra });
  const [t] = completarIdsDeTiquetes([{ legs: [], passengers: [
    pax('1020304050'), pax('1020304050'), pax('999'), pax('555', 'CE'), pax('1', 'CC', { clientId: 3 }),
  ] }], CATALOGOS, clientes);
  assert.deepEqual(t.passengers.map(p => p.clientId), [7, undefined, undefined, undefined, 3]);
  const sinClientes = [{ legs: [], passengers: [pax('1020304050')] }];
  assert.ok(completarIdsDeTiquetes(sinClientes, CATALOGOS) === sinClientes);
});
comprobar('cambiar la aerolínea limpia el plan de los tramos que la heredan, no el de los propios', () => {
  const tramo = (airlineId) => ({ airlineId, baggagePlanId: 5 });
  const r = cambiarAerolineaDelTiquete(
    { legs: [tramo(null), tramo(2)], outboundStops: [tramo()], returnLeg: tramo(null), returnStops: [tramo()] },
    { airlineId: 2 });
  assert.deepEqual([r.airlineId, r.legs[0].baggagePlanId, r.legs[1].baggagePlanId, r.outboundStops[0].baggagePlanId,
    r.returnLeg.baggagePlanId, r.returnStops[0].baggagePlanId], [2, null, 5, null, null, null]);
});
comprobar('un importe NaN bloquea el guardado; vacío o válido no', () => {
  assert.equal(hayImporteInvalido([{ supplierCost: 1, ta: NaN }]), true);
  assert.equal(hayImporteInvalido([{ supplierCost: NaN, ta: 0 }]), true);
  assert.equal(hayImporteInvalido([{ supplierCost: null, ta: 0 }]), false);
});

console.log(`\n  ${pasados}/${total} casos correctos`);
if (fallados) {
  console.log(`\n  ✗ ${fallados} casos fallan.\n`);
  process.exit(1);
}
console.log('\n  ✓ la venta directa de tiquetería cumple la spec 076.\n');
