const salesService = require('../services/sales.service');
const saleCorrection = require('../services/saleCorrection');
const voucher = require('../services/voucher');
const { success, noContent } = require('../utils/apiResponse');
const { getEffectivePermissions } = require('../middleware/authorize');
const { masEstrecho } = require('../utils/alcancePermisos');
const { ForbiddenError } = require('../errors/AppError');

// Crear o editar una venta también mira el alcance de ver responsables (spec 026): el responsable
// asignado tiene que ser uno que quien escribe puede ver.
const conResponsables = (req) => ({ ...alcanceDe(req), responsablesView: getEffectivePermissions(req.user).permissions.responsables?.view });

/**
 * El alcance del permiso, tal como lo deja `authorize`.
 *
 * Se pasa a TODAS las operaciones sobre una venta, no solo a los listados: el
 * servicio comprueba con él si quien pide puede ver o modificar esa venta.
 * Antes solo lo recibían `list`, la cartera y los créditos por cliente, así
 * que la lista ocultaba lo que la URL directa enseñaba.
 */
// `suplantando`: si está suplantando, `user.id` no pertenece a esta agencia
// (ver `createSale`, el asesor de una venta sin asesor explícito).
exports.voucherUrl = async (req, res, next) => {
  try {
    success(res, await voucher.getDownloadUrl(parseInt(req.params.id), alcanceDe(req), {
      includeReservationVouchers: req.query.includeReservationVouchers === 'true',
    }));
  } catch (err) { next(err); }
};

const alcanceDe = (req) => ({ permissionScope: req.permissionScope, viewScope: req.viewScope, user: req.user, suplantando: !!req.suplantacion });

exports.list = async (req, res, next) => {
  try {
    const result = await salesService.listSales({
      pagination: req.pagination,
      search: req.search,
      status: req.query.status,
      asesorId: req.query.asesorId,
      clientId: req.query.clientId,
      responsableId: req.query.responsableId,
      commissionAgentId: req.query.commissionAgentId,
      dateFrom: req.query.dateFrom,
      dateTo: req.query.dateTo,
      permissionScope: req.permissionScope,
      viewScope: req.viewScope,
      user: req.user,
      // Del query, no `req.sortBy`: `paginate` pone `creadoAt` por defecto y aquí el defecto es el número.
      sortBy: req.query.sortBy,
      sortOrder: req.sortOrder
    });
    success(res, result.data, result.meta);
  } catch (err) {
    next(err);
  }
};

exports.getProducts = async (req, res, next) => {
  try {
    const data = await salesService.getSaleProducts(parseInt(req.params.id), alcanceDe(req));
    success(res, data);
  } catch (err) {
    next(err);
  }
};

exports.getProductsByCategory = async (req, res, next) => {
  try {
    const data = await salesService.getSaleProductsByCategory(
      parseInt(req.params.id), req.params.category,
      alcanceDe(req),
    );
    success(res, data);
  } catch (err) {
    next(err);
  }
};

// Cartera de crédito agrupada por cliente, con los totales de toda la cartera.
exports.creditPortfolio = async (req, res, next) => {
  try {
    const result = await salesService.getCreditPortfolio({
      pagination: req.pagination,
      search: req.search,
      status: req.query.status,
      // Tramo del informe de antigüedad: 'overdue' agrupa los cuatro de mora.
      bucket: req.query.bucket,
      // Spec 058: solo ese cliente (validado por `creditQuerySchema`).
      clientId: req.query.clientId ? Number(req.query.clientId) : undefined,
      // Del query, no de `req.sortBy`/`req.sortOrder`: el middleware `paginate`
      // los rellena con 'creadoAt' y 'desc', que aquí no significan nada. Hace
      // falta distinguir "no lo pidió" para poder aplicar el sentido natural de
      // cada columna.
      sortBy: req.query.sortBy,
      sortOrder: req.query.sortOrder,
      permissionScope: req.permissionScope,
      viewScope: req.viewScope,
      user: req.user,
    });
    success(res, result.data, result.meta);
  } catch (err) {
    next(err);
  }
};

// El ítem de la colección /sales/credit: los créditos de un cliente.
exports.creditByClient = async (req, res, next) => {
  try {
    const result = await salesService.getClientCredits(req.params.clientId, {
      pagination: req.pagination,
      // Spec 058: solo esa venta, desde un aviso de crédito.
      saleId: req.query.saleId,
      permissionScope: req.permissionScope,
      viewScope: req.viewScope,
      user: req.user,
    });
    success(res, result.data, result.meta);
  } catch (err) {
    next(err);
  }
};

exports.getById = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id);
    const data = await salesService.getSaleById(id, alcanceDe(req));
    success(res, data);
  } catch (err) {
    next(err);
  }
};

exports.voidSale = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id);
    const result = await salesService.voidSale(id, req.validatedBody.reason, alcanceDe(req));
    success(res, result);
  } catch (err) {
    next(err);
  }
};

exports.registerPayment = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id);
    const result = await salesService.registerPayment(id, req.validatedBody, alcanceDe(req));
    success(res, result);
  } catch (err) {
    next(err);
  }
};

// `deletePayment` se quitó (spec 071): ver el comentario en `sales.service.js`.

exports.updateReviewStatus = async (req, res, next) => {
  try {
    const saleId = parseInt(req.params.id);
    const result = await salesService.updateReviewStatus(saleId, req.body.isReviewed, alcanceDe(req));
    success(res, result);
  } catch (err) {
    next(err);
  }
};

// Spec 069: los servicios de la venta con lo ya abonado a proveedor y agencia, para repartir un abono.
exports.saldos = async (req, res, next) => {
  try {
    const saleId = parseInt(req.params.id);
    const data = await salesService.saldosDeVenta(saleId, alcanceDe(req));
    success(res, data);
  } catch (err) {
    next(err);
  }
};

// Spec 071: préstamos vigentes que esta venta prestó, con algo pendiente de reponer.
exports.loans = async (req, res, next) => {
  try {
    const saleId = parseInt(req.params.id);
    const data = await salesService.prestamosDeVenta(saleId, alcanceDe(req));
    success(res, data);
  } catch (err) {
    next(err);
  }
};

// Spec 071: préstamos vigentes que esta venta recibió, con algo pendiente de reponer.
exports.loansReceived = async (req, res, next) => {
  try {
    const saleId = parseInt(req.params.id);
    const data = await salesService.prestamosRecibidosDeVenta(saleId, alcanceDe(req));
    success(res, data);
  } catch (err) {
    next(err);
  }
};

exports.listPaymentLines = async (req, res, next) => {
  try {
    const saleId = parseInt(req.params.id);
    const data = await salesService.listPaymentLines(saleId, alcanceDe(req));
    success(res, data);
  } catch (err) {
    next(err);
  }
};

exports.listPayments = async (req, res, next) => {
  try {
    const saleId = parseInt(req.params.id);
    const data = await salesService.listPayments(saleId, alcanceDe(req));
    success(res, data);
  } catch (err) {
    next(err);
  }
};

exports.sendVoucher = async (req, res, next) => {
  try {
    const saleId = parseInt(req.params.id);
    success(res, await voucher.sendVoucher(saleId, alcanceDe(req), {
      includeReservationVouchers: req.validatedBody?.includeReservationVouchers === true,
      reservationVoucherLineIds: req.validatedBody?.reservationVoucherLineIds,
    }));
  } catch (err) {
    next(err);
  }
};

exports.create = async (req, res, next) => {
  try {
    const body = req.validatedBody || req.body;
    const accessScope = conResponsables(req);
    // Registrar con fecha anterior (spec 047): un permiso sí/no que no protege una ruta; lo aplica `createSale`.
    accessScope.canBackdate = getEffectivePermissions(req.user).permissions.sales?.backdate === true;
    // Convertir una cotización exige poder editar cotizaciones (la venta solo pide sales.create).
    if (body.quoteId !== undefined && body.quoteId !== null) {
      const q = getEffectivePermissions(req.user).permissions.quotes;
      const alcanceCot = masEstrecho(q?.edit, q?.view);
      if (alcanceCot === 'none') throw new ForbiddenError('No tiene permiso para convertir cotizaciones');
      accessScope.cotizacionesSoloPropias = alcanceCot === 'own';
    }
    const result = await salesService.createSale(body, accessScope);
    success(res, result, null, 201);
  } catch (err) {
    next(err);
  }
};

exports.update = async (req, res, next) => {
  try {
    // `paramsNumericos` ya garantiza que :id es un entero dentro de int4.
    const data = await salesService.updateSale(Number(req.params.id), req.validatedBody || req.body, conResponsables(req));
    success(res, data);
  } catch (err) {
    next(err);
  }
};

// Corregir un servicio de una venta (spec 045).
exports.getLineForCorrection = async (req, res, next) => {
  try {
    success(res, await saleCorrection.getLineForCorrection(parseInt(req.params.id), req.params.lineId, alcanceDe(req)));
  } catch (err) { next(err); }
};

exports.correctLine = async (req, res, next) => {
  try {
    success(res, await saleCorrection.correctLine(parseInt(req.params.id), req.params.lineId, req.validatedBody, alcanceDe(req)));
  } catch (err) { next(err); }
};

exports.listCorrections = async (req, res, next) => {
  try {
    success(res, await saleCorrection.listCorrections(parseInt(req.params.id), alcanceDe(req)));
  } catch (err) { next(err); }
};
