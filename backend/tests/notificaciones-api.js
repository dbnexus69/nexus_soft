#!/usr/bin/env node
/**
 * Avisos de la campana por la API real (spec 058). `pnpm test:notificaciones`
 *
 * Dos agencias y un asesor en la base local: la ventana de check-in (47 h sí, 49 h no; realizado, cancelado,
 * de venta anulada o ya salido no), el cambio de la ventana a 72 h reflejado en la campana, en el filtro
 * «crítico» de itinerarios y en el panel del dashboard, los créditos vencidos y por vencer (hoy y +3 días sí,
 * +4 no, pagado o anulado no), el alcance `own` del asesor, un asesor sin permiso de ver ventas, el aislamiento
 * entre agencias y que un aviso desaparece al resolverse.
 *
 * Las salidas y los vencimientos exactos se fijan en la base con el rol de migraciones (la API no deja crear
 * un crédito vencido); todo lo demás va por la API. Solo toca agencias cuyo slug empieza por `prueba-avisos058-`.
 */
const { admin, BASE, CLAVE, comprobar, pedir, entrar, uniqueDoc, levantarServidor, montarAgencia, ventaMinima, ejecutar, abonoRepartido, catalogoDeTiquetes, tiquete076 } = require('./montaje');
const crypto = require('crypto');
const { fechaEnColombia } = require('../src/utils/fechas');

const PREFIJO = 'prueba-avisos058-';
const HORA = 3600e3;
// Día de Bogotá a `n` días de hoy, guardado como lo guarda el servidor: medianoche UTC de ese día (spec 048).
const diaGuardado = (n) => new Date(`${fechaEnColombia(new Date(Date.now() + n * 86400e3))}T00:00:00.000Z`);
const diaLejano = fechaEnColombia(new Date(Date.now() + 60 * 86400e3));

async function main() {
  const A = await montarAgencia(PREFIJO, 'a');
  const B = await montarAgencia(PREFIJO, 'b');
  await levantarServidor();
  const tokA = await entrar(A.correo);
  const tokB = await entrar(B.correo);

  const correoAsesor = `${A.slug}-asesor@prueba.local`;
  const alta = await pedir('POST', '/users', tokA, { firstName: 'Asesor', lastName: 'Avisos', email: correoAsesor, password: CLAVE, role: 'asesor', ...uniqueDoc() });
  if (alta.status !== 201) throw new Error(`alta del asesor: ${alta.status} ${JSON.stringify(alta.json?.error)}`);
  let tokAsesor = await entrar(correoAsesor);

  const cliente = async (token, nombre, doc) => {
    const r = await pedir('POST', '/clients', token, { firstName: nombre, lastName: 'Avisos', docType: 'CC', docNumber: doc });
    if (r.status !== 201) throw new Error(`cliente: ${r.status} ${JSON.stringify(r.json?.error)}`);
    return r.json.data.id;
  };
  const cliA = await cliente(tokA, 'Ana', '1058001');
  const cliAsesor = await cliente(tokAsesor, 'Beto', '1058002');
  const cliB = await cliente(tokB, 'Carla', '1058003');

  const vender = async (token, clienteId, extra) => {
    const r = await pedir('POST', '/sales', token, ventaMinima(clienteId, { creditDueDate: diaLejano, ...extra }));
    if (r.status !== 201) throw new Error(`venta: ${r.status} ${JSON.stringify(r.json?.error)}`);
    return r.json.data.id;
  };

  // Un tiquete de un tramo; la salida exacta se fija después en la base. Devuelve el id del tramo.
  // Spec 076: los tiquetes van por id; el asesor usa el proveedor de su agencia (no puede crear uno).
  const catA = await catalogoDeTiquetes(tokA);
  const catalogos = new Map([[tokA, catA], [tokAsesor, await catalogoDeTiquetes(tokAsesor, { proveedorId: catA.proveedorId })], [tokB, await catalogoDeTiquetes(tokB)]]);
  let pnr = 0;
  const tiquete = async (token, clienteId, horasDesdeAhora) => {
    const reserva = `AV58${String(++pnr).padStart(2, '0')}`;
    const venta = await vender(token, clienteId, {
      restaurantData: undefined,
      ticketData: [await tiquete076(catalogos.get(token), { ta: 50000, supplierCost: 300000, flightMode: 'one_way', reservationNumber: reserva,
        legs: [{ origin: 'BOG', destination: 'MDE', date: diaLejano, departureTime: '08:00', flightNumber: 'AV101' }],
        passengers: [{ name: `Viajero ${pnr} Avisos`, docType: 'CC', docNumber: String(1058100 + pnr), esTitular: true, nroTiquete: String(13058100 + pnr) }] })],
    });
    const tramo = await admin.tramos_vuelo.findFirst({ where: { empresa_id: { in: [A.id, B.id] }, prod_tiqueteria: { nro_reserva: reserva } }, select: { id: true } });
    await admin.tramos_vuelo.update({ where: { id: tramo.id }, data: { salida: new Date(Date.now() + horasDesdeAhora * HORA) } });
    return { venta, tramo: tramo.id };
  };

  // Un crédito con vencimiento a `dias` de hoy (negativo: ya vencido).
  const credito = async (token, clienteId, dias) => {
    const venta = await vender(token, clienteId, {});
    await admin.ventas.update({ where: { id: venta }, data: { fecha_vence_credito: diaGuardado(dias) } });
    return venta;
  };

  const avisos = async (token) => {
    const r = await pedir('GET', '/notifications', token);
    return { status: r.status, data: r.json?.data };
  };
  const tramosAvisados = (data) => (data?.checkins?.items || []).map(f => String(f.id));
  const ventasAvisadas = (data) => (data?.credits?.items || []).map(c => c.saleId);

  // ── Check-ins
  console.log('  Check-ins con la ventana por defecto (48 h)');
  const t47 = await tiquete(tokA, cliA, 47);
  const t49 = await tiquete(tokA, cliA, 49);
  const tHecho = await tiquete(tokA, cliA, 10);
  const tCancelado = await tiquete(tokA, cliA, 11);
  const tAnulada = await tiquete(tokA, cliA, 12);
  const tSalido = await tiquete(tokA, cliA, -2);
  const tAsesor = await tiquete(tokAsesor, cliAsesor, 20);
  const tB = await tiquete(tokB, cliB, 5);

  const hecho = await pedir('PUT', `/flights/${tHecho.tramo}/checkin`, tokA, { checkin: 'realizado', sinEnvio: true });
  const cancelado = await pedir('POST', `/flights/${tCancelado.tramo}/checkin/cancellation`, tokA, { reasonCanceled: 'El cliente cambió de fecha' });
  const anulada = await pedir('POST', `/sales/${tAnulada.venta}/cancellation`, tokA, { reason: 'Prueba de avisos' });
  comprobar('se preparan un check-in hecho, uno cancelado y una venta anulada',
    hecho.status === 200 && cancelado.status === 200 && [200, 204].includes(anulada.status), `${hecho.status} ${cancelado.status} ${anulada.status}`);

  let r = await avisos(tokA);
  let ids = tramosAvisados(r.data);
  comprobar('200 y la ventana de 48 h', r.status === 200 && r.data?.checkins?.windowHours === 48, `HTTP ${r.status} ${r.data?.checkins?.windowHours}`);
  comprobar('sale el de 47 h', ids.includes(String(t47.tramo)));
  comprobar('no sale el de 49 h', !ids.includes(String(t49.tramo)));
  comprobar('no salen el realizado, el cancelado ni el de la venta anulada',
    ![tHecho, tCancelado, tAnulada].some(t => ids.includes(String(t.tramo))));
  comprobar('no sale uno cuya salida ya pasó (S2)', !ids.includes(String(tSalido.tramo)));
  comprobar('el admin ve también el del asesor, y nada de B',
    ids.includes(String(tAsesor.tramo)) && !ids.includes(String(tB.tramo)) && r.data?.checkins?.count === 2, `count ${r.data?.checkins?.count}`);

  const asesor = await avisos(tokAsesor);
  comprobar('el asesor (alcance own) ve solo el suyo',
    asesor.data?.checkins?.count === 1 && tramosAvisados(asesor.data).join() === String(tAsesor.tramo), JSON.stringify(tramosAvisados(asesor.data)));

  console.log('\n  La ventana cambia a 72 h en todas partes (S3)');
  const patch = await pedir('PATCH', '/company-profile', tokA, { checkinNoticeHours: 72 });
  comprobar('el admin guarda 72 h', patch.status === 200 && patch.json?.data?.checkinNoticeHours === 72, `HTTP ${patch.status}`);
  const fuera = await pedir('PATCH', '/company-profile', tokA, { checkinNoticeHours: 169 });
  comprobar('169 h: 422 en checkinNoticeHours', fuera.status === 422 && fuera.json?.error?.details?.[0]?.field === 'checkinNoticeHours', `HTTP ${fuera.status}`);
  const delAsesor = await pedir('PATCH', '/company-profile', tokAsesor, { checkinNoticeHours: 24 });
  comprobar('el asesor no puede cambiarla (S5)', delAsesor.status === 403, `HTTP ${delAsesor.status}`);

  r = await avisos(tokA);
  ids = tramosAvisados(r.data);
  comprobar('la campana ya incluye el de 49 h', ids.includes(String(t49.tramo)) && r.data?.checkins?.windowHours === 72 && r.data?.checkins?.count === 3,
    `count ${r.data?.checkins?.count}`);
  const criticos = await pedir('GET', `/flights/checkins?status=critico&perPage=100`, tokA);
  comprobar('el filtro «crítico» de itinerarios también (y manda la ventana en meta)',
    criticos.json?.meta?.counts?.critico === 3 && criticos.json?.meta?.criticalHours === 72 && (criticos.json?.data || []).some(f => String(f.id) === String(t49.tramo)),
    JSON.stringify({ counts: criticos.json?.meta?.counts, h: criticos.json?.meta?.criticalHours }));
  const atencion = await pedir('GET', '/stats/attention', tokA);
  comprobar('y el panel del dashboard', atencion.json?.data?.criticalCheckins?.count === 3 && atencion.json?.data?.criticalCheckins?.windowHours === 72,
    JSON.stringify(atencion.json?.data?.criticalCheckins));
  const deB = await avisos(tokB);
  comprobar('la ventana de A no cambia la de B', deB.data?.checkins?.windowHours === 48 && tramosAvisados(deB.data).join() === String(tB.tramo),
    JSON.stringify(deB.data?.checkins?.windowHours));

  const resuelto = await pedir('PUT', `/flights/${t47.tramo}/checkin`, tokA, { checkin: 'realizado', sinEnvio: true });
  r = await avisos(tokA);
  comprobar('hacer el check-in quita el aviso', resuelto.status === 200 && !tramosAvisados(r.data).includes(String(t47.tramo)) && r.data?.checkins?.count === 2,
    `HTTP ${resuelto.status}, count ${r.data?.checkins?.count}`);

  // ── Créditos
  console.log('\n  Créditos con la ventana por defecto (3 días)');
  const cHoy = await credito(tokA, cliA, 0);
  const c3 = await credito(tokA, cliA, 3);
  const c4 = await credito(tokA, cliA, 4);
  const cVencido = await credito(tokA, cliA, -1);
  const cPagado = await credito(tokA, cliA, 1);
  const cAnulado = await credito(tokA, cliA, 1);
  const cAsesor = await credito(tokAsesor, cliAsesor, 2);
  const cB = await credito(tokB, cliB, 1);
  await pedir('POST', `/sales/${cAnulado}/cancellation`, tokA, { reason: 'Prueba de avisos' });

  r = await avisos(tokA);
  let ventas = ventasAvisadas(r.data);
  const item = (id) => (r.data?.credits?.items || []).find(c => c.saleId === id);
  comprobar('vence hoy: por vencer, no vencido (hoy de Bogotá)', item(cHoy)?.overdue === false, JSON.stringify(item(cHoy)));
  comprobar('vence en 3 días: sale', ventas.includes(c3));
  comprobar('vence en 4 días: no sale', !ventas.includes(c4));
  comprobar('vencido ayer: sale como vencido (S1)', item(cVencido)?.overdue === true, JSON.stringify(item(cVencido)));
  comprobar('el anulado no sale', !ventas.includes(cAnulado));
  comprobar('lleva número de la agencia, cliente, saldo y vencimiento como día',
    item(c3)?.saleNumber > 0 && item(c3)?.client?.startsWith('Ana') && item(c3)?.balance > 0 && /^\d{4}-\d{2}-\d{2}$/.test(item(c3)?.dueDate || ''), JSON.stringify(item(c3)));
  comprobar('conteos: 1 vencido; 4 por vencer (hoy, +1, +2 del asesor y +3); nada de B',
    r.data?.credits?.overdue?.count === 1 && r.data?.credits?.dueSoon?.count === 4 && !ventas.includes(cB),
    JSON.stringify({ overdue: r.data?.credits?.overdue, dueSoon: r.data?.credits?.dueSoon }));
  comprobar('cada crédito trae su cliente, para enlazar a su cartera', item(c3)?.clientId === cliA, JSON.stringify(item(c3)));
  const deUnCliente = await pedir('GET', `/sales/credit?clientId=${cliA}&perPage=50`, tokA);
  comprobar('la cartera filtra por clientId: solo ese cliente', deUnCliente.status === 200 && deUnCliente.json?.data?.length === 1 && deUnCliente.json.data[0].client?.id === cliA,
    `HTTP ${deUnCliente.status} ${JSON.stringify((deUnCliente.json?.data || []).map(f => f.client?.id))}`);
  const ventaDelAsesor = await admin.ventas.findUnique({ where: { id: cAsesor }, select: { numero: true } });
  const porNumero = await pedir('GET', `/sales/credit?search=${String(ventaDelAsesor.numero).padStart(4, '0')}`, tokA);
  comprobar('la cartera busca por el número de la agencia, con ceros a la izquierda', porNumero.json?.data?.length === 1 && porNumero.json.data[0].client?.id === cliAsesor,
    JSON.stringify((porNumero.json?.data || []).map(f => f.client?.id)));
  const porId = await pedir('GET', `/sales/credit?search=${cAsesor}`, tokA);
  comprobar('y no por el id global de la venta', ventaDelAsesor.numero !== cAsesor && porId.status === 200 && porId.json?.data?.length === 0,
    `numero ${ventaDelAsesor.numero}, id ${cAsesor}, filas ${porId.json?.data?.length}`);
  const soloLaVenta = await pedir('GET', `/sales/credit/${cliA}?saleId=${c4}`, tokA);
  comprobar('el detalle del cliente con saleId trae solo esa venta (aunque tenga más créditos)',
    soloLaVenta.status === 200 && soloLaVenta.json?.data?.length === 1 && soloLaVenta.json.data[0].saleId === c4 && soloLaVenta.json?.meta?.total === 1
      && soloLaVenta.json?.meta?.summary?.activeCredits > 1,
    `HTTP ${soloLaVenta.status} ${JSON.stringify({ n: soloLaVenta.json?.data?.length, activos: soloLaVenta.json?.meta?.summary?.activeCredits })}`);
  const ventaMala = await pedir('GET', `/sales/credit/${cliA}?saleId=abc`, tokA);
  comprobar('saleId que no es un número: 400', ventaMala.status === 400, `HTTP ${ventaMala.status}`);
  const clienteMalo = await pedir('GET', '/sales/credit?clientId=abc', tokA);
  comprobar('clientId que no es un número: 422', clienteMalo.status === 422, `HTTP ${clienteMalo.status}`);
  comprobar('el total suma check-ins y créditos', r.data?.total === r.data.checkins.count + r.data.credits.overdue.count + r.data.credits.dueSoon.count);
  const panel = await pedir('GET', '/stats/attention', tokA);
  comprobar('el panel del dashboard cuenta el mismo vencido (hoy de Bogotá en los dos)', panel.json?.data?.overdueCredit?.count === 1,
    JSON.stringify(panel.json?.data?.overdueCredit));

  const pago = await pedir('POST', `/sales/${cPagado}/payments`, tokA, { ...(await abonoRepartido(cPagado, tokA)), isTotal: true });
  r = await avisos(tokA);
  comprobar('pagar el saldo quita el aviso', [200, 201].includes(pago.status) && !ventasAvisadas(r.data).includes(cPagado) && r.data?.credits?.dueSoon?.count === 3,
    `HTTP ${pago.status}, dueSoon ${r.data?.credits?.dueSoon?.count}`);

  const patchDias = await pedir('PATCH', '/company-profile', tokA, { creditNoticeDays: 4 });
  r = await avisos(tokA);
  comprobar('con 4 días entra el de +4', patchDias.status === 200 && ventasAvisadas(r.data).includes(c4) && r.data?.credits?.windowDays === 4,
    `HTTP ${patchDias.status}`);

  console.log('\n  Alcance');
  const propios = await avisos(tokAsesor);
  comprobar('el asesor ve solo su crédito', ventasAvisadas(propios.data).join() === String(cAsesor) && propios.data?.credits?.dueSoon?.count === 1,
    JSON.stringify(ventasAvisadas(propios.data)));
  const otraB = await avisos(tokB);
  comprobar('B ve solo el suyo', ventasAvisadas(otraB.data).join() === String(cB), JSON.stringify(ventasAvisadas(otraB.data)));

  // Sin permiso de ver ventas: la sección de créditos no viaja. El permiso se lee al iniciar sesión.
  const rol = await admin.roles.findFirst({ where: { empresa_id: A.id, nombre: 'asesor' } });
  const permiso = await admin.permisos.findFirst({ where: { modulo: 'sales', accion: 'view' } });
  await admin.permisos_rol.upsert({
    where: { rol_id_permiso_id: { rol_id: rol.id, permiso_id: permiso.id } },
    create: { rol_id: rol.id, permiso_id: permiso.id, valor: 'false', empresa_id: A.id },
    update: { valor: 'false' },
  });
  tokAsesor = await entrar(correoAsesor);
  const sinVentas = await avisos(tokAsesor);
  comprobar('sin ver ventas: sin sección de créditos, con la de check-ins',
    sinVentas.status === 200 && !('credits' in (sinVentas.data || {})) && sinVentas.data?.checkins?.count === 1 && sinVentas.data?.total === 1,
    JSON.stringify(Object.keys(sinVentas.data || {})));
  comprobar('sin sesión: 401', (await pedir('GET', '/notifications', null)).status === 401);

  // Una consulta automática (`X-Nexus-Background: 1`) valida la sesión pero no la renueva ni la deja en caché.
  // Una sesión recién creada no está en la caché del servidor, así que la primera petición va a la base.
  console.log('\n  Consultas automáticas y sesión');
  const tokSegundoPlano = await entrar(A.correo);
  const hash = crypto.createHash('sha256').update(tokSegundoPlano).digest('hex');
  const corta = new Date(Date.now() + 10 * 60e3);
  await admin.sesiones.updateMany({ where: { token_hash: hash }, data: { expires_at: corta } });
  const venceEn = async () => (await admin.sesiones.findFirst({ where: { token_hash: hash }, select: { expires_at: true } }))?.expires_at?.getTime();
  const automatica = await fetch(`${BASE}/api/v1/notifications`, { headers: { Authorization: `Bearer ${tokSegundoPlano}`, 'X-Nexus-Background': '1' } });
  comprobar('la consulta automática responde 200', automatica.status === 200, `HTTP ${automatica.status}`);
  comprobar('y no renueva la sesión', Math.abs((await venceEn()) - corta.getTime()) < 1000, `${new Date(await venceEn()).toISOString()} ≠ ${corta.toISOString()}`);
  const delUsuario = await pedir('GET', '/notifications', tokSegundoPlano);
  comprobar('la siguiente petición del usuario sí la renueva (la automática no la dejó en caché)',
    delUsuario.status === 200 && (await venceEn()) > Date.now() + 25 * 60e3, new Date(await venceEn()).toISOString());

}

ejecutar('Avisos de check-in y crédito (spec 058)', PREFIJO, main);
