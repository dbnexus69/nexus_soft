const { Router } = require('express');
const router = Router();

router.use('/companies', require('./companies.routes'));
router.use('/branding', require('./branding.routes'));
router.use('/company-profile', require('./companyProfile.routes'));
router.use('/auth', require('./auth.routes'));
router.use('/users', require('./users.routes'));
router.use('/roles', require('./roles.routes'));
router.use('/clients', require('./clients.routes'));
router.use('/responsables', require('./responsables.routes'));
router.use('/sales', require('./sales.routes'));
router.use('/flights', require('./flights.routes'));
router.use('/commissions', require('./commissions.routes'));
router.use('/config', require('./config.routes'));
router.use('/stats', require('./stats.routes'));
router.use('/quotes', require('./quotes.routes'));
router.use('/notifications', require('./notifications.routes'));
router.use('/balance-loans', require('./balanceLoans.routes'));
router.use('/cash-receipts', require('./cashReceipts.routes'));
router.use('/payments', require('./payments.routes'));

module.exports = router;
