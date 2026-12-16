const prisma = require('../config/db');
const { success } = require('../utils/apiResponse');
const { prestarSaldo, revertirPrestamo } = require('../services/balanceLoans');
const { registrarDevolucion, anularIngreso, revertirAplicacion, revertirDevolucion } = require('../services/cashReceipts');
const { BadRequestError } = require('../errors/AppError');

/**
 * Controladores de saldos, préstamos entre ventas y devoluciones (spec 071).
 *
 * Préstamos y devoluciones, sin comprobación de alcance propio/ajeno: la spec es explícita en que no
 * hay permisos por cliente, cualquier asesor de la empresa puede operar con cualquier venta o cliente
 * suyo (`docs/specs/071-saldos-prestamos-y-devoluciones/spec.md`). El único control es el de
 * `authorize('sales', 'edit'|'view')` en la ruta; el aislamiento entre agencias lo da RLS.
 *
 * Anular un ingreso y revertir un abono sí respetan «editar solo las suyas» (2026-12-16): corrigen el
 * cobro de una sola venta, igual que cobrar, que ya lo respetaba (`registerPayment`).
 */

const actorDe = (req) => (req.suplantacion ? null : req.user.id);
// El alcance de escritura de ventas, para anular un ingreso o revertir un abono (lo mismo que arma `sales.controller.js`).
const alcanceDe = (req) => ({ permissionScope: req.permissionScope, viewScope: req.viewScope, user: req.user });

// Anular y revertir exigen quién lo hizo (CHECK de auditoría en `cash_receipts`, `balance_loans` y
// `pagos_venta`), y durante una suplantación no se escribe el usuario de otra agencia: 400 claro en
// vez de que la base rechace la fila con un 500.
const actorObligatorio = (req) => {
  if (req.suplantacion) {
    throw new BadRequestError('No se puede anular ni revertir mientras suplantas una agencia: queda registrado quién lo hizo');
  }
  return req.user.id;
};

exports.createLoan = async (req, res, next) => {
  try {
    const { origen, ventaOrigenId, ventaDestinoId, monto, allocations } = req.validatedBody;
    const resultado = await prisma.transaccion((tx) => prestarSaldo(tx, {
      origen, ventaOrigenId, ventaDestinoId, monto, allocations, actorId: actorDe(req),
    }));
    success(res, {
      id: resultado.id,
      origen: resultado.origen,
      ventaOrigenId: resultado.venta_origen_id,
      ventaDestinoId: resultado.venta_destino_id,
      // `monto` es `Decimal` (columna NUMERIC): sin `Number()`, `JSON.stringify` lo manda como texto.
      monto: Number(resultado.monto),
      allocations: resultado.allocations,
    }, null, 201);
  } catch (err) {
    next(err);
  }
};

exports.revertLoan = async (req, res, next) => {
  try {
    const actorId = actorObligatorio(req);
    const id = parseInt(req.params.id);
    const resultado = await prisma.transaccion((tx) => revertirPrestamo(tx, {
      id, motivo: req.validatedBody.motivo, actorId,
    }));
    success(res, { id: resultado.id, estado: resultado.estado });
  } catch (err) {
    next(err);
  }
};

exports.repayLoan = async (req, res, next) => {
  try {
    const prestamoId = parseInt(req.params.id);
    const { monto, fuente, metodoPagoId, referencia, ventaFuenteId } = req.validatedBody;
    const resultado = await prisma.transaccion((tx) => registrarDevolucion(tx, {
      prestamoId, fuente, monto, metodoPagoId, referencia, ventaFuenteId, actorId: actorDe(req),
    }));
    success(res, {
      id: resultado.id,
      prestamoId: resultado.prestamo_id,
      tipo: resultado.tipo,
      monto: Number(resultado.monto),
    }, null, 201);
  } catch (err) {
    next(err);
  }
};

exports.voidReceipt = async (req, res, next) => {
  try {
    const actorId = actorObligatorio(req);
    const id = req.params.id;
    const resultado = await prisma.transaccion((tx) => anularIngreso(tx, {
      id, motivo: req.validatedBody.motivo, actorId, alcance: alcanceDe(req),
    }));
    success(res, { id: resultado.id, estado: resultado.estado });
  } catch (err) {
    next(err);
  }
};

// Spec 074: corregir un abono ya aplicado — revierte la aplicación (no el ingreso ni el préstamo).
exports.revertPayment = async (req, res, next) => {
  try {
    const actorId = actorObligatorio(req);
    const id = req.params.id;
    const resultado = await prisma.transaccion((tx) => revertirAplicacion(tx, {
      pagoId: id, motivo: req.validatedBody.motivo, actorId, alcance: alcanceDe(req),
    }));
    success(res, { id: resultado.id, estado: resultado.estado });
  } catch (err) {
    next(err);
  }
};

exports.revertReceipt = async (req, res, next) => {
  try {
    const actorId = actorObligatorio(req);
    const id = req.params.id;
    const resultado = await prisma.transaccion((tx) => revertirDevolucion(tx, {
      id, motivo: req.validatedBody.motivo, actorId,
    }));
    success(res, { id: resultado.id, estado: resultado.estado });
  } catch (err) {
    next(err);
  }
};
