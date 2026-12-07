/** Reparto de abonos (spec 069): cuadre, topes por servicio y la regla de la corrección. Sin BD ni servidor. */
const assert = require('node:assert/strict');
const { checkAllocations, lineCaps } = require('../src/services/paymentAllocations');
const { allocationViolations } = require('../src/services/saleCorrection/rules');

const lineas = () => new Map([
  ['a', { name: 'Tiquete', ...lineCaps({ costo_proveedor: 1000, ta: 200, iva: 38 }), paidSupplier: 0, paidAgency: 0 }],
  ['b', { name: 'Hotel', ...lineCaps({ costo_proveedor: 500.5, ta: 100, iva: 0 }), paidSupplier: 300, paidAgency: 100 }],
]);
const status = (fn) => { try { fn(); } catch (err) { return err.statusCode; } return null; };

// ── Topes de cada parte ──────────────────────────────────────────────────────────────────────────────────────────
assert.deepEqual(lineCaps({ costo_proveedor: 1000, ta: 200, iva: 38 }), { supplierCap: 1000, agencyCap: 238 }, 'agencia = TA + IVA');
assert.deepEqual(lineCaps({}), { supplierCap: 0, agencyCap: 0 }, 'sin importes, sin hueco');

// ── Lo que cuadra ────────────────────────────────────────────────────────────────────────────────────────────────
assert.deepEqual(
  checkAllocations({ amount: 1438.5, lines: lineas(), allocations: [
    { lineId: 'a', supplierAmount: 1000, agencyAmount: 238 },
    { lineId: 'b', supplierAmount: '200.5', agencyAmount: 0 },
    { lineId: 'b', supplierAmount: 0, agencyAmount: 0 },
  ] }),
  [{ lineId: 'a', supplierAmount: 1000, agencyAmount: 238 }, { lineId: 'b', supplierAmount: 200.5, agencyAmount: 0 }],
  'reparte entre varias líneas, convierte a número y quita las filas en cero',
);
assert.equal(status(() => checkAllocations({ amount: 0.3, lines: lineas(), allocations: [
  { lineId: 'a', supplierAmount: 0.1, agencyAmount: 0.2 },
] })), null, 'compara en céntimos: 0,1 + 0,2 es 0,3');

// ── Lo que no ────────────────────────────────────────────────────────────────────────────────────────────────────
assert.equal(status(() => checkAllocations({ amount: 100, lines: lineas(), allocations: [] })), 422, 'sin reparto');
// Venta antigua: a sus servicios ya no les falta nada y lo pendiente es lo no desglosado; el abono va sin repartir.
const settledLines = () => new Map([
  ['a', { name: 'Tiquete', ...lineCaps({ costo_proveedor: 1000, ta: 200, iva: 38 }), paidSupplier: 1000, paidAgency: 238 }],
]);
assert.deepEqual(checkAllocations({ amount: 100, lines: settledLines(), allocations: [], allowUnallocated: true }), [], 'sin hueco en ningún servicio: sin reparto');
assert.deepEqual(checkAllocations({ amount: 100, lines: new Map(), allocations: [], allowUnallocated: true }), [], 'venta sin servicios: sin reparto');
assert.equal(status(() => checkAllocations({ amount: 100, lines: settledLines(), allocations: [] })), 422, 'en el alta, sin reparto nunca');
assert.equal(status(() => checkAllocations({ amount: 100, lines: lineas(), allocations: [], allowUnallocated: true })), 422, 'con hueco en algún servicio, al cobrar también hay que repartir');
assert.equal(status(() => checkAllocations({ amount: 100, lines: settledLines(), allowUnallocated: true, allocations: [
  { lineId: 'a', supplierAmount: 100, agencyAmount: 0 },
] })), 400, 'sin hueco, repartir a un servicio sigue pasándose de su tope');
assert.equal(status(() => checkAllocations({ amount: 100, lines: lineas() })), 422, 'reparto ausente');
assert.equal(status(() => checkAllocations({ amount: 100, lines: lineas(), allocations: [
  { lineId: 'a', supplierAmount: 90, agencyAmount: 0 },
] })), 422, 'no suma el monto');
assert.equal(status(() => checkAllocations({ amount: 100, lines: lineas(), allocations: [
  { lineId: 'a', supplierAmount: 110, agencyAmount: -10 },
] })), 422, 'parte negativa');
assert.equal(status(() => checkAllocations({ amount: 100, lines: lineas(), allocations: [
  { lineId: 'z', supplierAmount: 100, agencyAmount: 0 },
] })), 400, 'línea de otra venta');
assert.equal(status(() => checkAllocations({ amount: 100, lines: lineas(), allocations: [
  { lineId: 'a', supplierAmount: 50, agencyAmount: 0 }, { lineId: 'a', supplierAmount: 50, agencyAmount: 0 },
] })), 400, 'la misma línea dos veces');
assert.equal(status(() => checkAllocations({ amount: 239, lines: lineas(), allocations: [
  { lineId: 'a', supplierAmount: 0, agencyAmount: 239 },
] })), 400, 'pasa la TA + IVA de la línea');
assert.equal(status(() => checkAllocations({ amount: 201, lines: lineas(), allocations: [
  { lineId: 'b', supplierAmount: 201, agencyAmount: 0 },
] })), 400, 'cuenta lo ya abonado al proveedor');
assert.equal(status(() => checkAllocations({ amount: 1, lines: lineas(), allocations: [
  { lineId: 'b', supplierAmount: 0, agencyAmount: 1 },
] })), 400, 'la agencia de esa línea ya está cubierta');

// ── Corrección (045): un servicio no vale menos que lo abonado ───────────────────────────────────────────────────
assert.deepEqual(allocationViolations(undefined), [], 'sin línea, nada');
assert.deepEqual(allocationViolations({ supplierCap: 300, agencyCap: 100, paidSupplier: 300, paidAgency: 100 }), [], 'justo lo abonado vale');
assert.equal(allocationViolations({ supplierCap: 299.99, agencyCap: 100, paidSupplier: 300, paidAgency: 0 }).length, 1, 'costo por debajo');
assert.equal(allocationViolations({ supplierCap: 0, agencyCap: 0, paidSupplier: 1, paidAgency: 1 }).length, 2, 'las dos partes');

console.log('payment-allocations: ok');
