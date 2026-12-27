#!/usr/bin/env node
/**
 * Corregir los servicios de una venta (spec 045). `pnpm test:correccion-venta`
 *
 * No toca la base ni levanta el servidor: prueba el permiso, las conversiones y las reglas puras.
 * Sin marco de pruebas, como `validaciones.js`.
 */
const { SCOPED_ACTIONS, leerValor } = require('../src/utils/alcancePermisos');
const { ADMIN_PERMISSIONS, SUPERADMIN_PERMISSIONS, ROLE_DEFAULT_PERMISSIONS, getEffectivePermissions } = require('../src/middleware/authorize');
const rolesService = require('../src/services/roles.service');

let fallos = 0;
let total = 0;
function comprobar(descripcion, condicion, detalle = '') {
  total++;
  if (!condicion) fallos++;
  if (!condicion) console.log(`  ✗ ${descripcion}${detalle ? `  → ${detalle}` : ''}`);
}

console.log('\nCorregir servicios de una venta\n');

// ── T1: permiso `sales.correct`
comprobar('SCOPED_ACTIONS.sales incluye correct', SCOPED_ACTIONS.sales.includes('correct'));
comprobar('MODULE_ACTIONS.sales incluye correct', rolesService.MODULE_ACTIONS.sales.includes('correct'));
comprobar('admin: sales.correct = all', ADMIN_PERMISSIONS.sales.correct === 'all');
comprobar('superadmin: sales.correct = all', SUPERADMIN_PERMISSIONS.sales.correct === 'all');
for (const rol of ['asesor', 'freelancer']) {
  comprobar(`${rol}: sales.correct = none por defecto`, ROLE_DEFAULT_PERMISSIONS[rol].sales.correct === 'none');
  comprobar(`${rol}: el panel muestra sales.correct = none`, rolesService.DEFAULT_ROLE_VALUES[rol].sales.correct === 'none');
}
for (const rol of ['admin', 'superadmin']) {
  comprobar(`${rol}: el panel muestra sales.correct = all`, rolesService.DEFAULT_ROLE_VALUES[rol].sales.correct === 'all');
}
comprobar("leerValor('true') es all", leerValor('sales', 'correct', 'true') === 'all');
comprobar("leerValor('xyz') es none", leerValor('sales', 'correct', 'xyz') === 'none');

const sinFilas = getEffectivePermissions({ role: 'asesor', permisos_rol: [] }).permissions.sales.correct;
comprobar('asesor sin filas en la base: none', sinFilas === 'none', String(sinFilas));
// La superposición de la base solo aplica una acción que exista en la plantilla.
const conFila = getEffectivePermissions({
  role: 'asesor', permisos_rol: [{ modulo: 'sales', accion: 'correct', valor: 'own' }],
}).permissions.sales.correct;
comprobar('asesor con fila own en la base: own', conFila === 'own', String(conFila));

// La matriz: `correct` no es una columna (solo existe en Ventas), sino una subfila bajo su módulo.
const esquema = rolesService.getSchema();
comprobar('la matriz conserva sus cuatro columnas', esquema.actions.map(a => a.key).join() === 'view,create,edit,delete');
comprobar('ningún módulo tiene correct como columna', esquema.modules.every(m => !m.actions.some(a => a.key === 'correct')));
const ventas = esquema.modules.find(m => m.key === 'sales');
const extra = ventas?.extraActions || [];
comprobar('Ventas tiene la subfila correct con alcance',
  extra[0]?.key === 'correct' && extra[0].label === 'Corregir servicios' && extra[0].type === 'scope',
  JSON.stringify(extra));
// Spec 047: «Registrar con fecha anterior», sí/no, también como subfila.
comprobar('Ventas tiene la subfila backdate de sí/no',
  extra.length === 2 && extra[1].key === 'backdate' && extra[1].label === 'Registrar con fecha anterior' && extra[1].type === 'boolean',
  JSON.stringify(extra));
comprobar('backdate: admin sí, asesor y freelancer no',
  ADMIN_PERMISSIONS.sales.backdate === true && SUPERADMIN_PERMISSIONS.sales.backdate === true
    && ROLE_DEFAULT_PERMISSIONS.asesor.sales.backdate === false && ROLE_DEFAULT_PERMISSIONS.freelancer.sales.backdate === false
    && rolesService.DEFAULT_ROLE_VALUES.admin.sales.backdate === 'true' && rolesService.DEFAULT_ROLE_VALUES.asesor.sales.backdate === 'false');
comprobar('backdate: una fila «true» en la base da permiso a un asesor',
  getEffectivePermissions({ role: 'asesor', permisos_rol: [{ modulo: 'sales', accion: 'backdate', valor: 'true' }] }).permissions.sales.backdate === true);
comprobar('los demás módulos no tienen subfilas',
  esquema.modules.filter(m => m.key !== 'sales').every(m => Array.isArray(m.extraActions) && m.extraActions.length === 0));

// ── T3: conversión ida y vuelta de un servicio (formulario → filas → línea cargada → formulario → filas)
const { isDeepStrictEqual } = require('util');
const saleProducts = require('../src/services/saleProducts');
const { lineRows, lineToForm, CATEGORY_BY_SLUG } = saleProducts;
const { datosFinancieros } = require('../src/services/saleTotals');

// Catálogos falsos, con la misma forma de búsqueda que `escribirProductos`.
const AEROPUERTOS = { BOG: 1, MDE: 2, MAD: 3, MIA: 4, PTY: 5 };
const AEROLINEAS = { 10: 'Avianca', 11: 'LATAM' };
const PLANES = { 20: { tipo_tarifa: 'Basic', aerolinea: 'Avianca' }, 21: { tipo_tarifa: 'Plus', aerolinea: 'LATAM' } };
const PROVEEDORES = { 30: 'Mayorista Uno', 31: 'Operador Dos' };
const TIPOS_DOC = { CC: { id: 1, abreviatura: 'CC' }, PA: { id: 2, abreviatura: 'PA' } };
// Spec 060: un paquete del catálogo por proveedor, con su documento.
const PAQUETES = { 9: { origen: 'supplier' } };
const porNombre = (mapa, nombre) => {
  if (!nombre) return null;
  const hallado = Object.entries(mapa).find(([, v]) => v.toLowerCase() === String(nombre).toLowerCase());
  return hallado ? Number(hallado[0]) : null;
};
const ctx = {
  aeropuertoId: (c) => AEROPUERTOS[String(c).trim().toUpperCase()],
  aerolineaId: (n) => porNombre(AEROLINEAS, n),
  planEquipajeId: (v) => {
    if (v === undefined || v === null || String(v).trim() === '') return null;
    // Como el real (spec 076): el id del plan, o el texto «<aerolínea> - <tarifa>».
    if (/^\d+$/.test(String(v).trim())) return PLANES[Number(v)] ? Number(v) : undefined;
    const hallado = Object.entries(PLANES).find(([, p]) => `${p.aerolinea} - ${p.tipo_tarifa}`.toLowerCase() === String(v).toLowerCase());
    return hallado ? Number(hallado[0]) : null;
  },
  proveedorId: (n) => porNombre(PROVEEDORES, n),
  tarjetaDe: (x) => (x.supplierPaymentMethod ? Number(x.supplierPaymentMethod) : null),
  packageOf: (id) => PAQUETES[Number(id)],
};

// La línea tal como la traería Prisma con el include de la corrección, armada desde las filas.
function loadedFromRows(slug, { line, own, legs, people }) {
  const cat = CATEGORY_BY_SLUG[slug];
  const plan = (id) => (id ? { id, tipo_tarifa: PLANES[id].tipo_tarifa, aerolineas: { nombre: PLANES[id].aerolinea } } : null);
  const aerolinea = (id) => (id ? { id, nombre: AEROLINEAS[id] } : null);
  const codigo = (id) => Object.keys(AEROPUERTOS).find(k => AEROPUERTOS[k] === id);
  const ownCargada = { ...own };
  if (slug === 'ticket') {
    Object.assign(ownCargada, {
      aerolineas: aerolinea(own.aerolineaId),
      politicas_equipaje: plan(own.planEquipajeId),
      tramos_vuelo: legs.map(l => ({
        ...l, checkin_status: 'pendiente',
        aeropuertos_tramos_vuelo_aeropuerto_origen_idToaeropuertos: { codigo_iata: codigo(l.aeropuerto_origen_id) },
        aeropuertos_tramos_vuelo_aeropuerto_destino_idToaeropuertos: { codigo_iata: codigo(l.aeropuerto_destino_id) },
        aerolineas: aerolinea(l.aerolinea_id),
        politicas_equipaje: plan(l.plan_equipaje_id),
      })),
    });
  }
  if (slug === 'plan') ownCargada.aerolineas = aerolinea(own.aerolineaId);
  return {
    ...line,
    proveedores: line.proveedor_id ? { id: line.proveedor_id, nombre: PROVEEDORES[line.proveedor_id] } : null,
    [cat.tabla]: ownCargada,
    pasajeros_detalle: people.map((p, i) => {
      const partes = (p.name || '').trim().split(' ');
      const mitad = Math.ceil(partes.length / 2);
      return {
        id: `P${i}`, ...p.extra,
        personas: {
          nombres: partes.slice(0, mitad).join(' '), apellidos: partes.slice(mitad).join(' '),
          documento: p.docNumber || null, tipos_documento: TIPOS_DOC[p.docType] || null,
        },
      };
    }),
  };
}

const ids = { detalleId: 'D1', ownId: 'O1', keepLegIds: true };
function idaYVuelta(slug, form) {
  const cat = CATEGORY_BY_SLUG[slug];
  const rows1 = lineRows(cat, form, ctx, ids);
  const formulario = lineToForm(slug, loadedFromRows(slug, rows1));
  const rows2 = lineRows(cat, formulario, ctx, ids);
  return { rows1, rows2, formulario };
}

const dinero = { ta: 150000, supplierCost: 850000, incluyeIva: true, supplierPaymentMethod: '7' };
const huesped = (name, doc) => ({ name, docType: 'CC', docNumber: doc });
const h = (dia, hora) => `2026-12-${String(dia).padStart(2, '0')}T${hora}:00-05:00`; // como lo emite el DateTimePicker
const tramo = (origin, destination, salida, llegada, extra = {}) => ({
  origin, destination, date: salida, arrivalDate: llegada, flightNumber: 'AV10', ticketNumber: '', airline: 'Avianca', baggagePlan: '', ...extra,
});

const EJEMPLOS = {
  plan: {
    ...dinero, supplier: 'Mayorista Uno', planName: 'Caribe', hotelName: 'Hotel Sol', airline: 'LATAM', flightNumber: 'LA20',
    reservationNumber: 'R1', ticketNumber: 'T1', startDate: h(10, '00:00'), endDate: h(15, '00:00'),
    flightDepartureDate: h(10, '06:00'), flightDepartureArrivalDate: h(10, '08:00'),
    flightReturnDate: h(15, '18:00'), flightReturnArrivalDate: h(15, '20:00'),
    packageRateId: '4', packageId: '5', confirmationNumber: 'C1', packageType: 'own', transportType: 'Aereo',
    adultsCount: 2, childrenCount: 1, observations: 'Con traslados', guests: [huesped('Ana Ruiz', '1234567')],
  },
  ticket: {
    ...dinero, supplier: 'Operador Dos', airline: 'Avianca', flightNumber: 'AV10', flightMode: 'one_way', baggagePlan: 'Avianca - Basic',
    observations: 'Ventana', legs: [tramo('BOG', 'MDE', h(1, '06:40'), h(1, '07:40'))], outboundStops: [], returnStops: [],
    passengers: [
      { ...huesped('Ana Ruiz', '1234567'), esTitular: true, nroReserva: 'ABC123', nroTiquete: '134-1', asientos: [{ tramo: 1, asiento: '12A' }] },
      { ...huesped('Luis Gil', '7654321'), esTitular: false, nroReserva: 'ABC123', nroTiquete: '134-2' },
    ],
  },
  hotel: {
    ...dinero, supplier: 'Mayorista Uno', hotelName: 'Hotel Sol', hotelType: 'finca', destination: 'Santa Marta', reservationNumber: 'H1',
    startDate: h(12, '15:00'), endDate: h(16, '12:00'), observations: 'Vista al mar', guests: [huesped('Ana Ruiz', '1234567')],
  },
  insurance: {
    ...dinero, supplier: 'Mayorista Uno', insuranceType: 'Viaje', coverage: 60000, coverageDays: 10,
    startDate: '2026-12-01', endDate: '2026-12-10', phone: '3001234567', members: [huesped('Ana Ruiz', '1234567')],
  },
  checkin: {
    ...dinero, flightOrReservation: 'ABC123', travelDate: h(1, '06:40'), seat: '12A', baggage: '2', phone: '3001234567',
    specialNeeds: 'Silla de ruedas', passengerName: 'Ana Ruiz', docType: 'CC', docNumber: '1234567',
  },
  migration: {
    ...dinero, requestedDocType: 'ETA', nationality: 'Colombiana', docType: 'Pasaporte', docNumber: 'AB123456',
    passportExpiry: '2030-05-01', destinationCountry: 'Canadá',
  },
  simcard: { ...dinero, destinationCountry: 'España', arrivalDate: h(2, '09:00'), tripDuration: '10', dataPlan: '20GB', simType: 'eSIM', deliveryMethod: 'Correo' },
  car: {
    ...dinero, mainDriver: 'Ana Ruiz', licenseNumber: 'L1', pickupDate: h(2, '10:00'), returnDate: h(9, '10:00'), pickupLocation: 'MIA',
    vehicleCategory: 'SUV', additionalDrivers: 1, insuranceType: 'Total', guaranteeCreditCard: 'Visa 1234',
  },
  finca: {
    ...dinero, fincaName: 'La Esperanza', fincaCity: 'Anapoima', fincaAddress: 'Km 3', responsibleName: 'Ana Ruiz', docNumber: '1234567',
    checkInDate: h(20, '14:00'), checkOutDate: h(23, '11:00'), adultsCount: 4, childrenCount: 2, hasPets: true, petType: 'Perro', observations: 'Piscina',
  },
  tour: {
    ...dinero, selectedTour: 'Ciudad amurallada', preferredDate: h(3, '08:00'), adultsCount: 2, childrenCount: 1, childrenAges: '7',
    guideLanguage: 'Español', needsTransport: true, pickupPoint: 'Hotel', medicalConditions: '', observations: '', phone: '3001234567',
    guests: [huesped('Ana Ruiz', '1234567')],
  },
  cruise: {
    ...dinero, cruiseLine: 'Royal', shipName: 'Wonder', reservationNumber: 'CR1', cabinCategory: 'Balcón', cabinNumber: '8123', nights: 7,
    itinerary: [{ port: 'Miami', date: '2026-12-05' }, { port: 'Cozumel', date: '2026-12-07' }], diningPlan: 'Completo',
    gratuitiesIncluded: true, adultsCount: 2, childrenCount: 0, phone: '3001234567', observations: '', guests: [huesped('Ana Ruiz', '1234567')],
  },
  convention: {
    ...dinero, organization: 'ACME', contactName: 'Ana Ruiz', email: 'ana@example.com', startDate: h(5, '08:00'), endDate: h(6, '18:00'),
    estimatedAttendance: 120, requiredSpace: 'Salón', eventType: 'Congreso', avEquipment: ['Proyector', 'Sonido'], hasCatering: true,
    cateringNotes: 'Vegetariano', venueName: 'Centro', city: 'Cartagena', address: 'Calle 1',
  },
  restaurant: {
    ...dinero, reservationName: 'Ana Ruiz', dateTime: h(5, '19:30'), peopleCount: 4, tablePreference: 'Terraza', menuType: 'Degustación',
    dietaryRestrictions: ['Sin gluten', 'Vegano'], specialOccasion: 'Aniversario', phone: '3001234567',
  },
  visa: {
    ...dinero, fullName: 'Ana Ruiz', nationality: 'Colombiana', docType: 'Pasaporte', docNumber: 'AB123456', passportExpiration: '2030-05-01',
    countryApplying: 'Estados Unidos', visaType: 'B1/B2', estimatedTravelDate: '2027-02-01', email: 'ana@example.com',
  },
  passport: {
    ...dinero, fullName: 'Ana Ruiz', idNumber: '1234567', residenceCity: 'Bogotá', processType: 'Primera vez',
    birthDate: '1990-03-04', estimatedTravelDate: '2027-02-01', phone: '3001234567',
  },
  pet: {
    ...dinero, petName: 'Toby', species: 'Perro', breed: 'Beagle', weight: 12, size: 'pequeño', travelType: 'cabina',
    transportCompany: 'Avianca', travelDate: '2026-12-01', destinationCountry: 'España', medicalConditions: '', observations: '', phone: '3001234567',
  },
};

const fallaEn = (fn) => { try { fn(); return null; } catch (e) { return e; } };
comprobar('hay un ejemplo por cada una de las 16 categorías', Object.keys(EJEMPLOS).length === 16 && Object.keys(EJEMPLOS).every(s => CATEGORY_BY_SLUG?.[s]));
for (const [slug, form] of Object.entries(EJEMPLOS)) {
  const error = fallaEn(() => {
    const { rows1, rows2, formulario } = idaYVuelta(slug, form);
    comprobar(`${slug}: ida y vuelta da las mismas filas`, isDeepStrictEqual(rows1, rows2), JSON.stringify({ rows1, rows2 }).slice(0, 400));
    // Foco 8: el precio sale de la TA; un `total`/`subtotal` en el formulario lo pisaría.
    comprobar(`${slug}: el formulario no trae total ni subtotal`, !('total' in formulario) && !('subtotal' in formulario));
    comprobar(`${slug}: el formulario da el mismo subtotal`, datosFinancieros(formulario).subtotal === rows1.line.subtotal);
  });
  if (error) comprobar(`${slug}: ida y vuelta sin lanzar`, false, error.message);
}

// Spec 060: el tipo de la línea de paquete sale del paquete del catálogo, no del navegador.
{
  const porProveedor = { ...dinero, supplier: 'Mayorista Uno', planName: 'Tarifario', packageId: '9', packageType: 'own', adultsCount: 2, childrenCount: 0, guests: [] };
  const { own } = lineRows(CATEGORY_BY_SLUG.plan, porProveedor, ctx, ids);
  comprobar('plan del catálogo por proveedor: la línea es supplier aunque el navegador diga own', own.tipo_paquete === 'supplier');
  const manual = lineRows(CATEGORY_BY_SLUG.plan, { ...porProveedor, packageId: '', packageType: 'supplier' }, ctx, ids).own;
  comprobar('plan por proveedor sin catálogo: vale el tipo del asistente', manual.tipo_paquete === 'supplier');
  const propio = lineRows(CATEGORY_BY_SLUG.plan, EJEMPLOS.plan, ctx, ids).own;
  comprobar('plan propio sin paquete conocido: own', propio.tipo_paquete === 'own');
  const conVuelos = lineRows(CATEGORY_BY_SLUG.plan, { ...EJEMPLOS.plan, packageId: '9' }, ctx, ids).own;
  comprobar('plan por proveedor: descarta hotel, transporte y sus fechas aunque lleguen',
    conVuelos.tipo_paquete === 'supplier' && conVuelos.nombre_hotel === null && conVuelos.fecha_salida_vuelo === null
      && conVuelos.fecha_regreso_vuelo === null && conVuelos.nro_vuelo === null && conVuelos.aerolineaId === null && conVuelos.fecha_viaje_inicio === null);
  comprobar('plan propio: conserva sus vuelos', propio.fecha_salida_vuelo instanceof Date && propio.nombre_hotel === 'Hotel Sol');
  const { rows1, rows2 } = idaYVuelta('plan', porProveedor);
  comprobar('plan por proveedor: ida y vuelta da las mismas filas', isDeepStrictEqual(rows1, rows2));
  const formulario = lineToForm('plan', loadedFromRows('plan', rows1));
  comprobar('plan por proveedor: el formulario conserva el tipo', formulario.packageType === 'supplier');
}

// Tiquetes: cómo se reparten los tramos entre ida, escalas y regreso.
{
  const error = fallaEn(() => {
    const ida3vuelta1 = {
      ...EJEMPLOS.ticket, flightMode: 'round_trip',
      legs: [tramo('BOG', 'PTY', h(1, '06:00'), h(1, '08:00'))],
      outboundStops: [tramo('PTY', 'MIA', h(1, '09:00'), h(1, '12:00')), tramo('MIA', 'MAD', h(1, '14:00'), h(1, '23:00'))],
      returnLeg: tramo('MAD', 'BOG', h(10, '12:00'), h(10, '18:00')), returnStops: [],
    };
    const { rows1, rows2, formulario } = idaYVuelta('ticket', ida3vuelta1);
    comprobar('round_trip 3+1: ida y vuelta da las mismas filas', isDeepStrictEqual(rows1, rows2));
    comprobar('round_trip 3+1: el regreso es el cuarto tramo', formulario.returnLeg?.id === rows1.legs[3].id && formulario.outboundStops?.length === 2,
      JSON.stringify({ returnLeg: formulario.returnLeg?.id, stops: formulario.outboundStops?.length }));

    const conEscalas = { ...EJEMPLOS.ticket, outboundStops: [tramo('MDE', 'PTY', h(1, '09:00'), h(1, '10:00')), tramo('PTY', 'MIA', h(1, '11:00'), h(1, '14:00'))] };
    const r = idaYVuelta('ticket', conEscalas);
    comprobar('one_way con 2 escalas: ida y vuelta da las mismas filas', isDeepStrictEqual(r.rows1, r.rows2));
    comprobar('one_way con 2 escalas: un tramo en legs y dos en outboundStops', r.formulario.legs.length === 1 && r.formulario.outboundStops.length === 2);
    comprobar('cada tramo lleva su id y su check-in', r.formulario.legs[0].id === r.rows1.legs[0].id && r.formulario.legs[0].checkinStatus === 'pendiente');

    // Spec 076 (D6): sin fechas, el tramo queda sin fecha (no «ahora») y el sentido guardado reparte la ida y el regreso.
    const sinFecha = (o, d) => ({ ...tramo(o, d, '', ''), date: '', time: '', arrivalDate: '', arrivalTime: '' });
    const sinFechas = {
      ...EJEMPLOS.ticket, flightMode: 'round_trip',
      legs: [sinFecha('BOG', 'PTY')], outboundStops: [sinFecha('PTY', 'MAD')],
      returnLeg: sinFecha('MAD', 'MIA'), returnStops: [sinFecha('MIA', 'BOG')],
    };
    const s = idaYVuelta('ticket', sinFechas);
    comprobar('sin fechas: salida y llegada quedan vacías', s.rows1.legs.every(l => l.salida === null && l.llegada === null),
      JSON.stringify(s.rows1.legs.map(l => [l.salida, l.llegada])));
    comprobar('sin fechas: el sentido se guarda (2 de ida, 2 de regreso)', s.rows1.legs.map(l => l.sentido).join() === 'ida,ida,regreso,regreso');
    comprobar('sin fechas: el formulario vuelve con 1+1 de ida y 1+1 de regreso',
      s.formulario.legs.length === 1 && s.formulario.outboundStops.length === 1 && s.formulario.returnLeg?.id === s.rows1.legs[2].id
        && s.formulario.returnStops.length === 1 && s.formulario.legs[0].date === '');
    comprobar('sin fechas: ida y vuelta da las mismas filas', isDeepStrictEqual(s.rows1, s.rows2));
  });
  if (error) comprobar('tiquetes: reparto de tramos sin lanzar', false, error.message);
}

// Sin sentido guardado ni fechas no hay hueco que mirar: la ida es la primera mitad por orden.
{
  const { roundTripDirections } = require('../src/utils/flightDirections');
  const sentidos = (n, extra = () => ({})) => {
    const tramos = Array.from({ length: n }, (_, i) => ({ id: i, orden: i + 1, salida: null, llegada: null, ...extra(i) }));
    const r = roundTripDirections(tramos);
    return tramos.map(t => r[t.id]).join();
  };
  comprobar('sin fechas, 4 tramos: 2 y 2', sentidos(4) === 'ida,ida,regreso,regreso', sentidos(4));
  comprobar('sin fechas, 3 tramos: 2 y 1', sentidos(3) === 'ida,ida,regreso', sentidos(3));
  const conUna = sentidos(4, i => (i === 0 ? { salida: '2027-01-01T10:00:00Z' } : {}));
  comprobar('con fechas incompletas, también por la mitad', conUna === 'ida,ida,regreso,regreso', conUna);
}

// Ventas antiguas o incompletas (foco 1): abrir la corrección no revienta.
{
  const rows = lineRows(CATEGORY_BY_SLUG.ticket, EJEMPLOS.ticket, ctx, ids);
  const loaded = loadedFromRows('ticket', rows);
  loaded.pasajeros_detalle[0].asientos = null; // de antes de la spec 012: `asiento` sin `asientos`
  loaded.pasajeros_detalle[0].asiento = '12A';
  loaded.pasajeros_detalle[1].personas.documento = null; // un pasajero sin documento
  loaded.pasajeros_detalle[1].personas.tipos_documento = null;
  loaded.prod_tiqueteria.tramos_vuelo[0].aerolineas = null; // un tramo sin aerolínea
  let form = null;
  const error = fallaEn(() => { form = lineToForm('ticket', loaded); });
  comprobar('venta antigua: lineToForm no lanza', !error, error?.message);
  const sinDoc = form?.passengers?.find(p => p.name === 'Luis Gil');
  comprobar('pasajero sin documento: docNumber vacío', sinDoc?.docNumber === '' && sinDoc?.docType === '', JSON.stringify(sinDoc));
}

// Los asientos siguen a su tramo (foco 9): quitar el tramo 1 no los corre de tramo.
{
  const error = fallaEn(() => {
    const tres = {
      ...EJEMPLOS.ticket,
      legs: [tramo('BOG', 'MDE', h(1, '06:00'), h(1, '07:00'))],
      outboundStops: [tramo('MDE', 'PTY', h(1, '09:00'), h(1, '10:00')), tramo('PTY', 'MIA', h(1, '11:00'), h(1, '14:00'))],
      passengers: [{ ...EJEMPLOS.ticket.passengers[0], asientos: [{ tramo: 1, asiento: '1A' }, { tramo: 2, asiento: '2B' }, { tramo: 3, asiento: '3C' }] }],
    };
    const rows = lineRows(CATEGORY_BY_SLUG.ticket, tres, ctx, ids);
    const form = lineToForm('ticket', loadedFromRows('ticket', rows));
    comprobar('cada asiento lleva el legId de su tramo', form.passengers[0].asientos.every(a => a.legId === rows.legs[a.tramo - 1].id));
    // Quitar el tramo 1 como lo haría la pantalla: el segundo pasa a ser `legs[0]`.
    const sinPrimero = { ...form, legs: [form.outboundStops[0]], outboundStops: [form.outboundStops[1]] };
    const despues = lineRows(CATEGORY_BY_SLUG.ticket, sinPrimero, ctx, ids);
    const asientos = despues.people[0].extra.asientos;
    comprobar('quitar el tramo 1: quedan dos tramos con orden 1 y 2', despues.legs.map(l => l.orden).join() === '1,2' && despues.legs[0].id === rows.legs[1].id);
    comprobar('quitar el tramo 1: los asientos pasan a los tramos 1 y 2',
      JSON.stringify(asientos) === JSON.stringify([{ tramo: 1, asiento: '2B' }, { tramo: 2, asiento: '3C' }]), JSON.stringify(asientos));
  });
  if (error) comprobar('asientos por tramo sin lanzar', false, error.message);
}

// ── T4: reglas puras de la corrección
{
  const error = fallaEn(() => {
    const { LOCKED_CHECKIN, lockState, lockViolations, planRowViolations, moneyViolations, formDiff } = require('../src/services/saleCorrection/rules');
    comprobar('LOCKED_CHECKIN es realizado y cancelado', LOCKED_CHECKIN.join() === 'realizado,cancelado');
    const clon = (o) => JSON.parse(JSON.stringify(o));
    const campos = (v) => v.map(x => x.field).join();

    // Un tiquete ida y vuelta: tramo 1 de ida, tramo 2 de regreso.
    const idaYRegreso = { ...EJEMPLOS.ticket, flightMode: 'round_trip', returnLeg: tramo('MDE', 'BOG', h(9, '09:00'), h(9, '10:00')), returnStops: [] };
    const cargarTiquete = (estado1) => {
      const loaded = loadedFromRows('ticket', lineRows(CATEGORY_BY_SLUG.ticket, idaYRegreso, ctx, ids));
      loaded.prod_tiqueteria.tramos_vuelo[0].checkin_status = estado1;
      return loaded;
    };
    for (const estado of ['realizado', 'cancelado']) {
      const loaded = cargarTiquete(estado);
      const before = lineToForm('ticket', loaded);
      const lock = lockState('ticket', loaded);
      comprobar(`tramo 1 ${estado}: bloqueado y pasajeros bloqueados`, lock.legIds.length === 1 && lock.legIds[0] === before.legs[0].id && lock.passengersLocked);

      const fecha = clon(before); fecha.legs[0].date = h(2, '06:40');
      const v1 = lockViolations('ticket', before, fecha, lock);
      comprobar(`tramo 1 ${estado}: cambiar su fecha es una violación en legs.0.date`, campos(v1) === 'legs.0.date' && v1[0].message.includes(estado), JSON.stringify(v1));

      const regreso = clon(before); regreso.returnLeg.date = h(10, '09:00');
      comprobar(`tramo 1 ${estado}: cambiar el regreso no es violación`, lockViolations('ticket', before, regreso, lock).length === 0);

      const otroPax = clon(before); otroPax.passengers.push({ ...huesped('Eva Paz', '5555555'), esTitular: false, nroReserva: 'ABC123', nroTiquete: '', asientos: [] });
      comprobar(`tramo 1 ${estado}: agregar un pasajero es violación`, lockViolations('ticket', before, otroPax, lock).length === 1);

      const quitaPax = clon(before); quitaPax.passengers.pop();
      comprobar(`tramo 1 ${estado}: quitar un pasajero es violación`, lockViolations('ticket', before, quitaPax, lock).length === 1);

      const tiquete = clon(before); tiquete.passengers[0].nroTiquete = '134-9';
      comprobar(`tramo 1 ${estado}: cambiar el número de tiquete no es violación`, lockViolations('ticket', before, tiquete, lock).length === 0);

      const sinTramo = clon(before); sinTramo.legs = [];
      comprobar(`tramo 1 ${estado}: quitarlo es violación`, lockViolations('ticket', before, sinTramo, lock).length === 1);
    }

    // Tramo 2 bloqueado: quitar el tramo 1 lo mueve de posición, y eso no es un cambio (foco 9).
    {
      const dos = { ...EJEMPLOS.ticket, outboundStops: [tramo('MDE', 'PTY', h(1, '09:00'), h(1, '10:00'))],
        passengers: [{ ...EJEMPLOS.ticket.passengers[0], asientos: [{ tramo: 1, asiento: '1A' }, { tramo: 2, asiento: '2B' }] }] };
      const loaded = loadedFromRows('ticket', lineRows(CATEGORY_BY_SLUG.ticket, dos, ctx, ids));
      loaded.prod_tiqueteria.tramos_vuelo[1].checkin_status = 'realizado';
      const before = lineToForm('ticket', loaded);
      const lock = lockState('ticket', loaded);
      const sinPrimero = clon(before); sinPrimero.legs = [sinPrimero.outboundStops[0]]; sinPrimero.outboundStops = [];
      comprobar('tramo 2 realizado: quitar el tramo 1 no es violación', lockViolations('ticket', before, sinPrimero, lock).length === 0,
        JSON.stringify(lockViolations('ticket', before, sinPrimero, lock)));
      const asiento = clon(before); asiento.passengers[0].asientos = asiento.passengers[0].asientos.map(a => (a.tramo === 2 ? { ...a, asiento: '9F' } : a));
      comprobar('tramo 2 realizado: cambiar su asiento es violación', lockViolations('ticket', before, asiento, lock).length === 1);
      const asientoLibre = clon(before); asientoLibre.passengers[0].asientos = asientoLibre.passengers[0].asientos.map(a => (a.tramo === 1 ? { ...a, asiento: '9F' } : a));
      comprobar('tramo 2 realizado: cambiar el asiento del tramo 1 no es violación', lockViolations('ticket', before, asientoLibre, lock).length === 0);
      const ajeno = clon(before); ajeno.outboundStops[0].id = 'tramo-de-otra-venta';
      const vAjeno = lockViolations('ticket', before, ajeno, lock);
      comprobar('un tramo con un id ajeno es violación (foco 7)', vAjeno.some(v => v.field === 'outboundStops.0.id'), JSON.stringify(vAjeno));
    }

    // Plan con la ida realizada.
    {
      const loaded = loadedFromRows('plan', lineRows(CATEGORY_BY_SLUG.plan, EJEMPLOS.plan, ctx, ids));
      loaded.prod_planes.checkin_status_ida = 'realizado';
      const before = lineToForm('plan', loaded);
      const lock = lockState('plan', loaded);
      comprobar('plan con la ida realizada: sentido bloqueado', lock.planDirections.join() === 'ida' && lock.passengersLocked);
      const ida = clon(before); ida.flightDepartureDate = h(11, '06:00');
      comprobar('plan: cambiar la fecha de ida es violación', campos(lockViolations('plan', before, ida, lock)) === 'flightDepartureDate');
      const vuelta = clon(before); vuelta.flightReturnDate = h(16, '18:00');
      comprobar('plan: cambiar la fecha de regreso no es violación', lockViolations('plan', before, vuelta, lock).length === 0);
      const huespedes = clon(before); huespedes.guests.push(huesped('Eva Paz', '5555555'));
      comprobar('plan: agregar un huésped es violación', lockViolations('plan', before, huespedes, lock).length === 1);
      // Conserva las fechas pero cambia a un paquete por proveedor: el formulario pasa, la fila guardada las borraría.
      const aProveedor = clon(before); aProveedor.packageId = '9';
      comprobar('plan: cambiar a un paquete por proveedor pasa el formulario', lockViolations('plan', before, aProveedor, lock).length === 0);
      const filaProveedor = lineRows(CATEGORY_BY_SLUG.plan, aProveedor, ctx, ids).own;
      comprobar('plan: pero la fila guardada borraría la ida bloqueada', planRowViolations(loaded.prod_planes, filaProveedor, lock).length === 1);
      const filaIgual = lineRows(CATEGORY_BY_SLUG.plan, clon(before), ctx, ids).own;
      comprobar('plan: sin cambios la fila no altera la ida', planRowViolations(loaded.prod_planes, filaIgual, lock).length === 0);
      const filaVuelta = lineRows(CATEGORY_BY_SLUG.plan, vuelta, ctx, ids).own;
      comprobar('plan: cambiar el regreso no altera la ida en la fila', planRowViolations(loaded.prod_planes, filaVuelta, lock).length === 0);
    }

    // Un servicio sin check-in no tiene nada bloqueado.
    {
      const loaded = loadedFromRows('hotel', lineRows(CATEGORY_BY_SLUG.hotel, EJEMPLOS.hotel, ctx, ids));
      const lock = lockState('hotel', loaded);
      comprobar('hotel: nada bloqueado', lock.legIds.length === 0 && lock.planDirections.length === 0 && !lock.passengersLocked);
    }

    // Dinero, en céntimos (foco 2).
    comprobar('total 99,99 con 100 pagado: una violación', moneyViolations({ total: 99.99, paid: 100, taTotal: 50, grossCommission: 0 }).length === 1);
    comprobar('total igual a lo pagado: ninguna', moneyViolations({ total: 100, paid: 100, taTotal: 50, grossCommission: 0 }).length === 0);
    comprobar('flotantes: 0,1 + 0,2 frente a 0,3 pagado: ninguna', moneyViolations({ total: 0.1 + 0.2, paid: 0.3, taTotal: 1, grossCommission: 0 }).length === 0);
    comprobar('TA 9,99 con comisión 10: una violación', moneyViolations({ total: 100, paid: 0, taTotal: 9.99, grossCommission: 10 }).length === 1);
    comprobar('comisión nula: ninguna', moneyViolations({ total: 100, paid: 0, taTotal: 0, grossCommission: null }).length === 0);

    // Diferencias campo por campo.
    const base = lineToForm('ticket', loadedFromRows('ticket', lineRows(CATEGORY_BY_SLUG.ticket, EJEMPLOS.ticket, ctx, ids)));
    comprobar('formDiff de un objeto consigo mismo: vacío', formDiff(base, clon(base)).length === 0);
    const cambiado = clon(base); cambiado.legs[0].date = h(2, '06:40'); cambiado.ta = 160000;
    const diff = formDiff(base, cambiado);
    comprobar('formDiff: fecha y TA, con antes y después',
      diff.length === 2 && diff.some(d => d.campo === 'legs.0.date' && d.antes === base.legs[0].date && d.despues === h(2, '06:40'))
        && diff.some(d => d.campo === 'ta' && d.antes === 150000 && d.despues === 160000), JSON.stringify(diff));
    const ruido = clon(base); ruido.lineId = 'otro'; ruido.legs[0].checkinStatus = 'realizado'; delete ruido.legs[0].id;
    ruido.passengers[0].asientos[0].legId = 'y'; ruido.observations = base.observations;
    comprobar('formDiff ignora lineId, checkinStatus y legId; un tramo sin id se empareja por su lugar', formDiff(base, ruido).length === 0, JSON.stringify(formDiff(base, ruido)));
    const vacios = clon(base); vacios.flightNumber = base.flightNumber; vacios.ticketNumber = null;
    comprobar("formDiff: null, undefined y '' son lo mismo", formDiff({ ...base, ticketNumber: '' }, vacios).length === 0);
    // Spec 048: el tramo trae día y hora por separado; cambiar solo la hora es un cambio de `legs.0.time`.
    comprobar('lineToForm: el tramo trae día y hora por separado', base.legs[0].date === '2026-12-01' && base.legs[0].time === '06:40',
      JSON.stringify(base.legs[0]));
    const otraHora = clon(base); otraHora.legs[0].time = '07:15';
    const dHora = formDiff(base, otraHora);
    comprobar('formDiff: cambiar solo la hora es un cambio en legs.0.time', dHora.length === 1 && dHora[0].campo === 'legs.0.time', JSON.stringify(dHora));
    const otroPax = clon(base); otroPax.passengers.push({ ...huesped('Eva Paz', '5555555') });
    const dPax = formDiff(base, otroPax);
    comprobar('formDiff: un pasajero agregado es una entrada', dPax.length === 1 && dPax[0].campo === 'passengers.2' && dPax[0].antes === null, JSON.stringify(dPax));

    // Pasajeros por documento, tramos por id y asientos por su tramo; con el contexto para leer el historial.
    const conEscala = { ...EJEMPLOS.ticket, outboundStops: [tramo('MDE', 'PTY', h(1, '09:00'), h(1, '10:00'))],
      passengers: EJEMPLOS.ticket.passengers.map((p, i) => ({ ...p, asientos: [{ tramo: 1, asiento: `1${'AB'[i]}` }, { tramo: 2, asiento: `2${'AB'[i]}` }] })) };
    const base2 = lineToForm('ticket', loadedFromRows('ticket', lineRows(CATEGORY_BY_SLUG.ticket, conEscala, ctx, ids)));
    const ana = base2.passengers.findIndex(p => p.name === 'Ana Ruiz');
    const luis = base2.passengers.findIndex(p => p.name === 'Luis Gil');

    const delante = clon(base2); delante.passengers.splice(0, 0, { ...huesped('Alberto Paz', '5555555'), esTitular: false, nroReserva: 'ABC123', nroTiquete: '', asientos: [] });
    const dDelante = formDiff(base2, delante);
    comprobar('formDiff: un pasajero agregado delante no cambia a los demás', dDelante.length === 1 && dDelante[0].campo === 'passengers.0' && dDelante[0].antes === null, JSON.stringify(dDelante));

    const asiento = clon(base2); asiento.passengers[ana].asientos.find(s => s.tramo === 2).asiento = '3C';
    const dAsiento = formDiff(base2, asiento);
    comprobar('formDiff: asiento cambiado con pasajero y ruta del tramo',
      dAsiento.length === 1 && dAsiento[0].antes === '2A' && dAsiento[0].despues === '3C'
        && dAsiento[0].contexto?.pasajero === 'Ana Ruiz' && dAsiento[0].contexto?.tramo === 'MDE → PTY', JSON.stringify(dAsiento));

    const sinPrimero = clon(base2); sinPrimero.passengers[ana].asientos = sinPrimero.passengers[ana].asientos.filter(s => s.tramo === 2);
    const dSinPrimero = formDiff(base2, sinPrimero);
    comprobar('formDiff: quitar el asiento del tramo 1 no toca el del tramo 2',
      dSinPrimero.length === 1 && dSinPrimero[0].antes === '1A' && dSinPrimero[0].despues === null && dSinPrimero[0].contexto?.tramo === 'BOG → MDE', JSON.stringify(dSinPrimero));

    const sinTramo1 = clon(base2); sinTramo1.legs = [];
    for (const p of sinTramo1.passengers) p.asientos = p.asientos.filter(s => s.legId === base2.outboundStops[0].id).map(s => ({ ...s, tramo: 1 }));
    const dSinTramo1 = formDiff(base2, sinTramo1);
    comprobar('formDiff: quitar el tramo 1 no cambia los asientos del tramo que se corre',
      !dSinTramo1.some(c => c.contexto?.tramo === 'MDE → PTY') && dSinTramo1.some(c => c.campo === 'legs.0' && c.despues === null), JSON.stringify(dSinTramo1));

    const tiq = clon(base2); tiq.passengers[luis].nroTiquete = '134-9'; tiq.outboundStops[0].flightNumber = 'AV99';
    const dTiq = formDiff(base2, tiq);
    comprobar('formDiff: el contexto lleva el nombre del pasajero y la ruta del tramo',
      dTiq.some(c => c.campo.endsWith('nroTiquete') && c.contexto?.pasajero === 'Luis Gil')
        && dTiq.some(c => c.campo === 'outboundStops.0.flightNumber' && c.contexto?.tramo === 'MDE → PTY'), JSON.stringify(dTiq));
    comprobar('formDiff: sin contexto en un campo del servicio', diff.every(c => c.campo !== 'ta' || !c.contexto));

    // Por el camino de `correctLine`: lo guardado se vuelve a leer con `lineToForm`, que reparte los tramos otra vez.
    const guardar = (form) => lineToForm('ticket', loadedFromRows('ticket', lineRows(CATEGORY_BY_SLUG.ticket, form, ctx, ids)));
    const sinPrimeroReal = clon(base2);
    sinPrimeroReal.legs = sinPrimeroReal.outboundStops; sinPrimeroReal.outboundStops = [];
    for (const p of sinPrimeroReal.passengers) p.asientos = p.asientos.filter(x => x.legId === base2.outboundStops[0].id);
    const dQuitado = formDiff(base2, guardar(sinPrimeroReal));
    comprobar('formDiff real: quitar el primer tramo es una baja, y el que pasa a legs no se agrega ni se quita',
      dQuitado.filter(c => c.campo.match(/^(legs|outboundStops)\.\d+$/)).length === 1
        && dQuitado.some(c => c.campo === 'legs.0' && c.despues === null && c.contexto?.tramo === 'BOG → MDE')
        && !dQuitado.some(c => c.contexto?.tramo === 'MDE → PTY'), JSON.stringify(dQuitado));

    const reemplazo = clon(base2);
    reemplazo.outboundStops = [tramo('MDE', 'MIA', h(1, '11:00'), h(1, '15:00'))];
    for (const p of reemplazo.passengers) p.asientos = p.asientos.map(x => (x.legId === base2.outboundStops[0].id ? { tramo: 2, asiento: '3C' } : x));
    const dReemplazo = formDiff(base2, guardar(reemplazo));
    const deAna = dReemplazo.filter(c => c.contexto?.pasajero === 'Ana Ruiz');
    comprobar('formDiff real: reemplazar un tramo es baja y alta, no un cambio del mismo',
      dReemplazo.some(c => c.campo === 'outboundStops.0' && c.antes === null && c.contexto?.tramo === 'MDE → MIA')
        && dReemplazo.some(c => c.campo === 'outboundStops.0' && c.despues === null && c.contexto?.tramo === 'MDE → PTY')
        && !dReemplazo.some(c => c.campo.startsWith('outboundStops.0.')), JSON.stringify(dReemplazo));
    comprobar('formDiff real: el asiento viejo se quita de su tramo y el nuevo se agrega en el otro',
      deAna.length === 2 && deAna.some(c => c.antes === '2A' && c.despues === null && c.contexto.tramo === 'MDE → PTY')
        && deAna.some(c => c.antes === null && c.despues === '3C' && c.contexto.tramo === 'MDE → MIA'), JSON.stringify(deAna));

    comprobar('formDiff real: guardar sin cambios no deja entradas', formDiff(base2, guardar(clon(base2))).length === 0, JSON.stringify(formDiff(base2, guardar(clon(base2)))));
  });
  if (error) comprobar('reglas de la corrección sin lanzar', false, error.message);
}

// La aerolínea por su nombre: la exacta antes que una que la contenga (spec 045).
{
  const { rowsContext } = saleProducts;
  const c = rowsContext({ aerolineas: [{ id: 1, nombre: 'Avianca Express' }, { id: 2, nombre: 'Avianca' }], aeropuertos: new Map(), proveedores: [] }, {});
  comprobar('aerolínea: «Avianca» es Avianca, no Avianca Express', c.aerolineaId('avianca') === 2, String(c.aerolineaId('avianca')));
  comprobar('aerolínea: sin exacta, la que la contiene', c.aerolineaId('Express') === 1);
  comprobar('aerolínea: vacía es null', c.aerolineaId('') === null);
}

// Spec 048: un momento en el formato nuevo (día + hora) guarda lo mismo que en el anterior (un instante con zona).
{
  const hotelNuevo = { ...EJEMPLOS.hotel, startDate: '2026-12-12', startTime: '15:00', endDate: '2026-12-16', endTime: '12:00' };
  const viejo = lineRows(CATEGORY_BY_SLUG.hotel, EJEMPLOS.hotel, ctx, ids);
  const nuevo = lineRows(CATEGORY_BY_SLUG.hotel, hotelNuevo, ctx, ids);
  comprobar('hotel: día + hora guarda lo mismo que el instante anterior', isDeepStrictEqual(viejo.own, nuevo.own), JSON.stringify([viejo.own.fecha_entrada, nuevo.own.fecha_entrada]));
  const restNuevo = { ...EJEMPLOS.restaurant, dateTime: undefined, date: '2026-12-05', time: '19:30' };
  comprobar('restaurante: date + time guarda lo mismo que dateTime',
    lineRows(CATEGORY_BY_SLUG.restaurant, restNuevo, ctx, ids).own.fecha_hora_reserva.getTime()
      === lineRows(CATEGORY_BY_SLUG.restaurant, EJEMPLOS.restaurant, ctx, ids).own.fecha_hora_reserva.getTime());
  const formHotel = lineToForm('hotel', loadedFromRows('hotel', nuevo));
  comprobar('lineToForm: el hotel sale con día y hora por separado',
    formHotel.startDate === '2026-12-12' && formHotel.startTime === '15:00' && formHotel.endTime === '12:00', JSON.stringify(formHotel));
  const formSeguro = lineToForm('insurance', loadedFromRows('insurance', lineRows(CATEGORY_BY_SLUG.insurance, EJEMPLOS.insurance, ctx, ids)));
  comprobar('lineToForm: un día sin hora no trae hora', formSeguro.startDate === '2026-12-01' && !('startTime' in formSeguro), JSON.stringify(formSeguro));
}

// `escribirProductos` (la creación) escribe con `lineRows`: lo guardado es lo que ella da, salvo los ids.
(async () => {
  const body = {};
  for (const [slug, form] of Object.entries(EJEMPLOS)) body[CATEGORY_BY_SLUG[slug].campo] = [JSON.parse(JSON.stringify(form))];
  body.ticketData.push({ ...JSON.parse(JSON.stringify(EJEMPLOS.ticket)), flightMode: 'round_trip',
    returnLeg: tramo('MDE', 'BOG', h(9, '09:00'), h(9, '10:00')), returnStops: [] });
  body.hotelData.push({ ...JSON.parse(JSON.stringify(EJEMPLOS.hotel)), linkedToPlanIndex: 0 });
  const escrito = {};
  const tx = new Proxy({}, { get: (_, t) => ({
    createMany: async ({ data }) => { (escrito[t] ||= []).push(...data); },
    findMany: async ({ where }) => where.documento.in.map((d, i) => ({ id: 900 + i, documento: d })),
    createManyAndReturn: async ({ data }) => data.map((_, i) => ({ id: 950 + i })),
  }) });
  const catalogos = {
    aeropuertos: new Map(Object.entries(AEROPUERTOS)),
    aerolineas: Object.entries(AEROLINEAS).map(([id, nombre]) => ({ id: Number(id), nombre })),
    proveedores: Object.entries(PROVEEDORES).map(([id, nombre]) => ({ id: Number(id), nombre })),
    personas: new Map(),
  };
  const error = await (async () => {
    try {
      await saleProducts.escribirProductos(tx, {
        ventaId: 99, body: JSON.parse(JSON.stringify(body)), catalogos, tarjetaDe: ctx.tarjetaDe,
        planEquipajeId: ctx.planEquipajeId, tipoDocumento: (v) => TIPOS_DOC[v] || null,
      });
      return null;
    } catch (e) { return e; }
  })();
  comprobar('escribirProductos con las 16 categorías no lanza', !error, error?.message);
  if (!error) {
    // `creado_at` solo lo pone `escribirProductos` (el orden estable de las líneas): se comprueba aparte, abajo.
    const sinIds = ({ id, detalle_venta_id, prod_tiqueteria_id, venta_id, parentDetalleId, creado_at, ...resto }) => resto;
    const lineas = escrito.detalle_venta;
    let coinciden = true;
    for (const linea of lineas) {
      const cat = CATEGORY_BY_SLUG[linea.categoria];
      const hermanas = lineas.filter(l => l.categoria === linea.categoria);
      const item = body[cat.campo][hermanas.indexOf(linea)];
      const own = escrito[cat.tabla].find(f => f.detalle_venta_id === linea.id);
      const rows = lineRows(cat, item, ctx, { detalleId: linea.id, ownId: own.id });
      const legs = (escrito.tramos_vuelo || []).filter(t => t.prod_tiqueteria_id === own.id);
      if (!isDeepStrictEqual(sinIds(linea), sinIds(rows.line)) || !isDeepStrictEqual(sinIds(own), sinIds(rows.own))
        || !isDeepStrictEqual(legs.map(sinIds), rows.legs.map(sinIds))) {
        coinciden = false;
        console.log(`    distinto en ${linea.categoria}`);
      }
    }
    comprobar('escribirProductos guarda lo mismo que lineRows en cada línea', coinciden && lineas.length === 18);
    const plan = lineas.find(l => l.categoria === 'plan');
    const hijo = lineas.filter(l => l.categoria === 'hotel')[1];
    comprobar('el hotel hijo cuelga del plan', hijo?.parentDetalleId === plan?.id);

    // Todas las líneas nacen en la misma transacción: sin un `creado_at` propio empatan y `loadLineBalances` (creado_at,
    // categoría, id) caía en el UUID, al azar. Orden esperado: las categorías como en el enum y, dentro de cada una,
    // como llegaron en el formulario.
    const rango = new Map(Object.values(require('@prisma/client').ProductCategory).map((c, i) => [c, i]));
    const porPosicion = (l) => lineas.filter(o => o.categoria === l.categoria).indexOf(l);
    const esperado = [...lineas].sort((a, b) => rango.get(a.categoria) - rango.get(b.categoria) || porPosicion(a) - porPosicion(b));
    const porFecha = [...lineas].sort((a, b) => a.creado_at - b.creado_at);
    comprobar('cada línea lleva su propio creado_at, sin empates', new Set(lineas.map(l => l.creado_at?.getTime())).size === lineas.length);
    comprobar('por creado_at: categorías en el orden del enum y, dentro de cada una, en el del formulario',
      porFecha.every((l, i) => l === esperado[i]), porFecha.map(l => l.categoria).join(','));
  }
  console.log(fallos === 0 ? `\nTodo en orden (${total} comprobaciones).\n` : `\n${fallos} de ${total} comprobación(es) en rojo.\n`);
  process.exit(fallos === 0 ? 0 : 1);
})();
