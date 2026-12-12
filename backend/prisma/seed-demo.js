/**
 * Datos de demostración para la base local: tres agencias con usuarios, clientes, responsables, comisionistas,
 * ventas de las 16 categorías en todos los estados de cobro, cotizaciones, una liquidación (con su medio de pago) y el
 * catálogo de Paquetes (propios y uno "Por proveedor" con su documento PDF). Sin datos reales.
 *
 * Todo pasa por los mismos servicios que la API (`companiesService.create`, `createUser`, `createClient`,
 * `createResponsable`, `createAgent`, `createSale`, `registerPayment`, `updateReviewStatus`, `voidSale`,
 * `createQuote`, `sendQuote`, `respondQuote`, `createSettlement`), así que los datos cumplen las mismas reglas
 * que en pantalla. Solo la fecha de las ventas se reparte a mano en los últimos tres meses, para que el
 * dashboard y los filtros por fecha tengan algo que mostrar.
 *
 * Solo corre contra el docker-compose. Idempotente: usuarios por correo, personas por documento, ventas y
 * cotizaciones por la marca `[seed-demo:<clave>]` en sus observaciones. Repetirlo completa lo que falte.
 * `pnpm db:seed:demo` (después de `pnpm local:preparar`).
 */
require('dotenv').config();
const { assertLocal } = require('../scripts/localOnly');
const { PrismaClient } = require('@prisma/client');
const prisma = require('../src/config/db');
const { conEmpresa, sinEmpresa } = require('../src/config/tenant');
const companiesService = require('../src/services/companies.service');
const usersService = require('../src/services/users.service');
const clientsService = require('../src/services/clients.service');
const responsablesService = require('../src/services/responsables.service');
const commissionsService = require('../src/services/commissions.service');
const salesService = require('../src/services/sales.service');
const { registerSplitPayment } = require('./seedPayments');
const quotesService = require('../src/services/quotes.service');
const configService = require('../src/services/config.service');
const PdfPrinter = require('pdfmake');
const vfsFonts = require('pdfmake/build/vfs_fonts.js');
const { createUserSchema } = require('../src/schemas/users.schema');
const { createClientSchema } = require('../src/schemas/clients.schema');
const { createResponsableSchema } = require('../src/schemas/responsables.schema');
const { createAgentSchema } = require('../src/schemas/commissions.schema');
const { createSaleSchema } = require('../src/schemas/sales.schema');
const { createQuoteSchema } = require('../src/schemas/quotes.schema');

const PASSWORD = 'Local-nexus-1!';

// Las dos primeras las crea `seed-local.js`; la tercera es nueva. `base` separa los documentos de cada una.
const AGENCIES = [
  { slug: 'nexus-casa', name: 'Nexus Casa', domain: 'casa.local', base: 1046100 },
  { slug: 'agencia-demo', name: 'Agencia Demo', domain: 'demo.local', base: 1046200 },
  { slug: 'viajes-andinos', name: 'Viajes Andinos', domain: 'andinos.local', base: 1046300 },
];

const CLIENTS = [
  ['Carolina', 'Pérez', ['Cartagena', 'San Andrés']],
  ['Andrés', 'Gómez', ['Santa Marta']],
  ['Valentina', 'Rojas', ['Medellín', 'Miami']],
  ['Santiago', 'Torres', ['Cancún']],
  ['Daniela', 'Castro', ['Barranquilla', 'Cartagena']],
  ['Julián', 'Morales', ['Eje Cafetero']],
];

// Fechas futuras con hora de Bogotá, como las manda el `DateTimePicker`; los días sueltos, como el `DatePicker`.
const at = (month, day, time) => `2027-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T${time}:00-05:00`;
const day = (month, d) => `2027-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const leg = (origin, destination, departure, arrival, flightNumber) => ({
  origin, destination, date: departure, arrivalDate: arrival, flightNumber, airline: 'Avianca', baggagePlan: '',
});
const guest = (name, docNumber) => ({ name, docType: 'CC', docNumber: String(docNumber) });

/** Las ventas de cada agencia: categorías, estado de cobro y cuántos días atrás se hicieron. */
function salesFor(doc, c) {
  return [
    {
      key: 'hotel-seguro', label: 'Hotel + asistencia médica, a crédito', client: 0, daysAgo: 80,
      products: {
        hotelData: [{ supplier: 'Mayorista Uno', hotelName: 'Hotel Caribe', hotelType: 'hotel', destination: 'Cartagena', reservationNumber: 'HC1001',
          startDate: at(2, 10, '15:00'), endDate: at(2, 14, '12:00'), supplierCost: 900000, ta: 150000, guests: [guest(c[0], doc(0))] }],
        insuranceData: [{ insuranceType: 'Viaje nacional', coverage: 30000, coverageDays: 5, startDate: day(2, 10), endDate: day(2, 14),
          supplierCost: 80000, ta: 20000, members: [guest(c[0], doc(0))] }],
      },
    },
    {
      key: 'tiquete-escala', label: 'Tiquete con escala y 2 pasajeros, abonado, con comisión', client: 1, daysAgo: 65,
      advisor: 'asesor', commission: { agent: 0, amount: 40000 }, pay: 300000,
      products: {
        ticketData: [{ supplier: 'Avianca', airline: 'Avianca', flightMode: 'one_way', supplierCost: 700000, ta: 120000, observations: 'Ventana',
          legs: [leg('BOG', 'MDE', at(3, 2, '06:00'), at(3, 2, '07:00'), 'AV101')],
          outboundStops: [leg('MDE', 'SMR', at(3, 2, '09:00'), at(3, 2, '10:20'), 'AV102')],
          passengers: [
            { ...guest(c[1], doc(1)), esTitular: true, nroReserva: 'AVX123', nroTiquete: '1340000001', asientos: [{ tramo: 1, asiento: '3A' }, { tramo: 2, asiento: '4A' }] },
            { ...guest('Laura Gómez', doc(10)), esTitular: false, nroReserva: 'AVX123', nroTiquete: '1340000002', asientos: [{ tramo: 1, asiento: '3B' }] },
          ] }],
      },
    },
    {
      key: 'paquete', label: 'Paquete con hotel y tour incluidos, pagado y revisado, con comisión', client: 2, daysAgo: 50,
      commission: { agent: 1, amount: 60000 }, pay: 'total', review: true,
      products: {
        planData: [{ supplier: 'Mayorista Uno', planName: 'Caribe todo incluido', hotelName: 'Decameron San Andrés', airline: 'LATAM',
          startDate: at(4, 5, '00:00'), endDate: at(4, 10, '00:00'), flightDepartureDate: at(4, 5, '06:30'), flightDepartureArrivalDate: at(4, 5, '08:45'),
          flightReturnDate: at(4, 10, '18:00'), flightReturnArrivalDate: at(4, 10, '20:10'), adultsCount: 2, childrenCount: 0,
          supplierCost: 2500000, ta: 400000, guests: [guest(c[2], doc(2)), guest('Pablo Rojas', doc(11))] }],
        hotelData: [{ hotelName: 'Decameron San Andrés', destination: 'San Andrés', startDate: at(4, 5, '15:00'), endDate: at(4, 10, '12:00'),
          supplierCost: 1000, ta: 0, linkedToPlanIndex: 0 }],
        tourData: [{ selectedTour: 'Vuelta a la isla', preferredDate: at(4, 7, '09:00'), adultsCount: 2, supplierCost: 1000, ta: 0, linkedToPlanIndex: 0 }],
      },
    },
    {
      key: 'crucero', label: 'Crucero por el Caribe, pagado', client: 3, daysAgo: 40, pay: 'total',
      products: {
        cruiseData: [{ cruiseLine: 'Royal Caribbean', shipName: 'Wonder of the Seas', reservationNumber: 'RC777', cabinCategory: 'Balcón', nights: 7,
          itinerary: [{ port: 'Miami', date: day(5, 3) }, { port: 'Cozumel', date: day(5, 5) }, { port: 'Miami', date: day(5, 10) }],
          adultsCount: 2, supplierCost: 6000000, ta: 900000, guests: [guest(c[3], doc(3))] }],
      },
    },
    {
      key: 'auto-sim', label: 'Renta de auto + SIM card, abonado', client: 4, daysAgo: 30, advisor: 'freelancer', pay: 100000,
      products: {
        carRentalData: [{ mainDriver: c[4], licenseNumber: 'LIC4455', pickupDate: at(5, 20, '10:00'), returnDate: at(5, 25, '10:00'),
          pickupLocation: 'Aeropuerto de Barranquilla', vehicleCategory: 'SUV', supplierCost: 450000, ta: 90000 }],
        simCardData: [{ destinationCountry: 'Estados Unidos', arrivalDate: at(5, 20, '09:00'), tripDuration: '10', dataPlan: '20 GB', simType: 'eSIM',
          supplierCost: 60000, ta: 30000 }],
      },
    },
    {
      key: 'restaurante-tour', label: 'Restaurante con IVA + tour sin IVA, a crédito', client: 5, daysAgo: 20,
      products: {
        restaurantData: [{ reservationName: c[5], dateTime: at(6, 1, '20:00'), peopleCount: 4, tablePreference: 'Terraza', supplierCost: 200000, ta: 50000 }],
        tourData: [{ selectedTour: 'Ruta del café', preferredDate: at(6, 2, '08:00'), adultsCount: 2, guideLanguage: 'Español',
          supplierCost: 180000, ta: 40000, incluyeIva: false, guests: [guest(c[5], doc(5))] }],
      },
    },
    {
      key: 'tramites', label: 'Visa + pasaporte + trámite migratorio, pagado', client: 0, daysAgo: 12, advisor: 'asesor', pay: 'total',
      products: {
        visaData: [{ fullName: c[0], nationality: 'Colombiana', docType: 'Pasaporte', docNumber: 'PA123456', passportExpiration: day(12, 1),
          countryApplying: 'Estados Unidos', visaType: 'B1/B2', estimatedTravelDate: day(9, 1), supplierCost: 700000, ta: 150000 }],
        passportData: [{ fullName: c[0], idNumber: String(doc(0)), residenceCity: 'Bogotá', processType: 'Primera vez', birthDate: '1990-05-14',
          estimatedTravelDate: day(9, 1), supplierCost: 250000, ta: 50000 }],
        migrationData: [{ requestedDocType: 'ETA', nationality: 'Colombiana', docType: 'Pasaporte', docNumber: 'PA123456', passportExpiry: day(12, 1),
          destinationCountry: 'Canadá', supplierCost: 100000, ta: 30000 }],
      },
    },
    {
      key: 'finca-mascota', label: 'Finca + transporte de mascota, anulada', client: 1, daysAgo: 8, void: true,
      products: {
        fincaData: [{ fincaName: 'La Esperanza', fincaCity: 'Anapoima', responsibleName: c[1], docNumber: String(doc(1)),
          checkInDate: at(7, 10, '14:00'), checkOutDate: at(7, 13, '11:00'), adultsCount: 6, hasPets: true, petType: 'Perro', supplierCost: 1200000, ta: 200000 }],
        petServiceData: [{ petName: 'Toby', species: 'Perro', breed: 'Beagle', weight: 12, size: 'pequeño', travelType: 'cabina', transportCompany: 'Avianca',
          travelDate: day(7, 10), destinationCountry: 'Colombia', supplierCost: 300000, ta: 60000 }],
      },
    },
    {
      key: 'checkin-evento', label: 'Check-in + convención, abonado', client: 2, daysAgo: 2, pay: 150000,
      products: {
        checkInData: [{ flightOrReservation: 'AVX999', travelDate: at(8, 1, '07:00'), seat: '12C', baggage: '1', passengerName: c[2], docType: 'CC',
          docNumber: String(doc(2)), supplierCost: 20000, ta: 15000 }],
        conventionData: [{ organization: 'Congreso Médico', contactName: c[2], startDate: at(8, 2, '08:00'), endDate: at(8, 4, '18:00'),
          estimatedAttendance: 150, eventType: 'Congreso', avEquipment: ['Proyector', 'Sonido'], hasCatering: true, city: 'Cartagena',
          supplierCost: 3000000, ta: 500000 }],
      },
    },
  ];
}

/**
 * El catálogo de Paquetes (Configuración), con la forma que manda su formulario: tres "Propio" (hotel, vuelo o no,
 * tarifas, asistencia médica) y uno "Por proveedor", cuyo detalle vive en un documento PDF del proveedor.
 */
const PACKAGES = [
  {
    name: 'Cartagena todo incluido', destination: 'Cartagena', nights: 4,
    includedServices: 'Tiquete aéreo ida y regreso\nTraslados aeropuerto - hotel - aeropuerto\nAlojamiento todo incluido\nTarjeta de asistencia médica',
    notIncluded: 'Impuestos hoteleros locales\nGastos personales\nTours no especificados',
    accommodation: { hotel: 'Decameron Cartagena', supplier: 'Decameron', hotelType: 'resort', mealPlan: 'todo_incluido' },
    flight: {
      airline: 'Avianca', route: 'BOG - CTG - BOG', transportType: 'Aereo', flightMode: 'round_trip',
      legs: [{ origin: 'BOG', destination: 'CTG', flightNumber: 'AV9540', seat: '' }],
      returnLeg: { origin: 'CTG', destination: 'BOG', flightNumber: 'AV9541', seat: '' },
    },
    rates: { supplierCost: 2800000, ta: 450000, incluyeIva: true },
    medicalAssistance: { amountUsd: 30000, coverageDays: 5 },
  },
  {
    name: 'San Andrés en familia', destination: 'San Andrés', nights: 5,
    includedServices: 'Tiquete aéreo ida y regreso\nAlojamiento con desayuno y cena\nVuelta a la isla',
    notIncluded: 'Tarjeta de turismo de San Andrés\nAlmuerzos',
    accommodation: { hotel: 'GHL Relax Hotel Sunrise', supplier: 'GHL Hoteles', hotelType: 'hotel', mealPlan: 'media_pension' },
    flight: {
      airline: 'LATAM', route: 'BOG - ADZ - BOG', transportType: 'Aereo', flightMode: 'round_trip',
      legs: [{ origin: 'BOG', destination: 'ADZ', flightNumber: 'LA4120', seat: '' }],
      returnLeg: { origin: 'ADZ', destination: 'BOG', flightNumber: 'LA4121', seat: '' },
    },
    rates: { supplierCost: 3400000, ta: 520000, incluyeIva: true },
    medicalAssistance: { amountUsd: 20000, coverageDays: 6 },
  },
  {
    name: 'Eje Cafetero en finca', destination: 'Eje Cafetero', nights: 3,
    includedServices: 'Alojamiento en finca cafetera con desayuno\nRecorrido por el proceso del café\nEntrada al Parque del Café',
    notIncluded: 'Transporte hasta la finca\nAlmuerzos y cenas',
    accommodation: { hotel: 'Finca Hotel La Cabaña', supplier: 'Estelar', hotelType: 'fincas', mealPlan: 'solo_desayuno' },
    rates: { supplierCost: 1200000, ta: 260000, incluyeIva: false },
  },
  {
    name: 'Cancún con Decameron (por proveedor)', destination: 'Cancún', origin: 'supplier',
    document: { supplier: 'Decameron', name: 'Ficha Cancún 7 noches' },
    rates: { supplierCost: 5600000, ta: 900000, incluyeIva: true },
  },
];

// El documento del paquete "Por proveedor": un PDF real (lo abre la pantalla y lo adjunta el correo de la cotización).
const vfs = (vfsFonts.pdfMake && vfsFonts.pdfMake.vfs) || vfsFonts.vfs || vfsFonts;
const font = (file) => Buffer.from(vfs[file], 'base64');
const printer = new PdfPrinter({ Roboto: { normal: font('Roboto-Regular.ttf'), bold: font('Roboto-Medium.ttf'), italics: font('Roboto-Italic.ttf'), bolditalics: font('Roboto-MediumItalic.ttf') } });
function demoPdf(title, lines) {
  return new Promise((resolve, reject) => {
    const pdf = printer.createPdfKitDocument({ defaultStyle: { font: 'Roboto' }, content: [{ text: title, bold: true, fontSize: 18, margin: [0, 0, 0, 12] }, ...lines.map(text => ({ text, margin: [0, 0, 0, 6] }))] });
    const parts = [];
    pdf.on('data', (p) => parts.push(p));
    pdf.on('end', () => resolve(Buffer.concat(parts)));
    pdf.on('error', reject);
    pdf.end();
  });
}

const QUOTES = [
  { key: 'q-borrador', name: 'Cartagena para 2 (borrador)', client: 3, status: 'borrador',
    products: { hotelData: [{ hotelName: 'Hotel Caribe', destination: 'Cartagena', supplierCost: 900000, ta: 150000 }] } },
  { key: 'q-enviada', name: 'San Andrés en familia (enviada)', client: 4, status: 'enviada',
    products: { planData: [{ planName: 'San Andrés 5 noches', supplierCost: 3000000, ta: 450000 }] } },
  { key: 'q-aceptada', name: 'Medellín de negocios (aceptada)', client: 5, status: 'aceptada',
    products: { hotelData: [{ hotelName: 'Hotel Poblado', destination: 'Medellín', supplierCost: 500000, ta: 90000 }] } },
];

async function ensureAgency(admin, { slug, name, domain }) {
  if (!await admin.empresas.findFirst({ where: { slug } })) {
    await sinEmpresa(() => companiesService.create({
      slug, nombre: name, admin: { firstName: 'Admin', lastName: name, email: `admin@${domain}`, password: PASSWORD },
    }), { esSuperadmin: true });
    console.log(`  agencia creada: ${name}`);
  }
  return admin.empresas.findFirst({ where: { slug } });
}

async function seedAgency(admin, agency, cfg) {
  const adminUser = await admin.usuarios.findFirst({ where: { email: `admin@${cfg.domain}`, empresa_id: agency.id }, include: { personas: true } });
  if (!adminUser) throw new Error(`Falta admin@${cfg.domain} en ${cfg.slug}`);
  const fullName = (u) => `${u.personas?.nombres || ''} ${u.personas?.apellidos || ''}`.trim();
  const scope = { permissionScope: 'all', viewScope: 'all', suplantando: false, user: { ...adminUser, role: 'admin', nombre: fullName(adminUser) } };
  const doc = (i) => cfg.base + i;
  const names = CLIENTS.map(([first, last]) => `${first} ${last}`);
  const counts = { users: 0, clients: 0, responsables: 0, agents: 0, sales: 0, quotes: 0, packages: 0 };

  await conEmpresa(agency.id, async () => {
    // Un asesor y un freelancer: el plan base admite cuatro usuarios activos, con el admin.
    const users = {};
    for (const [role, first] of [['asesor', 'Sofía'], ['freelancer', 'Mateo']]) {
      const email = `${role}@${cfg.domain}`;
      let user = await prisma.usuarios.findFirst({ where: { email } });
      if (!user) {
        try {
          await usersService.createUser(createUserSchema.parse({
            firstName: first, lastName: role === 'asesor' ? 'Asesora' : 'Freelancer', email, password: PASSWORD, role,
            docType: 'CC', docNumber: String(doc(role === 'asesor' ? 50 : 51)), phone: '3001112233',
          }), { id: adminUser.id, role: 'admin', email: adminUser.email, suplantando: false });
          user = await prisma.usuarios.findFirst({ where: { email } });
          counts.users++;
        } catch (err) {
          // El límite de usuarios del plan no se salta: se usa uno activo de ese rol, o el admin.
          if (err.statusCode !== 422) throw err;
          user = await prisma.usuarios.findFirst({ where: { status: 'active', deleted_at: null, roles: { nombre: role } } }) || adminUser;
          console.log(`    (${cfg.name}: sin cupo para ${email}; sus ventas quedan a nombre de ${user.email})`);
        }
      }
      users[role] = user;
    }

    // Clientes, con sus destinos de preferencia.
    const clients = [];
    for (const [i, [firstName, lastName, destinations]] of CLIENTS.entries()) {
      const persona = await prisma.personas.findFirst({ where: { documento: String(doc(i)) } });
      let client = persona && await prisma.clientes.findFirst({ where: { persona_id: persona.id } });
      if (!client) {
        client = await clientsService.createClient(createClientSchema.parse({
          firstName, lastName, docType: 'CC', docNumber: String(doc(i)), phone: `30012345${String(i).padStart(2, '0')}`,
          email: `${firstName}.${lastName}@correo.local`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''), destinations,
        }), adminUser.id);
        counts.clients++;
      }
      clients.push(client);
    }

    // Responsables y comisionistas: se buscan por su documento.
    const byDoc = async (docNumber, model) => {
      const persona = await prisma.personas.findFirst({ where: { documento: String(docNumber) } });
      return persona && prisma[model].findFirst({ where: { persona_id: persona.id } });
    };
    for (const [i, [firstName, lastName]] of [['Camila', 'Herrera'], ['Felipe', 'Ortiz']].entries()) {
      if (await byDoc(doc(30 + i), 'responsables')) continue;
      await responsablesService.createResponsable(createResponsableSchema.parse({
        firstName, lastName, docType: 'CC', docNumber: String(doc(30 + i)), phone: '3005556677',
      }), adminUser.id);
      counts.responsables++;
    }
    const agents = [];
    for (const [i, name] of ['Comisiones Ruiz', 'Viajes Aliados'].entries()) {
      let agent = await byDoc(doc(40 + i), 'comisionistas');
      if (!agent) {
        await commissionsService.createAgent(createAgentSchema.parse({ name, type: 'Externo', docType: 'CC', docNumber: String(doc(40 + i)), phone: '3008889900' }));
        agent = await byDoc(doc(40 + i), 'comisionistas');
        counts.agents++;
      }
      agents.push(agent);
    }

    // Ventas: cada una lleva su marca; la que ya existe solo se completa (pago, revisión, anulación, fecha).
    for (const s of salesFor(doc, names)) {
      const marker = `[seed-demo:${s.key}]`;
      let sale = await prisma.ventas.findFirst({ where: { observaciones: { contains: marker }, deleted_at: null } });
      if (!sale) {
        const body = createSaleSchema.parse({
          clientId: clients[s.client].id, total: 1, status: 'credito', creditDueDate: '2027-12-31T00:00:00.000Z',
          observations: `${s.label} ${marker}`,
          ...(s.advisor ? { asesorId: users[s.advisor].id } : {}),
          ...(s.commission ? { commissionAgentId: agents[s.commission.agent].id, commissionAgentAmount: s.commission.amount, commissionAgentRetentionPercentage: 10 } : {}),
          ...s.products,
        });
        const { id } = await salesService.createSale(body, scope);
        sale = await prisma.ventas.findUnique({ where: { id } });
        counts.sales++;
      }
      if (s.pay && !(sale.monto_pagado_credito > 0)) {
        await registerSplitPayment(salesService, sale.id, scope, s.pay === 'total' ? undefined : s.pay);
      }
      sale = await prisma.ventas.findUnique({ where: { id: sale.id } });
      if (s.review && sale.status === 'pagado' && !sale.is_reviewed) await salesService.updateReviewStatus(sale.id, true, scope);
      if (s.void && sale.status !== 'anulado') await salesService.voidSale(sale.id, 'Venta de demostración anulada', scope);
      // La fecha de la venta, repartida en los últimos tres meses (y la de sus pagos, para que no sean anteriores).
      const date = new Date(Date.now() - s.daysAgo * 86400000);
      await admin.ventas.update({ where: { id: sale.id }, data: { creado_at: date } });
      await admin.pagos_venta.updateMany({ where: { venta_id: sale.id }, data: { fecha_pago: date } });
    }

    // Una liquidación para el comisionista del paquete pagado, si tiene comisión pendiente. Sale de un
    // medio de la agencia (obligatorio desde que la liquidación registra de dónde se pagó).
    const source = await prisma.tarjetas_agencia.findFirst({ where: { nombre: 'Cuenta de demostración' }, select: { id: true } })
      ?? await prisma.tarjetas_agencia.create({ data: { nombre: 'Cuenta de demostración', tipo: 'bank_account', ultimos_cuatro: '4321' }, select: { id: true } });
    try {
      await commissionsService.createSettlement({ agentId: agents[1].id, paymentSourceId: source.id, notes: 'Liquidación de demostración' });
    } catch (err) {
      console.log(`    (${cfg.name}: sin liquidación nueva: ${err.message})`);
    }

    // Cotizaciones en cada estado.
    for (const q of QUOTES) {
      const marker = `[seed-demo:${q.key}]`;
      let quote = await prisma.cotizaciones.findFirst({ where: { observaciones: { contains: marker }, deleted_at: null } });
      if (!quote) {
        const body = createQuoteSchema.parse({ clientId: clients[q.client].id, name: q.name, observations: marker, ...q.products });
        const { id } = await quotesService.createQuote(body, scope);
        quote = await prisma.cotizaciones.findUnique({ where: { id } });
        counts.quotes++;
      }
      if (q.status !== 'borrador' && quote.estado === 'borrador') await quotesService.sendQuote(quote.id, scope, { viaEmail: false });
      quote = await prisma.cotizaciones.findUnique({ where: { id: quote.id } });
      if (q.status === 'aceptada' && quote.estado === 'enviada') await quotesService.respondQuote(quote.id, { accepted: true }, scope);
    }

    // Catálogo de Paquetes, por el mismo `createItem` que la pantalla. Idempotente por nombre.
    for (const { document, ...p } of PACKAGES) {
      if (await prisma.paquetes.findFirst({ where: { nombre: p.name, deleted_at: null } })) continue;
      let documentId;
      if (document) {
        const existing = await prisma.documentos_proveedor.findFirst({ where: { nombre: document.name, deleted_at: null }, select: { id: true } });
        documentId = existing?.id ?? (await configService.subirDocumentoProveedor({
          proveedorNombre: document.supplier, nombre: document.name,
          file: await (async () => {
            const buffer = await demoPdf(p.name, [`Destino: ${p.destination}`, '7 noches con alojamiento todo incluido', 'Vuelo ida y regreso desde Bogotá', 'Traslados y asistencia médica incluidos', 'Documento de demostración: sin datos reales.']);
            return { buffer, originalname: 'ficha-cancun.pdf', mimetype: 'application/pdf', size: buffer.length };
          })(),
        }, adminUser.id)).id;
      }
      await configService.createItem('packages', { ...p, ...(documentId ? { documentId } : {}) }, adminUser.id);
      counts.packages++;
    }
  });
  return counts;
}

async function main() {
  assertLocal();
  const admin = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });
  try {
    if (!await admin.tipos_documento.findFirst({ where: { abreviatura: 'CC' } })) {
      throw new Error('Faltan los tipos de documento: corre antes pnpm local:preparar');
    }
    console.log('\n  Datos de demostración');
    for (const cfg of AGENCIES) {
      const agency = await ensureAgency(admin, cfg);
      const counts = await seedAgency(admin, agency, cfg);
      console.log(`    ${cfg.name}: nuevos ${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(', ')}`);
    }
    console.log(`\n  Entrar con admin@<dominio>, asesor@<dominio> o freelancer@<dominio> / ${PASSWORD}`);
    console.log(`  Dominios: ${AGENCIES.map(a => a.domain).join(', ')}\n`);
  } finally {
    await admin.$disconnect();
  }
}

main()
  .catch((err) => {
    console.error('[DEMO_SEED_FAILED]', err.message || err);
    if (err.details) console.error(JSON.stringify(err.details, null, 2));
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
