#!/usr/bin/env node
/**
 * Saldos, préstamos entre ventas y devoluciones (spec 071), por la API real. `pnpm test:prestamos-api`
 *
 * Ingreso con reparto parcial (sin aplicar), tope por venta, préstamo entre ventas de clientes
 * distintos de la misma agencia (con su reparto completo y obligatorio en destino), devolución en
 * efectivo y por traslado de saldo (parcial, total y de más), que una devolución no es un abono de
 * quien devuelve, reversión de devolución (solo la más reciente) y de préstamo (solo sin
 * devoluciones vigentes), anulación de un ingreso (sin usar vs. ya aplicado), dos préstamos
 * simultáneos sobre el mismo sin aplicar (solo uno pasa), alcance sin restricción por cliente/asesor
 * y aislamiento entre agencias (RLS).
 *
 * Levanta su propio servidor y solo toca agencias cuyo slug empieza por `prueba-prest071-`.
 */
const {
  admin, CLAVE, comprobar, pedir, entrar, levantarServidor, montarAgencia, montarSuperadmin, ejecutar, uniqueDoc, repartoDe, abonoRepartido,
} = require('./montaje');

const PREFIJO = 'prueba-prest071-';

const ventaCredito = (clienteId, productos) => ({
  clientId: clienteId, total: 1, status: 'credito', creditDueDate: '2027-12-31', ...productos,
});
// Sin IVA y sin TA (ta: 0): así el costo del proveedor es todo el valor de la línea y los montos
// de la prueba quedan en pesos exactos, sin redondeos de IVA que complicarían las comprobaciones.
const servicio = (nombre, costo) => ({ reservationName: nombre, peopleCount: 2, supplierCost: costo, ta: 0, incluyeIva: false });
// Con T.A (sin IVA, para que el total sea costo + T.A exactos): para el préstamo de la T.A (2026-12-15).
const servicioConTa = (nombre, costo, ta) => ({ reservationName: nombre, peopleCount: 2, supplierCost: costo, ta, incluyeIva: false });

async function main() {
  const A = await montarAgencia(PREFIJO, 'a');
  const B = await montarAgencia(PREFIJO, 'b');
  await levantarServidor();
  const tokAdmin = await entrar(A.correo);
  const tokAdminB = await entrar(B.correo);

  const crearCliente = async (nombre) => (await pedir('POST', '/clients', tokAdmin, { firstName: 'Cliente', lastName: nombre, ...uniqueDoc() })).json.data;
  const clienteX = await crearCliente('Xx');
  const clienteY = await crearCliente('Yy');
  const clienteZ = await crearCliente('Zz');

  const crear = async (clienteId, productos) => {
    const r = await pedir('POST', '/sales', tokAdmin, ventaCredito(clienteId, productos));
    if (r.status !== 201) throw new Error(`alta de venta: ${r.status} ${JSON.stringify(r.json?.error)}`);
    return r.json.data.id;
  };
  const lineas = async (ventaId, tok = tokAdmin) => (await pedir('GET', `/sales/${ventaId}/payment-lines`, tok)).json?.data || [];
  const saldosVenta = async (ventaId, tok = tokAdmin) => (await pedir('GET', `/sales/${ventaId}/saldos`, tok)).json?.data;
  const estadoVenta = async (ventaId, tok = tokAdmin) => (await pedir('GET', `/sales/${ventaId}`, tok)).json?.data?.status;
  const ultimoIngreso = (ventaId) => admin.cash_receipts.findFirst({ where: { venta_id: ventaId, tipo: 'abono' }, orderBy: { creado_at: 'desc' } });

  // Origen (X): recibe 800.000 pero solo se reparte 500.000 → quedan 300.000 sin aplicar.
  const ventaOrigen = await crear(clienteX.id, { restaurantData: [servicio('Origen', 1000000)] });
  // Destino (Y): recibirá el préstamo.
  const ventaDestino = await crear(clienteY.id, { restaurantData: [servicio('Destino', 300000)] });
  // Otra venta de Y: la fuente del traslado de saldo más adelante.
  const ventaDestino2 = await crear(clienteY.id, { restaurantData: [servicio('Destino2', 300000)] });
  // Z: una venta que se paga del todo (para «prestar a una venta sin pendiente») y dos más para el
  // préstamo incompleto / la concurrencia.
  const ventaSinPendiente = await crear(clienteZ.id, { restaurantData: [servicio('SinPendiente', 1)] });
  const ventaOrigenC = await crear(clienteX.id, { restaurantData: [servicio('OrigenConcurrencia', 500000)] });
  const destinoC1 = await crear(clienteZ.id, { restaurantData: [servicio('Concurrente1', 200000)] });
  const destinoC2 = await crear(clienteZ.id, { restaurantData: [servicio('Concurrente2', 200000)] });
  const ventaAnular = await crear(clienteX.id, { restaurantData: [servicio('Anular', 50000)] });

  console.log('  Ingreso con reparto parcial: sin aplicar');
  const abono1 = await pedir('POST', `/sales/${ventaOrigen}/payments`, tokAdmin, {
    amount: 800000, allocations: repartoDe(await lineas(ventaOrigen), 500000),
  });
  comprobar('1. abono de 800.000 con reparto de 500.000: 200', abono1.status === 200, `HTTP ${abono1.status} ${JSON.stringify(abono1.json?.error)}`);
  let sOrigen = await saldosVenta(ventaOrigen);
  comprobar('1. …aplicado 500.000, sin aplicar 300.000, pendiente 500.000',
    sOrigen.aplicado === 500000 && sOrigen.sinAplicar === 300000 && sOrigen.pendiente === 500000, JSON.stringify(sOrigen));

  await pedir('POST', `/sales/${ventaSinPendiente}/payments`, tokAdmin, { ...(await abonoRepartido(ventaSinPendiente, tokAdmin)), isTotal: true });
  await pedir('POST', `/sales/${ventaOrigenC}/payments`, tokAdmin, { amount: 100000 }); // sin `allocations`: todo sin aplicar

  console.log('\n  Prestar saldo entre ventas de clientes distintos');
  const prestamo1 = await pedir('POST', '/balance-loans', tokAdmin, {
    ventaOrigenId: ventaOrigen, ventaDestinoId: ventaDestino, monto: 200000,
    allocations: repartoDe(await lineas(ventaDestino), 200000),
  });
  comprobar('2. prestar 200.000 de X a Y: 201', prestamo1.status === 201, `HTTP ${prestamo1.status} ${JSON.stringify(prestamo1.json?.error)}`);
  const idPrestamo1 = prestamo1.json?.data?.id;
  sOrigen = await saldosVenta(ventaOrigen);
  let sDestino = await saldosVenta(ventaDestino);
  comprobar('2. …origen: sin aplicar baja a 100.000, prestado pendiente 200.000', sOrigen.sinAplicar === 100000 && sOrigen.prestadoPendiente === 200000, JSON.stringify(sOrigen));
  comprobar('2. …destino: aplicado 200.000, pendiente 100.000', sDestino.aplicado === 200000 && sDestino.pendiente === 100000, JSON.stringify(sDestino));
  comprobar('2. …destino no recibe saldo propio (regla 6: el préstamo no es ingreso del que recibe)', sDestino.sinAplicar === 0, JSON.stringify(sDestino));
  comprobar('2. …destino: recibidoPrestamoPendiente 200.000 y status "prestamo" (así esté solo a medio pagar en lo suyo)',
    sDestino.recibidoPrestamoPendiente === 200000 && (await estadoVenta(ventaDestino)) === 'prestamo', JSON.stringify(sDestino));

  const loansOrigen = await pedir('GET', `/sales/${ventaOrigen}/loans`, tokAdmin);
  comprobar('2. …GET /sales/:id/loans de origen: 200 con el préstamo vigente de 200.000 pendiente',
    loansOrigen.status === 200 && loansOrigen.json?.data?.length === 1
    && loansOrigen.json.data[0].id === idPrestamo1 && loansOrigen.json.data[0].pendiente === 200000
    && loansOrigen.json.data[0].ventaDestinoId === ventaDestino,
    JSON.stringify(loansOrigen.json));
  const loansDestino = await pedir('GET', `/sales/${ventaDestino}/loans`, tokAdmin);
  comprobar('2. …GET /sales/:id/loans de destino: 200 y vacío (lo que PRESTÓ, no lo que recibió)',
    loansDestino.status === 200 && Array.isArray(loansDestino.json?.data) && loansDestino.json.data.length === 0,
    JSON.stringify(loansDestino.json));
  const loansRecibidosDestino = await pedir('GET', `/sales/${ventaDestino}/loans-received`, tokAdmin);
  comprobar('2. …GET /sales/:id/loans-received de destino: 200 con el préstamo recibido de 200.000 pendiente',
    loansRecibidosDestino.status === 200 && loansRecibidosDestino.json?.data?.length === 1
    && loansRecibidosDestino.json.data[0].id === idPrestamo1 && loansRecibidosDestino.json.data[0].pendiente === 200000
    && loansRecibidosDestino.json.data[0].ventaOrigenId === ventaOrigen,
    JSON.stringify(loansRecibidosDestino.json));
  const loansRecibidosOrigen = await pedir('GET', `/sales/${ventaOrigen}/loans-received`, tokAdmin);
  comprobar('2. …GET /sales/:id/loans-received de origen: 200 y vacío (lo que RECIBIÓ, no lo que prestó)',
    loansRecibidosOrigen.status === 200 && Array.isArray(loansRecibidosOrigen.json?.data) && loansRecibidosOrigen.json.data.length === 0,
    JSON.stringify(loansRecibidosOrigen.json));

  console.log('\n  Validaciones del préstamo');
  const prestamoDeMas = await pedir('POST', '/balance-loans', tokAdmin, {
    ventaOrigenId: ventaOrigen, ventaDestinoId: ventaSinPendiente, monto: 150000, allocations: [],
  });
  comprobar('3. prestar 150.000 (solo hay 100.000 sin aplicar): 400', prestamoDeMas.status === 400, `HTTP ${prestamoDeMas.status}`);
  const prestamoSinPendiente = await pedir('POST', '/balance-loans', tokAdmin, {
    ventaOrigenId: ventaOrigen, ventaDestinoId: ventaSinPendiente, monto: 50000, allocations: [],
  });
  comprobar('4. prestar a una venta sin pendiente: 400', prestamoSinPendiente.status === 400, `HTTP ${prestamoSinPendiente.status}`);
  const prestamoIncompleto = await pedir('POST', '/balance-loans', tokAdmin, {
    ventaOrigenId: ventaOrigen, ventaDestinoId: ventaDestino, monto: 50000, allocations: [],
  });
  comprobar('5. préstamo que no se reparte completo en destino: 400', prestamoIncompleto.status === 400, `HTTP ${prestamoIncompleto.status} ${JSON.stringify(prestamoIncompleto.json?.error)}`);
  sOrigen = await saldosVenta(ventaOrigen);
  comprobar('5. …ninguno de los tres cambió el sin aplicar de origen (nada se escribió)', sOrigen.sinAplicar === 100000, JSON.stringify(sOrigen));

  console.log('\n  Dos préstamos simultáneos sobre el mismo sin aplicar: solo uno pasa');
  const allocC1 = repartoDe(await lineas(destinoC1), 100000);
  const allocC2 = repartoDe(await lineas(destinoC2), 100000);
  const [c1, c2] = await Promise.all([
    pedir('POST', '/balance-loans', tokAdmin, { ventaOrigenId: ventaOrigenC, ventaDestinoId: destinoC1, monto: 100000, allocations: allocC1 }),
    pedir('POST', '/balance-loans', tokAdmin, { ventaOrigenId: ventaOrigenC, ventaDestinoId: destinoC2, monto: 100000, allocations: allocC2 }),
  ]);
  const exitosos = [c1, c2].filter(r => r.status === 201).length;
  comprobar('6. de los dos préstamos de 100.000 a la vez (solo hay 100.000 sin aplicar), pasa exactamente uno', exitosos === 1, `${c1.status} y ${c2.status}`);
  const sOrigenC = await saldosVenta(ventaOrigenC);
  comprobar('6. …el sin aplicar de origen queda en 0, nunca en negativo', sOrigenC.sinAplicar === 0, JSON.stringify(sOrigenC));

  console.log('\n  Devolver un préstamo: efectivo, parcial, y de más');
  const dev1 = await pedir('POST', `/balance-loans/${idPrestamo1}/repayments`, tokAdmin, { monto: 120000, fuente: 'efectivo' });
  comprobar('7. devolver 120.000 en efectivo: 201', dev1.status === 201, `HTTP ${dev1.status} ${JSON.stringify(dev1.json?.error)}`);
  const idDev1 = dev1.json?.data?.id;
  sOrigen = await saldosVenta(ventaOrigen);
  comprobar('7. …origen: sin aplicar 220.000, prestado pendiente 80.000', sOrigen.sinAplicar === 220000 && sOrigen.prestadoPendiente === 80000, JSON.stringify(sOrigen));

  const pagosDestinoAntes = await admin.pagos_venta.count({ where: { venta_id: ventaDestino } });
  const dev2 = await pedir('POST', `/balance-loans/${idPrestamo1}/repayments`, tokAdmin, { monto: 50000, fuente: 'efectivo' });
  comprobar('8. devolver otros 50.000: 201', dev2.status === 201, `HTTP ${dev2.status} ${JSON.stringify(dev2.json?.error)}`);
  const idDev2 = dev2.json?.data?.id;
  const pagosDestinoDespues = await admin.pagos_venta.count({ where: { venta_id: ventaDestino } });
  comprobar('8. …la devolución NO crea un abono en la venta de quien devuelve (regla: nunca ingreso nuevo de destino)',
    pagosDestinoDespues === pagosDestinoAntes, `${pagosDestinoAntes} → ${pagosDestinoDespues}`);
  sOrigen = await saldosVenta(ventaOrigen);
  comprobar('8. …origen: sin aplicar 270.000, prestado pendiente 30.000', sOrigen.sinAplicar === 270000 && sOrigen.prestadoPendiente === 30000, JSON.stringify(sOrigen));

  const devDeMas = await pedir('POST', `/balance-loans/${idPrestamo1}/repayments`, tokAdmin, { monto: 30001, fuente: 'efectivo' });
  comprobar('9. devolver más del pendiente del préstamo (30.000): 400', devDeMas.status === 400, `HTTP ${devDeMas.status}`);

  console.log('\n  Devolver con saldo de otra venta del mismo cliente (traslado)');
  await pedir('POST', `/sales/${ventaDestino2}/payments`, tokAdmin, { amount: 90000 });
  let sFuente = await saldosVenta(ventaDestino2);
  comprobar('10. la otra venta de Y queda con 90.000 sin aplicar', sFuente.sinAplicar === 90000, JSON.stringify(sFuente));

  const trasladoOtroCliente = await pedir('POST', `/balance-loans/${idPrestamo1}/repayments`, tokAdmin, {
    monto: 10000, fuente: 'saldo', ventaFuenteId: ventaOrigen, // ventaOrigen es de X, pero quien devuelve es Y
  });
  comprobar('11. traslado desde una venta de OTRO cliente (no de quien devuelve): 400', trasladoOtroCliente.status === 400, `HTTP ${trasladoOtroCliente.status}`);

  const traslado = await pedir('POST', `/balance-loans/${idPrestamo1}/repayments`, tokAdmin, { monto: 30000, fuente: 'saldo', ventaFuenteId: ventaDestino2 });
  comprobar('12. traslado de 30.000 desde la otra venta de Y: 201 (completa el préstamo)', traslado.status === 201, `HTTP ${traslado.status} ${JSON.stringify(traslado.json?.error)}`);
  const idDevTraslado = traslado.json?.data?.id;
  sFuente = await saldosVenta(ventaDestino2);
  sOrigen = await saldosVenta(ventaOrigen);
  comprobar('12. …la venta fuente del traslado pierde esos 30.000 de su sin aplicar', sFuente.sinAplicar === 60000, JSON.stringify(sFuente));
  comprobar('12. …origen: sin aplicar 300.000, prestado pendiente 0 (préstamo devuelto del todo)',
    sOrigen.sinAplicar === 300000 && sOrigen.prestadoPendiente === 0, JSON.stringify(sOrigen));
  sDestino = await saldosVenta(ventaDestino);
  comprobar('12. …destino: repuesto del todo, vuelve a "abonado" (ya no "prestamo")',
    sDestino.recibidoPrestamoPendiente === 0 && (await estadoVenta(ventaDestino)) === 'abonado', JSON.stringify(sDestino));
  const loansOrigenRepuesto = await pedir('GET', `/sales/${ventaOrigen}/loans`, tokAdmin);
  comprobar('12. …GET /sales/:id/loans de origen ya no lo lista (pendiente 0, sin nada que devolver/revertir)',
    loansOrigenRepuesto.status === 200 && loansOrigenRepuesto.json?.data?.length === 0, JSON.stringify(loansOrigenRepuesto.json));
  const loansRecibidosRepuesto = await pedir('GET', `/sales/${ventaDestino}/loans-received`, tokAdmin);
  // Desde 2026-12-16 sí lo lista, con pendiente 0, mientras le quede una devolución vigente: es donde se deshace.
  const repuesto = loansRecibidosRepuesto.json?.data || [];
  comprobar('12. …GET /sales/:id/loans-received de destino lo sigue listando con pendiente 0 y su última devolución (para revertirla)',
    loansRecibidosRepuesto.status === 200 && repuesto.length === 1 && repuesto[0].pendiente === 0 && Boolean(repuesto[0].lastRepayment?.id),
    JSON.stringify(loansRecibidosRepuesto.json));

  console.log('\n  Revertir una devolución: solo la más reciente');
  const revDev1Primero = await pedir('POST', `/cash-receipts/${idDev1}/revert`, tokAdmin, { motivo: 'Prueba: no es la más reciente' });
  comprobar('13. revertir la devolución más antigua mientras hay una más nueva: 409', revDev1Primero.status === 409, `HTTP ${revDev1Primero.status}`);

  const revTraslado = await pedir('POST', `/cash-receipts/${idDevTraslado}/revert`, tokAdmin, { motivo: 'Prueba: sí es la más reciente' });
  comprobar('14. revertir el traslado (sí es la más reciente): 200', revTraslado.status === 200, `HTTP ${revTraslado.status} ${JSON.stringify(revTraslado.json?.error)}`);
  sFuente = await saldosVenta(ventaDestino2);
  sOrigen = await saldosVenta(ventaOrigen);
  comprobar('14. …la venta fuente recupera los 30.000 trasladados', sFuente.sinAplicar === 90000, JSON.stringify(sFuente));
  comprobar('14. …origen vuelve a prestado pendiente 30.000', sOrigen.prestadoPendiente === 30000, JSON.stringify(sOrigen));
  sDestino = await saldosVenta(ventaDestino);
  comprobar('14. …destino vuelve a "prestamo" (esos 30.000 ya no están repuestos)',
    sDestino.recibidoPrestamoPendiente === 30000 && (await estadoVenta(ventaDestino)) === 'prestamo', JSON.stringify(sDestino));

  console.log('\n  Revertir un préstamo con devoluciones vigentes');
  const revPrestamoConDevoluciones = await pedir('POST', `/balance-loans/${idPrestamo1}/revert`, tokAdmin, { motivo: 'Prueba: aún tiene devoluciones vigentes' });
  comprobar('15. revertir el préstamo con dos devoluciones vigentes: 409', revPrestamoConDevoluciones.status === 409, `HTTP ${revPrestamoConDevoluciones.status}`);

  const revDev2 = await pedir('POST', `/cash-receipts/${idDev2}/revert`, tokAdmin, { motivo: 'Prueba' });
  comprobar('16. revertir la devolución de 50.000 (ahora es la más reciente): 200', revDev2.status === 200, `HTTP ${revDev2.status} ${JSON.stringify(revDev2.json?.error)}`);
  const revDev1 = await pedir('POST', `/cash-receipts/${idDev1}/revert`, tokAdmin, { motivo: 'Prueba' });
  comprobar('17. revertir la devolución de 120.000 (ahora es la única vigente): 200', revDev1.status === 200, `HTTP ${revDev1.status} ${JSON.stringify(revDev1.json?.error)}`);

  const revPrestamo1 = await pedir('POST', `/balance-loans/${idPrestamo1}/revert`, tokAdmin, { motivo: 'Prueba: ya sin devoluciones vigentes' });
  comprobar('18. revertir el préstamo sin devoluciones vigentes: 200', revPrestamo1.status === 200, `HTTP ${revPrestamo1.status} ${JSON.stringify(revPrestamo1.json?.error)}`);
  sOrigen = await saldosVenta(ventaOrigen);
  sDestino = await saldosVenta(ventaDestino);
  comprobar('18. …origen vuelve exactamente al estado de justo después del abono (sin aplicar 300.000, nada prestado)',
    sOrigen.sinAplicar === 300000 && sOrigen.prestadoPendiente === 0, JSON.stringify(sOrigen));
  comprobar('18. …destino pierde el aplicado del préstamo (aplicado 0, pendiente 300.000)',
    sDestino.aplicado === 0 && sDestino.pendiente === 300000, JSON.stringify(sDestino));
  comprobar('18. …destino vuelve a "credito" (el préstamo revertido ya no cuenta como recibido pendiente)',
    sDestino.recibidoPrestamoPendiente === 0 && (await estadoVenta(ventaDestino)) === 'credito', JSON.stringify(sDestino));

  console.log('\n  Anular un ingreso: sin usar sí, ya aplicado no');
  await pedir('POST', `/sales/${ventaAnular}/payments`, tokAdmin, { amount: 20000 }); // sin aplicar puro
  const ingresoLibre = await ultimoIngreso(ventaAnular);
  const anularLibre = await pedir('POST', `/cash-receipts/${ingresoLibre.id}/anular`, tokAdmin, { motivo: 'Prueba: nunca se usó' });
  comprobar('19. anular un ingreso sin aplicar ni prestar: 200', anularLibre.status === 200, `HTTP ${anularLibre.status} ${JSON.stringify(anularLibre.json?.error)}`);
  const sAnular = await saldosVenta(ventaAnular);
  comprobar('19. …su venta vuelve a sin aplicar 0', sAnular.sinAplicar === 0, JSON.stringify(sAnular));

  const ingresoUsado = await admin.cash_receipts.findFirst({ where: { venta_id: ventaOrigen, tipo: 'abono' } }); // abono1, con 500.000 aplicados
  const anularUsado = await pedir('POST', `/cash-receipts/${ingresoUsado.id}/anular`, tokAdmin, { motivo: 'Prueba: ya tiene aplicaciones' });
  comprobar('20. anular un ingreso que ya se aplicó: 409', anularUsado.status === 409, `HTTP ${anularUsado.status}`);

  console.log('\n  Alcance: cualquier asesor opera cualquier venta de su empresa (sin permiso por cliente)');
  // Editar el permiso de un rol es `permissions.edit`, que solo tiene el superadmin (el admin de
  // agencia solo puede verlo): sin esto, las dos PUT de abajo dan 403 en silencio y el asesor se
  // queda con el 'own' de siempre, sin que la prueba se entere.
  const correoSuper = await montarSuperadmin(A);
  const tokSuper = await entrar(correoSuper);
  const correoAsesor = `${A.slug}-asesor@prueba.local`;
  await pedir('POST', '/users', tokAdmin, { firstName: 'Asesor', lastName: 'Prueba', email: correoAsesor, password: CLAVE, role: 'asesor', ...uniqueDoc() });
  const actuales = (await pedir('GET', '/roles/asesor/permissions', tokAdmin)).json?.data || {};
  const put1 = await pedir('PUT', '/roles/asesor/permissions', tokSuper, { permissions: { ...actuales, sales: { ...actuales.sales, view: 'own', edit: 'own' } } });
  if (put1.status !== 200) throw new Error(`no se pudo poner edit:'own' al asesor: ${put1.status} ${JSON.stringify(put1.json)}`);
  const tokAsesor = await entrar(correoAsesor);
  // Una venta y un ingreso nuevos, ambos de `tokAdmin`: el asesor no los creó. Anular un ingreso corrige el cobro de
  // UNA venta, así que respeta «editar solo las suyas», como cobrar (2026-12-16; antes de esa fecha pasaba).
  const ventaAjena = await crear(clienteZ.id, { restaurantData: [servicio('Ajena', 10000)] });
  await pedir('POST', `/sales/${ventaAjena}/payments`, tokAdmin, { amount: 5000 });
  const ingresoAjeno = await ultimoIngreso(ventaAjena);
  const anularAjeno = await pedir('POST', `/cash-receipts/${ingresoAjeno.id}/anular`, tokAsesor, { motivo: 'Prueba: no es mi venta' });
  comprobar('21. un asesor con «edit: own» no anula un ingreso de una venta que no es suya: 403',
    anularAjeno.status === 403, `HTTP ${anularAjeno.status} ${JSON.stringify(anularAjeno.json?.error)}`);
  // Su propia venta sí: la crea él, con un cliente de la agencia (sin alcance por cliente).
  const ventaPropia = await pedir('POST', '/sales', tokAsesor, ventaCredito(clienteZ.id, { restaurantData: [servicio('Propia', 10000)] }));
  await pedir('POST', `/sales/${ventaPropia.json?.data?.id}/payments`, tokAsesor, { amount: 5000 });
  const ingresoPropio = await ultimoIngreso(ventaPropia.json?.data?.id);
  const anularPropio = await pedir('POST', `/cash-receipts/${ingresoPropio?.id}/anular`, tokAsesor, { motivo: 'Prueba: es mi venta' });
  comprobar('21. …el de una venta suya, sí: 200', ventaPropia.status === 201 && anularPropio.status === 200,
    `alta ${ventaPropia.status} ${JSON.stringify(ventaPropia.json?.error)} · anular ${anularPropio.status} ${JSON.stringify(anularPropio.json?.error)}`);
  // Prestar sigue sin alcance propio (spec 071): cruza ventas y clientes de cualquier asesor.
  const ventaPrestaAjena = await crear(clienteZ.id, { restaurantData: [servicio('PrestaAjena', 10000)] });
  await pedir('POST', `/sales/${ventaPrestaAjena}/payments`, tokAdmin, { amount: 10000 });
  const destinoAjeno = await crear(clienteX.id, { restaurantData: [servicio('DestinoAjeno', 10000)] });
  const prestaAjeno = await pedir('POST', '/balance-loans', tokAsesor, {
    ventaOrigenId: ventaPrestaAjena, ventaDestinoId: destinoAjeno, monto: 5000, allocations: repartoDe(await lineas(destinoAjeno), 5000),
  });
  comprobar('21. …y prestar entre ventas que no son suyas sigue permitido: 201', prestaAjeno.status === 201, `HTTP ${prestaAjeno.status} ${JSON.stringify(prestaAjeno.json?.error)}`);

  const put2 = await pedir('PUT', '/roles/asesor/permissions', tokSuper, { permissions: { ...actuales, sales: { ...actuales.sales, view: 'none', edit: 'none' } } });
  if (put2.status !== 200) throw new Error(`no se pudo poner edit:'none' al asesor: ${put2.status} ${JSON.stringify(put2.json)}`);
  const tokAsesorSinPermiso = await entrar(correoAsesor);
  const sinPermiso = await pedir('POST', '/balance-loans', tokAsesorSinPermiso, { ventaOrigenId: ventaOrigen, ventaDestinoId: ventaDestino, monto: 1000, allocations: [] });
  comprobar('22. sin `sales.edit`: 403', sinPermiso.status === 403, `HTTP ${sinPermiso.status} ${JSON.stringify(sinPermiso.json?.error)}`);

  console.log('\n  Aislamiento entre agencias (RLS)');
  const saldosDesdeB = await pedir('GET', `/sales/${ventaOrigen}/saldos`, tokAdminB);
  comprobar('23. otra agencia no ve los saldos de esta venta: 404', saldosDesdeB.status === 404, `HTTP ${saldosDesdeB.status}`);
  const loansDesdeB = await pedir('GET', `/sales/${ventaOrigen}/loans`, tokAdminB);
  comprobar('23. …ni sus préstamos: 404', loansDesdeB.status === 404, `HTTP ${loansDesdeB.status}`);
  const loansRecibidosDesdeB = await pedir('GET', `/sales/${ventaDestino}/loans-received`, tokAdminB);
  comprobar('23. …ni los préstamos que recibió: 404', loansRecibidosDesdeB.status === 404, `HTTP ${loansRecibidosDesdeB.status}`);
  const prestamoDesdeB = await pedir('POST', '/balance-loans', tokAdminB, { ventaOrigenId: ventaOrigen, ventaDestinoId: ventaDestino, monto: 1000, allocations: [] });
  comprobar('24. otra agencia no puede prestar sobre estas ventas (no son suyas): no 201', prestamoDesdeB.status !== 201, `HTTP ${prestamoDesdeB.status}`);

  console.log('\n  Regla 5 · no se anula una venta con un préstamo pendiente (ventas propias, aisladas del resto del archivo)');
  const anular = (ventaId, tok = tokAdmin) => pedir('POST', `/sales/${ventaId}/cancellation`, tok, { reason: 'Prueba de la regla 5' });
  const vOrigen3 = await crear(clienteX.id, { restaurantData: [servicio('Origen 3', 400000)] });
  const vDestino3 = await crear(clienteY.id, { restaurantData: [servicio('Destino 3', 300000)] });
  await pedir('POST', `/sales/${vOrigen3}/payments`, tokAdmin, { amount: 400000 }); // sin allocations: queda todo sin aplicar
  const prestamo3 = await pedir('POST', '/balance-loans', tokAdmin, {
    ventaOrigenId: vOrigen3, ventaDestinoId: vDestino3, monto: 300000,
    allocations: repartoDe(await lineas(vDestino3), 300000),
  });
  if (prestamo3.status !== 201) throw new Error(`alta de préstamo (regla 5): ${prestamo3.status} ${JSON.stringify(prestamo3.json?.error)}`);
  const idPrestamo3 = prestamo3.json?.data?.id;

  const anularOrigenConPendiente = await anular(vOrigen3);
  comprobar('25. no se anula la venta que prestó, con el préstamo pendiente: 409',
    anularOrigenConPendiente.status === 409, `HTTP ${anularOrigenConPendiente.status} ${JSON.stringify(anularOrigenConPendiente.json?.error)}`);
  const anularDestinoConPendiente = await anular(vDestino3);
  comprobar('25. …tampoco la que lo recibió: 409',
    anularDestinoConPendiente.status === 409, `HTTP ${anularDestinoConPendiente.status} ${JSON.stringify(anularDestinoConPendiente.json?.error)}`);

  // Un abono normal (aplicado o no) nunca bloqueó esto; solo el préstamo. Confirma el alcance acordado
  // con el usuario (2026-12-13): la regla 5 solo protege la contabilidad entre las dos ventas del
  // préstamo, no cualquier venta que haya recibido plata.
  const vSoloAbono = await crear(clienteZ.id, { restaurantData: [servicio('Solo abono', 200000)] });
  await pedir('POST', `/sales/${vSoloAbono}/payments`, tokAdmin, {
    amount: 200000, allocations: repartoDe(await lineas(vSoloAbono), 200000),
  });
  const anularSoloAbono = await anular(vSoloAbono);
  comprobar('25. una venta con un abono normal (sin préstamos) sí se anula: 200',
    anularSoloAbono.status === 200, `HTTP ${anularSoloAbono.status} ${JSON.stringify(anularSoloAbono.json?.error)}`);

  const dev3 = await pedir('POST', `/balance-loans/${idPrestamo3}/repayments`, tokAdmin, { monto: 300000, fuente: 'efectivo' });
  if (dev3.status !== 201) throw new Error(`devolver el préstamo (regla 5): ${dev3.status} ${JSON.stringify(dev3.json?.error)}`);
  const anularOrigenSaldado = await anular(vOrigen3);
  comprobar('25. saldado el préstamo (pendiente 0, aunque el préstamo sigue `vigente`), la venta que prestó sí se anula: 200',
    anularOrigenSaldado.status === 200, `HTTP ${anularOrigenSaldado.status} ${JSON.stringify(anularOrigenSaldado.json?.error)}`);
  const anularDestinoSaldado = await anular(vDestino3);
  comprobar('25. …y la que lo recibió también: 200',
    anularDestinoSaldado.status === 200, `HTTP ${anularDestinoSaldado.status} ${JSON.stringify(anularDestinoSaldado.json?.error)}`);

  // ── Revisión de la 071 (2026-12-14) ─────────────────────────────────────────────────────────────────────────────
  console.log('\n  Revisión · no se presta a una venta anulada');
  const vFuente26 = await crear(clienteX.id, { restaurantData: [servicio('Fuente 26', 100000)] });
  await pedir('POST', `/sales/${vFuente26}/payments`, tokAdmin, { amount: 100000 });
  const vAnulada26 = await crear(clienteY.id, { restaurantData: [servicio('Anulada 26', 100000)] });
  await anular(vAnulada26);
  const prestarAnulada = await pedir('POST', '/balance-loans', tokAdmin, {
    ventaOrigenId: vFuente26, ventaDestinoId: vAnulada26, monto: 50000,
    allocations: [{ lineId: (await lineas(vAnulada26))[0]?.id, supplierAmount: 50000, agencyAmount: 0 }],
  });
  comprobar('26. prestar a una venta anulada: 400', prestarAnulada.status === 400 && /anulada/.test(prestarAnulada.json?.error?.message || ''),
    `HTTP ${prestarAnulada.status} ${JSON.stringify(prestarAnulada.json?.error)}`);

  console.log('\n  Revisión · revertir una devolución que la venta ya usó');
  const vOrigen27 = await crear(clienteX.id, { restaurantData: [servicio('Origen 27', 300000)] });
  const vDestino27 = await crear(clienteY.id, { restaurantData: [servicio('Destino 27', 300000)] });
  await pedir('POST', `/sales/${vOrigen27}/payments`, tokAdmin, { amount: 300000 });
  const prestamo27 = await pedir('POST', '/balance-loans', tokAdmin, {
    ventaOrigenId: vOrigen27, ventaDestinoId: vDestino27, monto: 300000, allocations: repartoDe(await lineas(vDestino27), 300000),
  });
  const dev27 = await pedir('POST', `/balance-loans/${prestamo27.json?.data?.id}/repayments`, tokAdmin, { monto: 300000, fuente: 'efectivo' });
  const s27 = await saldosVenta(vOrigen27);
  const aplicar27 = await pedir('POST', `/sales/${vOrigen27}/payments`, tokAdmin, {
    ingresoId: s27.ingresoDisponibleId, allocations: repartoDe(await lineas(vOrigen27), 300000),
  });
  comprobar('27. la venta que prestó aplica los 300.000 devueltos a sus servicios: 200', aplicar27.status === 200,
    `HTTP ${aplicar27.status} ${JSON.stringify(aplicar27.json?.error)}`);
  const revertir27 = await pedir('POST', `/cash-receipts/${dev27.json?.data?.id}/revert`, tokAdmin, { motivo: 'Prueba de la revisión' });
  comprobar('27. …revertir esa devolución dejaría su sin aplicar en negativo: 409', revertir27.status === 409,
    `HTTP ${revertir27.status} ${JSON.stringify(revertir27.json?.error)}`);
  const s27b = await saldosVenta(vOrigen27);
  comprobar('27. …y nada cambió: sin aplicar 0 y el destino sigue repuesto', s27b.sinAplicar === 0 && (await estadoVenta(vDestino27)) !== 'prestamo',
    JSON.stringify(s27b));

  console.log('\n  Revisión · aplicar el saldo sale de un ingreso a la vez');
  const v28 = await crear(clienteZ.id, { restaurantData: [servicio('Dos ingresos', 500000)] });
  await pedir('POST', `/sales/${v28}/payments`, tokAdmin, { amount: 300000, method: 'Efectivo' });
  await pedir('POST', `/sales/${v28}/payments`, tokAdmin, { amount: 200000, method: 'Transferencia', reference: 'ABC-28' });
  const s28 = await saldosVenta(v28);
  comprobar('28. sin aplicar 500.000, pero el ingreso más antiguo solo ofrece sus 300.000',
    s28.sinAplicar === 500000 && s28.ingresoDisponibleMonto === 300000, JSON.stringify(s28));
  const deMas28 = await pedir('POST', `/sales/${v28}/payments`, tokAdmin, {
    ingresoId: s28.ingresoDisponibleId, allocations: repartoDe(await lineas(v28), 500000),
  });
  comprobar('28. …repartir 500.000 desde ese ingreso: 422', deMas28.status === 422, `HTTP ${deMas28.status} ${JSON.stringify(deMas28.json?.error)}`);
  const primero28 = await pedir('POST', `/sales/${v28}/payments`, tokAdmin, {
    ingresoId: s28.ingresoDisponibleId, allocations: repartoDe(await lineas(v28), 300000),
  });
  const pago28 = primero28.json?.data?.payment;
  comprobar('28. …repartir sus 300.000: el pago sale con el método de ese ingreso, su origen y el proveedor de cada parte (072)',
    primero28.status === 200 && pago28?.method === 'Efectivo' && pago28?.source === 'ingreso'
    && pago28?.allocations?.length > 0 && 'supplierName' in pago28.allocations[0],
    `HTTP ${primero28.status} ${JSON.stringify(pago28 || primero28.json?.error)}`);
  const s28b = await saldosVenta(v28);
  const segundo28 = await pedir('POST', `/sales/${v28}/payments`, tokAdmin, {
    ingresoId: s28b.ingresoDisponibleId, allocations: repartoDe(await lineas(v28), 200000),
  });
  comprobar('28. …los otros 200.000 salen del segundo ingreso, con su método y su referencia',
    s28b.ingresoDisponibleMonto === 200000 && segundo28.json?.data?.payment?.method === 'Transferencia'
    && segundo28.json?.data?.payment?.reference === 'ABC-28',
    `${JSON.stringify(s28b)} ${JSON.stringify(segundo28.json?.data?.payment || segundo28.json?.error)}`);

  console.log('\n  Revisión · abono sin repartir de una venta antigua sin desglose (069, decisión 5a)');
  const v29 = await crear(clienteZ.id, { restaurantData: [servicio('Sin desglose', 100000)] });
  await pedir('POST', `/sales/${v29}/payments`, tokAdmin, { amount: 100000, allocations: repartoDe(await lineas(v29), 100000) });
  // Una venta antigua: su total pasa de lo que suman sus servicios (costo + TA + IVA) en 50.000 sin desglosar.
  await admin.detalle_venta.updateMany({ where: { venta_id: v29 }, data: { subtotal: 150000 } });
  await admin.ventas.update({ where: { id: v29 }, data: { monto_total: 150000, status: 'abonado' } });
  const abono29 = await pedir('POST', `/sales/${v29}/payments`, tokAdmin, { amount: 50000, allocations: [] });
  const s29 = await saldosVenta(v29);
  comprobar('29. el abono de lo no desglosado cuenta como pagado: la venta queda pagada y sin nada sin aplicar',
    abono29.status === 200 && abono29.json?.data?.payment?.amount === 50000 && abono29.json?.data?.status === 'pagado' && s29.sinAplicar === 0,
    `HTTP ${abono29.status} ${JSON.stringify(abono29.json?.data || abono29.json?.error)} ${JSON.stringify(s29)}`);

  // ── Segunda revisión (2026-12-14) ───────────────────────────────────────────────────────────────────────────────
  console.log('\n  Segunda revisión · ventas anuladas y devoluciones');
  const vOrigen30 = await crear(clienteX.id, { restaurantData: [servicio('Origen 30', 200000)] });
  const vDestino30 = await crear(clienteY.id, { restaurantData: [servicio('Destino 30', 200000)] });
  await pedir('POST', `/sales/${vOrigen30}/payments`, tokAdmin, { amount: 200000 });
  const prestamo30 = await pedir('POST', '/balance-loans', tokAdmin, {
    ventaOrigenId: vOrigen30, ventaDestinoId: vDestino30, monto: 200000, allocations: repartoDe(await lineas(vDestino30), 200000),
  });
  const dev30 = await pedir('POST', `/balance-loans/${prestamo30.json?.data?.id}/repayments`, tokAdmin, { monto: 200000, fuente: 'efectivo' });
  const anularDev30 = await pedir('POST', `/cash-receipts/${dev30.json?.data?.id}/anular`, tokAdmin, { motivo: 'Prueba de la revisión' });
  comprobar('30. una devolución de préstamo no se anula (se revierte): 400', anularDev30.status === 400,
    `HTTP ${anularDev30.status} ${JSON.stringify(anularDev30.json?.error)}`);

  // Saldado el préstamo, la venta destino se puede anular; revertir después la devolución le dejaría un préstamo
  // pendiente a una venta anulada.
  const anular30 = await anular(vDestino30);
  const revertir30 = await pedir('POST', `/cash-receipts/${dev30.json?.data?.id}/revert`, tokAdmin, { motivo: 'Prueba de la revisión' });
  comprobar('31. revertir la devolución de un préstamo cuya venta ya se anuló: 409',
    anular30.status === 200 && revertir30.status === 409, `anular ${anular30.status} · revertir ${revertir30.status} ${JSON.stringify(revertir30.json?.error)}`);

  const vAnulada32 = await crear(clienteX.id, { restaurantData: [servicio('Anulada con saldo', 100000)] });
  const vDestino32 = await crear(clienteY.id, { restaurantData: [servicio('Destino 32', 100000)] });
  await pedir('POST', `/sales/${vAnulada32}/payments`, tokAdmin, { amount: 100000 });
  await anular(vAnulada32);
  const prestarDesdeAnulada = await pedir('POST', '/balance-loans', tokAdmin, {
    ventaOrigenId: vAnulada32, ventaDestinoId: vDestino32, monto: 50000, allocations: repartoDe(await lineas(vDestino32), 50000),
  });
  comprobar('32. una venta anulada no presta su saldo: 400', prestarDesdeAnulada.status === 400,
    `HTTP ${prestarDesdeAnulada.status} ${JSON.stringify(prestarDesdeAnulada.json?.error)}`);

  console.log('\n  Segunda revisión · «saldar todo» con saldo previo');
  const v33 = await crear(clienteZ.id, { restaurantData: [servicio('Saldar todo', 500000)] });
  await pedir('POST', `/sales/${v33}/payments`, tokAdmin, { amount: 100000 });
  const total33 = await pedir('POST', `/sales/${v33}/payments`, tokAdmin, { isTotal: true });
  const s33 = await saldosVenta(v33);
  comprobar('33. «saldar todo» con 100.000 ya sin aplicar registra solo los 400.000 que faltan por recibir: 200',
    total33.status === 200 && s33.sinAplicar === 500000, `HTTP ${total33.status} ${JSON.stringify(total33.json?.error)} ${JSON.stringify(s33)}`);
  const otraVez33 = await pedir('POST', `/sales/${v33}/payments`, tokAdmin, { isTotal: true });
  comprobar('33. …y otra vez, ya recibido todo: 400 con un mensaje que dice qué hacer',
    otraVez33.status === 400 && /aplica su saldo/.test(otraVez33.json?.error?.message || ''), `HTTP ${otraVez33.status} ${JSON.stringify(otraVez33.json?.error)}`);

  console.log('\n  Segunda revisión · aplicar saldo a lo no desglosado');
  const v34 = await crear(clienteZ.id, { restaurantData: [servicio('Saldo sin desglose', 100000)] });
  await pedir('POST', `/sales/${v34}/payments`, tokAdmin, { amount: 50000 }); // con hueco en el servicio: queda sin aplicar
  await admin.detalle_venta.updateMany({ where: { venta_id: v34 }, data: { subtotal: 150000 } });
  await admin.ventas.update({ where: { id: v34 }, data: { monto_total: 150000 } });
  await pedir('POST', `/sales/${v34}/payments`, tokAdmin, { amount: 100000, allocations: repartoDe(await lineas(v34), 100000) });
  const s34 = await saldosVenta(v34);
  const aplicar34 = await pedir('POST', `/sales/${v34}/payments`, tokAdmin, { ingresoId: s34.ingresoDisponibleId, allocations: [] });
  comprobar('34. sin hueco en los servicios, el saldo sin aplicar se aplica a lo no desglosado: la venta queda pagada',
    aplicar34.status === 200 && aplicar34.json?.data?.status === 'pagado' && aplicar34.json?.data?.payment?.amount === 50000,
    `${JSON.stringify(s34)} HTTP ${aplicar34.status} ${JSON.stringify(aplicar34.json?.data || aplicar34.json?.error)}`);

  // ── Préstamo de la T.A (cambio del 2026-12-15) ──────────────────────────────────────────────────────────────────
  console.log('\n  Préstamo de la T.A: el principal, con cargo a la T.A de la misma venta');
  // Costo 500.000 + T.A 100.000: la agencia puede adelantar hasta 100.000 para pagarle al proveedor.
  const vTa = await crear(clienteY.id, { restaurantData: [servicioConTa('Con T.A', 500000, 100000)] });
  const lineaTa = (await lineas(vTa))[0];
  const soloProveedor = (monto) => [{ lineId: lineaTa.id, supplierAmount: monto, agencyAmount: 0 }];
  const prestarTa = (monto, allocations = soloProveedor(monto)) =>
    pedir('POST', '/balance-loans', tokAdmin, { origen: 'ta', ventaDestinoId: vTa, monto, allocations });

  const s35 = await saldosVenta(vTa);
  const taDeMas = await prestarTa(150000);
  comprobar('35. T.A disponible 100.000, y prestar 150.000 de la T.A: 400',
    s35.taDisponible === 100000 && taDeMas.status === 400, `${JSON.stringify(s35)} HTTP ${taDeMas.status} ${JSON.stringify(taDeMas.json?.error)}`);
  const taConAgencia = await prestarTa(60000, [{ lineId: lineaTa.id, supplierAmount: 50000, agencyAmount: 10000 }]);
  comprobar('36. un préstamo de la T.A con parte a la agencia: 400', taConAgencia.status === 400,
    `HTTP ${taConAgencia.status} ${JSON.stringify(taConAgencia.json?.error)}`);

  const ta1 = await prestarTa(60000);
  const s37 = await saldosVenta(vTa);
  comprobar('37. prestar 60.000 de la T.A: 201, aplicado 60.000, sin aplicar 0, T.A disponible 40.000',
    ta1.status === 201 && ta1.json?.data?.origen === 'ta' && ta1.json?.data?.ventaOrigenId === null
    && s37.aplicado === 60000 && s37.sinAplicar === 0 && s37.taDisponible === 40000 && s37.recibidoPrestamoPendiente === 60000,
    `HTTP ${ta1.status} ${JSON.stringify(ta1.json?.data || ta1.json?.error)} ${JSON.stringify(s37)}`);
  const detalleTa = (await pedir('GET', `/sales/${vTa}`, tokAdmin)).json?.data;
  const recibidosTa = (await pedir('GET', `/sales/${vTa}/loans-received`, tokAdmin)).json?.data || [];
  comprobar('37. …la venta queda en «préstamo», el pago sale como «Préstamo de la T.A» (072) y aparece en loans-received',
    detalleTa?.status === 'prestamo' && detalleTa?.payments?.some((p) => p.source === 'prestamo_ta' && p.method === 'Préstamo de la T.A')
    && recibidosTa.some((l) => l.origen === 'ta' && l.ventaOrigenId === null && l.pendiente === 60000),
    `${detalleTa?.status} ${JSON.stringify(detalleTa?.payments?.map((p) => p.source))} ${JSON.stringify(recibidosTa)}`);

  // Una venta de otro cliente con 100.000 sin aplicar: el último recurso.
  const vFuenteTa = await crear(clienteX.id, { restaurantData: [servicio('Fuente T.A', 100000)] });
  await pedir('POST', `/sales/${vFuenteTa}/payments`, tokAdmin, { amount: 100000 });
  const prestarDeVenta = async (monto) => pedir('POST', '/balance-loans', tokAdmin, {
    ventaOrigenId: vFuenteTa, ventaDestinoId: vTa, monto, allocations: repartoDe(await lineas(vTa), monto),
  });
  const bloqueado = await prestarDeVenta(50000);
  comprobar('38. prestar desde otra venta mientras la destino tiene T.A disponible: 400',
    bloqueado.status === 400 && /T\.A/.test(bloqueado.json?.error?.message || ''), `HTTP ${bloqueado.status} ${JSON.stringify(bloqueado.json?.error)}`);

  const ta2 = await prestarTa(40000);
  const permitido = await prestarDeVenta(50000);
  comprobar('39. agotada la T.A (40.000 más), prestar desde otra venta: 201',
    ta2.status === 201 && permitido.status === 201, `T.A ${ta2.status} ${JSON.stringify(ta2.json?.error)} · venta ${permitido.status} ${JSON.stringify(permitido.json?.error)}`);

  const dev40 = await pedir('POST', `/balance-loans/${ta1.json?.data?.id}/repayments`, tokAdmin, { monto: 60000, fuente: 'efectivo' });
  const s40 = await saldosVenta(vTa);
  comprobar('40. devolver en efectivo los 60.000 de la T.A: vuelven a la agencia (T.A disponible 60.000) y no quedan como sin aplicar',
    dev40.status === 201 && s40.taDisponible === 60000 && s40.sinAplicar === 0 && s40.ingresoDisponibleId === null,
    `HTTP ${dev40.status} ${JSON.stringify(dev40.json?.error)} ${JSON.stringify(s40)}`);
  const aplicarDevolucion = await pedir('POST', `/sales/${vTa}/payments`, tokAdmin, { ingresoId: dev40.json?.data?.id, allocations: soloProveedor(1000) });
  comprobar('40. …y esa devolución no se puede aplicar como saldo de la venta: 404', aplicarDevolucion.status === 404,
    `HTTP ${aplicarDevolucion.status} ${JSON.stringify(aplicarDevolucion.json?.error)}`);

  const revDev41 = await pedir('POST', `/cash-receipts/${dev40.json?.data?.id}/revert`, tokAdmin, { motivo: 'Prueba T.A' });
  const revTa41 = await pedir('POST', `/balance-loans/${ta1.json?.data?.id}/revert`, tokAdmin, { motivo: 'Prueba T.A' });
  const s41 = await saldosVenta(vTa);
  comprobar('41. revertir la devolución y luego el préstamo de la T.A: 200 y 200, T.A disponible 60.000, aplicado 90.000',
    revDev41.status === 200 && revTa41.status === 200 && s41.taDisponible === 60000 && s41.aplicado === 90000,
    `dev ${revDev41.status} · préstamo ${revTa41.status} ${JSON.stringify(revTa41.json?.error)} ${JSON.stringify(s41)}`);

  // ── Cobro con reposición automática de un préstamo recibido (spec 073) ──────────────────────────────────────────
  console.log('\n  Cobro con reposición automática de un préstamo recibido');
  const origen42 = await crear(clienteX.id, { restaurantData: [servicio('Origen42', 200000)] });
  await pedir('POST', `/sales/${origen42}/payments`, tokAdmin, { amount: 200000 }); // sin allocations: todo sin aplicar
  const destino42 = await crear(clienteY.id, { restaurantData: [servicio('Destino42', 250000)] });
  const prestamo42 = await pedir('POST', '/balance-loans', tokAdmin, {
    ventaOrigenId: origen42, ventaDestinoId: destino42, monto: 50000, allocations: repartoDe(await lineas(destino42), 50000),
  });
  comprobar('42. preparación: prestar 50.000 a destino42: 201', prestamo42.status === 201, `HTTP ${prestamo42.status} ${JSON.stringify(prestamo42.json?.error)}`);

  const cobro42 = await pedir('POST', `/sales/${destino42}/payments`, tokAdmin, {
    amount: 220000, allocations: repartoDe(await lineas(destino42), 200000),
  });
  const s42 = await saldosVenta(destino42);
  comprobar('42. cobro de 220.000 (200.000 propios + 20.000 de más): 200, aplica 200.000 a la venta y repone 20.000 del préstamo',
    cobro42.status === 200 && cobro42.json?.data?.payment?.amount === 200000
    && cobro42.json?.data?.loanRepayment?.amount === 20000
    && cobro42.json?.data?.loanRepayment?.loans?.[0]?.prestamoId === prestamo42.json?.data?.id
    && s42.pendiente === 0 && s42.sinAplicar === 0 && s42.recibidoPrestamoPendiente === 30000,
    `HTTP ${cobro42.status} ${JSON.stringify(cobro42.json?.data || cobro42.json?.error)} ${JSON.stringify(s42)}`);

  const cobro43 = await pedir('POST', `/sales/${destino42}/payments`, tokAdmin, { isTotal: true });
  const s43 = await saldosVenta(destino42);
  const estado43 = await estadoVenta(destino42);
  comprobar('43. «saldar todo» con solo el préstamo pendiente (30.000): 200, sin aplicación nueva, repone el resto y la venta sale de «préstamo»',
    cobro43.status === 200 && cobro43.json?.data?.payment === null && cobro43.json?.data?.loanRepayment?.amount === 30000
    && s43.recibidoPrestamoPendiente === 0 && estado43 === 'pagado',
    `HTTP ${cobro43.status} ${JSON.stringify(cobro43.json?.data || cobro43.json?.error)} ${JSON.stringify(s43)} estado=${estado43}`);

  // Deshacer una reposición, también la que hizo un cobro solo: el préstamo ya repuesto del todo sigue listado
  // mientras tenga una devolución vigente, con la más reciente (la única que se puede revertir).
  const recibidos43 = (await pedir('GET', `/sales/${destino42}/loans-received`, tokAdmin)).json?.data || [];
  const p43 = recibidos43.find(p => p.id === prestamo42.json?.data?.id);
  comprobar('43b. el préstamo ya repuesto del todo sigue en loans-received, con pendiente 0 y su última devolución (30.000)',
    p43?.pendiente === 0 && p43?.lastRepayment?.monto === 30000 && Boolean(p43?.lastRepayment?.id), JSON.stringify(recibidos43));
  const revUltima43 = await pedir('POST', `/cash-receipts/${p43?.lastRepayment?.id}/revert`, tokAdmin, { motivo: 'Prueba: la reposición del cobro fue un error' });
  const recibidosDespues43 = (await pedir('GET', `/sales/${destino42}/loans-received`, tokAdmin)).json?.data || [];
  const pDespues43 = recibidosDespues43.find(p => p.id === prestamo42.json?.data?.id);
  comprobar('43b. revertir esa última devolución: 200, vuelve a deber 30.000 y la última pasa a ser la de 20.000; la venta vuelve a «préstamo»',
    revUltima43.status === 200 && pDespues43?.pendiente === 30000 && pDespues43?.lastRepayment?.monto === 20000
    && (await estadoVenta(destino42)) === 'prestamo',
    `HTTP ${revUltima43.status} ${JSON.stringify(revUltima43.json?.error)} ${JSON.stringify(recibidosDespues43)}`);

  const origen44 = await crear(clienteX.id, { restaurantData: [servicio('Origen44', 100000)] });
  await pedir('POST', `/sales/${origen44}/payments`, tokAdmin, { amount: 100000 });
  const destino44 = await crear(clienteZ.id, { restaurantData: [servicio('Destino44', 150000)] });
  await pedir('POST', '/balance-loans', tokAdmin, {
    ventaOrigenId: origen44, ventaDestinoId: destino44, monto: 40000, allocations: repartoDe(await lineas(destino44), 40000),
  });
  const sAntes44 = await saldosVenta(destino44);
  const cobroDeMas44 = await pedir('POST', `/sales/${destino44}/payments`, tokAdmin, { amount: 150001 });
  const sDespues44 = await saldosVenta(destino44);
  comprobar('44. transferir más de lo que la venta debe en total (110.000 propios + 40.000 del préstamo = 150.000): 400, nada cambió',
    cobroDeMas44.status === 400 && /préstamo pendiente/.test(cobroDeMas44.json?.error?.message || '')
    && sAntes44.pendiente === sDespues44.pendiente && sAntes44.recibidoPrestamoPendiente === sDespues44.recibidoPrestamoPendiente,
    `HTTP ${cobroDeMas44.status} ${JSON.stringify(cobroDeMas44.json?.error)} ${JSON.stringify(sAntes44)} ${JSON.stringify(sDespues44)}`);

  console.log('\n  Dos préstamos recibidos a la vez: el resto se reparte del más antiguo al más nuevo');
  const destino45 = await crear(clienteZ.id, { restaurantData: [servicio('Destino45', 100000)] });
  const origenA45 = await crear(clienteX.id, { restaurantData: [servicio('OrigenA45', 50000)] });
  await pedir('POST', `/sales/${origenA45}/payments`, tokAdmin, { amount: 50000 });
  const loanA45 = await pedir('POST', '/balance-loans', tokAdmin, {
    ventaOrigenId: origenA45, ventaDestinoId: destino45, monto: 30000, allocations: repartoDe(await lineas(destino45), 30000),
  });
  const origenB45 = await crear(clienteX.id, { restaurantData: [servicio('OrigenB45', 50000)] });
  await pedir('POST', `/sales/${origenB45}/payments`, tokAdmin, { amount: 50000 });
  const loanB45 = await pedir('POST', '/balance-loans', tokAdmin, {
    ventaOrigenId: origenB45, ventaDestinoId: destino45, monto: 20000, allocations: repartoDe(await lineas(destino45), 20000),
  });
  // Lo que falta de los servicios propios (50.000), sin excedente: no toca los préstamos todavía.
  await pedir('POST', `/sales/${destino45}/payments`, tokAdmin, { amount: 50000, allocations: repartoDe(await lineas(destino45), 50000) });

  const cobro45 = await pedir('POST', `/sales/${destino45}/payments`, tokAdmin, { amount: 40000 });
  const s45 = await saldosVenta(destino45);
  comprobar('45. con el préstamo A (30.000, más antiguo) y el B (20.000) pendientes, un cobro de 40.000 repone A del todo y B parcial, en ese orden',
    cobro45.status === 200 && cobro45.json?.data?.loanRepayment?.amount === 40000
    && cobro45.json?.data?.loanRepayment?.loans?.[0]?.prestamoId === loanA45.json?.data?.id && cobro45.json?.data?.loanRepayment?.loans?.[0]?.monto === 30000
    && cobro45.json?.data?.loanRepayment?.loans?.[1]?.prestamoId === loanB45.json?.data?.id && cobro45.json?.data?.loanRepayment?.loans?.[1]?.monto === 10000
    && s45.recibidoPrestamoPendiente === 10000,
    `HTTP ${cobro45.status} ${JSON.stringify(cobro45.json?.data || cobro45.json?.error)} ${JSON.stringify(s45)}`);

  // El tope cuenta lo que la venta ya tiene sin aplicar: como ingreso solo cabe `pendiente − sinAplicar − prestadoPendiente`.
  console.log('\n  Préstamo recibido con algo ya sin aplicar en la venta: el tope descuenta ese sin aplicar');
  const destino46 = await crear(clienteZ.id, { restaurantData: [servicio('Destino46', 100000)] });
  const origen46 = await crear(clienteX.id, { restaurantData: [servicio('Origen46', 50000)] });
  await pedir('POST', `/sales/${origen46}/payments`, tokAdmin, { amount: 50000 });
  const loan46 = await pedir('POST', '/balance-loans', tokAdmin, {
    ventaOrigenId: origen46, ventaDestinoId: destino46, monto: 50000, allocations: repartoDe(await lineas(destino46), 50000),
  });
  // 30.000 sin repartir: quedan sin aplicar. Pendiente 50.000, sin aplicar 30.000, préstamo recibido 50.000.
  const sinAplicar46 = await pedir('POST', `/sales/${destino46}/payments`, tokAdmin, { amount: 30000 });
  const sPrep46 = await saldosVenta(destino46);
  comprobar('46. preparación: pendiente 50.000, sin aplicar 30.000, préstamo recibido 50.000',
    loan46.status === 201 && sinAplicar46.status === 200 && sinAplicar46.json?.data?.loanRepayment === null
    && sPrep46.pendiente === 50000 && sPrep46.sinAplicar === 30000 && sPrep46.recibidoPrestamoPendiente === 50000,
    `préstamo ${loan46.status} · abono ${sinAplicar46.status} ${JSON.stringify(sPrep46)}`);

  const deMas46 = await pedir('POST', `/sales/${destino46}/payments`, tokAdmin, { amount: 70001 });
  const sDeMas46 = await saldosVenta(destino46);
  comprobar('46. transferir más de 20.000 que caben + 50.000 del préstamo = 70.000: 400 con el tope, nada cambió',
    deMas46.status === 400 && /\$70\.000/.test(deMas46.json?.error?.message || '')
    && sDeMas46.sinAplicar === 30000 && sDeMas46.recibidoPrestamoPendiente === 50000,
    `HTTP ${deMas46.status} ${JSON.stringify(deMas46.json?.error)} ${JSON.stringify(sDeMas46)}`);

  const cobro47 = await pedir('POST', `/sales/${destino46}/payments`, tokAdmin, { amount: 60000 });
  const s47 = await saldosVenta(destino46);
  comprobar('47. cobro de 60.000: 200, 20.000 entran como ingreso (sin aplicar 50.000) y 40.000 reponen el préstamo',
    cobro47.status === 200 && cobro47.json?.data?.loanRepayment?.amount === 40000
    && s47.sinAplicar === 50000 && s47.recibidoPrestamoPendiente === 10000 && s47.pendiente === 50000,
    `HTTP ${cobro47.status} ${JSON.stringify(cobro47.json?.data || cobro47.json?.error)} ${JSON.stringify(s47)}`);

  const cobro48 = await pedir('POST', `/sales/${destino46}/payments`, tokAdmin, { isTotal: true });
  const s48 = await saldosVenta(destino46);
  comprobar('48. «saldar todo» con lo propio ya recibido sin aplicar: 200, sin ingreso nuevo, repone los 10.000 del préstamo',
    cobro48.status === 200 && cobro48.json?.data?.payment === null && cobro48.json?.data?.loanRepayment?.amount === 10000
    && s48.recibidoPrestamoPendiente === 0 && s48.sinAplicar === 50000 && s48.pendiente === 50000,
    `HTTP ${cobro48.status} ${JSON.stringify(cobro48.json?.data || cobro48.json?.error)} ${JSON.stringify(s48)}`);

  // Sin préstamo por reponer, el tope lo decía solo `app_validar_tope_venta`, con el id global de la venta y cifras
  // sin formato. Ahora lo dice `registerPayment` antes, con lo que cabe y lo que ya está sin aplicar.
  const deMas49 = await pedir('POST', `/sales/${destino46}/payments`, tokAdmin, { amount: 1000 });
  const msg49 = deMas49.json?.error?.message || '';
  const s49 = await saldosVenta(destino46);
  comprobar('49. sin préstamo pendiente y lo propio ya recibido sin aplicar: 400 legible, sin el id de la venta, nada cambió',
    deMas49.status === 400 && /solo puede recibir \$0 más: ya tiene \$50\.000 sin aplicar/.test(msg49)
    && !/venta \d/.test(msg49) && s49.sinAplicar === 50000 && s49.pendiente === 50000,
    `HTTP ${deMas49.status} ${JSON.stringify(deMas49.json?.error)} ${JSON.stringify(s49)}`);
}

ejecutar('Saldos, préstamos entre ventas y devoluciones (spec 071)', PREFIJO, main);
