const { saldosVenta: saldosVentaSql } = require('@prisma/client/sql');
const { saldosCliente: saldosClienteSql } = require('@prisma/client/sql');
const { prestamosOrigen: prestamosOrigenSql } = require('@prisma/client/sql');
const { prestamosDestino: prestamosDestinoSql } = require('@prisma/client/sql');
const { BadRequestError, ConflictError } = require('../errors/AppError');
// `saleTotals.js` también requiere este módulo (`recibidoPrestamoPendiente`): se resuelve al llamar, no al cargar.
const aCentimos = (n) => require('./saleTotals').aCentimos(n);

/**
 * Saldos, préstamos entre ventas y devoluciones (spec 071): los cálculos de dinero viven en
 * funciones de la migración `20261212120000_saldos_prestamos`, nunca repetidos en JavaScript. Este
 * módulo es el único que las llama; todo lo demás (`cashReceipts.js`, `balanceLoans.js`, tareas 4 y
 * 5) pasa por aquí.
 */

/**
 * Un error de `SA400`/`SA409` (clase propia de la migración, "saldos") a `BadRequestError`/
 * `ConflictError` con el mensaje de la base. Cualquier otro error se devuelve tal cual, para que el
 * llamador lo relance y `errorHandler.js` lo trate como siempre.
 */
function traducirErrorDeSaldo(err) {
  const sqlstate = err?.meta?.code;
  // Postgres antepone la severidad («ERROR: ») al texto del `RAISE EXCEPTION`: el asesor solo debe ver el mensaje.
  const mensaje = String(err?.meta?.message || err?.message || 'Error de saldo').replace(/^ERROR:\s*/, '');
  if (sqlstate === 'SA400') return new BadRequestError(mensaje);
  if (sqlstate === 'SA409') return new ConflictError(mensaje);
  return err;
}

/**
 * Lo que un ingreso todavía no aplicó a sus servicios: su `monto` menos sus aplicaciones vigentes en `pagos_venta`.
 * Sin tabla propia de "cuánto sin aplicar tiene cada ingreso" (solo existe el agregado por venta,
 * `app_saldos_venta`), y un préstamo o un traslado sacan plata de la venta sin decir de qué ingreso: por eso lo que
 * de verdad se puede aplicar desde un ingreso es el menor entre esto y el sin aplicar de la venta (`disponibleDe`).
 */
async function restoDeIngreso(tx, ingreso) {
  const { _sum } = await tx.pagos_venta.aggregate({
    where: { ingreso_id: ingreso.id, estado: 'vigente' },
    _sum: { monto: true },
  });
  return aCentimos(Number(ingreso.monto) - Number(_sum.monto || 0));
}

/**
 * Filtro de `cash_receipts` para el dinero que de verdad retiene la venta (`venta_id`): todo menos las devoluciones de
 * un préstamo de la T.A, que llevan `venta_id` = la venta destino solo porque la columna es obligatoria, pero son
 * dinero que vuelve a la agencia (mismo criterio que `recibido` en `app_saldos_venta`, migración
 * `20261215120000_prestamo_ta`).
 */
const DINERO_DE_LA_VENTA = { NOT: { balance_loans: { is: { origen: 'ta' } } } };

const disponibleDe = (resto, sinAplicarVenta) => aCentimos(Math.max(0, Math.min(resto, sinAplicarVenta)));

/**
 * El ingreso `vigente` más antiguo de la venta que todavía tiene algo sin aplicar, con lo que se puede aplicar
 * desde él (`{ id, disponible }`), o `null`. Una venta rara vez tiene más de uno o dos ingresos vigentes, así que
 * mirarlos uno por uno sale más simple que una función de base nueva solo para esto.
 */
async function ingresoConSinAplicar(tx, ventaId, sinAplicarVenta) {
  const ingresos = await tx.cash_receipts.findMany({
    where: { venta_id: ventaId, estado: 'vigente', ...DINERO_DE_LA_VENTA },
    orderBy: [{ creado_at: 'asc' }, { id: 'asc' }],
    select: { id: true, monto: true },
  });
  for (const ingreso of ingresos) {
    const disponible = disponibleDe(await restoDeIngreso(tx, ingreso), sinAplicarVenta);
    if (disponible > 0) return { id: ingreso.id, disponible };
  }
  return null;
}

/**
 * Spec 071 (revisión): lo que se puede aplicar desde UN ingreso concreto de la venta. Una aplicación lleva el
 * `ingreso_id` de donde sale, y su método y referencia se leen de ese ingreso: aplicar el sin aplicar de toda la
 * venta contra uno solo mezclaba plata de otros ingresos bajo el método del primero.
 */
async function disponibleDeIngreso(tx, ingreso, sinAplicarVenta) {
  return disponibleDe(await restoDeIngreso(tx, ingreso), sinAplicarVenta);
}

/** `ingresoDisponibleId` y `ingresoDisponibleMonto` de `saldosVenta`: el ingreso que se aplicaría y cuánto. */
async function ingresoDisponible(tx, ventaId, sinAplicar) {
  const ingreso = sinAplicar > 0 ? await ingresoConSinAplicar(tx, ventaId, sinAplicar) : null;
  return { ingresoDisponibleId: ingreso?.id ?? null, ingresoDisponibleMonto: ingreso?.disponible ?? 0 };
}

/**
 * `{ total, aplicado, sinAplicar, prestadoPendiente, recibidoPrestamoPendiente, pendiente, taDisponible,
 * ingresoDisponibleId, ingresoDisponibleMonto }` de una venta, todo ya redondeado a centavos por la función de la base
 * (`app_saldos_venta`) salvo `ingresoDisponibleId`, el ingreso que `registerPayment({ ingresoId })`
 * aplicaría para gastar ese sin aplicar en esta misma venta (`null` si no hay nada sin aplicar).
 */
async function saldosVenta(tx, ventaId) {
  const [fila] = await tx.$queryRawTyped(saldosVentaSql(Number(ventaId)));
  if (!fila || fila.total === null) throw new BadRequestError(`La venta ${ventaId} no existe`);
  const sinAplicar = Number(fila.sinAplicar);
  return {
    total: Number(fila.total),
    aplicado: Number(fila.aplicado),
    sinAplicar,
    prestadoPendiente: Number(fila.prestadoPendiente),
    recibidoPrestamoPendiente: Number(fila.recibidoPrestamoPendiente),
    pendiente: Number(fila.pendiente),
    taDisponible: Number(fila.taDisponible),
    ...(await ingresoDisponible(tx, ventaId, sinAplicar)),
  };
}

/**
 * Solo `recibidoPrestamoPendiente` de una venta: lo que `saleTotals.js::recalcularVenta` necesita
 * para decidir el estado `prestamo`, sin pedir también el ingreso disponible de `saldosVenta`, que
 * esa llamada no usa.
 */
async function recibidoPrestamoPendiente(tx, ventaId) {
  const [fila] = await tx.$queryRawTyped(saldosVentaSql(Number(ventaId)));
  return Number(fila?.recibidoPrestamoPendiente || 0);
}

/**
 * Préstamos vigentes que esta venta prestó (origen) y todavía tienen algo pendiente de reponer, cada
 * uno con `{ id, ventaDestinoId, ventaDestinoNumero, clienteId, clienteName, monto, pendiente }`. A
 * diferencia de `prestadoPendiente` de `saldosVenta` (el agregado), esto es por préstamo: lo que
 * `SaleBalancePanel` necesita para ofrecer «Devolver»/«Revertir» sobre uno que no se creó en la
 * visita actual del navegador.
 */
async function prestamosOrigenVigentes(tx, ventaId) {
  const filas = await tx.$queryRawTyped(prestamosOrigenSql(Number(ventaId)));
  return filas.map((fila) => ({
    id: fila.id,
    ventaDestinoId: fila.ventaDestinoId,
    ventaDestinoNumero: fila.ventaDestinoNumero,
    clienteId: fila.clienteId,
    clienteName: fila.clienteName,
    monto: Number(fila.monto),
    pendiente: Number(fila.pendiente),
  }));
}

/**
 * Préstamos vigentes que esta venta RECIBIÓ (destino) y su cliente todavía tiene pendiente de
 * reponer —o ya repuso, mientras quede una devolución vigente que revertir—, cada uno con `{ id, origen,
 * ventaOrigenId, ventaOrigenNumero, clienteOrigenName, monto, pendiente, lastRepayment }`. Quien solo
 * quiera lo pendiente filtra `pendiente > 0` (`registerPayment`, spec 073). Es el espejo de `prestamosOrigenVigentes`: aquí vive `recibidoPrestamoPendiente` (el
 * estado `prestamo`), así que «Devolver»/«Revertir» se ofrecen sobre esta lista, no sobre la de quien
 * prestó.
 */
async function prestamosDestinoVigentes(tx, ventaId) {
  const filas = await tx.$queryRawTyped(prestamosDestinoSql(Number(ventaId)));
  return filas.map((fila) => ({
    id: fila.id,
    origen: fila.origen,
    ventaOrigenId: fila.ventaOrigenId,
    ventaOrigenNumero: fila.ventaOrigenNumero,
    clienteOrigenName: fila.clienteOrigenName,
    monto: Number(fila.monto),
    pendiente: Number(fila.pendiente),
    // La devolución vigente más reciente (la única que se puede revertir), o `null`. Un préstamo ya repuesto del
    // todo también se lista mientras tenga una: así se puede deshacer esa reposición.
    lastRepayment: fila.ultimaDevolucionId
      ? { id: fila.ultimaDevolucionId, monto: Number(fila.ultimaDevolucionMonto), createdAt: fila.ultimaDevolucionAt }
      : null,
  }));
}

/** `{ disponible, pendienteRecuperar }` de un cliente (`app_saldos_cliente`). */
async function saldosCliente(tx, clienteId) {
  const [fila] = await tx.$queryRawTyped(saldosClienteSql(Number(clienteId)));
  return {
    disponible: Number(fila?.disponible || 0),
    pendienteRecuperar: Number(fila?.pendienteRecuperar || 0),
  };
}

/**
 * Lanza si la venta supera su tope (aplicado + sin aplicar + prestado pendiente > total). Sin tabla
 * de resultado propia (`app_validar_tope_venta` solo valida), así que va por `$queryRaw` simple, no
 * por un archivo de SQL tipado.
 */
async function validarTope(tx, ventaId) {
  try {
    await tx.$queryRaw`SELECT app_validar_tope_venta(${Number(ventaId)}::integer)`;
  } catch (err) {
    throw traducirErrorDeSaldo(err);
  }
}

module.exports = {
  saldosVenta, saldosCliente, validarTope, traducirErrorDeSaldo, recibidoPrestamoPendiente,
  prestamosOrigenVigentes, prestamosDestinoVigentes, disponibleDeIngreso, DINERO_DE_LA_VENTA,
};
