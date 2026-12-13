const { Router } = require('express');
const { paramsNumericos } = require('../middleware/numericParams');
const router = Router();

paramsNumericos(router, 'id');

const balancesController = require('../controllers/balances.controller');
const auth = require('../middleware/auth');
const { authorize } = require('../middleware/authorize');
const { validate } = require('../middleware/validate');
const { createLoanSchema, repaymentSchema, revertSchema } = require('../schemas/balances.schema');

router.use(auth);

// Préstamos entre ventas y su devolución/reversión (spec 071).
router.post('/', authorize('sales', 'edit'), validate(createLoanSchema), balancesController.createLoan);
router.post('/:id/revert', authorize('sales', 'edit'), validate(revertSchema), balancesController.revertLoan);
router.post('/:id/repayments', authorize('sales', 'edit'), validate(repaymentSchema), balancesController.repayLoan);

module.exports = router;
