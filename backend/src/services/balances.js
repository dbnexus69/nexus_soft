const { saldosVenta: saldosVentaSql } = require('@prisma/client/sql');
const { saldosCliente: saldosClienteSql } = require('@prisma/client/sql');
const { prestamosOrigen: prestamosOrigenSql } = require('@prisma/client/sql');
const { prestamosDestino: prestamosDestinoSql } = require('@prisma/client/sql');
const { BadRequestError, ConflictError } = require('../errors/AppError');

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
  const mensaje = err?.meta?.message || err?.message || 'Error de saldo';
  if (sqlstate === 'SA400') return new BadRequestError(mensaje);
  if (sqlstate === 'SA409') return new ConflictError(mensaje);
  return err;
}

/**
 * El ingreso `vigente` más antiguo de la venta que todavía tiene algo sin aplicar (su `monto` menos
 * lo que ya se le aplicó en `pagos_venta`), o `null` si no hay ninguno. Sin tabla propia de "cuánto
 * sin aplicar tiene cada ingreso" (solo existe el agregado por venta, `app_saldos_venta`): una venta
 * rara vez tiene más de uno o dos ingresos vigentes, así que mirarlos uno por uno sale más simple que
 * una función de base nueva solo para esto.
 */
async function ingresoConSinAplicar(tx, ventaId) {
  const ingresos = await tx.cash_receipts.findMany({
    where: { venta_id: ventaId, estado: 'vigente' },
    orderBy: { creado_at: 'asc' },
    select: { id: true, monto: true },
  });
  for (const ingreso of ingresos) {
    const { _sum } = await tx.pagos_venta.aggregate({
      where: { ingreso_id: ingreso.id, estado: 'vigente' },
      _sum: { monto: true },
    });
    const aplicado = Number(_sum.monto || 0);
    if (Number(ingreso.monto) - aplicado > 0) return ingreso.id;
  }
  return null;
}

/**
 * `{ total, aplicado, sinAplicar, prestadoPendiente, recibidoPrestamoPendiente, pendiente,
 * ingresoDisponibleId }` de una venta, todo ya redondeado a centavos por la función de la base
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
    ingresoDisponibleId: sinAplicar > 0 ? await ingresoConSinAplicar(tx, ventaId) : null,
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
 * reponer, cada uno con `{ id, ventaOrigenId, ventaOrigenNumero, clienteOrigenName, monto,
 * pendiente }`. Es el espejo de `prestamosOrigenVigentes`: aquí vive `recibidoPrestamoPendiente` (el
 * estado `prestamo`), así que «Devolver»/«Revertir» se ofrecen sobre esta lista, no sobre la de quien
 * prestó.
 */
async function prestamosDestinoVigentes(tx, ventaId) {
  const filas = await tx.$queryRawTyped(prestamosDestinoSql(Number(ventaId)));
  return filas.map((fila) => ({
    id: fila.id,
    ventaOrigenId: fila.ventaOrigenId,
    ventaOrigenNumero: fila.ventaOrigenNumero,
    clienteOrigenName: fila.clienteOrigenName,
    monto: Number(fila.monto),
    pendiente: Number(fila.pendiente),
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
  prestamosOrigenVigentes, prestamosDestinoVigentes,
};
