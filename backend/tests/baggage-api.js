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

const PREFIJO = 'prueba-equipaje-';
const TARIFA_PRUEBA = 'Prueba equipaje-api';
const TARIFA = `${TARIFA_PRUEBA} ${Date.now()}`;
const campo = (r) => (r.json?.error?.details || []).map(d => d.field).join(',');
const detalle = (r) => `HTTP ${r.status} ${JSON.stringify(r.json?.error ?? r.json?.data)}`;

// El día de Bogotá a `n` días de hoy, 'AAAA-MM-DD'; un tiquete mínimo, como en `vuelos-api.js`.
const dia = (n) => new Date(Date.now() - 5 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
const tiquete = (baggagePlan) => ({
  ta: 50000, supplierCost: 300000, flightMode: 'one_way', reservationNumber: 'EQP001', baggagePlan,
  legs: [{ origin: 'BOG', destination: 'MDE', date: dia(10), departureTime: '08:00' }],
  passengers: [{ name: 'Viajero Equipaje Prueba', docType: 'CC', docNumber: '1040009901', esTitular: true }],
});

/**
 * Los planes de prueba. Antes se sueltan de lo que los usa, porque su clave ajena no deja borrarlos: los
 * vuelos de paquete se borran y los tiquetes (una venta no se borra) se quedan sin plan. Solo son datos
 * de las agencias de prueba, que se desmontan después.
 */
async function borrarPlanesDePrueba() {
  const planes = await admin.politicas_equipaje.findMany({ where: { tipo_tarifa: { startsWith: TARIFA_PRUEBA } }, select: { id: true } });
  const ids = planes.map(p => p.id);
  if (!ids.length) return;
  await admin.paquete_vuelo.deleteMany({ where: { plan_equipaje_id: { in: ids } } });
  await admin.prod_tiqueteria.updateMany({ where: { planEquipajeId: { in: ids } }, data: { planEquipajeId: null } });
  await admin.tramos_vuelo.updateMany({ where: { plan_equipaje_id: { in: ids } }, data: { plan_equipaje_id: null } });
  await admin.politicas_equipaje.deleteMany({ where: { id: { in: ids } } });
}

async function main() {
  await borrarPlanesDePrueba();
  try {
    console.log('  Montando dos agencias y un superadministrador, y arrancando el servidor…');
    const A = await montarAgencia(PREFIJO, 'a');
    const B = await montarAgencia(PREFIJO, 'b');
    const correoSuper = await montarSuperadmin(A);
    await levantarServidor();
    const tokSuper = await entrar(correoSuper);
    const tokB = await entrar(B.correo);
    const aerolinea = await admin.aerolineas.findFirst({ orderBy: { id: 'asc' } });

    console.log('\n  Aerolíneas: nombre único');
    const homonima = await pedir('POST', '/config/airlines', tokSuper, { name: aerolinea.nombre.toUpperCase() });
    if (homonima.status === 201) await admin.aerolineas.delete({ where: { id: homonima.json.data.id } }); // no debía crearse
    comprobar('otra aerolínea con el mismo nombre en mayúsculas: 422 en name', homonima.status === 422 && campo(homonima) === 'name', detalle(homonima));

    console.log('\n  Alta de un plan de equipaje');
    let r = await pedir('POST', '/config/baggage', tokSuper, { airlineName: aerolinea.nombre, fareType: TARIFA });
    comprobar('solo con el nombre de la aerolínea: 422 en airlineId', r.status === 422 && campo(r) === 'airlineId', detalle(r));
    r = await pedir('POST', '/config/baggage', tokSuper, { airlineId: 999999, fareType: TARIFA });
    comprobar('aerolínea que no existe: 422 en airlineId', r.status === 422 && campo(r) === 'airlineId', detalle(r));
    r = await pedir('POST', '/config/baggage', tokSuper, { airlineId: aerolinea.id });
    comprobar('sin tarifa: 422 en fareType, con el mensaje en español',
      r.status === 422 && campo(r) === 'fareType' && r.json.error.details[0].message === 'El tipo de tarifa es obligatorio', detalle(r));
    r = await pedir('POST', '/config/baggage', tokSuper, { airlineId: String(aerolinea.id), fareType: ` ${TARIFA} ` });
    const plan1 = r.json?.data;
    comprobar('alta válida: 201 con airlineId, airlineName y la tarifa recortada',
      r.status === 201 && plan1?.airlineId === aerolinea.id && plan1?.airlineName === aerolinea.nombre && plan1?.fareType === TARIFA, detalle(r));
    r = await pedir('POST', '/config/baggage', tokSuper, { airlineId: aerolinea.id, fareType: TARIFA.toUpperCase() });
    comprobar('la misma tarifa en mayúsculas: 422 en fareType', r.status === 422 && campo(r) === 'fareType', detalle(r));
    r = await pedir('POST', '/config/baggage', tokSuper, { airlineId: aerolinea.id, fareType: `${TARIFA} Dos` });
    const plan2 = r.json?.data;
    comprobar('otra tarifa de la misma aerolínea: 201', r.status === 201, detalle(r));
    r = await pedir('POST', '/config/baggage', tokSuper, { airlineId: aerolinea.id, fareType: `${TARIFA} a_b` });
    const conGuion = await pedir('POST', '/config/baggage', tokSuper, { airlineId: aerolinea.id, fareType: `${TARIFA} a-b` });
    const repetidoGuion = await pedir('POST', '/config/baggage', tokSuper, { airlineId: aerolinea.id, fareType: `${TARIFA} A_B` });
    comprobar('«_» no es comodín: «a-b» no choca con «a_b», pero «A_B» sí',
      r.status === 201 && conGuion.status === 201 && repetidoGuion.status === 422 && campo(repetidoGuion) === 'fareType',
      `HTTP ${r.status}, ${conGuion.status} y ${repetidoGuion.status}`);
    r = await pedir('POST', '/config/baggage', tokB, { airlineId: aerolinea.id, fareType: `${TARIFA} B` });
    comprobar('el admin de una agencia no da de alta planes: 403 que dice que el catálogo es común',
      r.status === 403 && /común a todas las agencias/.test(r.json?.error?.message || ''), detalle(r));

    console.log('\n  Editar un plan');
    r = await pedir('PUT', `/config/baggage/${plan2.id}`, tokSuper, { ...plan2, fareType: TARIFA.toLowerCase() });
    comprobar('a una tarifa que ya tiene otro plan: 422 en fareType', r.status === 422 && campo(r) === 'fareType', detalle(r));
    r = await pedir('PUT', `/config/baggage/${plan2.id}`, tokSuper, { ...plan2, notes: 'Sin cambiar la tarifa' });
    comprobar('sin cambiar la tarifa no choca consigo mismo: 200', r.status === 200, detalle(r));

    console.log('\n  Paquetes: aerolínea y plan por id');
    const paquete = (flight) => ({ name: 'Paquete de prueba', destination: 'Cartagena', origin: 'own', flight });
    r = await pedir('POST', '/config/packages', tokB, paquete({ transportType: 'Aereo', airlineId: aerolinea.id, baggagePlanId: plan1.id }));
    const pqB = r.json?.data;
    comprobar('paquete aéreo: 201 con el id y el nombre de la aerolínea y del plan',
      r.status === 201 && pqB?.flight?.airlineId === aerolinea.id && pqB?.flight?.airline === aerolinea.nombre
        && pqB?.flight?.baggagePlanId === plan1.id && pqB?.flight?.baggagePlan === `${aerolinea.nombre} - ${TARIFA}`, detalle(r));
    r = await pedir('POST', '/config/packages', tokB, paquete({ transportType: 'Aereo', airline: aerolinea.nombre }));
    comprobar('la aerolínea solo por nombre: 422 en flight.airlineId', r.status === 422 && campo(r) === 'flight.airlineId', detalle(r));
    r = await pedir('POST', '/config/packages', tokB, paquete({ transportType: 'Aereo', airlineId: 999999 }));
    comprobar('una aerolínea que no existe: 422 en flight.airlineId', r.status === 422 && campo(r) === 'flight.airlineId', detalle(r));
    r = await pedir('POST', '/config/packages', tokB, paquete({ transportType: 'Aereo', baggagePlanId: 999999 }));
    comprobar('un plan que no existe: 422 en flight.baggagePlanId', r.status === 422 && campo(r) === 'flight.baggagePlanId', detalle(r));
    const otraAerolinea = await admin.aerolineas.findFirst({ where: { id: { not: aerolinea.id } }, orderBy: { id: 'asc' } });
    r = await pedir('POST', '/config/packages', tokB, paquete({ transportType: 'Aereo', airlineId: otraAerolinea.id, baggagePlanId: plan1.id }));
    comprobar('un plan de otra aerolínea: 422 en flight.baggagePlanId', r.status === 422 && campo(r) === 'flight.baggagePlanId', detalle(r));
    r = await pedir('POST', '/config/packages', tokB, paquete({ transportType: 'Aereo', baggagePlanId: 'Avianca - Classic' }));
    comprobar('el plan como texto, la forma antigua: 422 en flight.baggagePlanId', r.status === 422 && campo(r) === 'flight.baggagePlanId', detalle(r));
    r = await pedir('POST', '/config/packages', tokB, paquete({ transportType: 'Terrestre', airline: 'Expreso Prueba', airlineId: aerolinea.id, baggagePlanId: plan1.id }));
    const pqTerrestre = r.json?.data;
    comprobar('terrestre: guarda la empresa como texto, sin aerolínea ni plan',
      r.status === 201 && pqTerrestre?.flight?.airline === 'Expreso Prueba' && pqTerrestre?.flight?.airlineId === null && pqTerrestre?.flight?.baggagePlanId === null, detalle(r));

    const leer = async (id, token) => (await pedir('GET', `/config/packages/${id}`, token)).json?.data;
    r = await pedir('PUT', `/config/packages/${pqB.id}`, tokB, await leer(pqB.id, tokB));
    const tras = await leer(pqB.id, tokB);
    comprobar('guardar el paquete con su detalle conserva aerolínea y plan',
      r.status === 200 && tras?.flight?.airlineId === aerolinea.id && tras?.flight?.baggagePlanId === plan1.id, `${detalle(r)} ${JSON.stringify(tras?.flight)}`);
    r = await pedir('PUT', `/config/baggage/${plan1.id}`, tokSuper, { ...plan1, fareType: `${TARIFA} Renombrada` });
    const renombrado = await leer(pqB.id, tokB);
    comprobar('renombrar el plan: el paquete muestra el nombre nuevo',
      r.status === 200 && renombrado?.flight?.baggagePlan === `${aerolinea.nombre} - ${TARIFA} Renombrada`, JSON.stringify(renombrado?.flight));

    console.log('\n  Borrar un plan en uso');
    r = await pedir('DELETE', `/config/baggage/${plan1.id}`, tokSuper);
    comprobar('lo usa un paquete de otra agencia, que quien borra no ve: 409 IN_USE', r.status === 409 && r.json?.error?.code === 'IN_USE', detalle(r));
    r = await pedir('POST', '/config/packages', tokSuper, paquete({ transportType: 'Aereo', baggagePlanId: plan2.id }));
    const pqA = r.json?.data;
    comprobar('el superadministrador crea un paquete en su agencia con el otro plan', r.status === 201, detalle(r));
    r = await pedir('DELETE', `/config/baggage/${plan2.id}`, tokSuper);
    comprobar('lo usa un paquete de su agencia: 409 que nombra los paquetes y no propone desactivar (el plan no tiene estado)',
      r.status === 409 && /paquetes \(1\)/.test(r.json?.error?.message || '') && !/inactivo/.test(r.json?.error?.message || ''), detalle(r));
    const uso = (await pedir('GET', `/config/baggage/${plan2.id}`, tokSuper)).json?.data;
    comprobar('el detalle del plan cuenta el paquete', uso?.usage?.some(u => u.etiqueta === 'paquetes' && u.count === 1), JSON.stringify(uso?.usage));

    console.log('\n  Borrar un plan que usa un tiquete de otra agencia');
    const plan3 = (await pedir('POST', '/config/baggage', tokSuper, { airlineId: aerolinea.id, fareType: `${TARIFA} Tres` })).json?.data;
    const cliB = (await pedir('POST', '/clients', tokB, { firstName: 'Cliente', lastName: 'Equipaje', docTypeId: 1, docNumber: '930009901' })).json?.data;
    r = await pedir('POST', '/sales', tokB, {
      clientId: cliB?.id, total: 1, status: 'credito', creditDueDate: `${dia(60)}T00:00:00.000Z`, ticketData: [tiquete(String(plan3?.id))],
    });
    comprobar('B vende un tiquete con ese plan', r.status === 201, detalle(r));
    r = await pedir('DELETE', `/config/baggage/${plan3?.id}`, tokSuper);
    const tiqueteB = await admin.prod_tiqueteria.findFirst({ where: { nro_reserva: 'EQP001', empresa_id: B.id }, select: { planEquipajeId: true } });
    comprobar('borrarlo: 409 IN_USE y el tiquete conserva su plan',
      r.status === 409 && r.json?.error?.code === 'IN_USE' && tiqueteB?.planEquipajeId === plan3?.id, `${detalle(r)} plan del tiquete: ${tiqueteB?.planEquipajeId}`);

    await pedir('DELETE', `/config/packages/${pqB.id}`, tokB);
    await pedir('DELETE', `/config/packages/${pqTerrestre.id}`, tokB);
    await pedir('DELETE', `/config/packages/${pqA.id}`, tokSuper);
    r = await pedir('DELETE', `/config/baggage/${plan1.id}`, tokSuper);
    const r2 = await pedir('DELETE', `/config/baggage/${plan2.id}`, tokSuper);
    comprobar('sin paquetes que lo usen, el plan se borra: 204', r.status === 204 && r2.status === 204, `HTTP ${r.status} y ${r2.status}`);
  } finally {
    await borrarPlanesDePrueba();
  }
}

ejecutar('Planes de equipaje y paquetes', PREFIJO, main);
