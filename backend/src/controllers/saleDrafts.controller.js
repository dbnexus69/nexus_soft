const { saleDrafts } = require('../services/saleDrafts');
const { success, noContent } = require('../utils/apiResponse');

/**
 * Borradores de venta (spec 068). Solo traduce la petición al servicio y su resultado a la respuesta: las reglas
 * viven en `services/saleDrafts/`.
 *
 * `suplantando`: con él no se guardan borradores (el id de quien suplanta es de otra agencia).
 */
const scopeOf = (req) => ({ user: req.user, suplantando: !!req.suplantacion });

exports.list = async (req, res, next) => {
  try {
    success(res, await saleDrafts.list(scopeOf(req)));
  } catch (err) { next(err); }
};

exports.get = async (req, res, next) => {
  try {
    success(res, await saleDrafts.get(req.params.draftId, scopeOf(req)));
  } catch (err) { next(err); }
};

exports.create = async (req, res, next) => {
  try {
    const { data, isReady } = req.validatedBody;
    success(res, await saleDrafts.create(data, scopeOf(req), { isReady }), null, 201);
  } catch (err) { next(err); }
};

exports.update = async (req, res, next) => {
  try {
    const { data, isReady } = req.validatedBody;
    success(res, await saleDrafts.update(req.params.draftId, data, scopeOf(req), { isReady }));
  } catch (err) { next(err); }
};

exports.remove = async (req, res, next) => {
  try {
    await saleDrafts.remove(req.params.draftId, scopeOf(req));
    noContent(res);
  } catch (err) { next(err); }
};
