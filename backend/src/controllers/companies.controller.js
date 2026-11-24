const companiesService = require('../services/companies.service');
const { success } = require('../utils/apiResponse');
const { AppError, BadRequestError } = require('../errors/AppError');
const { COOKIE_SESION, COOKIE_ORIGINAL, opcionesCookie, cookieOptionsForToken, tokenDe } = require('../utils/tokenUtils');

const ESTADOS_EMPRESA = ['activa', 'suspendida'];

exports.list = async (req, res, next) => {
  try {
    // Un estado fuera del enum llegaba a Prisma y daba un 500. Vacío sigue sin filtrar, como antes.
    if (req.query.estado && !ESTADOS_EMPRESA.includes(req.query.estado)) {
      throw new AppError('Filtro inválido', 422, 'VALIDATION_ERROR', [{ field: 'estado', message: `Debe ser ${ESTADOS_EMPRESA.join(' o ')}` }]);
    }
    const result = await companiesService.list({
      pagination: req.pagination,
      search: req.query.search,
      estado: req.query.estado,
    });
    success(res, result.data, result.meta);
  } catch (err) { next(err); }
};

exports.getById = async (req, res, next) => {
  try {
    success(res, await companiesService.getById(req.params.id));
  } catch (err) { next(err); }
};

exports.create = async (req, res, next) => {
  try {
    const empresa = await companiesService.create(req.validatedBody);
    // 201 con Location: quien la crea recibe dónde vive sin tener que componerla.
    res.set('Location', `/api/v1/companies/${empresa.id}`);
    success(res, empresa, null, 201);
  } catch (err) { next(err); }
};

exports.update = async (req, res, next) => {
  try {
    // El superadministrador vive en una agencia real: suspenderla cierra sus sesiones y le
    // impide volver a entrar, y solo él podría reactivarla. Su empresa es la de origen, no la
    // que esté visitando durante una suplantación.
    const propia = Number(req.empresaOrigen ?? req.user.empresa_id);
    if (req.validatedBody?.estado === 'suspendida' && Number(req.params.id) === propia) {
      throw new BadRequestError('No puedes suspender tu propia agencia: te quedarías fuera sin forma de volver a entrar.', 'OWN_COMPANY');
    }
    success(res, await companiesService.update(req.params.id, req.validatedBody));
  } catch (err) { next(err); }
};

exports.setLogo = async (req, res, next) => {
  try {
    success(res, await companiesService.setLogo(req.params.id, req.file));
  } catch (err) { next(err); }
};

exports.branding = async (req, res, next) => {
  try {
    success(res, await companiesService.brandingActual());
  } catch (err) { next(err); }
};

exports.startImpersonation = async (req, res, next) => {
  try {
    const { token, ...data } = await companiesService.iniciarSuplantacion(req.params.id, {
      motivo: req.validatedBody.motivo,
      // La empresa donde vive el superadministrador, no la que está visitando: estando ya dentro de una
      // agencia, `req.empresaId` es la visitada, y con ella la sesión y el token de la nueva suplantación
      // quedaban apuntando a una agencia a la que el superadministrador no pertenece (error de clave ajena).
      usuario: { id: req.user.id, empresaId: req.empresaOrigen ?? req.empresaId },
      ip: req.ip,
    });
    // El token de la suplantación sustituye a la cookie de sesión, y el del
    // superadministrador se guarda en la otra para volver al salir. Solo si no
    // hay uno guardado ya: entrar en una segunda agencia desde dentro de la
    // primera pisaría el original con el de la suplantación en curso. Se
    // guarda con la duración que le quede, la misma con la que volverá al
    // salir; la de la suplantación sigue siendo de sesión del navegador.
    const currentToken = tokenDe(req);
    if (currentToken && !req.cookies?.[COOKIE_ORIGINAL]) res.cookie(COOKIE_ORIGINAL, currentToken, cookieOptionsForToken(currentToken));
    res.cookie(COOKIE_SESION, token, opcionesCookie());
    success(res, data, null, 201);
  } catch (err) { next(err); }
};

exports.endImpersonation = async (req, res, next) => {
  try {
    const crypto = require('crypto');
    const token = tokenDe(req);
    const data = await companiesService.terminarSuplantacion(req.params.suplantacionId, {
      // La sesión suplantada vive en la empresa de ORIGEN, no en la que se está
      // trabajando: es la sesión del superadministrador. Buscarla en la de
      // destino no la encuentra, y el token seguiría valiendo.
      usuario: { id: req.user.id, empresaId: req.empresaOrigen },
      empresaId: req.params.id,
      tokenHash: token ? crypto.createHash('sha256').update(token).digest('hex') : null,
    });
    // Vuelve la sesión del superadministrador, con la duración que le quede
    // (la de "recordarme" sigue siéndolo); si no la hay, no queda ninguna.
    const originalToken = req.cookies?.[COOKIE_ORIGINAL];
    if (originalToken) res.cookie(COOKIE_SESION, originalToken, cookieOptionsForToken(originalToken));
    else res.clearCookie(COOKIE_SESION, opcionesCookie());
    res.clearCookie(COOKIE_ORIGINAL, opcionesCookie());
    success(res, { ...data, restaurada: Boolean(originalToken) });
  } catch (err) { next(err); }
};

exports.listarSuplantaciones = async (req, res, next) => {
  try {
    const r = await companiesService.listarSuplantaciones({ pagination: req.pagination });
    success(res, r.data, r.meta);
  } catch (err) { next(err); }
};
