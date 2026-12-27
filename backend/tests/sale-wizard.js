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
  ['migration', 'migrations', { passportExpiry: oldDay }, 'Vencimiento de documento no puede ser pasado'],
  ['visa', 'visas', { passportExpiration: oldDay }, 'Vencimiento de documento no puede ser pasado'],
  ['visa', 'visas', { estimatedTravelDate: oldDay }, 'Fecha estimada de viaje no puede ser pasada'],
  ['passport', 'passports', { estimatedTravelDate: oldDay }, 'Fecha estimada de viaje no puede ser pasada'],
  ['pet', 'petServices', { travelDate: oldDay }, 'Fecha de viaje no puede ser pasada'],
]) {
  assert(check({ saleDate: '2000-01-01', selectedProducts: [category], [key]: [item] }).messages.some(text => text.includes(message)), `${category}: se conserva el mínimo excluido`);
}
// Paquete: código de reserva del hotel, número de vuelo, número de tiquete y confirmación son opcionales; si se escriben, conservan su formato.
const plan = fixtures.find(([category]) => category === 'plan')[2];
const planForm = (updates) => ({ saleDate: '2000-01-01', selectedProducts: ['plan'], plans: [{ ...plan, ...updates }] });
for (const transportType of ['Aereo', 'Terrestre']) {
  const withoutNumbers = check(planForm({ transportType, reservationNumber: '', flightNumber: '', ticketNumber: '', confirmationNumber: '' }));
  assert.deepEqual(withoutNumbers.errors, {}, `plan ${transportType}: sin reserva, vuelo, tiquete ni confirmación avanza (${withoutNumbers.messages.join('; ')})`);
}
for (const transportType of ['Aereo', 'Terrestre']) {
  for (const field of ['flightNumber', 'ticketNumber']) {
    assert(check(planForm({ transportType, [field]: '  ' })).messages.some(text => text.includes('no puede ser solo espacios')), `plan ${transportType}: ${field} con solo espacios se rechaza`);
  }
}
assert(check(planForm({ ticketNumber: '123' })).messages.some(text => text.includes('Número de tiquete (mínimo 13')), 'plan: un tiquete escrito conserva su formato');
assert(check(planForm({ flightNumber: 'av-12' })).messages.some(text => text.includes('Número de vuelo (debe ser alfanumérico')), 'plan: un vuelo escrito conserva su formato');
assert(check(planForm({ confirmationNumber: 'AB12' })).messages.some(text => text.includes('Confirmación (debe tener exactamente 6')), 'plan: una confirmación escrita conserva su formato');
for (const confirmationNumber of ['AB-123', 'ab1234']) {
  assert(check(planForm({ confirmationNumber })).messages.some(text => text.includes('Confirmación (debe ser alfanumérico')), `plan: la confirmación ${confirmationNumber} se rechaza`);
}
assert(check(planForm({ reservationNumber: 'A'.repeat(21) })).messages.some(text => text.includes('Código de reserva (máx 20')), 'plan: un código de reserva de 21 caracteres se rechaza');
assert.deepEqual(check(planForm({ reservationNumber: 'A'.repeat(20) })).errors, {}, 'plan: un código de reserva de 20 caracteres vale');

// Spec 060: un paquete por proveedor avanza sin voucher de la reserva, sin hotel y sin vuelo.
const supplierPlan = {
  saleDate: '2000-01-01', selectedProducts: ['plan'],
  plans: [{ packageType: 'supplier', planName: 'Tarifario', supplier: 'Proveedor', supplierCost: 10, ta: 1, supplierPaymentMethod: '1', guests: [{ name: 'Ana Perez', docType: 'CC', docNumber: '12345678' }] }],
};
const supplierCheck = check(supplierPlan);
assert.deepEqual(supplierCheck.errors, {}, `plan por proveedor: avanza sin voucher, hotel ni vuelo (${supplierCheck.messages.join('; ')})`);
assert(check({ ...supplierPlan, plans: [{ ...supplierPlan.plans[0], supplier: '' }] }).messages.some(text => text.includes('Proveedor (requerido)')), 'plan por proveedor: el proveedor sigue siendo obligatorio');

const creditErrors = validateStep(3, { saleDate: '2000-01-01', total: 10, creditDueDate: oldDay }, data, () => {}, true);
assert(creditErrors.creditDueDate, 'El vencimiento del crédito conserva el mínimo');

// Las reglas que comparte con el servidor: costo 0, medio de pago opcional, ganancia 0, correo con dominio y crucero.
const future = '2999-01-02';
const hotel = { ...fixtures[0][2], startDate: future, endDate: future };
assert.deepEqual(check({ selectedProducts: ['hotel'], hotels: [{ ...hotel, supplierCost: 0, supplierPaymentMethod: '' }] }, false).errors, {}, 'hotel: costo 0 y sin medio de pago al proveedor avanza');
assert.notDeepEqual(check({ selectedProducts: ['hotel'], hotels: [{ ...hotel, supplierCost: -1 }] }, false).errors, {}, 'hotel: un costo negativo se rechaza');
const restaurant = { ...fixtures[7][2], date: future };
assert.deepEqual(check({ selectedProducts: ['restaurant'], restaurants: [{ ...restaurant, ta: 0 }] }, false).errors, {}, 'restaurante: ganancia 0 avanza');
const visa = { fullName: 'Ana Perez', birthDate: '1990-01-01', nationality: 'Colombiana', docType: 'CC', docNumber: '12345678', countryApplying: 'Canada' };
for (const email of ['ana@empresa.co', 'ana@gmail.com.co', '']) {
  assert.deepEqual(check({ selectedProducts: ['visa'], visas: [{ ...visa, email }] }, false).errors, {}, `visa: el correo "${email}" vale`);
}
for (const email of ['ana@empresa', 'ana@empresa.c', 'ana empresa.com']) {
  assert(check({ selectedProducts: ['visa'], visas: [{ ...visa, email }] }, false).messages.some(text => text.includes('Correo electrónico inválido')), `visa: el correo "${email}" se rechaza`);
}
const cruise = { nights: 7, adultsCount: 2, childrenCount: 0, itinerary: [{ port: 'Cartagena', date: future }], supplierCost: 0, ta: 0 };
assert.deepEqual(check({ selectedProducts: ['cruise'], cruises: [cruise] }, false).errors, {}, 'crucero válido avanza');
for (const [updates, message] of [[{ adultsCount: 21 }, 'Número de adultos'], [{ adultsCount: 0 }, 'Número de adultos'], [{ childrenCount: 21 }, 'Número de niños'], [{ nights: 366 }, 'Noches']]) {
  assert(check({ selectedProducts: ['cruise'], cruises: [{ ...cruise, ...updates }] }, false).messages.some(text => text.includes(message)), `crucero: ${JSON.stringify(updates)} se rechaza`);
}

// Tiquete (spec 076): aerolínea, proveedor, clientes y aeropuertos por id; reserva de 3 a 8, tiquete de 6 a 16 y vuelo
// de 3 a 6, como el servidor; costo 0 y medio de pago opcionales.
const { ticketSchema } = loadSource(path.join(sourceRoot, 'validations/sales/ticketSchema.ts'));
const leg = { origin: 'BOG', destination: 'MDE', originId: 100, destinationId: 101, flightNumber: 'AV123', date: future, arrivalDate: future };
const ticket = { airline: 'Avianca', airlineId: 1, supplier: 'Proveedor', supplierId: 10, flightMode: 'one_way', legs: [leg], supplierCost: 0, ta: 0,
  passengers: [{ clientId: 7, name: 'Ana Perez', esTitular: true, nroReserva: 'ABC', nroTiquete: '12345678' }, { clientId: 8, name: 'Luis Gomez' }] };
assert(ticketSchema.safeParse(ticket).success, 'tiquete: costo 0, sin medio de pago y reserva de 3 avanza');
for (const [updates, label] of [
  [{ airlineId: null }, 'sin aerolínea'],
  [{ supplierId: null }, 'sin proveedor'],
  [{ passengers: [{ ...ticket.passengers[0], clientId: null }] }, 'titular sin cliente'],
  [{ passengers: [{ ...ticket.passengers[0], nroReserva: 'AB' }] }, 'reserva de 2'],
  [{ passengers: [{ ...ticket.passengers[0], nroReserva: 'ABCDEFGHI' }] }, 'reserva de 9'],
  [{ passengers: [ticket.passengers[0], { clientId: 8, name: 'Luis Gomez', nroReserva: 'X1' }] }, 'reserva corta de otro pasajero'],
  [{ passengers: [{ ...ticket.passengers[0], nroTiquete: '12345' }] }, 'tiquete de 5'],
  [{ passengers: [{ ...ticket.passengers[0], nroTiquete: '12345678901234567' }] }, 'tiquete de 17'],
  [{ legs: [{ ...leg, originId: null }] }, 'origen sin id'],
  [{ legs: [{ ...leg, flightNumber: 'AV12345' }] }, 'vuelo de 7'],
]) {
  assert(!ticketSchema.safeParse({ ...ticket, ...updates }).success, `tiquete: ${label} se rechaza`);
}
assert(ticketSchema.safeParse({ ...ticket, passengers: [{ ...ticket.passengers[0], nroTiquete: '123456' }] }).success, 'tiquete: de 6 caracteres avanza');

console.log('Asistente: ventas históricas, permiso, orden de fechas, seis exclusiones y reglas compartidas con el servidor, en orden.');
