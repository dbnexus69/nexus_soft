const { Router } = require('express');
const router = Router();
const notificationsController = require('../controllers/notifications.controller');
const auth = require('../middleware/auth');

router.use(auth);

// Sin `authorize` a propósito: el controlador resuelve el alcance de cada sección con `viewScopeOf`, que lee
// los permisos igual que `authorize` (spec 058). Un resumen, no una colección: no se pagina.
router.get('/', notificationsController.list);

module.exports = router;
