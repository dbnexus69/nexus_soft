#!/usr/bin/env node
/**
 * Corregir un abono ya aplicado (spec 074), por la API real. `pnpm test:correccion-abonos-api`
 *
 * Reparto equivocado: revertir la aplicación y re-aplicar el mismo ingreso con el reparto correcto;
 * el revertido se sigue listando (tachado, con su motivo) sin contar en ningún saldo; no se revierte
 * así la que financia un préstamo (400) ni sobre una venta anulada (400); revertir dos veces la misma
 * (409); aislamiento entre agencias (404). Un abono legado (sin ingreso) queda sin aplicar en un ingreso
 * nuevo con su monto, método, referencia y fecha; y durante una suplantación anular o revertir es 400.
 *
 * Levanta su propio servidor y solo toca agencias cuyo slug empieza por `prueba-correccion074-`.
 */
const { randomUUID } = require('crypto');
const {
  admin, CLAVE, comprobar, pedir, entrar, levantarServidor, montarAgencia, montarSuperadmin, ejecutar, uniqueDoc, repartoDe,
} = require('./montaje');

const PREFIJO = 'prueba-correccion074-';

const ventaCredito = (clienteId, productos) => ({
  clientId: clienteId, total: 1, status: 'credito', creditDueDate: '2027-12-31', ...productos,
});
// Sin IVA y sin TA: el costo del proveedor es todo el valor de la línea, montos en pesos exactos.
const servicio = (nombre, costo) => ({ reservationName: nombre, peopleCount: 2, supplierCost: costo, ta: 0, incluyeIva: false });

async function main() {
  const A = await montarAgencia(PREFIJO, 'a');
  const B = await montarAgencia(PREFIJO, 'b');
  await levantarServidor();
  const tokAdmin = await entrar(A.correo);
  const tokAdminB = await entrar(B.correo);

  const crearCliente = async (nombre) => (await pedir('POST', '/clients', tokAdmin, { firstName: 'Cliente', lastName: nombre, ...uniqueDoc() })).json.data;
  const clienteX = await crearCliente('Xx');

  const crear = async (clienteId, productos) => {
    const r = await pedir('POST', '/sales', tokAdmin, ventaCredito(clienteId, productos));
    if (r.status !== 201) throw new Error(`alta de venta: ${r.status} ${JSON.stringify(r.json?.error)}`);
    return r.json.data.id;
  };
  const lineas = async (ventaId, tok = tokAdmin) => (await pedir('GET', `/sales/${ventaId}/payment-lines`, tok)).json?.data || [];
  const saldosVenta = async (ventaId, tok = tokAdmin) => (await pedir('GET', `/sales/${ventaId}/saldos`, tok)).json?.data;
  const pagosVenta = async (ventaId, tok = tokAdmin) => (await pedir('GET', `/sales/${ventaId}/payments`, tok)).json?.data || [];
  const ventaDetalle = async (ventaId, tok = tokAdmin) => (await pedir('GET', `/sales/${ventaId}`, tok)).json?.data;
  const revertir = (pagoId, motivo, tok = tokAdmin) =>
    pedir('POST', `/payments/${pagoId}/revert`, tok, { motivo: motivo ?? 'Prueba: corrección de un abono mal registrado' });

  console.log('  Reparto equivocado: revertir y re-aplicar el mismo ingreso a la línea correcta');
  const venta1 = await crear(clienteX.id, { restaurantData: [servicio('Line1', 300000), servicio('Line2', 200000)] });
  let lin1 = await lineas(venta1);
  // Dos servicios de la misma categoría: salen en el orden en que se mandaron, no al azar por su id.
  comprobar('0. las líneas de una categoría salen en el orden del formulario (Line1 300.000, luego Line2 200.000)',
    lin1.length === 2 && lin1[0].supplierTotal === 300000 && lin1[1].supplierTotal === 200000, JSON.stringify(lin1.map(l => l.supplierTotal)));
  // Por error, los 500.000 se repartieron enteros a Line1: debían ir 300.000 a Line1 y 200.000 a Line2.
  const abono1 = await pedir('POST', `/sales/${venta1}/payments`, tokAdmin, {
    // Por su monto, no por posición: las dos líneas nacen en el mismo `createMany` y su orden no es estable.
    amount: 500000, allocations: repartoDe([lin1.find(l => l.supplierTotal === 300000)], 300000),
  });
  comprobar('1. abono de 500.000, todo (mal) a Line1: 200', abono1.status === 200, `HTTP ${abono1.status} ${JSON.stringify(abono1.json?.error)}`);
  const pagoId1 = abono1.json?.data?.payment?.id;
  let s1 = await saldosVenta(venta1);
  comprobar('1. …aplicado 300.000, sin aplicar 200.000', s1.aplicado === 300000 && s1.sinAplicar === 200000, JSON.stringify(s1));

  const revert1 = await revertir(pagoId1);
  comprobar('2. revertir la aplicación: 200, estado "revertido"', revert1.status === 200 && revert1.json?.data?.estado === 'revertido', `HTTP ${revert1.status} ${JSON.stringify(revert1.json)}`);
  s1 = await saldosVenta(venta1);
  comprobar('2. …vuelve a quedar todo sin aplicar: sin aplicar 500.000, aplicado 0', s1.sinAplicar === 500000 && s1.aplicado === 0, JSON.stringify(s1));

  lin1 = await lineas(venta1);
  const reaplicar1 = await pedir('POST', `/sales/${venta1}/payments`, tokAdmin, {
    ingresoId: s1.ingresoDisponibleId, allocations: repartoDe(lin1, 500000),
  });
  comprobar('3. re-aplicar el mismo ingreso con el reparto correcto: 200', reaplicar1.status === 200, `HTTP ${reaplicar1.status} ${JSON.stringify(reaplicar1.json?.error)}`);
  s1 = await saldosVenta(venta1);
  comprobar('3. …aplicado 500.000, sin aplicar 0, pendiente 0', s1.aplicado === 500000 && s1.sinAplicar === 0 && s1.pendiente === 0, JSON.stringify(s1));
  const [l1, l2] = await lineas(venta1);
  comprobar('3. …ahora sí cada línea quedó pagada del todo', l1.paidSupplier === l1.supplierTotal && l2.paidSupplier === l2.supplierTotal, JSON.stringify([l1, l2]));

  const pagos1 = await pagosVenta(venta1);
  comprobar('4. GET /sales/:id/payments lista las dos aplicaciones (vigente y revertida)', pagos1.length === 2, JSON.stringify(pagos1));
  const revertido = pagos1.find(p => p.id === pagoId1);
  comprobar('4. …la revertida trae su estado, motivo y fecha', revertido?.reverted === true && Boolean(revertido.revertReason) && Boolean(revertido.revertedAt), JSON.stringify(revertido));
  const detalle1 = await ventaDetalle(venta1);
  comprobar('4. …GET /sales/:id también la trae (no desapareció del historial)',
    (detalle1.payments || []).some(p => p.id === pagoId1 && p.reverted === true), JSON.stringify(detalle1.payments));

  console.log('\n  Revertir dos veces la misma');
  const revert1Otra = await revertir(pagoId1);
  comprobar('5. revertir de nuevo la ya revertida: 409', revert1Otra.status === 409, `HTTP ${revert1Otra.status}`);

  console.log('\n  No se revierte así la que financia un préstamo');
  const ventaOrigenP = await crear(clienteX.id, { restaurantData: [servicio('OrigenPrestamo', 100000)] });
  await pedir('POST', `/sales/${ventaOrigenP}/payments`, tokAdmin, { amount: 100000 }); // sin allocations: queda sin aplicar
  const ventaDestinoP = await crear(clienteX.id, { restaurantData: [servicio('DestinoPrestamo', 50000)] });
  const prestamoP = await pedir('POST', '/balance-loans', tokAdmin, {
    ventaOrigenId: ventaOrigenP, ventaDestinoId: ventaDestinoP, monto: 50000, allocations: repartoDe(await lineas(ventaDestinoP), 50000),
  });
  comprobar('6. préstamo creado: 201', prestamoP.status === 201, `HTTP ${prestamoP.status}`);
  const [pagoDelPrestamo] = await pagosVenta(ventaDestinoP);
  const revertPrestamoComoAbono = await revertir(pagoDelPrestamo.id);
  comprobar('6. …revertir esa aplicación como si fuera un abono: 400 (financia un préstamo)',
    revertPrestamoComoAbono.status === 400, `HTTP ${revertPrestamoComoAbono.status} ${JSON.stringify(revertPrestamoComoAbono.json?.error)}`);

  console.log('\n  No se revierte sobre una venta anulada');
  const ventaAnular = await crear(clienteX.id, { restaurantData: [servicio('Anular', 50000)] });
  const abonoAnular = await pedir('POST', `/sales/${ventaAnular}/payments`, tokAdmin, {
    amount: 50000, allocations: repartoDe(await lineas(ventaAnular), 50000),
  });
  const pagoAnularId = abonoAnular.json?.data?.payment?.id;
  const anulacion = await pedir('POST', `/sales/${ventaAnular}/cancellation`, tokAdmin, { reason: 'Prueba de corrección de abonos' });
  comprobar('7. venta anulada para la prueba: 200', anulacion.status === 200, `HTTP ${anulacion.status} ${JSON.stringify(anulacion.json?.error)}`);
  const revertAnulada = await revertir(pagoAnularId);
  comprobar('7. …revertir un pago de una venta anulada: 400', revertAnulada.status === 400, `HTTP ${revertAnulada.status} ${JSON.stringify(revertAnulada.json?.error)}`);

  console.log('\n  Aislamiento entre agencias (RLS)');
  const revertDesdeB = await revertir(pagoId1, undefined, tokAdminB);
  comprobar('8. otra agencia no puede revertir un pago que no es suyo: 404', revertDesdeB.status === 404, `HTTP ${revertDesdeB.status}`);

  console.log('\n  Un abono legado (anterior a la spec 071, sin ingreso) también queda sin aplicar');
  const venta9 = await crear(clienteX.id, { restaurantData: [servicio('Legado', 80000)] });
  // Un abono de antes de los ingresos no se puede crear por la API: se siembra como lo dejó la migración.
  const metodo9 = await admin.metodos_pago.create({ data: { empresa_id: A.id, nombre: 'Legado074' } });
  const fecha9 = new Date('2026-03-10T15:30:00.000Z');
  const pagoLegado = await admin.pagos_venta.create({
    data: { id: randomUUID(), empresa_id: A.id, venta_id: venta9, monto: 80000, metodo_pago_id: metodo9.id, referencia: 'LEG-074', fecha_pago: fecha9 },
  });
  let s9 = await saldosVenta(venta9);
  comprobar('9. preparación: el abono legado cuenta como aplicado (80.000) sin nada sin aplicar', s9.aplicado === 80000 && s9.sinAplicar === 0, JSON.stringify(s9));
  const revert9 = await revertir(pagoLegado.id);
  comprobar('9. revertir el abono legado: 200', revert9.status === 200, `HTTP ${revert9.status} ${JSON.stringify(revert9.json?.error)}`);
  s9 = await saldosVenta(venta9);
  comprobar('9. …el dinero no desaparece: aplicado 0, sin aplicar 80.000, con un ingreso disponible',
    s9.aplicado === 0 && s9.sinAplicar === 80000 && Boolean(s9.ingresoDisponibleId), JSON.stringify(s9));
  const ingreso9 = s9.ingresoDisponibleId ? await admin.cash_receipts.findUnique({ where: { id: s9.ingresoDisponibleId } }) : null;
  comprobar('9. …el ingreso nuevo lleva el monto, método, referencia y fecha del abono',
    Number(ingreso9?.monto) === 80000 && ingreso9?.metodo_pago_id === metodo9.id && ingreso9?.referencia === 'LEG-074'
    && ingreso9?.fecha?.getTime() === fecha9.getTime() && ingreso9?.tipo === 'abono',
    JSON.stringify(ingreso9));
  const fila9 = await admin.pagos_venta.findUnique({ where: { id: pagoLegado.id } });
  comprobar('9. …y la aplicación revertida queda enlazada a ese ingreso, con su auditoría',
    fila9.ingreso_id === s9.ingresoDisponibleId && fila9.estado === 'revertido' && fila9.revertido_por_id != null && Boolean(fila9.motivo_reversion),
    JSON.stringify(fila9));
  const reaplicar9 = await pedir('POST', `/sales/${venta9}/payments`, tokAdmin, {
    ingresoId: s9.ingresoDisponibleId, allocations: repartoDe(await lineas(venta9), 80000),
  });
  s9 = await saldosVenta(venta9);
  comprobar('10. ese ingreso se reparte como cualquier otro: 200, aplicado 80.000, pendiente 0',
    reaplicar9.status === 200 && s9.aplicado === 80000 && s9.sinAplicar === 0 && s9.pendiente === 0,
    `HTTP ${reaplicar9.status} ${JSON.stringify(reaplicar9.json?.error)} ${JSON.stringify(s9)}`);

  console.log('\n  Durante una suplantación no se anula ni se revierte (queda registrado quién lo hizo)');
  const clienteB = (await pedir('POST', '/clients', tokAdminB, { firstName: 'Cliente', lastName: 'Bb', ...uniqueDoc() })).json.data;
  const ventaB = (await pedir('POST', '/sales', tokAdminB, ventaCredito(clienteB.id, { restaurantData: [servicio('Suplantada', 50000)] }))).json.data.id;
  const lineasB = (await pedir('GET', `/sales/${ventaB}/payment-lines`, tokAdminB)).json?.data || [];
  // 50.000 transferidos, 30.000 repartidos: queda una aplicación vigente y 20.000 sin aplicar en su ingreso.
  const abonoB = await pedir('POST', `/sales/${ventaB}/payments`, tokAdminB, { amount: 50000, allocations: repartoDe(lineasB, 30000) });
  const pagoB = abonoB.json?.data?.payment?.id;
  const ingresoB = (await saldosVenta(ventaB, tokAdminB))?.ingresoDisponibleId;
  const tokSuper = await entrar(await montarSuperadmin(A));
  const sup = await pedir('POST', `/companies/${B.id}/impersonations`, tokSuper, { motivo: 'Prueba de corrección de abonos' });
  comprobar('11. preparación: abono en B y suplantación de B: 200 y 201', abonoB.status === 200 && Boolean(pagoB) && Boolean(ingresoB) && sup.status === 201 && Boolean(sup.token),
    `abono ${abonoB.status} · suplantación ${sup.status}`);
  const revertSup = await revertir(pagoB, undefined, sup.token);
  const anularSup = await pedir('POST', `/cash-receipts/${ingresoB}/anular`, sup.token, { motivo: 'Prueba durante una suplantación' });
  comprobar('11. suplantando, revertir el abono: 400 con un mensaje claro (no 500)',
    revertSup.status === 400 && /suplant/i.test(revertSup.json?.error?.message || ''), `HTTP ${revertSup.status} ${JSON.stringify(revertSup.json?.error)}`);
  comprobar('11. suplantando, anular el ingreso: 400 (no 500)', anularSup.status === 400, `HTTP ${anularSup.status} ${JSON.stringify(anularSup.json?.error)}`);
  const pagosB = await pagosVenta(ventaB, tokAdminB);
  const sB = await saldosVenta(ventaB, tokAdminB);
  comprobar('11. …nada cambió: el abono sigue vigente y el sin aplicar intacto',
    pagosB.find(p => p.id === pagoB)?.reverted === false && sB.aplicado === 30000 && sB.sinAplicar === 20000, `${JSON.stringify(pagosB)} ${JSON.stringify(sB)}`);

  console.log('\n  Anular el ingreso de un abono revertido: el de ESE abono, no el más antiguo de la venta');
  const venta12 = await crear(clienteX.id, { restaurantData: [servicio('Anular12', 300000)] });
  let lin12 = await lineas(venta12);
  // Un ingreso viejo con algo sin aplicar (100.000 de 150.000) y, después, el abono equivocado (200.000).
  const viejo12 = await pedir('POST', `/sales/${venta12}/payments`, tokAdmin, { amount: 150000, allocations: repartoDe(lin12, 50000) });
  lin12 = await lineas(venta12);
  const mal12 = await pedir('POST', `/sales/${venta12}/payments`, tokAdmin, { amount: 100000, reference: 'MAL-12', allocations: repartoDe(lin12, 100000) });
  const pagoMal12 = mal12.json?.data?.payment;
  comprobar('12. el pago trae el ingreso del que salió (id, monto, sin anular)',
    viejo12.status === 200 && Boolean(pagoMal12?.receipt?.id) && pagoMal12?.receipt?.amount === 100000 && pagoMal12?.receipt?.voided === false
    && pagoMal12?.receipt?.id !== viejo12.json?.data?.payment?.receipt?.id, JSON.stringify(pagoMal12?.receipt));
  await revertir(pagoMal12.id);
  const antes12 = await saldosVenta(venta12);
  comprobar('12. …tras revertirlo, el ingreso más antiguo con algo sin aplicar NO es el suyo (no sirve para anular)',
    antes12.ingresoDisponibleId === viejo12.json?.data?.payment?.receipt?.id && antes12.sinAplicar === 200000, JSON.stringify(antes12));
  const anular12 = await pedir('POST', `/cash-receipts/${pagoMal12.receipt.id}/anular`, tokAdmin, { motivo: 'Prueba: el monto estaba mal' });
  const despues12 = await saldosVenta(venta12);
  const lista12 = await pagosVenta(venta12);
  comprobar('12. anular el ingreso de ese abono: 200, solo sale su dinero (sin aplicar 200.000 → 100.000) y la lista lo marca anulado',
    anular12.status === 200 && despues12.sinAplicar === 100000 && despues12.aplicado === 50000
    && lista12.find(p => p.id === pagoMal12.id)?.receipt?.voided === true,
    `HTTP ${anular12.status} ${JSON.stringify(anular12.json?.error)} ${JSON.stringify(despues12)}`);

  console.log('\n  Un ingreso aplicado en dos veces: se anula entero, después de revertir las dos');
  const venta13 = await crear(clienteX.id, { restaurantData: [servicio('Dos13', 300000)] });
  const ab13 = await pedir('POST', `/sales/${venta13}/payments`, tokAdmin, { amount: 300000, allocations: repartoDe(await lineas(venta13), 100000) });
  const s13 = await saldosVenta(venta13);
  const ap13 = await pedir('POST', `/sales/${venta13}/payments`, tokAdmin, { ingresoId: s13.ingresoDisponibleId, allocations: repartoDe(await lineas(venta13), 200000) });
  await revertir(ab13.json?.data?.payment?.id);
  const anular13 = await pedir('POST', `/cash-receipts/${s13.ingresoDisponibleId}/anular`, tokAdmin, { motivo: 'Prueba: queda otra aplicación' });
  comprobar('13. con una de las dos aplicaciones aún vigente: 409 que dice que falta revertir ese abono',
    ap13.status === 200 && anular13.status === 409 && /revierte ese abono/.test(anular13.json?.error?.message || ''),
    `HTTP ${anular13.status} ${JSON.stringify(anular13.json?.error)}`);
  await revertir(ap13.json?.data?.payment?.id);
  const anular13b = await pedir('POST', `/cash-receipts/${s13.ingresoDisponibleId}/anular`, tokAdmin, { motivo: 'Prueba: ya sin aplicaciones' });
  const s13b = await saldosVenta(venta13);
  comprobar('13. …revertidas las dos: 200 y la venta queda sin nada recibido', anular13b.status === 200 && s13b.sinAplicar === 0 && s13b.aplicado === 0,
    `HTTP ${anular13b.status} ${JSON.stringify(anular13b.json?.error)} ${JSON.stringify(s13b)}`);

  console.log('\n  El ingreso de una venta eliminada no se toca');
  const venta14 = await crear(clienteX.id, { restaurantData: [servicio('Eliminada14', 50000)] });
  await pedir('POST', `/sales/${venta14}/payments`, tokAdmin, { amount: 20000 });
  const ingreso14 = (await saldosVenta(venta14)).ingresoDisponibleId;
  await admin.ventas.update({ where: { id: venta14 }, data: { deleted_at: new Date() } });
  const anular14 = await pedir('POST', `/cash-receipts/${ingreso14}/anular`, tokAdmin, { motivo: 'Prueba: venta eliminada' });
  comprobar('14. anular el ingreso de una venta eliminada: 404', anular14.status === 404, `HTTP ${anular14.status} ${JSON.stringify(anular14.json?.error)}`);

  console.log('\n  «Editar solo las suyas»: no se revierte el abono de la venta de otro asesor');
  const correoAsesor = `${A.slug}-asesor@prueba.local`;
  await pedir('POST', '/users', tokAdmin, { firstName: 'Asesor', lastName: 'Prueba', email: correoAsesor, password: CLAVE, role: 'asesor', ...uniqueDoc() });
  const actuales = (await pedir('GET', '/roles/asesor/permissions', tokAdmin)).json?.data || {};
  const put = await pedir('PUT', '/roles/asesor/permissions', tokSuper, { permissions: { ...actuales, sales: { ...actuales.sales, view: 'all', edit: 'own' } } });
  const tokAsesor = await entrar(correoAsesor);
  const venta15 = await crear(clienteX.id, { restaurantData: [servicio('Ajena15', 50000)] });
  const ab15 = await pedir('POST', `/sales/${venta15}/payments`, tokAdmin, { amount: 50000, allocations: repartoDe(await lineas(venta15), 50000) });
  const rev15 = await revertir(ab15.json?.data?.payment?.id, undefined, tokAsesor);
  comprobar('15. un asesor con «edit: own» revierte el abono de una venta ajena: 403', put.status === 200 && rev15.status === 403,
    `permisos ${put.status} · HTTP ${rev15.status} ${JSON.stringify(rev15.json?.error)}`);
}

ejecutar('Corregir un abono ya aplicado (spec 074)', PREFIJO, main);
