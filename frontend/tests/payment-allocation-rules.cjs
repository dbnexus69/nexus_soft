/**
 * Reparto de abonos en el frontend (spec 069): el abono sin repartir de una venta antigua sin desglose (decisión 5a)
 * y quitar un servicio del asistente con abonos ya repartidos (decisión 6a). Funciones puras: sin jsdom ni BD.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

for (const extension of ['.ts', '.tsx']) {
  require.extensions[extension] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText, file);
}

const { onlyUnclassifiedLeft } = require(path.resolve(__dirname, '../src/utils/paymentAllocation.ts'));
const { paymentsWithoutLine, wizardAllocationProblem } = require(path.resolve(__dirname, '../src/components/sales/wizard/allocationLines.ts'));

// ── 5a: sin hueco en ningún servicio, el abono va sin repartir ───────────────────────────────────────────────────
const linea = (supplierPending, agencyPending) => ({ key: 'x', name: 'Tiquete', supplierPending, agencyPending });
assert.equal(onlyUnclassifiedLeft([linea(0, 0), linea(0, 0)]), true, 'servicios saldados: solo queda lo no desglosado');
assert.equal(onlyUnclassifiedLeft([]), true, 'venta sin servicios');
assert.equal(onlyUnclassifiedLeft([linea(0, 0), linea(0, 50)]), false, 'con hueco en un servicio hay que repartir');

// ── 6a: quitar un servicio ───────────────────────────────────────────────────────────────────────────────────────
const abono = (...keys) => ({ amount: keys.length * 10, allocations: keys.map(lineKey => ({ lineKey, supplierAmount: 10, agencyAmount: 0 })) });
const form = {
  payments: [
    abono('ticketData:0'),                  // al tiquete que se quita
    abono('ticketData:1', 'hotelData:0'),   // al tiquete de detrás y a un hotel
    abono('ticketData:2', 'hotelData:1'),
  ],
};

const { payments, cleared } = paymentsWithoutLine(form, 'tickets', 0);
assert.deepEqual(cleared, [1], 'se avisa del abono que iba al servicio quitado');
assert.deepEqual(payments[0].allocations, [], 'su reparto se vacía para rehacerlo');
assert.deepEqual(payments[1].allocations.map(a => a.lineKey), ['ticketData:0', 'hotelData:0'], 'el tiquete de detrás corre un puesto; el hotel no se toca');
assert.deepEqual(payments[2].allocations.map(a => a.lineKey), ['ticketData:1', 'hotelData:1']);
assert.equal(payments[1].amount, 20, 'el monto del abono no cambia');

const delMedio = paymentsWithoutLine(form, 'tickets', 1);
assert.deepEqual(delMedio.cleared, [2]);
assert.deepEqual(delMedio.payments[0].allocations.map(a => a.lineKey), ['ticketData:0'], 'lo de delante queda igual');
assert.deepEqual(delMedio.payments[2].allocations.map(a => a.lineKey), ['ticketData:1', 'hotelData:1']);

const otraLista = paymentsWithoutLine(form, 'insurances', 0);
assert.deepEqual(otraLista.cleared, [], 'quitar un servicio sin abonos no vacía nada');
assert.deepEqual(otraLista.payments.map(p => p.allocations.map(a => a.lineKey)), form.payments.map(p => p.allocations.map(a => a.lineKey)));

assert.deepEqual(paymentsWithoutLine({}, 'tickets', 0), { payments: [], cleared: [] }, 'sin abonos');

// ── Spec 071: el reparto parcial (o vacío) ya no es error; que sume más que lo transferido, sigue siéndolo ────────
const formConServicio = { tickets: [{ supplierCost: '100', ta: '0' }] };
assert.equal(
  wizardAllocationProblem({ ...formConServicio, payments: [{ amount: 150, allocations: [] }] }),
  null,
  'un abono sin repartir nada ya no es un problema',
);
assert.equal(
  wizardAllocationProblem({ ...formConServicio, payments: [{ amount: 50, allocations: [{ lineKey: 'ticketData:0', supplierAmount: 30, agencyAmount: 0 }] }] }),
  null,
  'un abono repartido solo en parte ya no es un problema',
);
assert.notEqual(
  wizardAllocationProblem({ ...formConServicio, payments: [{ amount: 50, allocations: [{ lineKey: 'ticketData:0', supplierAmount: 60, agencyAmount: 0 }] }] }),
  null,
  'el reparto no puede sumar más que lo transferido',
);

// ── Spec 072: «Pagar a» un proveedor ──────────────────────────────────────────────────────────────────────────────
const { suppliersOf, linesOfSupplier, onlySupplier, NO_SUPPLIER } = require(path.resolve(__dirname, '../src/utils/paymentAllocation.ts'));
const servicios = [
  { key: 'a', name: 'Tiquete', supplierId: 7, supplierName: 'Avianca', supplierPending: 300, agencyPending: 20 },
  { key: 'b', name: 'Traslado', supplierId: null, supplierName: null, supplierPending: 50, agencyPending: 5 },
  { key: 'c', name: 'Hotel', supplierId: 9, supplierName: 'Accor', supplierPending: 0, agencyPending: 40 },
  { key: 'd', name: 'Tiquete regreso', supplierId: 7, supplierName: 'Avianca', supplierPending: 200.5, agencyPending: 0 },
];
assert.deepEqual(
  suppliersOf(servicios),
  [
    { key: '7', name: 'Avianca', pending: 500.5 },
    { key: '9', name: 'Accor', pending: 0 },
    { key: NO_SUPPLIER, name: 'Sin proveedor', pending: 50 },
  ],
  'un proveedor por id, con lo que le falta; los servicios sin proveedor juntos y al final',
);
assert.deepEqual(linesOfSupplier(servicios, '7').map(l => l.key), ['a', 'd'], 'solo los servicios del proveedor');
assert.deepEqual(linesOfSupplier(servicios, NO_SUPPLIER).map(l => l.key), ['b']);
assert.equal(linesOfSupplier(servicios, null).length, 4, 'sin proveedor elegido, todos');

const escrito = { a: { supplier: '100', agency: '' }, b: { supplier: '', agency: '' }, c: { supplier: '', agency: '10' } };
assert.deepEqual(onlySupplier(escrito, servicios, '7'), { draft: { a: { supplier: '100', agency: '' } }, dropped: true },
  'lo escrito en servicios de otro proveedor se quita y se avisa');
assert.deepEqual(onlySupplier({ a: escrito.a, b: escrito.b }, servicios, '7').dropped, false, 'una fila vacía no cuenta como borrada');
assert.equal(onlySupplier(escrito, servicios, null).draft, escrito, '«Todos los servicios» no toca nada');

console.log('payment-allocation-rules: ok');
