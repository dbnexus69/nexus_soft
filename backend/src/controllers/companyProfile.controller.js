const companyProfile = require('../services/companyProfile.service');
const { empresaActual } = require('../config/tenant');
const { success, noContent } = require('../utils/apiResponse');

exports.perfil = async (req, res, next) => {
  try {
    success(res, await companyProfile.perfil());
  } catch (err) { next(err); }
};

exports.actualizar = async (req, res, next) => {
  try {
    success(res, await companyProfile.actualizar(req.validatedBody));
  } catch (err) { next(err); }
};

exports.subirLogo = async (req, res, next) => {
  try {
    await companyProfile.guardarLogo(empresaActual(), req.file);
    success(res, await companyProfile.perfil());
  } catch (err) { next(err); }
};

exports.subirImagenEncabezado = async (req, res, next) => {
  try {
    await companyProfile.guardarImagenEncabezado(empresaActual(), req.file);
    success(res, await companyProfile.perfil());
  } catch (err) { next(err); }
};

exports.subirImagenPie = async (req, res, next) => {
  try {
    await companyProfile.guardarImagenPie(empresaActual(), req.file);
    success(res, await companyProfile.perfil());
  } catch (err) { next(err); }
};

exports.quitarImagenEncabezado = async (req, res, next) => {
  try {
    await companyProfile.quitarImagenEncabezado();
    noContent(res);
  } catch (err) { next(err); }
};

exports.quitarImagenPie = async (req, res, next) => {
  try {
    await companyProfile.quitarImagenPie();
    noContent(res);
  } catch (err) { next(err); }
};

exports.vistaPrevia = async (req, res, next) => {
  try {
    const pdf = await require('../services/voucher').vistaPrevia(req.validatedBody);
    res.type('application/pdf').set('Content-Disposition', 'inline; filename="vista-previa.pdf"').send(pdf);
  } catch (err) { next(err); }
};
