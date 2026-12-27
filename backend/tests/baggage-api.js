/**
 * Planes de equipaje y su uso desde los paquetes del catálogo, contra la base real. `pnpm test:baggage-api`
 *
 * Solo lo que depende de PostgreSQL o de la ruta: que «_» no sea comodín al buscar repetidos, que el catálogo
 * común lo vean todas las agencias y solo el superadministrador lo edite o borre, que el paquete se lea con el
 * nombre de su aerolínea y su plan (también tras renombrarlo) y que un plan no se borre mientras lo use un
 * paquete o un tiquete, también de otra agencia que quien borra no ve. Las reglas (aerolínea y plan por id,
 * repetidos, estados de cada pieza, terrestre) se prueban sin BD en `baggage-catalog.js`.
 * Los planes son un catálogo compartido (sin agencia): la prueba borra los suyos al empezar y al terminar.
 * Las agencias se desmontan.
 */
const { admin, comprobar, pedir, entrar, levantarServidor, montarAgencia, montarSuperadmin, ejecutar, catalogoDeTiquetes, tiquete076 } = require('./montaje');

const PREFIX = 'prueba-equipaje-';
const TEST_FARE_PREFIX = 'Prueba equipaje-api';
const FARE = `${TEST_FARE_PREFIX} ${Date.now()}`;
// Spec 067: al crear, las tres piezas llevan su estado.
const STATUSES = { personalItemStatus: 'included', carryOnStatus: 'extra_cost', checkedBagStatus: 'included' };
const errorField = (r) => (r.json?.error?.details || []).map(d => d.field).join(',');
const describe = (r) => `HTTP ${r.status} ${JSON.stringify(r.json?.error ?? r.json?.data)}`;

// El día de Bogotá a `n` días de hoy, 'AAAA-MM-DD'; un tiquete mínimo, como en `vuelos-api.js`.
const bogotaDay = (n) => new Date(Date.now() - 5 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
const ticket = (baggagePlanId) => ({
  ta: 50000, supplierCost: 300000, flightMode: 'one_way', reservationNumber: 'EQP001', baggagePlanId,
  legs: [{ origin: 'BOG', destination: 'MDE', date: bogotaDay(10), departureTime: '08:00', flightNumber: 'AV101' }],
  passengers: [{ name: 'Viajero Equipaje Prueba', docType: 'CC', docNumber: '1040009901', esTitular: true, nroTiquete: '1340009901' }],
});

/**
 * Los planes de prueba. Antes se sueltan de lo que los usa, porque su clave ajena no deja borrarlos: los
 * vuelos de paquete se borran y los tiquetes (una venta no se borra) se quedan sin plan. Solo son datos
 * de las agencias de prueba, que se desmontan después.
 */
async function deleteTestPlans() {
  const plans = await admin.politicas_equipaje.findMany({ where: { tipo_tarifa: { startsWith: TEST_FARE_PREFIX } }, select: { id: true } });
  const ids = plans.map(p => p.id);
  if (!ids.length) return;
  await admin.paquete_vuelo.deleteMany({ where: { plan_equipaje_id: { in: ids } } });
  await admin.prod_tiqueteria.updateMany({ where: { planEquipajeId: { in: ids } }, data: { planEquipajeId: null } });
  await admin.tramos_vuelo.updateMany({ where: { plan_equipaje_id: { in: ids } }, data: { plan_equipaje_id: null } });
  await admin.politicas_equipaje.deleteMany({ where: { id: { in: ids } } });
}

async function main() {
  await deleteTestPlans();
  try {
    console.log('  Montando dos agencias y un superadministrador, y arrancando el servidor…');
    const A = await montarAgencia(PREFIX, 'a');
    const B = await montarAgencia(PREFIX, 'b');
    const superEmail = await montarSuperadmin(A);
    await levantarServidor();
    const tokSuper = await entrar(superEmail);
    const tokB = await entrar(B.correo);
    const airline = await admin.aerolineas.findFirst({ orderBy: { id: 'asc' } });

    console.log('\n  Alta de un plan de equipaje');
    let r = await pedir('POST', '/config/baggage', tokSuper, { ...STATUSES, airlineId: String(airline.id), fareType: ` ${FARE} ` });
    const plan1 = r.json?.data;
    comprobar('alta válida: 201 con airlineId, airlineName y la tarifa recortada',
      r.status === 201 && plan1?.airlineId === airline.id && plan1?.airlineName === airline.nombre && plan1?.fareType === FARE, describe(r));
    r = await pedir('POST', '/config/baggage', tokSuper, { ...STATUSES, airlineId: airline.id, fareType: `${FARE} Dos` });
    const plan2 = r.json?.data;
    comprobar('otra tarifa de la misma aerolínea: 201', r.status === 201, describe(r));
    r = await pedir('POST', '/config/baggage', tokSuper, { ...STATUSES, airlineId: airline.id, fareType: `${FARE} a_b` });
    const withHyphen = await pedir('POST', '/config/baggage', tokSuper, { ...STATUSES, airlineId: airline.id, fareType: `${FARE} a-b` });
    const duplicateUnderscore = await pedir('POST', '/config/baggage', tokSuper, { ...STATUSES, airlineId: airline.id, fareType: `${FARE} A_B` });
    comprobar('«_» no es comodín: «a-b» no choca con «a_b», pero «A_B» sí',
      r.status === 201 && withHyphen.status === 201 && duplicateUnderscore.status === 422 && errorField(duplicateUnderscore) === 'fareType',
      `HTTP ${r.status}, ${withHyphen.status} y ${duplicateUnderscore.status}`);
    // Crear en el catálogo común es de cualquiera con `config.edit`, y lo ven todas las agencias; editar y borrar,
    // solo el superadministrador (spec 039, H15).
    r = await pedir('POST', '/config/baggage', tokB, { ...STATUSES, airlineId: airline.id, fareType: `${FARE} B` });
    const planB = r.json?.data;
    comprobar('el admin de una agencia da de alta un plan: 201', r.status === 201 && planB?.id, describe(r));
    r = await pedir('GET', `/config/baggage/${planB?.id}`, tokSuper);
    comprobar('…y lo ve otra agencia: 200', r.status === 200, describe(r));
    r = await pedir('PUT', `/config/baggage/${planB?.id}`, tokB, { ...planB, notes: 'Cambiado por la agencia' });
    comprobar('…pero no lo edita, aunque lo haya creado: 403 que dice que el catálogo es común',
      r.status === 403 && /común a todas las agencias/.test(r.json?.error?.message || ''), describe(r));
    r = await pedir('DELETE', `/config/baggage/${planB?.id}`, tokB);
    comprobar('…ni lo borra: 403', r.status === 403, describe(r));

    console.log('\n  Paquetes: aerolínea y plan por id');
    const packageBody = (flight) => ({ name: 'Paquete de prueba', destination: 'Cartagena', origin: 'own', flight });
    r = await pedir('POST', '/config/packages', tokB, packageBody({ transportType: 'Aereo', airlineId: airline.id, baggagePlanId: plan1.id }));
    const pkgB = r.json?.data;
    comprobar('paquete aéreo: 201 con el id y el nombre de la aerolínea y del plan',
      r.status === 201 && pkgB?.flight?.airlineId === airline.id && pkgB?.flight?.airline === airline.nombre
        && pkgB?.flight?.baggagePlanId === plan1.id && pkgB?.flight?.baggagePlan === `${airline.nombre} - ${FARE}`, describe(r));

    const readPackage = async (id, token) => (await pedir('GET', `/config/packages/${id}`, token)).json?.data;
    r = await pedir('PUT', `/config/packages/${pkgB.id}`, tokB, await readPackage(pkgB.id, tokB));
    const afterSave = await readPackage(pkgB.id, tokB);
    comprobar('guardar el paquete con su detalle conserva aerolínea y plan',
      r.status === 200 && afterSave?.flight?.airlineId === airline.id && afterSave?.flight?.baggagePlanId === plan1.id, `${describe(r)} ${JSON.stringify(afterSave?.flight)}`);
    r = await pedir('PUT', `/config/baggage/${plan1.id}`, tokSuper, { ...plan1, fareType: `${FARE} Renombrada` });
    const renamed = await readPackage(pkgB.id, tokB);
    comprobar('renombrar el plan: el paquete muestra el nombre nuevo',
      r.status === 200 && renamed?.flight?.baggagePlan === `${airline.nombre} - ${FARE} Renombrada`, JSON.stringify(renamed?.flight));

    console.log('\n  Borrar un plan en uso');
    r = await pedir('DELETE', `/config/baggage/${plan1.id}`, tokSuper);
    comprobar('lo usa un paquete de otra agencia, que quien borra no ve: 409 IN_USE', r.status === 409 && r.json?.error?.code === 'IN_USE', describe(r));
    r = await pedir('POST', '/config/packages', tokSuper, packageBody({ transportType: 'Aereo', baggagePlanId: plan2.id }));
    const pkgA = r.json?.data;
    comprobar('el superadministrador crea un paquete en su agencia con el otro plan', r.status === 201, describe(r));
    r = await pedir('DELETE', `/config/baggage/${plan2.id}`, tokSuper);
    comprobar('lo usa un paquete de su agencia: 409', r.status === 409, describe(r));
    const planDetail = (await pedir('GET', `/config/baggage/${plan2.id}`, tokSuper)).json?.data;
    comprobar('el detalle del plan cuenta el paquete', planDetail?.usage?.some(u => u.etiqueta === 'paquetes' && u.count === 1), JSON.stringify(planDetail?.usage));

    console.log('\n  Borrar un plan que usa un tiquete de otra agencia');
    const plan3 = (await pedir('POST', '/config/baggage', tokSuper, { ...STATUSES, airlineId: airline.id, fareType: `${FARE} Tres` })).json?.data;
    const clientB = (await pedir('POST', '/clients', tokB, { firstName: 'Cliente', lastName: 'Equipaje', docTypeId: 1, docNumber: '930009901' })).json?.data;
    // Spec 076: el tiquete va por id (aerolínea del plan, proveedor, aeropuertos y el cliente del pasajero).
    const catalogoB = await catalogoDeTiquetes(tokB, { aerolineaId: airline.id });
    r = await pedir('POST', '/sales', tokB, {
      clientId: clientB?.id, total: 1, status: 'credito', creditDueDate: bogotaDay(60), ticketData: [await tiquete076(catalogoB, ticket(plan3?.id))],
    });
    comprobar('B vende un tiquete con ese plan', r.status === 201, describe(r));
    r = await pedir('DELETE', `/config/baggage/${plan3?.id}`, tokSuper);
    const ticketB = await admin.prod_tiqueteria.findFirst({ where: { nro_reserva: 'EQP001', empresa_id: B.id }, select: { planEquipajeId: true } });
    comprobar('borrarlo: 409 IN_USE y el tiquete conserva su plan',
      r.status === 409 && r.json?.error?.code === 'IN_USE' && ticketB?.planEquipajeId === plan3?.id, `${describe(r)} plan del tiquete: ${ticketB?.planEquipajeId}`);

    await pedir('DELETE', `/config/packages/${pkgB.id}`, tokB);
    await pedir('DELETE', `/config/packages/${pkgA.id}`, tokSuper);
    r = await pedir('DELETE', `/config/baggage/${plan1.id}`, tokSuper);
    const r2 = await pedir('DELETE', `/config/baggage/${plan2.id}`, tokSuper);
    comprobar('sin paquetes que lo usen, el plan se borra: 204', r.status === 204 && r2.status === 204, `HTTP ${r.status} y ${r2.status}`);
  } finally {
    await deleteTestPlans();
  }
}

ejecutar('Planes de equipaje y paquetes', PREFIX, main);
