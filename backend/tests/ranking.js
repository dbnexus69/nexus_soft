/** El agrupado en «Otros métodos» del informe de Estadísticas (spec 053). Sin BD ni servidor. */
const assert = require('node:assert/strict');
const { foldIntoOthers, paymentShares, UNREGISTERED_LABEL } = require('../src/utils/ranking');

const methods = (n, sales = 10) => Array.from({ length: n }, (_, i) => ({ name: `Método ${i + 1}`, sales }));
const total = rows => rows.reduce((sum, row) => sum + row.sales, 0);

// Hasta el máximo, la lista queda igual.
assert.deepEqual(foldIntoOthers(methods(6), 6), methods(6), 'Seis métodos con máximo seis: sin cambios');
assert.deepEqual(foldIntoOthers([], 6), [], 'Sin ventas: lista vacía');

// Con más, los primeros y el resto sumado: el total del periodo se conserva.
const seven = foldIntoOthers(methods(7), 6);
assert.equal(seven.length, 6, 'Cinco métodos y «Otros métodos»');
assert.deepEqual(seven[5], { name: 'Otros métodos', sales: 20 });
assert.equal(total(seven), 70, 'La suma sigue siendo la del periodo');
assert.equal(Math.round((seven[0].sales / total(seven)) * 100), 14, 'Cada método es el 14 %, no el 17 %');

const many = foldIntoOthers([{ name: 'A', sales: 50 }, ...methods(9, 2)], 6);
assert.deepEqual(many.map(r => r.name), ['A', 'Método 1', 'Método 2', 'Método 3', 'Método 4', 'Otros métodos']);
assert.equal(total(many), 68);

// Los conteos de la base pueden llegar como texto: se suman como números.
assert.deepEqual(foldIntoOthers([...methods(5), { name: 'X', sales: '3' }, { name: 'Y', sales: '4' }], 6)[5], { name: 'Otros métodos', sales: 7 });

// Ventas sin método principal: cuentan en el total, en su propia fila y al final.
const share = (rows, name) => Math.round((rows.find(r => r.name === name).sales / total(rows)) * 100);
const half = paymentShares([{ name: 'Efectivo', sales: 1, registered: true }, { name: null, sales: 1, registered: false }], 6);
assert.deepEqual(half, [{ name: 'Efectivo', sales: 1 }, { name: UNREGISTERED_LABEL, sales: 1 }]);
assert.equal(share(half, 'Efectivo'), 50, 'Efectivo es el 50 %, no el 100 %');

const onlyMethods = paymentShares(methods(3).map(m => ({ ...m, registered: true })), 6);
assert.deepEqual(onlyMethods, methods(3), 'Sin ventas sin método no se añade la fila');

// Con siete métodos y ventas sin método: cuatro métodos, «Otros métodos» y la fila propia, nunca dentro de «Otros».
const mixed = paymentShares([{ name: null, sales: 5, registered: false }, ...methods(7).map(m => ({ ...m, registered: true }))], 6);
assert.deepEqual(mixed.map(r => r.name), ['Método 1', 'Método 2', 'Método 3', 'Método 4', 'Otros métodos', UNREGISTERED_LABEL]);
assert.equal(mixed[4].sales, 30, '«Otros métodos» solo suma métodos');
assert.equal(total(mixed), 75, 'La lista suma todas las ventas del periodo');

console.log('foldIntoOthers y paymentShares: «Otros métodos», ventas sin método en su fila y el total del periodo conservado, correctos.');
