/**
 * Ventas con tiquetes para probar en pantalla la corrección de servicios (spec 045). Sin datos reales.
 *
 * Escribe en la agencia «Nexus Casa» de `seed-local.js`, a nombre de `admin@casa.local`, por los mismos
 * servicios que usa la API (`createClient`, `createSale`, `registerPayment`, `updateReviewStatus`, `voidSale`),
 * así que los datos pasan las mismas validaciones que en pantalla. El check-in de los tramos se marca directo,
 * con `recalcularProducto`, como lo dejaría la pantalla de vuelos.
 *
 * Solo corre contra el docker-compose. Idempotente por escenario: cada venta lleva `[seed-045:<escenario>]` en sus
 * observaciones; la que ya existe se reutiliza y solo se completa lo que le falte (pago, revisión, check-in, anulación),
 * así que una corrida que se cortó a medias se termina al repetirla.
 * `pnpm db:seed:sales-correction` (después de `pnpm local:preparar`).
 */
require('dotenv').config();
const { assertLocal } = require('../scripts/localOnly');
const { PrismaClient } = require('@prisma/client');
const prisma = require('../src/config/db');
const { conEmpresa } = require('../src/config/tenant');
const clientsService = require('../src/services/clients.service');
const salesService = require('../src/services/sales.service');
const { registerSplitPayment } = require('./seedPayments');
const { recalcularProducto } = require('../src/services/flights.service');
const { createClientSchema } = require('../src/schemas/clients.schema');
const { createSaleSchema } = require('../src/schemas/sales.schema');

const AGENCY_SLUG = 'nexus-casa';
const ADMIN_EMAIL = 'admin@casa.local';
const CLIENT_DOC = '1045900';

// Fechas futuras con hora de Bogotá, como las manda el `DateTimePicker`.
const at = (day, time) => `2027-03-${String(day).padStart(2, '0')}T${time}:00-05:00`;
const leg = (origin, destination, departure, arrival, flightNumber) => ({
  origin, destination, date: departure, arrivalDate: arrival, flightNumber, airline: '', baggagePlan: '',
});
const passenger = (name, docNumber, extra = {}) => ({
  name, docType: 'CC', docNumber, esTitular: false, nroReserva: 'SEED045', nroTiquete: '12345678', ...extra,
});

// Ida con escala: dos tramos, cada pasajero con su asiento en cada uno.
const oneWayWithStop = () => ({
  supplierCost: 800000, ta: 100000, flightMode: 'one_way', observations: 'Seed 045: ida con escala',
  legs: [leg('BOG', 'MDE', at(1, '06:00'), at(1, '07:00'), 'AV101')],
  outboundStops: [leg('MDE', 'CTG', at(1, '09:00'), at(1, '10:15'), 'AV102')],
  passengers: [
    passenger('Ana Ruiz', '1045901', { esTitular: true, asientos: [{ tramo: 1, asiento: '1A' }, { tramo: 2, asiento: '2A' }] }),
    passenger('Luis Gil', '1045902', { asientos: [{ tramo: 1, asiento: '1B' }, { tramo: 2, asiento: '2B' }] }),
  ],
});

// Ida y regreso: un tramo por sentido.
const roundTrip = (observations) => ({
  supplierCost: 1200000, ta: 150000, flightMode: 'round_trip', observations,
  legs: [leg('BOG', 'SMR', at(10, '08:00'), at(10, '09:30'), 'AV201')],
  returnLeg: leg('SMR', 'BOG', at(15, '17:00'), at(15, '18:30'), 'AV202'),
  passengers: [
    passenger('Marta Díaz', '1045903', { esTitular: true, asientos: [{ tramo: 1, asiento: '5C' }, { tramo: 2, asiento: '6C' }] }),
  ],
});

const hotel = { hotelName: 'Hotel Sol', destination: 'Cartagena', startDate: at(1, '15:00'), endDate: at(4, '12:00'), supplierCost: 300000, ta: 50000 };

async function main() {
  assertLocal();
  const admin = new PrismaClient({ datasourceUrl: process.env.DIRECT_URL });
  try {
    const agency = await admin.empresas.findFirst({ where: { slug: AGENCY_SLUG } });
    const user = agency && await admin.usuarios.findFirst({ where: { email: ADMIN_EMAIL, empresa_id: agency.id }, include: { personas: true } });
    if (!user) throw new Error(`Falta ${ADMIN_EMAIL} en ${AGENCY_SLUG}: corre antes pnpm local:preparar`);
    const scope = {
      permissionScope: 'all', viewScope: 'all', suplantando: false,
      user: { ...user, nombre: `${user.personas?.nombres || ''} ${user.personas?.apellidos || ''}`.trim() },
    };
    const report = [];

    await conEmpresa(agency.id, async () => {
      // El cliente se reutiliza si ya existe: una corrida anterior pudo crearlo y cortarse antes de las ventas.
      const persona = await prisma.personas.findFirst({ where: { documento: CLIENT_DOC } });
      const existing = persona && await prisma.clientes.findFirst({ where: { persona_id: persona.id } });
      const clientId = existing?.id ?? (await clientsService.createClient(
        createClientSchema.parse({ firstName: 'Cliente', lastName: 'Corrección', docType: 'CC', docNumber: CLIENT_DOC }), user.id,
      )).id;

      // Cada venta lleva su marca en las observaciones: la que ya existe se reutiliza y solo se completa lo que falte.
      const ensureSale = async (key, label, products) => {
        const marker = `[seed-045:${key}]`;
        let sale = await prisma.ventas.findFirst({ where: { observaciones: { contains: marker }, deleted_at: null } });
        if (!sale) {
          const body = createSaleSchema.parse({
            clientId, total: 1, status: 'credito', creditDueDate: '2027-12-31T00:00:00.000Z', observations: marker, ...products,
          });
          const { id } = await salesService.createSale(body, scope);
          sale = await prisma.ventas.findUnique({ where: { id } });
        }
        report.push([sale.numero ?? sale.id, label]);
        return sale;
      };
      // Marca el check-in de un tramo (por su orden) y recalcula el del tiquete, como la pantalla de vuelos.
      const ensureCheckin = (sale, order, status) => prisma.transaccion(async (tx) => {
        const line = await tx.detalle_venta.findFirst({ where: { venta_id: sale.id, categoria: 'ticket' } });
        const product = await tx.prod_tiqueteria.findFirst({ where: { detalle_venta_id: line.id }, include: { tramos_vuelo: { orderBy: { orden: 'asc' } } } });
        const target = product.tramos_vuelo[order - 1];
        if (target.checkin_status === status) return;
        await tx.tramos_vuelo.update({
          where: { id: target.id },
          data: { checkin_status: status, ...(status === 'realizado' ? { checkin_docs: ['/uploads/seed-045-pase.pdf'] } : {}) },
        });
        await recalcularProducto(tx, product.id);
      });

      // 1. Libre: corregir fechas, TA, pasajeros y asientos; abono parcial (no se puede bajar el total de lo pagado).
      const free = await ensureSale('libre', 'Tiquete con escala y 2 pasajeros + hotel, abono de 200.000: todo editable', {
        ticketData: [oneWayWithStop()], hotelData: [hotel],
      });
      if (!(free.monto_pagado_credito > 0)) await registerSplitPayment(salesService, free.id, scope, 200000);

      // 2. Ida con check-in realizado: la ida queda bloqueada y no se pueden agregar ni quitar pasajeros.
      const done = await ensureSale('ida-realizada', 'Ida y regreso con check-in de la ida realizado: ida bloqueada', {
        ticketData: [roundTrip('Seed 045: ida realizada')],
      });
      await ensureCheckin(done, 1, 'realizado');

      // 3. Regreso cancelado: bloqueado igual que uno realizado.
      const canceled = await ensureSale('regreso-cancelado', 'Ida y regreso con el regreso cancelado: regreso bloqueado', {
        ticketData: [roundTrip('Seed 045: regreso cancelado')],
      });
      await ensureCheckin(canceled, 2, 'cancelado');

      // 4. Pagada y revisada: corregirla la devuelve a «pendiente de revisión».
      let reviewed = await ensureSale('revisada', 'Tiquete pagado y revisado: corregir quita la revisión', { ticketData: [oneWayWithStop()] });
      if (reviewed.status !== 'pagado') await registerSplitPayment(salesService, reviewed.id, scope);
      reviewed = await prisma.ventas.findUnique({ where: { id: reviewed.id } });
      if (!reviewed.is_reviewed) await salesService.updateReviewStatus(reviewed.id, true, scope);

      // 5. Anulada: sin botón «Corregir».
      const voided = await ensureSale('anulada', 'Tiquete anulado: no se corrige', { ticketData: [oneWayWithStop()] });
      if (voided.status !== 'anulado') await salesService.voidSale(voided.id, 'Venta de prueba de la spec 045', scope);
    });

    console.log(`\n  Ventas de prueba de la spec 045 en ${agency.nombre} (entra con ${ADMIN_EMAIL}):`);
    for (const [number, label] of report) console.log(`    ${number}  ${label}`);
    console.log('');
  } finally {
    await admin.$disconnect();
  }
}

main()
  .catch((err) => { console.error('[SALES_CORRECTION_SEED_FAILED]', err.message || err); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
