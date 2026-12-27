#!/usr/bin/env node
/**
 * Vuelos y check-in por la API de verdad. `pnpm test:vuelos-api`
 *
 * La prueba de la spec 004 (T8), que vivía fuera del repositorio: alta de tiquetes validada,
 * días de Bogotá y dirección (guardada, spec 076) en `/flights`, contadores, check-in (registrar, revertir,
 * cancelar con motivo), los vuelos de paquete (check-in y cancelación, T6), el panel "requiere
 * atención" con los vuelos de paquete (T7), la carrera de check-ins simultáneos, otra agencia,
 * ids mal formados y una venta anulada.
 *
 * Mismo montaje que `aislamiento-api.js` (`montaje.js`): servidor propio, agencias `prueba-vue-*`
 * y todo desmontado al final. Los clientes no llevan correo, así que el check-in no envía nada.
 */
const { admin, comprobar, pedir, entrar, una, levantarServidor, montarAgencia, ejecutar, catalogoDeTiquetes, tiquete076 } = require('./montaje');
const { storage } = require('../src/utils/almacenamiento');

const PREFIJO = 'prueba-vue-';

// El día de Bogotá a `n` días de hoy, 'AAAA-MM-DD'.
const dia = (n) => new Date(Date.now() - 5 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
const pax = (n, base) => Array.from({ length: n }, (_, i) => ({
  name: `Viajero ${base}${i} Prueba`, docType: 'CC', docNumber: String(1040000000 + base * 10 + i), esTitular: i === 0, nroTiquete: String(1340000000 + base * 10 + i),
}));
const tramo = (origin, destination, n, hora = '08:00', extra = {}) => ({ origin, destination, date: dia(n), departureTime: hora, flightNumber: 'AV101', ...extra });
const tiquete = (legs, extra = {}) => ({ ta: 50000, supplierCost: 300000, flightMode: 'one_way', reservationNumber: 'RES001', legs, passengers: pax(1, 1), ...extra });

async function main() {
  console.log('  Montando dos agencias y arrancando el servidor…');
  const A = await montarAgencia(PREFIJO, 'a');
  const B = await montarAgencia(PREFIJO, 'b');
  await levantarServidor();
  const tokA = await entrar(A.correo);
  const tokB = await entrar(B.correo);

  const cliA = (await pedir('POST', '/clients', tokA, { firstName: 'Cliente', lastName: 'Vuelos', docTypeId: 1, docNumber: '930000001' })).json?.data;
  const cliB = (await pedir('POST', '/clients', tokB, { firstName: 'Cliente', lastName: 'Ajeno', docTypeId: 1, docNumber: '930000002' })).json?.data;
  comprobar('cada agencia tiene su cliente (A, de momento, sin correo)', cliA?.id && cliB?.id);
  // Spec 076: los tiquetes van por id (aerolínea, proveedor, aeropuertos y el cliente de cada pasajero).
  const catalogos = new Map([[tokA, await catalogoDeTiquetes(tokA)], [tokB, await catalogoDeTiquetes(tokB)]]);
  const vender = async (tok, cliente, productos) => {
    if (productos.ticketData) {
      productos = { ...productos, ticketData: await Promise.all(productos.ticketData.map(t => tiquete076(catalogos.get(tok), t))) };
    }
    return pedir('POST', '/sales', tok, { clientId: cliente.id, total: 1, status: 'credito', creditDueDate: dia(60), ...productos });
  };

  // ── 1. Alta de tiquetes validada (T2)
  console.log('\n  Alta de tiquetes');
  const aeropuertoFalso = await vender(tokA, cliA, { ticketData: [tiquete([tramo('BOG', 'ZZZ', 10)])] });
  comprobar('un aeropuerto que no existe: 422 en su campo',
    aeropuertoFalso.status === 422 && (aeropuertoFalso.json?.error?.details || []).some(d => d.field === 'ticketData.0.legs.0.destinationId'), `HTTP ${aeropuertoFalso.status}`);
  const planFalso = await vender(tokA, cliA, { ticketData: [tiquete([tramo('BOG', 'MDE', 10)], { baggagePlanId: 999999 })] });
  comprobar('un plan de equipaje que no existe: 422', planFalso.status === 422, `HTTP ${planFalso.status}`);
  const politica = await admin.politicas_equipaje.findFirst({ include: { aerolineas: true } });
  const conPlan = await vender(tokA, cliA, { ticketData: [
    tiquete([tramo('BOG', 'MDE', 11)], { airlineId: politica.aerolinea_id, baggagePlanId: politica.id, reservationNumber: 'PLANID' }),
    tiquete([tramo('MDE', 'BOG', 12, '08:00', { airlineId: politica.aerolinea_id, baggagePlanId: politica.id })],
      { airlineId: politica.aerolinea_id, reservationNumber: 'PORID1' }),
  ] });
  comprobar('plan de equipaje por id, en el tiquete y en el tramo: 201', conPlan.status === 201, `HTTP ${conPlan.status} ${JSON.stringify(conPlan.json?.error)}`);

  // ── 2. El calendario: días de Bogotá y dirección (T1; guardada desde la spec 076)
  console.log('\n  Calendario');
  // Spec 076: un ida y vuelta llega como lo arma el formulario (ida, escalas y `returnLeg`) y el sentido se guarda.
  const idaVuelta = await vender(tokA, cliA, { ticketData: [tiquete([tramo('BOG', 'CTG', 5, '07:30')], {
    flightMode: 'round_trip', returnLeg: tramo('CTG', 'BOG', 9, '18:00'), reservationNumber: 'RT0001', passengers: pax(2, 2) })] });
  const tresTramos = await vender(tokA, cliA, { ticketData: [tiquete([tramo('BOG', 'MDE', 13, '06:00')], {
    flightMode: 'round_trip', hasStops: true, outboundStops: [tramo('MDE', 'CTG', 13, '10:00'), tramo('CTG', 'BAQ', 13, '14:00')],
    returnLeg: tramo('BAQ', 'BOG', 17, '09:00'), reservationNumber: 'MULTI1' })] });
  const nocturno = await vender(tokA, cliA, { ticketData: [tiquete([tramo('BOG', 'MIA', 20, '23:30')], { reservationNumber: 'NOCHE1' })] });
  const critico = await vender(tokA, cliA, { ticketData: [tiquete([tramo('BOG', 'CLO', 1, '10:00')], { reservationNumber: 'CRIT01' })] });
  const ahora = Date.now();
  const planes = await vender(tokA, cliA, { planData: [
    { ta: 100000, supplierCost: 900000, planName: 'Plan Aéreo', transportType: 'Aéreo', guests: pax(2, 3),
      flightDepartureDate: new Date(ahora + 30 * 3600e3).toISOString(), flightReturnDate: new Date(ahora + 6 * 86400e3).toISOString() },
    { ta: 100000, supplierCost: 900000, planName: 'Plan en Bus', transportType: 'Terrestre',
      flightDepartureDate: new Date(ahora + 4 * 86400e3).toISOString() },
  ] });
  comprobar('las ventas del calendario se crean', [idaVuelta, tresTramos, nocturno, critico, planes].every(r => r.status === 201),
    [idaVuelta, tresTramos, nocturno, critico, planes].map(r => r.status).join(','));

  const mes = await pedir('GET', `/flights?dateFrom=${dia(0)}&dateTo=${dia(25)}&perPage=100`, tokA);
  const filas = mes.json?.data || [];
  const de = (pnr) => filas.filter(f => f.reservationNumber === pnr);
  const rt = de('RT0001');
  comprobar('ida y vuelta: la ida y el regreso, cada uno en su sentido', rt.length === 2 && rt.find(f => f.type === 'ida')?.origin === 'BOG' && rt.find(f => f.type === 'regreso')?.origin === 'CTG',
    rt.map(f => `${f.origin}-${f.destination}:${f.type}`).join(' '));
  comprobar('la hora y el día son los de Bogotá', rt.find(f => f.type === 'ida')?.time === '07:30' && rt.find(f => f.type === 'ida')?.date === dia(5),
    `${rt[0]?.date} ${rt[0]?.time}`);
  const multi = de('MULTI1');
  comprobar('tres tramos de ida y uno de vuelta: el regreso es solo el último',
    multi.filter(f => f.type === 'ida').length === 3 && multi.filter(f => f.type === 'regreso').length === 1, multi.map(f => f.type).join(','));
  comprobar('la salida de las 23:30 cae en su día de Bogotá', de('NOCHE1')[0]?.date === dia(20) && de('NOCHE1')[0]?.time === '23:30');
  const soloEseDia = (await pedir('GET', `/flights?dateFrom=${dia(20)}&dateTo=${dia(20)}`, tokA)).json?.data || [];
  const diaSiguiente = (await pedir('GET', `/flights?dateFrom=${dia(21)}&dateTo=${dia(21)}`, tokA)).json?.data || [];
  comprobar('…y solo en ese día', soloEseDia.some(f => f.reservationNumber === 'NOCHE1') && !diaSiguiente.some(f => f.reservationNumber === 'NOCHE1'));
  const dePlan = filas.filter(f => f.source === 'plan');
  comprobar('el plan aéreo da sus dos vuelos; el plan en bus no aparece', dePlan.length === 2 && dePlan.every(f => /plan:.*:(ida|regreso)/.test(f.id)), `${dePlan.length} vuelos de plan`);

  const contadores = async () => (await pedir('GET', `/flights/checkins?dateFrom=${dia(0)}&dateTo=${dia(25)}&perPage=1`, tokA)).json?.meta?.counts || {};
  const c = await contadores();
  comprobar('contadores: pendiente + realizado + cancelado = total', c.pendiente + c.realizado + c.cancelado === c.total, JSON.stringify(c));
  comprobar('contadores: crítico ≤ pendiente, y hay 2 críticos (un tramo y un vuelo de plan)', c.critico <= c.pendiente && c.critico === 2, `crítico ${c.critico}`);

  // ── 3. El panel "requiere atención" cuenta también los vuelos de paquete (T7)
  const atencion = (await pedir('GET', '/stats/attention', tokA)).json?.data;
  comprobar('el panel cuenta los check-ins críticos de tiquetes y de paquetes', atencion?.criticalCheckins?.count === 2, `count ${atencion?.criticalCheckins?.count}`);

  // ── 4. Check-in de un tramo
  console.log('\n  Check-in');
  const tramoRt = rt.find(f => f.type === 'ida');
  // Sin correo del cliente el check-in no se le puede enviar, así que no se marca como realizado.
  const sinCorreo = await pedir('PUT', `/flights/${tramoRt.id}/checkin`, tokA, { checkin: 'realizado' });
  const tramoTras = await admin.tramos_vuelo.findUnique({ where: { id: tramoRt.id }, select: { checkin_status: true } });
  comprobar('cliente sin correo: 400 y el tramo sigue pendiente',
    sinCorreo.status === 400 && tramoTras.checkin_status !== 'realizado', `HTTP ${sinCorreo.status}, ${tramoTras.checkin_status}`);
  const conCorreo = await pedir('PUT', `/clients/${cliA.id}`, tokA, { email: 'cliente-vuelos@prueba.local' });
  comprobar('se le registra un correo al cliente', conCorreo.status === 200, `HTTP ${conCorreo.status}`);
  const hecho = await pedir('PUT', `/flights/${tramoRt.id}/checkin`, tokA, { checkin: 'realizado' });
  comprobar('registrar el check-in: realizado', hecho.status === 200 && hecho.json?.data?.checkinStatus === 'realizado' && hecho.json?.data?.emailSent === true, `HTTP ${hecho.status}`);
  const revertido = await pedir('PUT', `/flights/${tramoRt.id}/checkin`, tokA, { checkin: 'pendiente' });
  comprobar('revertirlo: pendiente', revertido.json?.data?.checkinStatus === 'pendiente');

  // Spec 033: reemplazar los documentos del check-in borra del bucket los anteriores.
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGBgAAAABQABpfZFQAAAAABJRU5ErkJggg==', 'base64');
  const conDocumento = async (nombre) => {
    const form = new FormData();
    form.append('checkin', 'realizado');
    form.append('sinEnvio', 'true');
    form.append('files', new Blob([png], { type: 'image/png' }), nombre);
    const r = await pedir('PUT', `/flights/${tramoRt.id}/checkin`, tokA, undefined, { form });
    const fila = await admin.tramos_vuelo.findUnique({ where: { id: tramoRt.id }, select: { checkin_docs: true } });
    return { status: r.status, url: fila.checkin_docs?.[0]?.url };
  };
  const doc1 = await conDocumento('primero.png');
  const doc2 = await conDocumento('segundo.png');
  comprobar('subir y reemplazar el documento del check-in: 200 y 200', doc1.status === 200 && doc2.status === 200 && doc1.url !== doc2.url, `HTTP ${doc1.status} ${doc2.status}`);
  // Sin `/uploads` (spec 061) se mira el bucket directamente, en la carpeta de prueba de la agencia.
  const enBucket = async (url) => {
    const { data } = await storage().from('adjuntos').exists(`prueba/${A.id}/${url.split('/').pop()}`);
    return data === true;
  };
  comprobar('el documento reemplazado ya no está en el bucket', !(await enBucket(doc1.url)));
  comprobar('el nuevo sí está', await enBucket(doc2.url));
  await pedir('PUT', `/flights/${tramoRt.id}/checkin`, tokA, { checkin: 'pendiente' });
  for (const malo of ['cancelado', 'critico']) {
    comprobar(`no se escribe "${malo}" por el PUT: 400`, (await pedir('PUT', `/flights/${tramoRt.id}/checkin`, tokA, { checkin: malo })).status === 400);
  }
  const corto = await pedir('POST', `/flights/${tramoRt.id}/checkin/cancellation`, tokA, { reasonCanceled: '   abc   ' });
  comprobar('cancelar con un motivo corto (recortado): 422', corto.status === 422, `HTTP ${corto.status}`);
  const cancelado = await pedir('POST', `/flights/${tramoRt.id}/checkin/cancellation`, tokA, { reasonCanceled: '  El cliente cambió la fecha  ' });
  comprobar('cancelar con motivo: cancelado y motivo recortado', cancelado.json?.data?.checkinStatus === 'cancelado' && cancelado.json?.data?.reasonCanceled === 'El cliente cambió la fecha',
    JSON.stringify(cancelado.json?.data?.reasonCanceled));
  comprobar('cancelarlo otra vez: 400', (await pedir('POST', `/flights/${tramoRt.id}/checkin/cancellation`, tokA, { reasonCanceled: 'Otra vez el mismo motivo' })).status === 400);

  // ── 5. Vuelos de paquete: check-in y cancelación (T6)
  console.log('\n  Vuelos de paquete');
  const idaPlan = dePlan.find(f => f.type === 'ida');
  comprobar('un vuelo de plan por su id', (await pedir('GET', `/flights/${encodeURIComponent(idaPlan.id)}`, tokA)).json?.data?.id === idaPlan.id);
  const planHecho = await pedir('PUT', `/flights/${encodeURIComponent(idaPlan.id)}/checkin`, tokA, { checkin: 'realizado' });
  comprobar('check-in de un vuelo de plan', planHecho.json?.data?.checkinStatus === 'realizado', `HTTP ${planHecho.status}`);
  const planCancelado = await pedir('POST', `/flights/${encodeURIComponent(idaPlan.id)}/checkin/cancellation`, tokA, { reasonCanceled: 'Cambio de fecha del paquete' });
  comprobar('cancelar un vuelo de plan con motivo (antes: 400 "falta la columna")',
    planCancelado.status === 200 && planCancelado.json?.data?.checkinStatus === 'cancelado' && planCancelado.json?.data?.reasonCanceled === 'Cambio de fecha del paquete',
    `HTTP ${planCancelado.status} ${JSON.stringify(planCancelado.json?.error)}`);
  const enLista = ((await pedir('GET', `/flights/checkins?status=cancelado&perPage=50`, tokA)).json?.data || []).find(f => f.id === idaPlan.id);
  comprobar('el vuelo de plan cancelado sale en la lista con su motivo', enLista?.reasonCanceled === 'Cambio de fecha del paquete');
  const detallePlan = (await pedir('GET', `/sales/${planes.json.data.id}/products/plan`, tokA)).json?.data?.[0];
  comprobar('el detalle de la venta trae el motivo', detallePlan?.checkinStatusOutbound === 'cancelado' && detallePlan?.checkinReasonOutbound === 'Cambio de fecha del paquete');
  const planRevertido = await pedir('PUT', `/flights/${encodeURIComponent(idaPlan.id)}/checkin`, tokA, { checkin: 'pendiente' });
  const trasRevertir = (await pedir('GET', `/flights/${encodeURIComponent(idaPlan.id)}`, tokA)).json?.data;
  comprobar('volver a pendiente borra la cancelación', planRevertido.status === 200 && trasRevertir?.checkin === 'pendiente' && trasRevertir?.reasonCanceled === null);

  // ── 6. Cuatro check-ins a la vez sobre el mismo tiquete (T1)
  console.log('\n  Check-ins simultáneos');
  const tramosMulti = (await pedir('GET', `/flights?dateFrom=${dia(13)}&dateTo=${dia(17)}&search=MULTI1`, tokA)).json?.data || [];
  let bien = 0;
  for (let ronda = 0; ronda < 2; ronda++) {
    await Promise.all(tramosMulti.map(f => pedir('PUT', `/flights/${f.id}/checkin`, tokA, { checkin: 'realizado' })));
    const producto = await admin.prod_tiqueteria.findFirst({ where: { nro_reserva: 'MULTI1', empresa_id: A.id }, select: { checkin_status: true } });
    if (producto?.checkin_status === 'realizado') bien++;
    await Promise.all(tramosMulti.map(f => pedir('PUT', `/flights/${f.id}/checkin`, tokA, { checkin: 'pendiente' })));
  }
  comprobar('con los 4 tramos hechos a la vez, el producto queda realizado (2 de 2 rondas)', tramosMulti.length === 4 && bien === 2, `${bien}/2 con ${tramosMulti.length} tramos`);

  // ── 7. Otra agencia, ids y búsqueda
  console.log('\n  Otra agencia e ids');
  comprobar('un tramo de A pedido desde B: 404', (await pedir('GET', `/flights/${tramoRt.id}`, tokB)).status === 404);
  comprobar('el check-in de un tramo de A desde B: 404', (await pedir('PUT', `/flights/${tramoRt.id}/checkin`, tokB, { checkin: 'realizado' })).status === 404);
  comprobar('un vuelo de plan de A desde B: 404', (await pedir('GET', `/flights/${encodeURIComponent(idaPlan.id)}`, tokB)).status === 404);
  comprobar('B no ve vuelos de A', ((await pedir('GET', `/flights?dateFrom=${dia(0)}&dateTo=${dia(25)}&perPage=100`, tokB)).json?.data || []).length === 0);
  comprobar('un id mal formado: 400', (await pedir('GET', '/flights/no-es-un-id', tokA)).status === 400);
  comprobar('una búsqueda con dos palabras no da 500', una((await pedir('GET', '/flights/checkins?search=Viajero%20Prueba', tokA)).status, 200));

  // ── 8. Una venta anulada sale del calendario y de los contadores
  console.log('\n  Venta anulada');
  const anular = await pedir('POST', `/sales/${critico.json.data.id}/cancellation`, tokA, { reason: 'Prueba de vuelos: anular' });
  const trasAnular = await pedir('GET', `/flights?dateFrom=${dia(0)}&dateTo=${dia(25)}&perPage=100`, tokA);
  const cTras = await contadores();
  comprobar('sus vuelos desaparecen del calendario y de los contadores',
    una(anular.status, 200, 201) && !(trasAnular.json?.data || []).some(f => f.reservationNumber === 'CRIT01') && cTras.total === c.total - 1,
    `total ${c.total} -> ${cTras.total}`);

  // ── 9. Una venta de grupo se escribe por lotes (spec 010 T5): el tiempo no crece con las filas
  console.log('\n  Venta de grupo');
  const grupo = (k) => tiquete(
    [tramo('BOG', 'MDE', 14 + k), tramo('MDE', 'CTG', 14 + k, '12:00'), tramo('CTG', 'BAQ', 15 + k), tramo('BAQ', 'SMR', 15 + k, '15:00'),
      tramo('SMR', 'CLO', 16 + k), tramo('CLO', 'BOG', 16 + k, '18:00')],
    { reservationNumber: `GRUPO${k}`, passengers: pax(8, 40 + k) });
  const inicio = Date.now();
  const ventaGrupo = await vender(tokA, cliA, { ticketData: [grupo(0), grupo(1), grupo(2)] });
  const segundos = (Date.now() - inicio) / 1000;
  const lineas = await admin.detalle_venta.findMany({
    where: { venta_id: ventaGrupo.json?.data?.id },
    include: { prod_tiqueteria: { include: { tramos_vuelo: true } }, pasajeros_detalle: true },
  });
  comprobar('3 tiquetes de 6 tramos y 8 pasajeros: 201, con todas sus filas y en menos de 15 s',
    ventaGrupo.status === 201 && lineas.length === 3
      && lineas.every(l => l.prod_tiqueteria?.tramos_vuelo.length === 6 && l.pasajeros_detalle.length === 8) && segundos < 15,
    `HTTP ${ventaGrupo.status}, ${segundos.toFixed(1)} s`);

  await asientosYReserva(tokA, cliA, vender);
  await documentosDeViajeros(tokA, cliA, vender);
}

async function asientosYReserva(tokA, cliA, vender) {
  // ── 10. Asientos por pasajero y tramo, y reserva por pasajero (spec 012)
  console.log('\n  Asientos y reserva por pasajero');
  const legs = [tramo('BOG', 'MDE', 30), tramo('MDE', 'BOG', 34, '18:00')];
  const pasajeros = [
    { name: 'Titular Asientos Prueba', docType: 'CC', docNumber: '1040009901', esTitular: true, nroReserva: 'TIT123', nroTiquete: '1340009901',
      asientos: [{ tramo: 1, asiento: '12a' }, { tramo: 2, asiento: '14B' }] },
    { name: 'Acompana Asientos Prueba', docType: 'CC', docNumber: '1040009902', asientos: [{ tramo: 1, asiento: '12C' }, { tramo: 2, asiento: '14C' }] },
  ];
  // Spec 076: el ida y vuelta llega como lo arma el formulario, con la vuelta en `returnLeg` (tramo 2).
  const ok = await vender(tokA, cliA, { ticketData: [tiquete([legs[0]], { flightMode: 'round_trip', returnLeg: legs[1], reservationNumber: undefined, passengers: pasajeros })] });
  const filas = await admin.pasajeros_detalle.findMany({
    where: { detalle_venta: { venta_id: ok.json?.data?.id } }, orderBy: { es_titular: 'desc' },
    select: { asientos: true, nro_reserva: true },
  });
  const tiq = await admin.prod_tiqueteria.findFirst({ where: { detalle_venta: { venta_id: ok.json?.data?.id } }, select: { nro_reserva: true } });
  comprobar('dos pasajeros y dos tramos: se guardan los cuatro asientos (en mayúsculas)',
    ok.status === 201 && JSON.stringify(filas.map(f => f.asientos)) === JSON.stringify([
      [{ tramo: 1, asiento: '12A' }, { tramo: 2, asiento: '14B' }], [{ tramo: 1, asiento: '12C' }, { tramo: 2, asiento: '14C' }]]),
    `HTTP ${ok.status} ${JSON.stringify(ok.json?.error?.details || '')}`);
  comprobar('el acompañante sin reserva hereda la del titular, y el tiquete también',
    filas.every(f => f.nro_reserva === 'TIT123') && tiq?.nro_reserva === 'TIT123');
  const detalle = await pedir('GET', `/sales/${ok.json?.data?.id}/products/ticket`, tokA);
  comprobar('el detalle devuelve los asientos de cada pasajero',
    (detalle.json?.data?.[0]?.passengers || []).every(p => Array.isArray(p.asientos) && p.asientos.length === 2), `HTTP ${detalle.status}`);

  const malTramo = await vender(tokA, cliA, { ticketData: [tiquete(legs, { reservationNumber: undefined,
    passengers: [{ ...pasajeros[0], asientos: [{ tramo: 3, asiento: '1A' }] }] })] });
  comprobar('un asiento en un tramo que no existe: 422 en su campo',
    malTramo.status === 422 && (malTramo.json?.error?.details || []).some(d => d.field === 'ticketData.0.passengers.0.asientos.0.tramo'),
    `HTTP ${malTramo.status}`);
  const sinReserva = await vender(tokA, cliA, { ticketData: [tiquete(legs, { reservationNumber: undefined,
    passengers: [{ ...pasajeros[0], nroReserva: '' }] })] });
  comprobar('titular sin reserva: 422', sinReserva.status === 422
    && (sinReserva.json?.error?.details || []).some(d => d.field === 'ticketData.0.passengers.0.nroReserva'), `HTTP ${sinReserva.status}`);
}

async function documentosDeViajeros(tokA, cliA, vender) {
  // ── 11. El documento que acompaña a los nombres (`passengerDocs`): el de cada pasajero; el del
  // cliente solo sin pasajeros registrados (entonces viaja él), y ninguno con pasajeros sin documento.
  console.log('\n  Documentos de quien viaja');
  const venta = async (pnr, n) => vender(tokA, cliA, { ticketData: [tiquete([tramo('BOG', 'SMR', 40 + n)], { reservationNumber: pnr, passengers: pax(1, 60 + n) })] });
  const [conDoc, sinDoc, sinPax] = [await venta('DOCPAX', 0), await venta('DOCNUL', 1), await venta('DOCCLI', 2)];
  const creadas = [conDoc, sinDoc, sinPax].every(r => r.status === 201 && r.json?.data?.id);
  comprobar('las tres ventas se crean', creadas, [conDoc, sinDoc, sinPax].map(r => r.status).join(','));
  // `admin` va con el rol que salta la RLS, y Prisma ignora un filtro `undefined`: sin ids, las
  // escrituras de abajo tocarían filas de otras ventas (o la tabla entera). Se sale antes.
  if (!creadas) return;
  // Los pasajeros de una venta, por relación con la venta (no por una línea buscada aparte).
  const deLaVenta = (r) => ({ detalle_venta: { venta_id: r.json.data.id } });

  // Un pasajero sin documento (las altas lo exigen; los datos antiguos no siempre lo tienen).
  const paxSinDoc = await admin.pasajeros_detalle.findMany({ where: deLaVenta(sinDoc), select: { persona_id: true } });
  if (paxSinDoc.length !== 1) throw new Error(`DOCNUL debería tener un pasajero y tiene ${paxSinDoc.length}`);
  await admin.personas.update({ where: { id: paxSinDoc[0].persona_id }, data: { documento: null, tipo_documento_id: null } });
  const borrados = await admin.pasajeros_detalle.deleteMany({ where: deLaVenta(sinPax) });
  if (borrados.count !== 1) throw new Error(`DOCCLI debería tener un pasajero y se borraron ${borrados.count}`);

  const vuelos = (await pedir('GET', `/flights?dateFrom=${dia(40)}&dateTo=${dia(42)}&perPage=100`, tokA)).json?.data || [];
  const docsDe = (pnr) => vuelos.find(f => f.reservationNumber === pnr)?.passengerDocs;
  comprobar('con pasajero: su documento', docsDe('DOCPAX') === 'CC 1040000600', `${docsDe('DOCPAX')}`);
  comprobar('con un pasajero sin documento: ninguno (no el del cliente)', docsDe('DOCNUL') === null, `${docsDe('DOCNUL')}`);
  comprobar('sin pasajeros registrados: el del cliente', /930000001$/.test(docsDe('DOCCLI') || ''), `${docsDe('DOCCLI')}`);
}

ejecutar('Vuelos y check-in por la API', PREFIJO, main);
