const { Router } = require('express');
const { paramsNumericos } = require('../middleware/numericParams');
const router = Router();

// Un id no numérico es un 400, no el 500 que salía de `parseInt` -> NaN -> Prisma.
// El id del elemento del catálogo. `section` es texto y no se valida aquí.
// `documentId`, con nombre distinto de `id`: un mismo router no puede repetir el nombre de un
// parámetro con otro significado (ver el comentario de `paramsNumericos`).
paramsNumericos(router, 'id', 'documentId');
const configController = require('../controllers/config.controller');
const auth = require('../middleware/auth');
const paginate = require('../middleware/paginate');
const { authorize } = require('../middleware/authorize');
const { validate, validateQuery, validateBySection } = require('../middleware/validate');
const { ESQUEMAS, supplierDocumentsQuerySchema, supplierDocumentUploadSchema } = require('../schemas/config.schema');
const { soloSuperadmin } = require('../middleware/soloSuperadmin');
const upload = require('../middleware/upload');

// Comunes a todas las agencias: los escribe solo el superadministrador (spec 039, H15). La base también lo exige.
const CATALOGOS_COMPARTIDOS = new Set(['airlines', 'airports', 'baggage', 'document-types']);
const compartidoSoloSuperadmin = (req, res, next) =>
  (CATALOGOS_COMPARTIDOS.has(req.params.section) ? soloSuperadmin(req, res, next) : next());

router.use(auth, authorize('config', 'view'));

router.get('/all', configController.getAll);

// Documentos de proveedor (spec 060): rutas literales, antes de `/:section/:id` para que
// "documents" no se interprete como un id de la sección "packages".
router.get('/packages/documents', validateQuery(supplierDocumentsQuerySchema), configController.listSupplierDocuments);
router.post('/packages/documents', authorize('config', 'edit'), upload.single('file'), validate(supplierDocumentUploadSchema),
  configController.uploadSupplierDocument);
router.get('/packages/documents/:documentId/url', configController.getSupplierDocumentUrl);
router.delete('/packages/documents/:documentId', authorize('config', 'edit'), configController.deleteSupplierDocument);

router.get('/:section', paginate, configController.getSection);
// Detalle de un elemento: el listado es ligero, el detalle se pide al elegirlo.
router.get('/:section/:id', configController.getItem);
// Las escrituras se validan con el esquema de su catálogo. Antes no se
// validaba nada: un cuerpo vacío creaba un registro llamado "Sin nombre".
router.post('/:section', authorize('config', 'edit'), compartidoSoloSuperadmin, validateBySection(ESQUEMAS), configController.createItem);
// PATCH y PUT, el mismo manejador: `updateItem` escribe solo los campos que
// llegan (`updateData = { ...data }`), o sea que su semántica siempre fue la de
// PATCH. Se añade el verbo que la describe y se mantiene PUT, que es el que
// usan el frontend y cualquier cliente ya escrito.
router.put('/:section/:id', authorize('config', 'edit'), compartidoSoloSuperadmin, validateBySection(ESQUEMAS), configController.updateItem);
router.patch('/:section/:id', authorize('config', 'edit'), compartidoSoloSuperadmin, validateBySection(ESQUEMAS), configController.updateItem);
router.delete('/:section/:id', authorize('config', 'edit'), compartidoSoloSuperadmin, configController.removeItem);

module.exports = router;
