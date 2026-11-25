const service = require('../services/supplierDocuments.service');
const { success, noContent } = require('../utils/apiResponse');

// Documentos de proveedor (spec 060). Las rutas viven en `config.routes.js`, con los permisos de Configuración.

exports.list = async (req, res, next) => {
  try {
    // Ya validado por `validateQuery`; se convierte aquí porque el query llega como texto.
    const data = await service.listSupplierDocuments(Number(req.query.supplierId));
    success(res, data);
  } catch (err) { next(err); }
};

exports.create = async (req, res, next) => {
  try {
    const { supplierId, name } = req.validatedBody;
    const data = await service.createSupplierDocument({
      supplierId,
      name,
      file: req.file,
      // Suplantando, el id de quien actúa es de otra agencia y la columna es una clave ajena compuesta.
      actorId: req.suplantacion ? null : req.user.id,
    });
    success(res, data, null, 201);
  } catch (err) { next(err); }
};

exports.downloadUrl = async (req, res, next) => {
  try {
    success(res, await service.getSupplierDocumentDownloadUrl(Number(req.params.id)));
  } catch (err) { next(err); }
};

exports.remove = async (req, res, next) => {
  try {
    await service.deleteSupplierDocument(Number(req.params.id));
    noContent(res);
  } catch (err) { next(err); }
};
