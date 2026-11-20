/** Regresión del asistente para ventas históricas. Sin BD, servidor ni navegador. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const ts = require('../../frontend/node_modules/typescript');

// Compilar las funciones reales del frontend, igual que test:reglas-espejo.
const sourceRoot = path.resolve(__dirname, '../../frontend/src');
const cache = new Map();
function loadSource(file) {
  if (cache.has(file)) return cache.get(file).exports;
  const module = { exports: {} };
  cache.set(file, module);
  const localRequire = createRequire(file);
  const requireSource = (name) => {
    if (!name.startsWith('.')) return localRequire(name);
    const base = path.resolve(path.dirname(file), name);
    const source = ['.ts', '.tsx'].map(ext => base + ext).find(candidate => fs.existsSync(candidate));
    return source ? loadSource(source) : localRequire(name);
  };
  const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  new Function('module', 'exports', 'require', outputText)(module, module.exports, requireSource);
  return module.exports;
}

const { validateStep } = loadSource(path.join(sourceRoot, 'components/sales/wizard/validateStep.ts'));
const { todayInBogota } = loadSource(path.join(sourceRoot, 'utils/formatters.ts'));
const data = { config: { documentTypes: [{ abbreviation: 'CC' }] } };
const oldDay = '2000-01-02';
const stay = { startDate: oldDay, startTime: '10:00', endDate: oldDay, endTime: '12:00' };
const fixtures = [
  ['hotel', 'hotels', { ...stay, hotelName: 'Hotel', destination: 'Bogotá', supplier: 'Proveedor', reservationNumber: 'ABCDE', supplierCost: 10, ta: 1, supplierPaymentMethod: '1' }],
  ['plan', 'plans', { ...stay, planName: 'Plan', hotelName: 'Hotel', reservationNumber: 'ABCDE', adultsCount: 1, childrenCount: 0, flightNumber: 'AV123', ticketNumber: '1234567890123', confirmationNumber: 'ABC123', supplier: 'Proveedor', flightDepartureDate: oldDay, flightDepartureTime: '08:00', flightDepartureArrivalDate: oldDay, flightDepartureArrivalTime: '09:00', flightReturnDate: oldDay, flightReturnTime: '14:00', flightReturnArrivalDate: oldDay, flightReturnArrivalTime: '15:00', supplierCost: 10, ta: 1, supplierPaymentMethod: '1', guests: [{ name: 'Ana Perez', docType: 'CC', docNumber: '12345678' }] }],
  ['checkin', 'checkIns', { passengerName: 'Ana', docType: 'CC', docNumber: '12345678', flightOrReservation: 'ABC123', travelDate: oldDay }],
  ['simcard', 'simCards', { passengerName: 'Ana', destinationCountry: 'Colombia', arrivalDate: oldDay, tripDuration: 1 }],
  ['car', 'carRentals', { pickupDate: oldDay, pickupTime: '10:00', returnDate: oldDay, returnTime: '12:00', pickupPlace: 'Aeropuerto', returnPlace: 'Aeropuerto', mainDriver: 'Ana Perez', licenseNumber: '12345678', additionalDrivers: 0, guaranteeCreditCard: '1234' }],
  ['finca', 'fincas', { fincaName: 'Finca', fincaCity: 'Bogotá', fincaAddress: 'Calle 123', responsibleName: 'Ana', checkInDate: oldDay, checkInTime: '10:00', checkOutDate: oldDay, checkOutTime: '12:00', adultsCount: 1, childrenCount: 0, supplierPaymentMethod: '1' }],
  ['convention', 'conventions', { ...stay, placeName: 'Lugar', city: 'Bogotá', address: 'Calle 123', requiredSpace: 'Salón', eventType: 'Evento', organization: 'Empresa', contactName: 'Ana', estimatedAttendance: 1, supplierPaymentMethod: '1' }],
  ['restaurant', 'restaurants', { reservationName: 'Ana', date: oldDay, time: '10:00', phone: '3001234567', peopleCount: 1, ta: 1 }],
];

function check(form, allowed = true) {
  const messages = [];
  const errors = validateStep(2, { selectedProducts: [], ...form }, data, message => messages.push(message), allowed);
  return { errors, messages };
}

for (const [category, key, item] of fixtures) {
  const form = { selectedProducts: [category], [key]: [item], saleDate: '2000-01-01' };
  assert.deepEqual(check(form).errors, {}, `${category}: una venta histórica debe avanzar (${check(form).messages.join("; ")})`);
  for (const saleDate of ['', todayInBogota(), '2999-01-01']) {
    assert.notDeepEqual(check({ ...form, saleDate }).errors, {}, `${category}: solo una venta histórica admite fechas pasadas`);
  }
  assert.notDeepEqual(check(form, false).errors, {}, `${category}: sin permiso no se relaja la validación`);
}

// El orden de fechas sigue siendo obligatorio, aunque ambos momentos ya hayan ocurrido.
for (const [category, key, item, updates] of [
  [...fixtures[1], { flightDepartureArrivalTime: '07:00' }],
  [...fixtures[4], { returnTime: '09:00' }],
  [...fixtures[5], { checkOutTime: '09:00' }],
  [...fixtures[6], { endTime: '09:00' }],
]) {
  assert.notDeepEqual(check({ saleDate: '2000-01-01', selectedProducts: [category], [key]: [{ ...item, ...updates }] }).errors, {}, `${category}: se conserva el orden de fechas`);
}

// Las exclusiones expresas de la spec 047 siguen rechazando el pasado.
for (const [category, key, item, message] of [
  ['migration', 'migrations', { passportExpiry: oldDay }, 'Vencimiento de Documento no puede ser pasado'],
  ['visa', 'visas', { passportExpiration: oldDay }, 'Vencimiento de Documento no puede ser pasado'],
  ['visa', 'visas', { estimatedTravelDate: oldDay }, 'Fecha Estimada de Viaje no puede ser pasada'],
  ['passport', 'passports', { estimatedTravelDate: oldDay }, 'Fecha Estimada de Viaje no puede ser pasada'],
  ['pet', 'petServices', { travelDate: oldDay }, 'Fecha de Viaje no puede ser pasada'],
]) {
  assert(check({ saleDate: '2000-01-01', selectedProducts: [category], [key]: [item] }).messages.some(text => text.includes(message)), `${category}: se conserva el mínimo excluido`);
}
const creditErrors = validateStep(3, { saleDate: '2000-01-01', total: 10, status: 'credito', creditDueDate: oldDay }, data, () => {}, true);
assert(creditErrors.creditDueDate, 'El vencimiento del crédito conserva el mínimo');

console.log('Asistente: ventas históricas, permiso, orden de fechas y seis exclusiones, en orden.');
