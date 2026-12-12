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
const { validateBySection } = require('../middleware/validate');
const { ESQUEMAS, ESQUEMAS_ALTA } = require('../schemas/config.schema');
const { superadminOnly } = require('../middleware/superadminOnly');
const upload = require('../middleware/upload');

// Comunes a todas las agencias: cualquiera con `config.edit` crea y lo creado lo ven todas; editar o borrar
// sigue siendo del superadministrador (spec 039, H15). La base también lo exige.
const CATALOGOS_COMPARTIDOS = new Set(['airlines', 'airports', 'baggage', 'document-types']);
const sharedCatalogSuperadminOnly = superadminOnly('Solo el superadministrador modifica este catálogo: es común a todas las agencias');
const superadminForSharedCatalog = (req, res, next) =>
  (CATALOGOS_COMPARTIDOS.has(req.params.section) ? sharedCatalogSuperadminOnly(req, res, next) : next());

router.use(auth, authorize('config', 'view'));

router.get('/all', configController.getAll);

// Documentos de proveedor (spec 060): rutas literales, antes de `/:section/:id` para que
// "documents" no se interprete como un id de la sección "packages".
router.get('/packages/documents', configController.listSupplierDocuments);
router.post('/packages/documents', authorize('config', 'edit'), upload.single('file'), configController.uploadSupplierDocument);
router.get('/packages/documents/:documentId/url', configController.getSupplierDocumentUrl);
router.delete('/packages/documents/:documentId', authorize('config', 'edit'), configController.deleteSupplierDocument);

router.get('/:section', paginate, configController.getSection);
// Detalle de un elemento: el listado es ligero, el detalle se pide al elegirlo.
router.get('/:section/:id', configController.getItem);
// Las escrituras se validan con el esquema de su catálogo. Antes no se
// validaba nada: un cuerpo vacío creaba un registro llamado "Sin nombre".
// Al crear, `ESQUEMAS_ALTA`: el estado de cada pieza de equipaje es obligatorio en un alta, no al editar (spec 067).
router.post('/:section', authorize('config', 'edit'), validateBySection(ESQUEMAS_ALTA), configController.createItem);
// PATCH y PUT, el mismo manejador. Se mantiene PUT, que es el que usan el
// frontend y cualquier cliente ya escrito.
router.put('/:section/:id', authorize('config', 'edit'), superadminForSharedCatalog, validateBySection(ESQUEMAS), configController.updateItem);
router.patch('/:section/:id', authorize('config', 'edit'), superadminForSharedCatalog, validateBySection(ESQUEMAS), configController.updateItem);
router.delete('/:section/:id', authorize('config', 'edit'), superadminForSharedCatalog, configController.removeItem);
// La inversa de `DELETE` en los catálogos que desactivan en vez de borrar (medios de pago): solo toca el
// estado, para no reescribir con datos viejos lo que otro editó mientras tanto.
router.post('/:section/:id/reactivate', authorize('config', 'edit'), superadminForSharedCatalog, configController.reactivateItem);

module.exports = router;
