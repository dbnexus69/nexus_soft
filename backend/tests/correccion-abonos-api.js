#!/usr/bin/env node
/**
 * Corregir un abono ya aplicado (spec 074), por la API real. `pnpm test:correccion-abonos-api`
 *
 * Reparto equivocado: revertir la aplicación y re-aplicar el mismo ingreso con el reparto correcto;
 * el revertido se sigue listando (tachado, con su motivo) sin contar en ningún saldo; no se revierte
 * así la que financia un préstamo (400) ni sobre una venta anulada (400); revertir dos veces la misma
 * (409); aislamiento entre agencias (404).
 *
 * Levanta su propio servidor y solo toca agencias cuyo slug empieza por `prueba-correccion074-`.
 */
const {
  comprobar, pedir, entrar, levantarServidor, montarAgencia, ejecutar, uniqueDoc, repartoDe,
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
  // Por error, los 500.000 se repartieron enteros a Line1: debían ir 300.000 a Line1 y 200.000 a Line2.
  const abono1 = await pedir('POST', `/sales/${venta1}/payments`, tokAdmin, {
    amount: 500000, allocations: repartoDe([lin1[0]], 300000),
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
}

ejecutar('Corregir un abono ya aplicado (spec 074)', PREFIJO, main);
