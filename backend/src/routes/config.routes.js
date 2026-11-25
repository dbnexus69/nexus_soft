const { Router } = require('express');
const { paramsNumericos } = require('../middleware/numericParams');
const router = Router();

// Un id no numérico es un 400, no el 500 que salía de `parseInt` -> NaN -> Prisma.
// El id del elemento del catálogo. `section` es texto y no se valida aquí.
paramsNumericos(router, 'id');
const configController = require('../controllers/config.controller');
const auth = require('../middleware/auth');
const paginate = require('../middleware/paginate');
const { authorize } = require('../middleware/authorize');
const { validate, validateQuery, validateBySection } = require('../middleware/validate');
const { ESQUEMAS } = require('../schemas/config.schema');
const upload = require('../middleware/upload');
const supplierDocumentsController = require('../controllers/supplierDocuments.controller');
const { createSupplierDocumentSchema, updateSupplierDocumentSchema, listSupplierDocumentsQuerySchema } = require('../schemas/supplierDocuments.schema');
const { soloSuperadmin } = require('../middleware/soloSuperadmin');

// Comunes a todas las agencias: los escribe solo el superadministrador (spec 039, H15). La base también lo exige.
const CATALOGOS_COMPARTIDOS = new Set(['airlines', 'airports', 'baggage', 'document-types']);
const compartidoSoloSuperadmin = (req, res, next) =>
  (CATALOGOS_COMPARTIDOS.has(req.params.section) ? soloSuperadmin(req, res, next) : next());

router.use(auth, authorize('config', 'view'));

// Documentos de proveedor (spec 060). Antes de `/:section`: si no, `supplier-documents` se leería como un
// catálogo. No hay PUT: el archivo no se edita ni se reemplaza; el PATCH solo marca si se envía al cliente.
router.get('/supplier-documents', validateQuery(listSupplierDocumentsQuerySchema), supplierDocumentsController.list);
router.post('/supplier-documents', authorize('config', 'edit'), upload.single('file'),
  validate(createSupplierDocumentSchema), supplierDocumentsController.create);
router.get('/supplier-documents/:id/download', supplierDocumentsController.downloadUrl);
router.patch('/supplier-documents/:id', authorize('config', 'edit'), validate(updateSupplierDocumentSchema), supplierDocumentsController.update);
router.delete('/supplier-documents/:id', authorize('config', 'edit'), supplierDocumentsController.remove);

router.get('/all', configController.getAll);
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
