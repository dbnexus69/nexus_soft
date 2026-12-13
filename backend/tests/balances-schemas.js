#!/usr/bin/env node
/**
 * Lo que aceptan los esquemas de saldos, préstamos entre ventas y devoluciones (spec 071).
 * `pnpm test:balances-schemas`
 *
 * Sin base ni servidor: solo `createLoanSchema`/`repaymentSchema`/`revertSchema`/`anularSchema`,
 * como `roles-schema.js`.
 */
const { createLoanSchema, repaymentSchema, revertSchema, anularSchema } = require('../src/schemas/balances.schema');

let fallos = 0;
let total = 0;
function comprobar(descripcion, condicion, detalle = '') {
  total++;
  if (!condicion) {
    fallos++;
    console.log(`  ✗ ${descripcion}${detalle ? `  → ${detalle}` : ''}`);
  }
}

const campos = (r) => (r.success ? [] : r.error.issues.map(i => i.path.join('.')));
const acepta = (schema, desc, body) => {
  const r = schema.safeParse(body);
  comprobar(`acepta: ${desc}`, r.success, campos(r).join(', '));
};
const rechaza = (schema, desc, body, campo) => {
  const r = schema.safeParse(body);
  comprobar(`rechaza: ${desc}`, !r.success && (!campo || campos(r).includes(campo)), r.success ? 'pasó' : campos(r).join(', '));
};

console.log('\ncreateLoanSchema (POST /balance-loans)\n');

const prestamoValido = {
  ventaOrigenId: 10,
  ventaDestinoId: 20,
  monto: 500000,
  allocations: [{ lineId: 'abc', supplierAmount: 300000, agencyAmount: 0 }],
};
acepta(createLoanSchema, 'préstamo completo con reparto', prestamoValido);
acepta(createLoanSchema, 'reparto vacío (igual que un abono: aplicar nada ahora es válido)', { ...prestamoValido, allocations: [] });
rechaza(createLoanSchema, 'sin ventaOrigenId', { ...prestamoValido, ventaOrigenId: undefined }, 'ventaOrigenId');
rechaza(createLoanSchema, 'sin ventaDestinoId', { ...prestamoValido, ventaDestinoId: undefined }, 'ventaDestinoId');
rechaza(createLoanSchema, 'monto cero', { ...prestamoValido, monto: 0 }, 'monto');
rechaza(createLoanSchema, 'monto negativo', { ...prestamoValido, monto: -100 }, 'monto');
rechaza(createLoanSchema, 'sin allocations', { ...prestamoValido, allocations: undefined }, 'allocations');
rechaza(createLoanSchema, 'más de 200 líneas repartidas', { ...prestamoValido, allocations: Array.from({ length: 201 }, (_, i) => ({ lineId: String(i), supplierAmount: 1, agencyAmount: 0 })) }, 'allocations');

console.log('\nrepaymentSchema (POST /balance-loans/:id/repayments)\n');

acepta(repaymentSchema, 'devolución en efectivo, sin venta de origen', { monto: 100000, fuente: 'efectivo', metodoPagoId: 3, referencia: 'TRX-1' });
acepta(repaymentSchema, 'devolución con saldo propio, con venta de origen', { monto: 100000, fuente: 'saldo', ventaFuenteId: 7 });
rechaza(repaymentSchema, 'fuente inválida', { monto: 100000, fuente: 'cheque' }, 'fuente');
rechaza(repaymentSchema, 'sin fuente', { monto: 100000 }, 'fuente');
rechaza(repaymentSchema, 'monto cero', { monto: 0, fuente: 'efectivo' }, 'monto');
rechaza(repaymentSchema, 'fuente "saldo" sin ventaFuenteId', { monto: 100000, fuente: 'saldo' }, 'ventaFuenteId');

console.log('\nrevertSchema / anularSchema (motivo obligatorio)\n');

acepta(revertSchema, 'motivo de 3 caracteres o más', { motivo: 'Error' });
rechaza(revertSchema, 'motivo vacío', { motivo: '' }, 'motivo');
rechaza(revertSchema, 'motivo de menos de 3 caracteres', { motivo: 'ok' }, 'motivo');
rechaza(revertSchema, 'sin motivo', {}, 'motivo');
rechaza(revertSchema, 'motivo de más de 255 caracteres', { motivo: 'x'.repeat(256) }, 'motivo');
acepta(anularSchema, 'motivo válido', { motivo: 'Se registró por error' });
rechaza(anularSchema, 'sin motivo', {}, 'motivo');

console.log(`\n${total - fallos}/${total} comprobaciones correctas`);
process.exit(fallos ? 1 : 0);
