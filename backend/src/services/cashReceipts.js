const { randomUUID } = require('crypto');
const { bloquearVenta, bloquearVentas, recalcularVenta } = require('./saleTotals');
const { validarTope, traducirErrorDeSaldo, saldosVenta } = require('./balances');
const { BadRequestError, ConflictError, ForbiddenError, NotFoundError } = require('../errors/AppError');
const { esDeOtro } = require('./ventasAlcance');

// Anular un ingreso o revertir un abono es corregir el cobro de UNA venta: vale el alcance de escritura de ventas
// («editar solo las suyas»), igual que cobrar. Los préstamos y devoluciones cruzan ventas y clientes y siguen sin él
// (spec 071).
function comprobarAlcance(venta, alcance) {
  if (esDeOtro(venta, alcance)) throw new ForbiddenError('No puede modificar una venta de otro asesor');
}

/**
 * Ingresos, devoluciones (en efectivo o con saldo propio), anulaciones y reversión de devoluciones
 * (spec 071). Cada operación bloquea las ventas que toca, en orden ascendente de id, antes de
 * escribir — y valida el tope de la venta que recibe dinero DESPUÉS de insertar, para que la fila
 * nueva ya cuente.
 *
 * Nota de implementación sin verificar contra una BD real todavía (igual que `balances.js`): las
 * llamadas a `app_validar_devolucion`/`app_validar_traslado_saldo`/`app_validar_anulacion_ingreso`/
 * `app_es_devolucion_mas_reciente` asumen la misma forma de error que `traducirErrorDeSaldo`.
 */

/**
 * Un ingreso del cliente para una de sus ventas: plata recibida que esa venta retiene como «sin
 * aplicar» hasta que se aplica a sus servicios o se presta a otra. No es, por sí mismo, un abono
 * aplicado — eso lo crea quien llama (`sales.service.js`, tarea 6) con `ingreso_id` apuntando aquí.
 *
 * `fecha` es opcional: solo la manda una venta con fecha anterior (spec 047), para que el ingreso
 * quede fechado igual que su aplicación; sin ella, el default de la base (`now()`) alcanza.
 */
async function registrarIngreso(tx, { ventaId, clienteId, monto, metodoPagoId, referencia, actorId, fecha }) {
  if (!(Number(monto) > 0)) throw new BadRequestError('El monto del ingreso debe ser mayor que cero');
  await bloquearVenta(tx, ventaId);

  const ingreso = await tx.cash_receipts.create({
    data: {
      id: randomUUID(),
      venta_id: Number(ventaId),
      cliente_id: Number(clienteId),
      ...(fecha ? { fecha } : {}),
      tipo: 'abono',
      monto: Number(monto),
      metodo_pago_id: metodoPagoId ?? null,
      referencia: referencia || null,
      creado_por_id: actorId ?? null,
    },
  });
  await validarTope(tx, ventaId);
  return ingreso;
}

/**
 * Devuelve (parte de) un préstamo. `fuente: 'efectivo'` registra plata nueva de quien devuelve;
 * `fuente: 'saldo'` la saca del sin aplicar de OTRA venta de quien devuelve (`ventaFuenteId`), sin
 * que entre plata nueva. En los dos casos, el dinero entra como «sin aplicar» a la venta de origen
 * del préstamo — nunca como abono de la venta de quien devuelve. En un préstamo de la T.A no hay venta de origen:
 * el dinero vuelve a la agencia. La fila lleva `venta_id` = la venta destino (la columna es obligatoria), pero no
 * cuenta como su sin aplicar (`app_saldos_venta`, migración `20261215120000_prestamo_ta`).
 */
async function registrarDevolucion(tx, { prestamoId, fuente, monto, metodoPagoId, referencia, ventaFuenteId, actorId }) {
  if (fuente !== 'efectivo' && fuente !== 'saldo') {
    throw new BadRequestError('La fuente de la devolución debe ser "efectivo" o "saldo"');
  }
  if (!(Number(monto) > 0)) throw new BadRequestError('El monto de la devolución debe ser mayor que cero');

  const prestamo = await tx.balance_loans.findUnique({
    where: { id: Number(prestamoId) },
    select: { id: true, origen: true, venta_origen_id: true, venta_destino_id: true, estado: true },
  });
  if (!prestamo) throw new NotFoundError('El préstamo no existe');
  const deLaTa = prestamo.origen === 'ta';

  const ventaDestino = await tx.ventas.findUnique({
    where: { id: prestamo.venta_destino_id },
    select: { cliente_id: true },
  });

  // La venta destino también: al final se recalcula su estado, y un cobro simultáneo sobre ella no debe
  // pisar ese recálculo (spec 071, revisión).
  const idsParaBloquear = [prestamo.venta_origen_id, prestamo.venta_destino_id];
  if (fuente === 'saldo') {
    if (ventaFuenteId == null) throw new BadRequestError('Falta la venta de la que sale el saldo');
    idsParaBloquear.push(Number(ventaFuenteId));
  }
  await bloquearVentas(tx, idsParaBloquear);

  try {
    await tx.$queryRaw`SELECT app_validar_devolucion(${Number(prestamoId)}::integer, ${Number(monto)}::numeric)`;
    if (fuente === 'saldo') {
      const ventaFuente = await tx.ventas.findUnique({ where: { id: Number(ventaFuenteId) }, select: { cliente_id: true, deleted_at: true } });
      if (!ventaFuente || ventaFuente.deleted_at) throw new NotFoundError('La venta de la que sale el saldo no existe');
      // El saldo de la venta que prestó no repone su propio préstamo: saldría de ella y volvería a ella,
      // y el préstamo quedaría saldado sin que entrara dinero.
      if (Number(ventaFuenteId) === prestamo.venta_origen_id) {
        throw new BadRequestError('El saldo no puede salir de la misma venta que hizo el préstamo');
      }
      // La spec habla de «el cliente que devuelve usa su propio sin aplicar»: la venta fuente tiene
      // que ser de ese mismo cliente, no de otro — un traslado entre clientes distintos es un préstamo,
      // no una devolución.
      if (ventaFuente.cliente_id !== ventaDestino.cliente_id) {
        throw new BadRequestError('La venta de la que sale el saldo debe ser del mismo cliente que devuelve');
      }
      await tx.$queryRaw`SELECT app_validar_traslado_saldo(${Number(ventaFuenteId)}::integer, ${Number(monto)}::numeric)`;
    }
  } catch (err) {
    throw traducirErrorDeSaldo(err);
  }

  const devolucion = await tx.cash_receipts.create({
    data: {
      id: randomUUID(),
      venta_id: deLaTa ? prestamo.venta_destino_id : prestamo.venta_origen_id,
      cliente_id: ventaDestino.cliente_id,
      tipo: fuente === 'efectivo' ? 'devolucion_prestamo' : 'traslado_saldo',
      venta_origen_id: fuente === 'saldo' ? Number(ventaFuenteId) : null,
      prestamo_id: Number(prestamoId),
      monto: Number(monto),
      metodo_pago_id: fuente === 'efectivo' ? (metodoPagoId ?? null) : null,
      referencia: fuente === 'efectivo' ? (referencia || null) : null,
      creado_por_id: actorId ?? null,
    },
  });
  if (!deLaTa) await validarTope(tx, prestamo.venta_origen_id);
  // Spec 071: reponer un préstamo puede sacar a la venta destino del estado `prestamo` (si ya no le
  // queda ningún otro préstamo sin reponer).
  await recalcularVenta(tx, prestamo.venta_destino_id);
  return devolucion;
}

/** Anula un ingreso que todavía no se usó, sin dejarlo en negativo (`app_validar_anulacion_ingreso`). */
async function anularIngreso(tx, { id, motivo, actorId, alcance = {} }) {
  const ingreso = await tx.cash_receipts.findUnique({ where: { id }, select: { venta_id: true, tipo: true } });
  if (!ingreso) throw new NotFoundError('El ingreso no existe');
  // Una devolución de préstamo (o un traslado de saldo) se revierte, no se anula: `revertirDevolucion` exige que
  // sea la más reciente, bloquea las tres ventas y recalcula el estado de la que recibió el préstamo.
  if (ingreso.tipo !== 'abono') throw new BadRequestError('Una devolución de préstamo se revierte, no se anula');
  await bloquearVenta(tx, ingreso.venta_id);

  // Una venta anulada sí deja anular su ingreso (es la única forma de sacar lo que quedó sin aplicar en ella); una
  // eliminada no se toca, como en el resto de operaciones de dinero.
  const venta = await tx.ventas.findFirst({ where: { id: ingreso.venta_id, deleted_at: null }, select: { usuario_id: true } });
  if (!venta) throw new NotFoundError('El ingreso no existe');
  comprobarAlcance(venta, alcance);

  // La base lo rechaza igual (`app_validar_anulacion_ingreso`), pero con un mensaje genérico: aquí se dice cuántas
  // aplicaciones faltan por revertir, porque un ingreso repartido en dos veces exige revertir las dos.
  const aplicacionesVigentes = await tx.pagos_venta.count({ where: { ingreso_id: id, estado: 'vigente' } });
  if (aplicacionesVigentes > 0) {
    throw new ConflictError(aplicacionesVigentes === 1
      ? 'Este ingreso todavía tiene un abono aplicado: revierte ese abono antes de anularlo'
      : `Este ingreso todavía tiene ${aplicacionesVigentes} abonos aplicados: revierte todos antes de anularlo (un ingreso se anula entero, nunca a medias)`);
  }

  try {
    await tx.$queryRaw`SELECT app_validar_anulacion_ingreso(${id}::text)`;
  } catch (err) {
    throw traducirErrorDeSaldo(err);
  }

  return tx.cash_receipts.update({
    where: { id },
    data: { estado: 'anulado', anulado_at: new Date(), anulado_por_id: actorId ?? null, motivo_anulacion: motivo },
  });
}

/**
 * Spec 074: revierte una aplicación normal (financiada por un ingreso, no por un préstamo) que se
 * registró mal — monto, método, reparto o un duplicado completo. La que financia un préstamo se
 * revierte con `revertirPrestamo` (deshace el préstamo entero), no aquí. Sin restricción de orden:
 * a diferencia de una devolución, el dinero aplicado nunca se pudo prestar a otra venta (los
 * préstamos solo salen de lo sin aplicar), así que revertir cualquiera de ellas no puede dejar nada
 * en negativo. Lo que libera vuelve a quedar «sin aplicar» en su ingreso sin tocar nada a mano:
 * `app_saldos_venta` ya lo cuenta así en cuanto el `estado` cambia. Un abono legado (sin ingreso)
 * recibe aquí el ingreso que nunca tuvo, para que su dinero también quede sin aplicar.
 */
async function revertirAplicacion(tx, { pagoId, motivo, actorId, alcance = {} }) {
  const pago = await tx.pagos_venta.findUnique({
    where: { id: pagoId },
    select: { venta_id: true, prestamo_id: true, ingreso_id: true, monto: true, metodo_pago_id: true, referencia: true, fecha_pago: true },
  });
  if (!pago) throw new NotFoundError('El pago no existe');
  // Financia un préstamo: se revierte el préstamo entero (`revertirPrestamo`), no esta aplicación suelta.
  if (pago.prestamo_id != null) {
    throw new BadRequestError('Esta aplicación financia un préstamo: revierte el préstamo, no el abono');
  }
  await bloquearVenta(tx, pago.venta_id);

  const venta = await tx.ventas.findFirst({ where: { id: pago.venta_id, deleted_at: null }, select: { status: true, cliente_id: true, usuario_id: true } });
  if (!venta) throw new NotFoundError('El pago no existe');
  comprobarAlcance(venta, alcance);
  if (venta.status === 'anulado') {
    throw new BadRequestError('No se pueden revertir pagos sobre una venta anulada');
  }
  // Releer `estado` DESPUÉS del cerrojo: antes de bloquear la venta pudo revertirse por otra petición.
  const actual = await tx.pagos_venta.findUnique({ where: { id: pagoId }, select: { estado: true } });
  if (actual?.estado !== 'vigente') throw new ConflictError('Este pago ya está revertido');

  let revertido = await tx.pagos_venta.update({
    where: { id: pagoId },
    data: { estado: 'revertido', revertido_at: new Date(), revertido_por_id: actorId ?? null, motivo_reversion: motivo },
  });

  // Un abono anterior a la spec 071 (legado) no tiene ingreso al que volver: sin esto, revertirlo borraba el dinero
  // en vez de dejarlo sin aplicar. Se le crea el ingreso que nunca tuvo, con su monto, método, referencia y fecha
  // (el cliente sí transfirió ese dinero, ese día), y la aplicación revertida queda apuntándolo. Después de marcarla
  // `revertido`: así el tope que valida `registrarIngreso` ya no cuenta esa aplicación y la suma no cambia.
  if (pago.ingreso_id == null) {
    const ingreso = await registrarIngreso(tx, {
      ventaId: pago.venta_id, clienteId: venta.cliente_id, monto: pago.monto, metodoPagoId: pago.metodo_pago_id,
      referencia: pago.referencia, actorId, fecha: pago.fecha_pago,
    });
    revertido = await tx.pagos_venta.update({ where: { id: pagoId }, data: { ingreso_id: ingreso.id } });
  }

  await recalcularVenta(tx, pago.venta_id);
  return revertido;
}

/**
 * Revierte una devolución (`devolucion_prestamo`/`traslado_saldo`), solo si es la más reciente de su
 * préstamo (`app_es_devolucion_mas_reciente`). Es el mismo mecanismo que anular — `estado = 'anulado'`
 * saca la fila de todas las sumas (spec 071) — con otra condición de entrada.
 */
async function revertirDevolucion(tx, { id, motivo, actorId }) {
  const devolucion = await tx.cash_receipts.findUnique({
    where: { id },
    select: { venta_id: true, tipo: true, estado: true, prestamo_id: true, venta_origen_id: true },
  });
  if (!devolucion) throw new NotFoundError('La devolución no existe');
  if (devolucion.tipo === 'abono') throw new BadRequestError('Un ingreso se anula, no se revierte como devolución');
  if (devolucion.estado !== 'vigente') throw new ConflictError('La devolución ya no está vigente');
  const prestamo = await tx.balance_loans.findUnique({ where: { id: devolucion.prestamo_id }, select: { venta_destino_id: true } });
  // Las tres ventas que cambian: la que recibió la devolución (pierde ese sin aplicar), la destino del préstamo
  // (vuelve a deberlo, se recalcula su estado) y, en un traslado, la fuente (recupera su sin aplicar).
  await bloquearVentas(tx, [devolucion.venta_id, prestamo?.venta_destino_id, devolucion.venta_origen_id]);

  // Revertirla dejaría pendiente un préstamo de una venta ya anulada (spec 071, regla 5): anularla exigió que no lo
  // hubiera.
  const anuladas = await tx.ventas.count({
    where: { id: { in: [devolucion.venta_id, prestamo?.venta_destino_id].filter((v) => v != null) }, status: 'anulado' },
  });
  if (anuladas > 0) throw new ConflictError('No se puede revertir: una de las ventas del préstamo está anulada');

  const [{ app_es_devolucion_mas_reciente: esLaMasReciente }] = await tx.$queryRaw`
    SELECT app_es_devolucion_mas_reciente(${id}::text) AS app_es_devolucion_mas_reciente
  `;
  if (!esLaMasReciente) {
    throw new ConflictError('Solo se puede revertir la devolución más reciente del préstamo');
  }

  const revertida = await tx.cash_receipts.update({
    where: { id },
    data: { estado: 'anulado', anulado_at: new Date(), anulado_por_id: actorId ?? null, motivo_anulacion: motivo },
  });
  // Si la venta que recibió la devolución ya aplicó o prestó esa plata, revertirla la dejaría con aplicado sin
  // dinero detrás (sin aplicar negativo). Mismo criterio que anular un ingreso (`app_validar_anulacion_ingreso`);
  // el error deshace la transacción.
  const { sinAplicar } = await saldosVenta(tx, devolucion.venta_id);
  if (sinAplicar < 0) {
    throw new ConflictError('La venta que recibió esta devolución ya usó ese dinero: revierte primero lo que aplicó o prestó con él');
  }
  if (devolucion.venta_origen_id != null) await validarTope(tx, devolucion.venta_origen_id);
  // Spec 071: revertir una devolución vuelve a dejar ese monto sin reponer — la venta destino del
  // préstamo puede volver a `prestamo` si ya se había visto como cerrada.
  if (prestamo) await recalcularVenta(tx, prestamo.venta_destino_id);
  return revertida;
}

module.exports = { registrarIngreso, registrarDevolucion, anularIngreso, revertirAplicacion, revertirDevolucion };
