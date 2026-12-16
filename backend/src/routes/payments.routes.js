const { Router } = require('express');
const { paramsUuid } = require('../middleware/numericParams');
const router = Router();

paramsUuid(router, 'id');

const balancesController = require('../controllers/balances.controller');
const auth = require('../middleware/auth');
const { authorize } = require('../middleware/authorize');
const { validate } = require('../middleware/validate');
const { revertSchema } = require('../schemas/balances.schema');

router.use(auth);

// Corregir un abono ya aplicado: revertir la aplicación, no el ingreso ni el préstamo (spec 074).
router.post('/:id/revert', authorize('sales', 'edit'), validate(revertSchema), balancesController.revertPayment);

module.exports = router;
