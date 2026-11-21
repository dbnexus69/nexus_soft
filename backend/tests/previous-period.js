/** El periodo con el que se compara el informe de Estadísticas (spec 053). Sin BD ni servidor. */
const assert = require('node:assert/strict');
const { previousPeriod } = require('../src/utils/fechas');

const check = (from, to, today, expected, why) => {
  const result = previousPeriod(from, to, today);
  assert.deepEqual(result, expected, why);
};

// Mes en curso: se recorta a hoy y se compara con los mismos días del mes anterior.
check('2026-11-01', '2026-11-30', '2026-11-21',
  { current: { dateFrom: '2026-11-01', dateTo: '2026-11-21' }, previous: { dateFrom: '2026-10-01', dateTo: '2026-10-21' } },
  'Este mes, a día 21');
// Mes completo ya cerrado.
check('2026-10-01', '2026-10-31', '2026-11-21',
  { current: { dateFrom: '2026-10-01', dateTo: '2026-10-31' }, previous: { dateFrom: '2026-09-01', dateTo: '2026-09-30' } },
  'Mes pasado: octubre entero contra septiembre entero');
// El mes anterior es más corto: se recorta a su último día.
check('2026-03-01', '2026-03-31', '2026-11-21',
  { current: { dateFrom: '2026-03-01', dateTo: '2026-03-31' }, previous: { dateFrom: '2026-02-01', dateTo: '2026-02-28' } },
  'Marzo contra febrero');
check('2028-03-01', '2028-03-31', '2028-04-02',
  { current: { dateFrom: '2028-03-01', dateTo: '2028-03-31' }, previous: { dateFrom: '2028-02-01', dateTo: '2028-02-29' } },
  'Año bisiesto');
// Cambio de año.
check('2027-01-01', '2027-01-31', '2027-01-10',
  { current: { dateFrom: '2027-01-01', dateTo: '2027-01-10' }, previous: { dateFrom: '2026-12-01', dateTo: '2026-12-10' } },
  'Enero en curso contra diciembre');
// Rangos que no empiezan el día 1: los mismos días justo antes.
check('2026-11-15', '2026-11-21', '2026-11-21',
  { current: { dateFrom: '2026-11-15', dateTo: '2026-11-21' }, previous: { dateFrom: '2026-11-08', dateTo: '2026-11-14' } },
  'Últimos 7 días');
check('2026-11-21', '2026-11-21', '2026-11-21',
  { current: { dateFrom: '2026-11-21', dateTo: '2026-11-21' }, previous: { dateFrom: '2026-11-20', dateTo: '2026-11-20' } },
  'Hoy contra ayer');
check('2026-12-25', '2027-01-05', '2027-03-01',
  { current: { dateFrom: '2026-12-25', dateTo: '2027-01-05' }, previous: { dateFrom: '2026-12-13', dateTo: '2026-12-24' } },
  'Un rango que cruza el año');
// Empieza el día 1 pero se sale del mes: mismo número de días justo antes.
check('2026-10-01', '2026-11-21', '2026-11-21',
  { current: { dateFrom: '2026-10-01', dateTo: '2026-11-21' }, previous: { dateFrom: '2026-08-10', dateTo: '2026-09-30' } },
  'Dos meses parciales');
// Sin comparación.
check('2026-12-01', '2026-12-31', '2026-11-21',
  { current: { dateFrom: '2026-12-01', dateTo: '2026-12-31' }, previous: null },
  'Un rango que aún no ha empezado');
check(undefined, undefined, '2026-11-21', { current: { dateFrom: null, dateTo: null }, previous: null }, 'Sin rango');
check('2026-11-01', undefined, '2026-11-21', { current: { dateFrom: '2026-11-01', dateTo: null }, previous: null }, 'Sin fin');

console.log('previousPeriod: mes en curso, mes completo, febrero, bisiesto, cambio de año, días sueltos y sin rango, correctos.');
