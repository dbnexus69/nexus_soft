/**
 * Planes de equipaje y su uso desde los paquetes del catálogo, por la API real. `pnpm test:baggage-api`
 *
 * Dos agencias y un superadministrador de prueba en la base local: el nombre de aerolínea único, alta del
 * plan con la aerolínea por id, repetidos sin distinguir mayúsculas, el paquete con su aerolínea y su plan
 * por id, renombrar el plan y no poder borrarlo mientras lo use un paquete o un tiquete, también de otra
 * agencia. Los planes son un
 * catálogo compartido (sin agencia): la prueba borra los suyos al empezar y al terminar. Las agencias se
 * desmontan.
 */
const { admin, comprobar, pedir, entrar, levantarServidor, montarAgencia, montarSuperadmin, ejecutar } = require('./montaje');

const PREFIX = 'prueba-equipaje-';
const TEST_FARE_PREFIX = 'Prueba equipaje-api';
const FARE = `${TEST_FARE_PREFIX} ${Date.now()}`;
// Spec 067: al crear, las tres piezas llevan su estado.
const STATUSES = { personalItemStatus: 'included', carryOnStatus: 'extra_cost', checkedBagStatus: 'included' };
const errorField = (r) => (r.json?.error?.details || []).map(d => d.field).join(',');
const describe = (r) => `HTTP ${r.status} ${JSON.stringify(r.json?.error ?? r.json?.data)}`;

// El día de Bogotá a `n` días de hoy, 'AAAA-MM-DD'; un tiquete mínimo, como en `vuelos-api.js`.
const bogotaDay = (n) => new Date(Date.now() - 5 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
const ticket = (baggagePlan) => ({
  ta: 50000, supplierCost: 300000, flightMode: 'one_way', reservationNumber: 'EQP001', baggagePlan,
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

    console.log('\n  Aerolíneas: nombre único');
    const sameName = await pedir('POST', '/config/airlines', tokSuper, { name: airline.nombre.toUpperCase() });
    if (sameName.status === 201) await admin.aerolineas.delete({ where: { id: sameName.json.data.id } }); // no debía crearse
    comprobar('otra aerolínea con el mismo nombre en mayúsculas: 422 en name', sameName.status === 422 && errorField(sameName) === 'name', describe(sameName));

    console.log('\n  Alta de un plan de equipaje');
    let r = await pedir('POST', '/config/baggage', tokSuper, { ...STATUSES, airlineName: airline.nombre, fareType: FARE });
    comprobar('solo con el nombre de la aerolínea: 422 en airlineId', r.status === 422 && errorField(r) === 'airlineId', describe(r));
    r = await pedir('POST', '/config/baggage', tokSuper, { ...STATUSES, airlineId: 999999, fareType: FARE });
    comprobar('aerolínea que no existe: 422 en airlineId', r.status === 422 && errorField(r) === 'airlineId', describe(r));
    r = await pedir('POST', '/config/baggage', tokSuper, { ...STATUSES, airlineId: airline.id });
    comprobar('sin tarifa: 422 en fareType, con el mensaje en español',
      r.status === 422 && errorField(r) === 'fareType' && r.json.error.details[0].message === 'El tipo de tarifa es obligatorio', describe(r));
    r = await pedir('POST', '/config/baggage', tokSuper, { ...STATUSES, airlineId: String(airline.id), fareType: ` ${FARE} ` });
    const plan1 = r.json?.data;
    comprobar('alta válida: 201 con airlineId, airlineName y la tarifa recortada',
      r.status === 201 && plan1?.airlineId === airline.id && plan1?.airlineName === airline.nombre && plan1?.fareType === FARE, describe(r));
    r = await pedir('POST', '/config/baggage', tokSuper, { ...STATUSES, airlineId: airline.id, fareType: FARE.toUpperCase() });
    comprobar('la misma tarifa en mayúsculas: 422 en fareType', r.status === 422 && errorField(r) === 'fareType', describe(r));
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

    console.log('\n  Editar un plan');
    r = await pedir('PUT', `/config/baggage/${plan2.id}`, tokSuper, { ...plan2, fareType: FARE.toLowerCase() });
    comprobar('a una tarifa que ya tiene otro plan: 422 en fareType', r.status === 422 && errorField(r) === 'fareType', describe(r));
    r = await pedir('PUT', `/config/baggage/${plan2.id}`, tokSuper, { ...plan2, notes: 'Sin cambiar la tarifa' });
    comprobar('sin cambiar la tarifa no choca consigo mismo: 200', r.status === 200, describe(r));

    console.log('\n  Estado de cada pieza (spec 067)');
    r = await pedir('POST', '/config/baggage', tokSuper, { airlineId: airline.id, fareType: `${FARE} Sin estado` });
    comprobar('al crear sin estados: 422 en las tres piezas',
      r.status === 422 && errorField(r) === 'personalItemStatus,carryOnStatus,checkedBagStatus', describe(r));
    r = await pedir('POST', '/config/baggage', tokSuper, { ...STATUSES, carryOnStatus: 'gratis', airlineId: airline.id, fareType: `${FARE} Raro` });
    comprobar('un estado desconocido: 422 en su campo, en español',
      r.status === 422 && errorField(r) === 'carryOnStatus' && r.json.error.details[0].message === 'Elige si va incluido, con costo o no incluido', describe(r));
    r = await pedir('POST', '/config/baggage', tokSuper, {
      ...STATUSES, checkedBagStatus: 'not_included', checkedBag: '23 kg', carryOn: '10 kg', airlineId: airline.id, fareType: `${FARE} Light`,
    });
    const light = r.json?.data;
    const lightRow = light && await admin.politicas_equipaje.findUnique({ where: { id: light.id } });
    comprobar('se guardan los estados y lo no incluido pierde su detalle',
      r.status === 201 && lightRow?.estado_equipaje_mano === 'extra_cost' && lightRow?.estado_equipaje_bodega === 'not_included'
      && lightRow?.equipaje_mano === '10 kg' && lightRow?.equipaje_bodega === null, describe(r));
    const read = await pedir('GET', `/config/baggage/${light?.id}`, tokSuper);
    comprobar('se leen de vuelta', read.json?.data?.checkedBagStatus === 'not_included' && read.json?.data?.personalItemStatus === 'included', describe(read));
    r = await pedir('PUT', `/config/baggage/${light.id}`, tokSuper, { airlineId: airline.id, fareType: `${FARE} Light`, checkedBag: '23 kg' });
    const keptRow = await admin.politicas_equipaje.findUnique({ where: { id: light.id } });
    comprobar('editar sin el estado conserva el guardado: lo no incluido sigue sin detalle',
      r.status === 200 && keptRow?.estado_equipaje_bodega === 'not_included' && keptRow?.equipaje_bodega === null, describe(r));
    // Una política anterior a la spec: sin estado en la base. Al editarla no se exige.
    await admin.politicas_equipaje.update({ where: { id: light.id }, data: { estado_articulo_personal: null, estado_equipaje_mano: null, estado_equipaje_bodega: null } });
    const legacy = (await pedir('GET', `/config/baggage/${light.id}`, tokSuper)).json?.data;
    comprobar('una política sin estado se lee con null', legacy?.personalItemStatus === null && legacy?.carryOnStatus === null, describe({ status: 200, json: legacy }));
    r = await pedir('PUT', `/config/baggage/${light.id}`, tokSuper, { ...legacy, notes: 'Editada sin estado' });
    comprobar('al editar se puede guardar sin estado: 200', r.status === 200, describe(r));

    console.log('\n  Paquetes: aerolínea y plan por id');
    const packageBody = (flight) => ({ name: 'Paquete de prueba', destination: 'Cartagena', origin: 'own', flight });
    r = await pedir('POST', '/config/packages', tokB, packageBody({ transportType: 'Aereo', airlineId: airline.id, baggagePlanId: plan1.id }));
    const pkgB = r.json?.data;
    comprobar('paquete aéreo: 201 con el id y el nombre de la aerolínea y del plan',
      r.status === 201 && pkgB?.flight?.airlineId === airline.id && pkgB?.flight?.airline === airline.nombre
        && pkgB?.flight?.baggagePlanId === plan1.id && pkgB?.flight?.baggagePlan === `${airline.nombre} - ${FARE}`, describe(r));
    r = await pedir('POST', '/config/packages', tokB, packageBody({ transportType: 'Aereo', airline: airline.nombre }));
    comprobar('la aerolínea solo por nombre: 422 en flight.airlineId', r.status === 422 && errorField(r) === 'flight.airlineId', describe(r));
    r = await pedir('POST', '/config/packages', tokB, packageBody({ transportType: 'Aereo', airlineId: 999999 }));
    comprobar('una aerolínea que no existe: 422 en flight.airlineId', r.status === 422 && errorField(r) === 'flight.airlineId', describe(r));
    r = await pedir('POST', '/config/packages', tokB, packageBody({ transportType: 'Aereo', baggagePlanId: 999999 }));
    comprobar('un plan que no existe: 422 en flight.baggagePlanId', r.status === 422 && errorField(r) === 'flight.baggagePlanId', describe(r));
    const otherAirline = await admin.aerolineas.findFirst({ where: { id: { not: airline.id } }, orderBy: { id: 'asc' } });
    r = await pedir('POST', '/config/packages', tokB, packageBody({ transportType: 'Aereo', airlineId: otherAirline.id, baggagePlanId: plan1.id }));
    comprobar('un plan de otra aerolínea: 422 en flight.baggagePlanId', r.status === 422 && errorField(r) === 'flight.baggagePlanId', describe(r));
    r = await pedir('POST', '/config/packages', tokB, packageBody({ transportType: 'Aereo', baggagePlanId: 'Avianca - Classic' }));
    comprobar('el plan como texto, la forma antigua: 422 en flight.baggagePlanId', r.status === 422 && errorField(r) === 'flight.baggagePlanId', describe(r));
    r = await pedir('POST', '/config/packages', tokB, packageBody({ transportType: 'Terrestre', airline: 'Expreso Prueba', airlineId: airline.id, baggagePlanId: plan1.id }));
    const pkgGround = r.json?.data;
    comprobar('terrestre: guarda la empresa como texto, sin aerolínea ni plan',
      r.status === 201 && pkgGround?.flight?.airline === 'Expreso Prueba' && pkgGround?.flight?.airlineId === null && pkgGround?.flight?.baggagePlanId === null, describe(r));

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
    comprobar('lo usa un paquete de su agencia: 409 que nombra los paquetes y no propone desactivar (el plan no tiene estado)',
      r.status === 409 && /paquetes \(1\)/.test(r.json?.error?.message || '') && !/inactivo/.test(r.json?.error?.message || ''), describe(r));
    const planDetail = (await pedir('GET', `/config/baggage/${plan2.id}`, tokSuper)).json?.data;
    comprobar('el detalle del plan cuenta el paquete', planDetail?.usage?.some(u => u.etiqueta === 'paquetes' && u.count === 1), JSON.stringify(planDetail?.usage));

    console.log('\n  Borrar un plan que usa un tiquete de otra agencia');
    const plan3 = (await pedir('POST', '/config/baggage', tokSuper, { ...STATUSES, airlineId: airline.id, fareType: `${FARE} Tres` })).json?.data;
    const clientB = (await pedir('POST', '/clients', tokB, { firstName: 'Cliente', lastName: 'Equipaje', docTypeId: 1, docNumber: '930009901' })).json?.data;
    r = await pedir('POST', '/sales', tokB, {
      clientId: clientB?.id, total: 1, status: 'credito', creditDueDate: bogotaDay(60), ticketData: [ticket(String(plan3?.id))],
    });
    comprobar('B vende un tiquete con ese plan', r.status === 201, describe(r));
    r = await pedir('DELETE', `/config/baggage/${plan3?.id}`, tokSuper);
    const ticketB = await admin.prod_tiqueteria.findFirst({ where: { nro_reserva: 'EQP001', empresa_id: B.id }, select: { planEquipajeId: true } });
    comprobar('borrarlo: 409 IN_USE y el tiquete conserva su plan',
      r.status === 409 && r.json?.error?.code === 'IN_USE' && ticketB?.planEquipajeId === plan3?.id, `${describe(r)} plan del tiquete: ${ticketB?.planEquipajeId}`);

    await pedir('DELETE', `/config/packages/${pkgB.id}`, tokB);
    await pedir('DELETE', `/config/packages/${pkgGround.id}`, tokB);
    await pedir('DELETE', `/config/packages/${pkgA.id}`, tokSuper);
    r = await pedir('DELETE', `/config/baggage/${plan1.id}`, tokSuper);
    const r2 = await pedir('DELETE', `/config/baggage/${plan2.id}`, tokSuper);
    comprobar('sin paquetes que lo usen, el plan se borra: 204', r.status === 204 && r2.status === 204, `HTTP ${r.status} y ${r2.status}`);
  } finally {
    await deleteTestPlans();
  }
}

ejecutar('Planes de equipaje y paquetes', PREFIX, main);
