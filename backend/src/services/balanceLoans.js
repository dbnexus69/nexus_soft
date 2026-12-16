const { randomUUID } = require('crypto');
const { bloquearVentas, aCentimos, recalcularVenta } = require('./saleTotals');
const { validarTope, traducirErrorDeSaldo } = require('./balances');
const { loadLineBalances, allocatePayment } = require('./paymentAllocations');
const { BadRequestError, ConflictError, NotFoundError } = require('../errors/AppError');

/**
 * Préstamos entre ventas y su reversión (spec 071). `balance_loans.pago_id` y
 * `pagos_venta.prestamo_id` se escriben juntos, en la misma transacción — ver el comentario de
 * `schema.prisma` sobre por qué son dos columnas para la misma pareja de filas.
 */

/**
 * Aplica `monto` a `ventaDestinoId`, con reparto por servicio (spec 069, obligatorio y completo: un préstamo no se
 * aplica a medias). `origen: 'ta'` (el préstamo principal, cambio del 2026-12-15): la agencia lo adelanta con cargo
 * a la T.A de esa misma venta, sin venta de origen, y el reparto solo lleva parte al proveedor. `origen: 'venta'`
 * (último recurso): sale del sin aplicar de `ventaOrigenId`; la base lo rechaza mientras la venta destino tenga T.A
 * disponible para prestar (`app_validar_prestamo`).
 */
async function prestarSaldo(tx, { origen = 'venta', ventaOrigenId, ventaDestinoId, monto, allocations, actorId }) {
  if (origen !== 'venta' && origen !== 'ta') throw new BadRequestError('El origen del préstamo debe ser "venta" o "ta"');
  if (!(Number(monto) > 0)) throw new BadRequestError('El monto del préstamo debe ser mayor que cero');
  const deLaTa = origen === 'ta';
  if (deLaTa && ventaOrigenId != null) throw new BadRequestError('Un préstamo de la T.A no lleva venta de origen');
  if (!deLaTa && ventaOrigenId == null) throw new BadRequestError('Falta la venta de origen');
  if (deLaTa && (allocations || []).some((a) => Number(a.agencyAmount) > 0)) {
    throw new BadRequestError('Un préstamo de la T.A solo paga la parte del proveedor, no la de la agencia');
  }
  await bloquearVentas(tx, [ventaOrigenId, ventaDestinoId]);

  // La API no se fía del filtro de `LoanDialog`: una venta eliminada o anulada no presta ni recibe. Un préstamo
  // con una venta anulada deja un préstamo pendiente apuntando a una venta que ya no cuenta, justo lo que la regla 5
  // impide al anular (`voidSale` bloquea las mismas ventas, así que no hay carrera entre los dos).
  const ventas = await tx.ventas.findMany({
    where: { id: { in: [ventaOrigenId, ventaDestinoId].filter((v) => v != null).map(Number) } },
    select: { id: true, status: true, deleted_at: true },
  });
  const ventaOrigen = deLaTa ? null : ventas.find(v => v.id === Number(ventaOrigenId));
  const destino = ventas.find(v => v.id === Number(ventaDestinoId));
  if (!deLaTa && (!ventaOrigen || ventaOrigen.deleted_at)) throw new BadRequestError('La venta de origen no existe');
  if (!destino || destino.deleted_at) throw new BadRequestError('La venta de destino no existe');
  if (ventaOrigen?.status === 'anulado') throw new BadRequestError('Una venta anulada no puede prestar saldo');
  if (destino.status === 'anulado') throw new BadRequestError('No se puede prestar a una venta anulada');

  try {
    if (deLaTa) {
      await tx.$queryRaw`SELECT app_validar_prestamo_ta(${Number(ventaDestinoId)}::integer, ${Number(monto)}::numeric)`;
    } else {
      await tx.$queryRaw`SELECT app_validar_prestamo(${Number(ventaOrigenId)}::integer, ${Number(ventaDestinoId)}::integer, ${Number(monto)}::numeric)`;
    }
  } catch (err) {
    throw traducirErrorDeSaldo(err);
  }

  // El pago nace antes del préstamo (`balance_loans.pago_id` exige que ya exista) y se actualiza
  // después con el id del préstamo — las dos columnas se escriben en la misma transacción.
  const lineas = await loadLineBalances(tx, ventaDestinoId);
  const pago = await tx.pagos_venta.create({
    data: { id: randomUUID(), venta_id: Number(ventaDestinoId), monto: Number(monto) },
  });
  const reparto = await allocatePayment(tx, { paymentId: pago.id, amount: Number(monto), allocations, lines: lineas });
  // `checkAllocations` (spec 071, abonos) deja sumar menos que el monto; un préstamo no: `pagos_venta.monto`
  // financia el préstamo completo, y `app_saldos_venta` cuenta ese monto entero como aplicado — si el reparto
  // dejara un resto sin repartir, esa plata "aplicada" no estaría de verdad en ningún servicio.
  const repartido = aCentimos(reparto.reduce((s, a) => s + a.supplierAmount + a.agencyAmount, 0));
  if (repartido !== aCentimos(monto)) {
    throw new BadRequestError('El préstamo se reparte completo en la venta destino: no puede quedar parte sin repartir');
  }

  const prestamo = await tx.balance_loans.create({
    data: {
      origen,
      venta_origen_id: deLaTa ? null : Number(ventaOrigenId),
      venta_destino_id: Number(ventaDestinoId),
      monto: Number(monto),
      pago_id: pago.id,
      creado_por_id: actorId ?? null,
    },
  });
  await tx.pagos_venta.update({ where: { id: pago.id }, data: { prestamo_id: prestamo.id } });

  if (!deLaTa) await validarTope(tx, ventaOrigenId);
  await validarTope(tx, ventaDestinoId);
  // Spec 071: el préstamo deja algo `vigente` aplicado a la venta destino — sin esto, su `status`
  // (columna persistida, la que lee el listado) se queda viejo hasta el próximo abono.
  await recalcularVenta(tx, ventaDestinoId);

  return { ...prestamo, allocations: reparto };
}

/**
 * Revierte un préstamo (de otra venta o de la T.A): rechaza si tiene devoluciones vigentes (primero se revierten, de la más
 * reciente a la más antigua — `cashReceipts.revertirDevolucion`). Marca el préstamo `revertido` y la
 * aplicación que creó en destino también `revertido`; sus `sale_payment_allocations` no se tocan —
 * quedan fuera de las sumas por el filtro de `estado = 'vigente'` sobre `pagos_venta` (tarea 7).
 */
async function revertirPrestamo(tx, { id, motivo, actorId }) {
  const prestamo = await tx.balance_loans.findUnique({
    where: { id: Number(id) },
    select: { id: true, venta_origen_id: true, venta_destino_id: true, pago_id: true, estado: true },
  });
  if (!prestamo) throw new NotFoundError('El préstamo no existe');
  if (prestamo.estado !== 'vigente') throw new ConflictError('El préstamo ya no está vigente');

  await bloquearVentas(tx, [prestamo.venta_origen_id, prestamo.venta_destino_id]);

  const devolucionesVigentes = await tx.cash_receipts.count({
    where: { prestamo_id: prestamo.id, estado: 'vigente' },
  });
  if (devolucionesVigentes > 0) {
    throw new ConflictError('El préstamo tiene devoluciones vigentes: revertilas primero, de la más reciente a la más antigua');
  }

  // Spec 074: la misma auditoría que cualquier otra aplicación revertida — antes de esa spec estas tres
  // columnas no existían y quedaban sin llenar.
  await tx.pagos_venta.update({
    where: { id: prestamo.pago_id },
    data: { estado: 'revertido', revertido_at: new Date(), revertido_por_id: actorId ?? null, motivo_reversion: motivo },
  });
  const revertido = await tx.balance_loans.update({
    where: { id: prestamo.id },
    data: { estado: 'revertido', revertido_at: new Date(), revertido_por_id: actorId ?? null, motivo_reversion: motivo },
  });

  if (prestamo.venta_origen_id != null) await validarTope(tx, prestamo.venta_origen_id);
  await validarTope(tx, prestamo.venta_destino_id);
  // La venta destino pierde lo que tenía aplicado por este préstamo: su `status` puede volver a
  // `abonado`/`credito`, o salir de `prestamo` si no queda ningún otro préstamo sin reponer.
  await recalcularVenta(tx, prestamo.venta_destino_id);

  return revertido;
}

module.exports = { prestarSaldo, revertirPrestamo };
