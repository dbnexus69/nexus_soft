#!/usr/bin/env node
/**
 * Corregir los servicios de una venta (spec 045), por la API real. `pnpm test:correccion-venta-api`
 *
 * Alcance del permiso nuevo, venta anulada, dinero (total y comisión), check-in bloqueado, pasajeros,
 * asientos por tramo, revisada que se desmarca, concurrencia (409), paquetes, historial y RLS.
 * El check-in de un tramo se marca y se devuelve a pendiente directamente en la base (`admin`): lo
 * que se prueba es la corrección, no la pantalla de vuelos.
 *
 * Levanta su propio servidor y solo toca agencias cuyo slug empieza por `prueba-corr045-`.
 */
const { admin, CLAVE, comprobar, pedir, entrar, levantarServidor, montarAgencia, montarSuperadmin, ejecutar, uniqueDoc, abonoRepartido } = require('./montaje');

const PREFIJO = 'prueba-corr045-';
const h = (dia, hora) => `2027-03-${String(dia).padStart(2, '0')}T${hora}:00-05:00`;
const tramo = (origin, destination, salida, llegada) => ({ origin, destination, date: salida, arrivalDate: llegada, flightNumber: 'AV101', airline: '', baggagePlan: '' });
const pasajero = (name, doc, extra = {}) => ({ name, docType: 'CC', docNumber: doc, esTitular: false, nroReserva: 'RES045', nroTiquete: '12345678', ...extra });
const tiquete = (extra = {}) => ({
  supplierCost: 800000, ta: 100000, flightMode: 'one_way', observations: 'Inicial',
  legs: [tramo('BOG', 'MDE', h(1, '06:00'), h(1, '07:00'))],
  outboundStops: [tramo('MDE', 'BOG', h(1, '09:00'), h(1, '10:00'))],
  passengers: [pasajero('Ana Ruiz', '1045001', { esTitular: true, asientos: [{ tramo: 1, asiento: '1A' }, { tramo: 2, asiento: '2B' }] })],
  ...extra,
});
const venta = (clienteId, productos) => ({ clientId: clienteId, total: 1, status: 'credito', creditDueDate: '2027-12-31', ...productos });

async function main() {
  const A = await montarAgencia(PREFIJO, 'a');
  const B = await montarAgencia(PREFIJO, 'b');
  const correoSuper = await montarSuperadmin(A);
  await levantarServidor();
  const tokAdmin = await entrar(A.correo);
  const tokAdminB = await entrar(B.correo);

  // Asesor A: ver todas, corregir las suyas. Freelancer F: sin corregir (por defecto).
  for (const [correo, role] of [[`${A.slug}-asesor@prueba.local`, 'asesor'], [`${A.slug}-free@prueba.local`, 'freelancer']]) {
    const r = await pedir('POST', '/users', tokAdmin, { firstName: role, lastName: 'Prueba', email: correo, password: CLAVE, role, ...uniqueDoc() });
    if (r.status !== 201) throw new Error(`alta de ${role}: ${r.status} ${JSON.stringify(r.json?.error)}`);
  }
  const tokSuper = await entrar(correoSuper);
  const actuales = (await pedir('GET', '/roles/asesor/permissions', tokSuper)).json?.data || {};
  const guardado = await pedir('PUT', '/roles/asesor/permissions', tokSuper, {
    permissions: { ...actuales, sales: { ...actuales.sales, view: 'all', correct: 'own' } },
  });
  comprobar('el superadmin da a asesor "ver todas · corregir las suyas"', guardado.status === 200, `HTTP ${guardado.status} ${JSON.stringify(guardado.json?.error || '')}`);
  const tokAsesor = await entrar(`${A.slug}-asesor@prueba.local`);
  const tokFree = await entrar(`${A.slug}-free@prueba.local`);

  const cliente = (await pedir('POST', '/clients', tokAdmin, { firstName: 'Cliente', lastName: 'Corr', docType: 'CC', docNumber: '1045000' })).json?.data;
  const crear = async (tok, productos) => {
    const r = await pedir('POST', '/sales', tok, venta(cliente.id, productos));
    if (r.status !== 201) throw new Error(`alta de venta: ${r.status} ${JSON.stringify(r.json?.error)}`);
    return { ventaId: r.json.data.id, lineas: r.json.data.products };
  };
  // Un paso de la preparación que falle corta la prueba con su causa, en vez de dejar fallos sueltos después.
  const preparar = async (descripcion, peticion) => {
    const r = await peticion;
    if (![200, 201].includes(r.status)) throw new Error(`${descripcion}: ${r.status} ${JSON.stringify(r.json?.error)}`);
    return r;
  };
  const linea = (v, categoria, i = 0) => v.lineas.filter(l => l.category === categoria)[i].detalleId;
  const abrir = (tok, ventaId, lineId) => pedir('GET', `/sales/${ventaId}/products/${lineId}/correction`, tok);
  const guardar = (tok, ventaId, lineId, version, item) => pedir('PUT', `/sales/${ventaId}/products/${lineId}`, tok, { version, item });
  const prodTiquete = (lineId) => admin.prod_tiqueteria.findFirst({ where: { detalle_venta_id: lineId }, include: { tramos_vuelo: { orderBy: { orden: 'asc' } } } });

  // Venta del asesor: un tiquete de dos tramos y un hotel, con un abono parcial.
  const vA = await crear(tokAsesor, {
    ticketData: [tiquete()],
    hotelData: [{ hotelName: 'Hotel Sol', destination: 'Medellín', startDate: h(1, '15:00'), endDate: h(4, '12:00'), supplierCost: 300000, ta: 50000 }],
  });
  const tA = linea(vA, 'ticket');
  await preparar('abono del asesor', pedir('POST', `/sales/${vA.ventaId}/payments`, tokAsesor, await abonoRepartido(vA.ventaId, tokAsesor, 200000)));
  // Venta del freelancer: pagada y revisada.
  const vF = await crear(tokFree, { restaurantData: [{ reservationName: 'Cena', peopleCount: 2, supplierCost: 1000, ta: 500 }] });
  // `amount` es obligatorio aunque `isTotal` salde lo que queda (registerPaymentSchema).
  await preparar('pago total del freelancer', pedir('POST', `/sales/${vF.ventaId}/payments`, tokFree, { ...(await abonoRepartido(vF.ventaId, tokFree)), isTotal: true }));
  await preparar('marcar revisada', pedir('PATCH', `/sales/${vF.ventaId}/review-status`, tokAdmin, { isReviewed: true }));

  console.log('  Permiso y alcance');
  comprobar('1. sin `correct` (freelancer): 403', (await abrir(tokFree, vF.ventaId, linea(vF, 'restaurant'))).status === 403);
  comprobar('2. el asesor (corregir las suyas) en la venta del freelancer: 403', (await abrir(tokAsesor, vF.ventaId, linea(vF, 'restaurant'))).status === 403);

  console.log('\n  Corregir un tramo y el historial');
  const g = await abrir(tokAsesor, vA.ventaId, tA);
  const { item, version } = g.json?.data || {};
  comprobar('3. GET de corrección: item y versión', g.status === 200 && item?.legs?.length === 1 && Number.isInteger(version), `HTTP ${g.status} ${JSON.stringify(g.json?.error || '')}`);
  // Spec 048: el formulario trae día y hora por separado; mover la escala dos horas es un cambio de su hora.
  const nuevaFecha = { ...item, outboundStops: [{ ...item.outboundStops[0], time: '11:00', arrivalTime: '12:00' }] };
  const p4 = await guardar(tokAsesor, vA.ventaId, tA, version, nuevaFecha);
  comprobar('4. corregir la fecha del tramo 2: 200 y changed', p4.status === 200 && p4.json?.data?.changed === true, `HTTP ${p4.status} ${JSON.stringify(p4.json?.error || '')}`);
  const historial = (await pedir('GET', `/sales/${vA.ventaId}/corrections`, tokAsesor)).json?.data || [];
  comprobar('4. una entrada de historial con outboundStops.0.time', historial.length === 1 && historial[0].changes.some(c => c.campo === 'outboundStops.0.time'), JSON.stringify(historial));
  const reabierto = (await abrir(tokAsesor, vA.ventaId, tA)).json?.data;
  const p5 = await guardar(tokAsesor, vA.ventaId, tA, reabierto.version, reabierto.item);
  comprobar('5. guardar sin cambios: changed false', p5.status === 200 && p5.json?.data?.changed === false, `HTTP ${p5.status} ${JSON.stringify(p5.json)}`);
  comprobar('5. …y sin historial nuevo', ((await pedir('GET', `/sales/${vA.ventaId}/corrections`, tokAsesor)).json?.data || []).length === 1);

  console.log('\n  Check-in bloqueado');
  const vC = await crear(tokAdmin, { ticketData: [tiquete()] });
  const tC = linea(vC, 'ticket');
  const tramos = (await prodTiquete(tC)).tramos_vuelo;
  await admin.tramos_vuelo.update({ where: { id: tramos[0].id }, data: { checkin_status: 'realizado', checkin_docs: ['/uploads/doc-045.pdf'] } });
  let c = (await abrir(tokAdmin, vC.ventaId, tC)).json.data;
  const p6 = await guardar(tokAdmin, vC.ventaId, tC, c.version, { ...c.item, legs: [{ ...c.item.legs[0], date: '2027-03-02' }] });
  comprobar('6. cambiar la fecha del tramo 1 realizado: 422 en item.legs.0.date',
    p6.status === 422 && (p6.json?.error?.details || []).some(d => d.field === 'item.legs.0.date'), `HTTP ${p6.status} ${JSON.stringify(p6.json?.error)}`);
  const p7 = await guardar(tokAdmin, vC.ventaId, tC, c.version, { ...c.item, passengers: [...c.item.passengers, pasajero('Luis Gil', '1045002')] });
  comprobar('7. agregar un pasajero con el tramo 1 realizado: 422', p7.status === 422, `HTTP ${p7.status}`);
  await admin.tramos_vuelo.update({ where: { id: tramos[0].id }, data: { checkin_status: 'pendiente' } });
  c = (await abrir(tokAdmin, vC.ventaId, tC)).json.data;
  const p6b = await guardar(tokAdmin, vC.ventaId, tC, c.version, { ...c.item, legs: [{ ...c.item.legs[0], date: '2027-03-02', time: '06:00', arrivalDate: '2027-03-02', arrivalTime: '07:00' }] });
  const tramo1 = await admin.tramos_vuelo.findUnique({ where: { id: tramos[0].id } });
  comprobar('6. devuelto a pendiente: 200', p6b.status === 200, `HTTP ${p6b.status} ${JSON.stringify(p6b.json?.error || '')}`);
  comprobar('6. …el tramo conserva su id y sus documentos', JSON.stringify(tramo1?.checkin_docs) === JSON.stringify(['/uploads/doc-045.pdf']));

  console.log('\n  Dinero');
  let a = (await abrir(tokAdmin, vA.ventaId, tA)).json.data;
  const cabeceraAntes = await admin.ventas.findUnique({ where: { id: vA.ventaId } });
  await admin.ventas.update({ where: { id: vA.ventaId }, data: { monto_comision_bruto: cabeceraAntes.ta_total - 10 } });
  a = (await abrir(tokAdmin, vA.ventaId, tA)).json.data;
  const p8 = await guardar(tokAdmin, vA.ventaId, tA, a.version, { ...a.item, ta: a.item.ta - 1000 });
  const cabecera8 = await admin.ventas.findUnique({ where: { id: vA.ventaId } });
  comprobar('8. TA por debajo de la comisión: 400', p8.status === 400, `HTTP ${p8.status} ${JSON.stringify(p8.json?.error || '')}`);
  comprobar('8. …y la venta no cambia', cabecera8.monto_total === cabeceraAntes.monto_total && cabecera8.ta_total === cabeceraAntes.ta_total);
  await admin.ventas.update({ where: { id: vA.ventaId }, data: { monto_comision_bruto: 0 } });
  // El hotel de la venta vale 359.500: con 600.000 abonados, bajar el tiquete a 1 deja el total por debajo de lo pagado.
  await preparar('abono hasta 600.000', pedir('POST', `/sales/${vA.ventaId}/payments`, tokAdmin, await abonoRepartido(vA.ventaId, tokAdmin, 400000)));
  a = (await abrir(tokAdmin, vA.ventaId, tA)).json.data;
  const p9 = await guardar(tokAdmin, vA.ventaId, tA, a.version, { ...a.item, supplierCost: 1, ta: 0 }); // el costo tiene que ser > 0
  comprobar('9. total por debajo de lo abonado: 400', p9.status === 400, `HTTP ${p9.status} ${JSON.stringify(p9.json?.error || '')}`);
  const lineaAntes = await admin.detalle_venta.findUnique({ where: { id: tA } });
  const p18 = await guardar(tokAdmin, vA.ventaId, tA, a.version, { ...a.item, ta: a.item.ta + 100 });
  const lineaA = await admin.detalle_venta.findUnique({ where: { id: tA } });
  const cabecera18 = await admin.ventas.findUnique({ where: { id: vA.ventaId } });
  comprobar('18. subir la TA en 100: la línea sube 119 (con IVA)', p18.status === 200 && Math.round(lineaA.subtotal - lineaAntes.subtotal) === 119,
    `HTTP ${p18.status} ${JSON.stringify(p18.json?.error || '')} ${lineaAntes?.subtotal} → ${lineaA?.subtotal}`);
  comprobar('18. …y el total de la venta, igual', Math.round(cabecera18.monto_total - cabeceraAntes.monto_total) === 119, `${cabeceraAntes.monto_total} → ${cabecera18.monto_total}`);

  // Spec 069: el servicio que más recibió del proveedor en los abonos de arriba no puede bajar su costo por debajo de eso.
  const porLinea = await admin.sale_payment_allocations.groupBy({
    by: ['detalle_venta_id'], where: { detalle_venta: { venta_id: vA.ventaId } }, _sum: { supplier_amount: true },
  });
  const masAbonada = porLinea.sort((x, y) => y._sum.supplier_amount - x._sum.supplier_amount)[0];
  const abonadoProveedor = masAbonada?._sum.supplier_amount || 0;
  a = (await abrir(tokAdmin, vA.ventaId, masAbonada?.detalle_venta_id)).json.data;
  const p069 = await guardar(tokAdmin, vA.ventaId, masAbonada?.detalle_venta_id, a.version, { ...a.item, supplierCost: abonadoProveedor - 1 });
  comprobar('069. costo del proveedor por debajo de lo ya abonado al proveedor: 400',
    abonadoProveedor > 0 && p069.status === 400 && /abonado al proveedor/.test(p069.json?.error?.message || ''),
    `abonado ${abonadoProveedor}, HTTP ${p069.status} ${JSON.stringify(p069.json?.error || '')}`);

  console.log('\n  Venta pagada y revisada');
  const f = (await abrir(tokAdmin, vF.ventaId, linea(vF, 'restaurant'))).json.data;
  const p10 = await guardar(tokAdmin, vF.ventaId, linea(vF, 'restaurant'), f.version, { ...f.item, ta: f.item.ta + 1000 });
  const ventaF = (await pedir('GET', `/sales/${vF.ventaId}`, tokAdmin)).json?.data;
  comprobar('10. subir el total de una venta pagada: abonado y sin revisar',
    p10.status === 200 && ventaF?.status === 'abonado' && ventaF?.isReviewed === false, `HTTP ${p10.status} ${ventaF?.status} ${ventaF?.isReviewed}`);
  const hF = (await pedir('GET', `/sales/${vF.ventaId}/corrections`, tokAdmin)).json?.data || [];
  comprobar('10. el historial guarda que estaba revisada', hF[0]?.wasReviewed === true);

  console.log('\n  Concurrencia');
  a = (await abrir(tokAdmin, vA.ventaId, tA)).json.data;
  await pedir('POST', `/sales/${vA.ventaId}/payments`, tokAdmin, await abonoRepartido(vA.ventaId, tokAdmin, 1000));
  const p11 = await guardar(tokAdmin, vA.ventaId, tA, a.version, { ...a.item, observations: 'Tarde' });
  comprobar('11. un pago entre abrir y guardar: 409', p11.status === 409 && p11.json?.error?.code === 'SALE_VERSION_CONFLICT', `HTTP ${p11.status} ${JSON.stringify(p11.json?.error)}`);

  console.log('\n  Paquetes');
  const vP = await crear(tokAdmin, {
    planData: [{ planName: 'Caribe', startDate: h(10, '00:00'), endDate: h(15, '00:00'), flightDepartureDate: h(10, '06:00'), flightReturnDate: h(15, '18:00'),
      supplierCost: 1000000, ta: 200000, guests: [{ name: 'Ana Ruiz', docType: 'CC', docNumber: '1045001' }] }],
    hotelData: [{ hotelName: 'Hotel Hijo', destination: 'San Andrés', startDate: h(10, '15:00'), endDate: h(15, '12:00'), supplierCost: 1000, ta: 0, linkedToPlanIndex: 0 }],
  });
  const hijo = linea(vP, 'hotel');
  const planAntes = await admin.detalle_venta.findUnique({ where: { id: linea(vP, 'plan') } });
  const p = (await abrir(tokAdmin, vP.ventaId, hijo)).json?.data;
  const p12 = await guardar(tokAdmin, vP.ventaId, hijo, p?.version, { ...p?.item, hotelName: 'Hotel Hijo Corregido' });
  const hijoDespues = await admin.detalle_venta.findUnique({ where: { id: hijo } });
  const planDespues = await admin.detalle_venta.findUnique({ where: { id: linea(vP, 'plan') } });
  comprobar('12. corregir el hijo de un paquete: 200 y conserva parentDetalleId',
    p12.status === 200 && hijoDespues.parentDetalleId === planAntes.id, `HTTP ${p12.status} ${JSON.stringify(p12.json?.error || '')}`);
  comprobar('12. …y el paquete no cambia', JSON.stringify(planDespues) === JSON.stringify(planAntes));

  console.log('\n  Tiquete con todo el check-in hecho');
  const vR = await crear(tokAdmin, { ticketData: [tiquete()] });
  const tR = linea(vR, 'ticket');
  await admin.tramos_vuelo.updateMany({ where: { prod_tiqueteria: { detalle_venta_id: tR } }, data: { checkin_status: 'realizado' } });
  await admin.prod_tiqueteria.updateMany({ where: { detalle_venta_id: tR }, data: { checkin_status: 'realizado' } });
  const r = (await abrir(tokAdmin, vR.ventaId, tR)).json.data;
  const p16 = await guardar(tokAdmin, vR.ventaId, tR, r.version, { ...r.item, observations: 'Corregida' });
  comprobar('16. corregir las observaciones: 200 y el tiquete sigue realizado',
    p16.status === 200 && (await prodTiquete(tR)).checkin_status === 'realizado', `HTTP ${p16.status} ${JSON.stringify(p16.json?.error || '')}`);
  const ajeno = (await prodTiquete(tA)).tramos_vuelo[0];
  const r2 = (await abrir(tokAdmin, vR.ventaId, tR)).json.data; // el 16 guardó: la versión cambió
  const p17 = await guardar(tokAdmin, vR.ventaId, tR, r2.version, { ...r2.item, legs: [{ ...r2.item.legs[0], id: ajeno.id }] });
  const ajenoDespues = await admin.tramos_vuelo.findUnique({ where: { id: ajeno.id } });
  comprobar('17. el id de un tramo de otra venta: 422', p17.status === 422, `HTTP ${p17.status}`);
  comprobar('17. …y ese tramo no cambia', ajenoDespues.salida.getTime() === ajeno.salida.getTime() && ajenoDespues.prod_tiqueteria_id === ajeno.prod_tiqueteria_id);

  console.log('\n  Asientos que siguen a su tramo');
  const vS = await crear(tokAdmin, { ticketData: [tiquete()] });
  const tS = linea(vS, 'ticket');
  const [s1, s2] = (await prodTiquete(tS)).tramos_vuelo;
  await admin.tramos_vuelo.update({ where: { id: s2.id }, data: { checkin_status: 'realizado', checkin_docs: ['/uploads/doc-045b.pdf'] } });
  const s = (await abrir(tokAdmin, vS.ventaId, tS)).json.data;
  const p19 = await guardar(tokAdmin, vS.ventaId, tS, s.version, { ...s.item, legs: [s.item.outboundStops[0]], outboundStops: [] });
  const despues = await prodTiquete(tS);
  const pax = await admin.pasajeros_detalle.findFirst({ where: { detalle_venta_id: tS } });
  comprobar('19. quitar el tramo 1 con el 2 realizado: 200', p19.status === 200, `HTTP ${p19.status} ${JSON.stringify(p19.json?.error || '')}`);
  comprobar('19. …el tramo 2 queda solo, con su id, su check-in y sus documentos, en orden 1',
    despues.tramos_vuelo.length === 1 && despues.tramos_vuelo[0].id === s2.id && despues.tramos_vuelo[0].orden === 1
      && despues.tramos_vuelo[0].checkin_status === 'realizado' && JSON.stringify(despues.tramos_vuelo[0].checkin_docs) === JSON.stringify(['/uploads/doc-045b.pdf']));
  comprobar('19. …y su asiento pasa al tramo 1', JSON.stringify(pax?.asientos) === JSON.stringify([{ tramo: 1, asiento: '2B' }]), JSON.stringify(pax?.asientos));
  comprobar('19. el tramo 1 se borró', !(await admin.tramos_vuelo.findUnique({ where: { id: s1.id } })));

  console.log('\n  Venta antigua incompleta');
  const vV = await crear(tokAdmin, { ticketData: [tiquete()] });
  const tV = linea(vV, 'ticket');
  await admin.pasajeros_detalle.updateMany({ where: { detalle_venta_id: tV }, data: { nro_reserva: null } });
  await admin.prod_tiqueteria.updateMany({ where: { detalle_venta_id: tV }, data: { nro_reserva: null } });
  const v = (await abrir(tokAdmin, vV.ventaId, tV)).json.data;
  const p20 = await guardar(tokAdmin, vV.ventaId, tV, v.version, v.item);
  comprobar('20. sin la reserva del titular y sin cambios: 422 con el campo',
    p20.status === 422 && (p20.json?.error?.details || []).some(d => d.field.endsWith('nroReserva')), `HTTP ${p20.status} ${JSON.stringify(p20.json?.error)}`);

  // Una venta guardada con las reglas anteriores (PNR de 10, sin tiquete del titular ni vuelo en un tramo): se
  // corrige el precio sin rehacer esos datos, pero si se tocan, valen las reglas de hoy.
  const vL = await crear(tokAdmin, { ticketData: [tiquete()] });
  const tL = linea(vL, 'ticket');
  await admin.pasajeros_detalle.updateMany({ where: { detalle_venta_id: tL }, data: { nro_reserva: 'ABCDEFGHIJ', nro_tiquete: null } });
  await admin.prod_tiqueteria.updateMany({ where: { detalle_venta_id: tL }, data: { nro_reserva: 'ABCDEFGHIJ' } });
  await admin.tramos_vuelo.updateMany({ where: { prod_tiqueteria: { detalle_venta_id: tL } }, data: { nro_vuelo_tramo: null } });
  const l = (await abrir(tokAdmin, vL.ventaId, tL)).json.data;
  const p21 = await guardar(tokAdmin, vL.ventaId, tL, l.version, { ...l.item, ta: Number(l.item.ta) + 100 });
  comprobar('21. venta antigua (PNR de 10, sin tiquete ni vuelo): corregir el precio, 200', p21.status === 200, `HTTP ${p21.status} ${JSON.stringify(p21.json?.error)}`);
  const l2 = (await abrir(tokAdmin, vL.ventaId, tL)).json.data;
  const conPnr = (nroReserva) => ({ ...l2.item, passengers: l2.item.passengers.map((p, i) => (i === 0 ? { ...p, nroReserva } : p)) });
  const p21b = await guardar(tokAdmin, vL.ventaId, tL, l2.version, conPnr('ABCDEFGHIK'));
  comprobar('21. …cambiar el PNR a otro de 10: 422 en su campo',
    p21b.status === 422 && (p21b.json?.error?.details || []).some(d => d.field === 'item.passengers.0.nroReserva'), `HTTP ${p21b.status} ${JSON.stringify(p21b.json?.error)}`);
  const p21c = await guardar(tokAdmin, vL.ventaId, tL, l2.version, { ...l2.item, legs: l2.item.legs.map(leg => ({ ...leg, flightNumber: 'A1' })) });
  comprobar('21. …escribir un vuelo de 2 caracteres: 422 en su campo',
    p21c.status === 422 && (p21c.json?.error?.details || []).some(d => d.field === 'item.legs.0.flightNumber'), `HTTP ${p21c.status} ${JSON.stringify(p21c.json?.error)}`);

  console.log('\n  Venta anulada, historial y otra agencia');
  const vN = await crear(tokAdmin, { restaurantData: [{ reservationName: 'Anulada', peopleCount: 2, supplierCost: 1000, ta: 500 }] });
  const n = (await abrir(tokAdmin, vN.ventaId, linea(vN, 'restaurant'))).json.data;
  await pedir('POST', `/sales/${vN.ventaId}/cancellation`, tokAdmin, { reason: 'Prueba de la spec 045' });
  comprobar('13. abrir la corrección de una venta anulada: 400', (await abrir(tokAdmin, vN.ventaId, linea(vN, 'restaurant'))).status === 400);
  const p13 = await guardar(tokAdmin, vN.ventaId, linea(vN, 'restaurant'), n.version + 1, n.item);
  comprobar('13. …ni guardarla: 400 o 409', [400, 409].includes(p13.status), `HTTP ${p13.status}`);
  comprobar('14. el asesor ve el historial de su venta', ((await pedir('GET', `/sales/${vA.ventaId}/corrections`, tokAsesor)).json?.data || []).length >= 1);
  comprobar('15. otra agencia no abre la corrección: 404', (await abrir(tokAdminB, vA.ventaId, tA)).status === 404);
  comprobar('15. …ni la guarda: 404', (await guardar(tokAdminB, vA.ventaId, tA, 1, item)).status === 404);
  comprobar('15. …ni ve el historial: 404', (await pedir('GET', `/sales/${vA.ventaId}/corrections`, tokAdminB)).status === 404);
}

ejecutar('Corregir los servicios de una venta (spec 045)', PREFIJO, main);
