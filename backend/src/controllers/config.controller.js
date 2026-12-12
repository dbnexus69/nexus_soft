const configService = require('../services/config.service');
const { success, noContent } = require('../utils/apiResponse');
const { BadRequestError } = require('../errors/AppError');

exports.getSection = async (req, res, next) => {
  try {
    // `getSection` devuelve siempre `{data, meta}`, así que ya no hay que
    // adivinar la forma de la respuesta antes de contestar.
    const { data, meta } = await configService.getSection(req.params.section, req.pagination, {
      search: req.search,
      // Del query, no de `req.sortBy`/`req.sortOrder`: `paginate` los rellena
      // con 'creadoAt' y 'desc', que en estos catálogos no significan nada.
      sortBy: req.query.sortBy,
      sortOrder: req.query.sortOrder,
      // El servicio toma solo los filtros que declara cada sección.
      filters: req.query,
    });
    success(res, data, meta);
  } catch (err) {
    next(err);
  }
};

// Solo los catálogos del arranque. Se puede acotar más con ?sections=a,b
exports.getAll = async (req, res, next) => {
  try {
    const sections = req.query.sections ? String(req.query.sections).split(',').map(s => s.trim()) : null;
    const data = await configService.getAll({ sections });
    success(res, data);
  } catch (err) { next(err); }
};

// Detalle completo de un elemento, para cuando el usuario elige uno del listado.
exports.getItem = async (req, res, next) => {
  try {
    const data = await configService.getItem(req.params.section, req.params.id);
    success(res, data);
  } catch (err) { next(err); }
};

exports.createItem = async (req, res, next) => {
  try {
    // Solo lo usa la sección `paquetes` (es quien tiene `creado_por_id`), pero
    // viaja siempre: más simple que decidir aquí qué sección lo necesita.
    // Mismo motivo que en clientes: suplantando, el id de quien actúa no
    // pertenece a esta agencia, y esa columna es una clave ajena compuesta.
    // Lo validado (recortado y normalizado), no el cuerpo tal cual: antes la validación corría y se descartaba.
    const data = await configService.createItem(req.params.section, req.validatedBody, req.suplantacion ? null : req.user.id);
    success(res, data, null, 201);
  } catch (err) { next(err); }
};

exports.updateItem = async (req, res, next) => {
  try {
    const data = await configService.updateItem(req.params.section, req.params.id, req.validatedBody);
    success(res, data);
  } catch (err) { next(err); }
};

exports.removeItem = async (req, res, next) => {
  try {
    await configService.deleteItem(req.params.section, req.params.id);
    noContent(res);
  } catch (err) { next(err); }
};

exports.reactivateItem = async (req, res, next) => {
  try {
    success(res, await configService.reactivateItem(req.params.section, req.params.id));
  } catch (err) { next(err); }
};

// Documentos de proveedor (spec 060): viven dentro del formulario de Paquetes, no en su propia sección.
exports.listSupplierDocuments = async (req, res, next) => {
  try {
    const supplierName = req.query.supplierName;
    if (!supplierName) throw new BadRequestError('Falta el proveedor (supplierName)');
    success(res, await configService.documentosDeProveedor(supplierName));
  } catch (err) { next(err); }
};

exports.uploadSupplierDocument = async (req, res, next) => {
  try {
    if (!req.file) throw new BadRequestError('Falta el archivo (campo "file")');
    const supplierName = req.body.supplierName;
    if (!supplierName) throw new BadRequestError('Falta el proveedor (supplierName)');

    const data = await configService.subirDocumentoProveedor(
      { proveedorNombre: supplierName, nombre: req.body.name, file: req.file },
      req.suplantacion ? null : req.user.id,
    );
    success(res, data, null, 201);
  } catch (err) { next(err); }
};

exports.getSupplierDocumentUrl = async (req, res, next) => {
  try {
    success(res, await configService.urlDeDocumentoProveedor(req.params.documentId));
  } catch (err) { next(err); }
};

exports.deleteSupplierDocument = async (req, res, next) => {
  try {
    await configService.borrarDocumentoProveedor(req.params.documentId);
    noContent(res);
  } catch (err) { next(err); }
};
