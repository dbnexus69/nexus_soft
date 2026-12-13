const clientsService = require('../services/clients.service');
const { success } = require('../utils/apiResponse');

// El alcance de quien pide, para leer y escribir un cliente por id (spec 019).
const alcanceDe = (req) => ({ permissionScope: req.permissionScope, viewScope: req.viewScope, user: req.user });

exports.list = async (req, res, next) => {
  try {
    const result = await clientsService.listClients({
      pagination: req.pagination,
      search: req.search,
      status: req.query.status,
      permissionScope: req.permissionScope,
      user: req.user,
      sortBy: req.sortBy,
      sortOrder: req.sortOrder,
      destination: req.query.destination?.trim() || undefined,
      destinationAll: req.query.destinationAll === 'true',
    });
    success(res, result.data, result.meta);
  } catch (err) {
    next(err);
  }
};

exports.destinations = async (req, res, next) => {
  try {
    success(res, await clientsService.suggestDestinations(req.query.search?.trim() || ''));
  } catch (err) {
    next(err);
  }
};

exports.getById = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id);
    const includeSales = req.query.includeSales === 'true';
    const data = await clientsService.getClientById(id, includeSales, alcanceDe(req));
    success(res, data);
  } catch (err) {
    next(err);
  }
};

exports.saldos = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id);
    success(res, await clientsService.saldosDeCliente(id, alcanceDe(req)));
  } catch (err) {
    next(err);
  }
};

exports.create = async (req, res, next) => {
  try {
    // El id de quien actúa solo es válido como "creado por" si pertenece a
    // ESTA agencia. Suplantando, la fila del superadministrador vive en la
    // suya, no en la visitada: `creado_por_id` es la clave ajena compuesta
    // (id, empresa_id), y escribir su id ahí fallaba con un 400 de clave
    // ajena. Sin él, el cliente queda sin "creado por" de esta agencia, que
    // es lo correcto — nadie de su equipo lo creó; quién lo hizo de verdad
    // consta en `suplantaciones`.
    const { aviso, ...data } = await clientsService.createClient(req.validatedBody, req.suplantacion ? null : req.user.id);
    success(res, data, aviso ? { aviso } : null, 201);
  } catch (err) {
    next(err);
  }
};

exports.update = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id);
    const result = await clientsService.updateClient(id, req.validatedBody, alcanceDe(req));
    success(res, result);
  } catch (err) {
    next(err);
  }
};

exports.toggleStatus = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id);
    // `status`, si llega, es el estado pedido (validado con `statusClientSchema`); sin cuerpo, se invierte.
    const result = await clientsService.toggleClientStatus(id, alcanceDe(req), req.validatedBody?.status);
    success(res, result);
  } catch (err) {
    next(err);
  }
};
