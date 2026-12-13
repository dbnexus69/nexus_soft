const { Router } = require('express');
const { paramsNumericos, paramsUuid } = require('../middleware/numericParams');
const router = Router();

// Un id no numérico es un 400, no el 500 que salía de `parseInt` -> NaN -> Prisma.
// `paymentId` y `detalleId` quedan fuera a propósito: son uuid.
paramsNumericos(router, 'id', 'saleId', 'clientId', 'voucherId', 'draftId');
// Los productos y los pagos tienen id uuid. Con nombres distintos de `id`, que
// es lo que hace que las dos comprobaciones puedan convivir en un router.
paramsUuid(router, 'detalleId', 'paymentId', 'lineId');
const salesController = require('../controllers/sales.controller');
const saleDraftsController = require('../controllers/saleDrafts.controller');
const productsController = require('../controllers/products.controller');
const auth = require('../middleware/auth');
const { authorize } = require('../middleware/authorize');
const paginate = require('../middleware/paginate');
const upload = require('../middleware/upload');
const { validate, validateQuery } = require('../middleware/validate');
const {
  createSaleSchema, updateSaleSchema, registerPaymentSchema,
  voidSaleSchema, reviewStatusSchema, listSalesQuerySchema, creditQuerySchema, correctLineSchema,
  sendVoucherSchema, voucherQuerySchema,
} = require('../schemas/sales.schema');
const { saveSaleDraftSchema } = require('../schemas/saleDrafts.schema');

router.use(auth);

router.get('/', authorize('sales', 'view'), validateQuery(listSalesQuerySchema), paginate, salesController.list);
// Va antes de /:id para que 'credit' no se interprete como un id de venta.
router.get('/credit', authorize('sales', 'view'), validateQuery(creditQuerySchema), paginate, salesController.creditPortfolio);
// Colección e ítem del mismo recurso. Va antes de '/:id': Express resuelve en
// orden de declaración y '/:id' capturaría 'credit' como si fuera un id.
router.get('/credit/:clientId', authorize('sales', 'view'), paginate, salesController.creditByClient);
// Borradores de venta (spec 068): los propios, con el permiso de crear ventas. Antes de '/:id', que
// capturaría 'drafts' como si fuera un id.
router.get('/drafts', authorize('sales', 'create'), saleDraftsController.list);
router.post('/drafts', authorize('sales', 'create'), validate(saveSaleDraftSchema), saleDraftsController.create);
router.get('/drafts/:draftId', authorize('sales', 'create'), saleDraftsController.get);
router.put('/drafts/:draftId', authorize('sales', 'create'), validate(saveSaleDraftSchema), saleDraftsController.update);
router.delete('/drafts/:draftId', authorize('sales', 'create'), saleDraftsController.remove);
router.get('/:id', authorize('sales', 'view'), salesController.getById);
router.post('/', authorize('sales', 'create'), validate(createSaleSchema), salesController.create);
router.put('/:id', authorize('sales', 'edit'), validate(updateSaleSchema), salesController.update);
router.patch('/:id/review-status', authorize('sales', 'edit'), validate(reviewStatusSchema), salesController.updateReviewStatus);
// La anulación es un sub-recurso, no un verbo en la URL.
router.post('/:id/cancellation', authorize('sales', 'delete'), validate(voidSaleSchema), salesController.voidSale);
router.post('/:id/payments', authorize('sales', 'edit'), validate(registerPaymentSchema), salesController.registerPayment);
// DELETE se quitó (spec 071): un ingreso se anula y un préstamo se revierte, nunca se borran.
router.get('/:id/payments', authorize('sales', 'view'), salesController.listPayments);
router.get('/:id/payment-lines', authorize('sales', 'view'), salesController.listPaymentLines);
router.get('/:id/saldos', authorize('sales', 'view'), salesController.saldos);
router.get('/:id/loans', authorize('sales', 'view'), salesController.loans);
router.get('/:id/loans-received', authorize('sales', 'view'), salesController.loansReceived);

// Corregir un servicio (spec 045): su propio permiso (`sales.correct`), no `sales.edit`. Antes que
// `/:id/products/:category`, aunque no chocan: las dos de la línea tienen otro número de segmentos o
// otro método.
router.get('/:id/products/:lineId/correction', authorize('sales', 'correct'), salesController.getLineForCorrection);
router.put('/:id/products/:lineId', authorize('sales', 'correct'), validate(correctLineSchema), salesController.correctLine);
router.get('/:id/corrections', authorize('sales', 'view'), salesController.listCorrections);

// Lectura de productos: la colección completa (la usa el voucher) y una categoría suelta.
router.get('/:id/products', authorize('sales', 'view'), salesController.getProducts);
router.get('/:id/products/:category', authorize('sales', 'view'), salesController.getProductsByCategory);
// El voucher lo genera y lo guarda el servidor (spec 011): la descarga es una URL firmada. Los vouchers de la
// reserva van aparte y solo si se piden (`includeReservationVouchers`, spec 062).
router.get('/:id/voucher', authorize('sales', 'view'), validateQuery(voucherQuerySchema), salesController.voucherUrl);
router.post('/:id/send-voucher', authorize('sales', 'view'), validate(sendVoucherSchema), salesController.sendVoucher);
// Los vouchers del proveedor de cada línea (spec 061), internos: se listan y se bajan con URL firmada.
router.get('/:id/product-vouchers', authorize('sales', 'view'), productsController.listVouchers);
router.get('/:id/product-vouchers/:voucherId/download', authorize('sales', 'view'), productsController.voucherDownloadUrl);

// Los productos se crean con la venta (POST /sales) y no se agregan ni se borran
// sueltos: los POST, PUT, PATCH y DELETE de producto no los usaba ninguna
// pantalla y se retiraron (T8, spec 002). Se corrigen con PUT /:id/products/:lineId (spec 045).
//
// Los vouchers de un producto son archivos y no viajan en el JSON de la venta: el
// asistente los sube tras el 201, a la línea (`detalleId`) que devuelve POST
// /sales, y el detalle de la venta agrega o quita después (spec 061, hasta 5 por
// línea). Piden `create`, no `edit`: completan el alta, y hay agencias donde el
// freelancer puede crear ventas pero no editarlas.
router.post('/:saleId/products/:detalleId/vouchers', authorize('sales', 'create'), upload.single('file'), productsController.addVoucher);
router.delete('/:saleId/products/:detalleId/vouchers/:voucherId', authorize('sales', 'create'), productsController.removeVoucher);

module.exports = router;
