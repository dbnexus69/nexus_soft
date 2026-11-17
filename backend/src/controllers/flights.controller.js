const flightsService = require('../services/flights.service');
const { success } = require('../utils/apiResponse');

exports.list = async (req, res, next) => {
  try {
    const result = await flightsService.listFlights({
      pagination: req.pagination,
      dateFrom: req.query.dateFrom,
      dateTo: req.query.dateTo,
      checkinStatus: req.query.checkinStatus,
      search: req.search,
      permissionScope: req.permissionScope,
      viewScope: req.viewScope,
      user: req.user
    });
    success(res, result.data, result.meta);
  } catch (err) {
    next(err);
  }
};

/** Cruceros del calendario de Itinerarios, solo para verlos (spec 042) — sin paginar, sin check-in. */
exports.cruisesCalendar = async (req, res, next) => {
  try {
    const events = await flightsService.listCruiseCalendar({
      dateFrom: req.query.dateFrom,
      dateTo: req.query.dateTo,
      permissionScope: req.permissionScope,
      viewScope: req.viewScope,
      user: req.user,
    });
    success(res, events);
  } catch (err) {
    next(err);
  }
};

exports.listCheckins = async (req, res, next) => {
  try {
    const result = await flightsService.listCheckins({
      pagination: req.pagination,
      status: req.query.status,
      dateFrom: req.query.dateFrom,
      dateTo: req.query.dateTo,
      search: req.search,
      // Sin reenviar el ámbito, un asesor con view:'own' vería los check-ins
      // de todas las ventas, no solo de las suyas.
      permissionScope: req.permissionScope,
      viewScope: req.viewScope,
      user: req.user
    });
    success(res, result.data, result.meta);
  } catch (err) {
    next(err);
  }
};

exports.cancelCheckin = async (req, res, next) => {
  try {
    // req.validatedBody lo deja el middleware `validate`: ya viene con el
    // motivo recortado y comprobado (5-255 caracteres).
    const result = await flightsService.cancelCheckin(
      req.params.id,
      req.validatedBody,
      { permissionScope: req.permissionScope, viewScope: req.viewScope, user: req.user }
    );
    success(res, result);
  } catch (err) {
    next(err);
  }
};

exports.getById = async (req, res, next) => {
  try {
    // El id de un tramo es un uuid en texto, no un entero: el `parseInt` que
    // sugería el esqueleto comentado habría dado NaN contra una columna String.
    const data = await flightsService.getFlightById(req.params.id, {
      permissionScope: req.permissionScope,
      viewScope: req.viewScope,
      user: req.user,
    });
    success(res, data);
  } catch (err) {
    next(err);
  }
};

exports.updateCheckin = async (req, res, next) => {
  try {
    const result = await flightsService.updateCheckin(
      req.params.id,
      req.body,
      req.files,
      { permissionScope: req.permissionScope, viewScope: req.viewScope, user: req.user }
    );
    success(res, result);
  } catch (err) {
    next(err);
  }
};
