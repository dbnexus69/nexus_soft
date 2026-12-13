const { Router } = require('express');
const { paramsUuid } = require('../middleware/numericParams');
const router = Router();

paramsUuid(router, 'id');

const balancesController = require('../controllers/balances.controller');
const auth = require('../middleware/auth');
const { authorize } = require('../middleware/authorize');
const { validate } = require('../middleware/validate');
const { anularSchema, revertSchema } = require('../schemas/balances.schema');

router.use(auth);

// Anular un ingreso sin utilizar, o revertir una devolución (spec 071).
router.post('/:id/anular', authorize('sales', 'edit'), validate(anularSchema), balancesController.voidReceipt);
router.post('/:id/revert', authorize('sales', 'edit'), validate(revertSchema), balancesController.revertReceipt);

module.exports = router;
