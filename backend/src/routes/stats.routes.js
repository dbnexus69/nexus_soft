const { Router } = require('express');
const router = Router();
const statsController = require('../controllers/stats.controller');
const auth = require('../middleware/auth');
const { authorize } = require('../middleware/authorize');
const { validateQuery } = require('../middleware/validate');
const { dateRangeSchema } = require('../schemas/common.schema');
const paginate = require('../middleware/paginate');

router.use(auth);

// TODAS llevan `authorize`. Sin él no hay `req.permissionScope`, y el servicio
// devuelve datos globales: un asesor con `view: 'own'` veía el rendimiento de
// los demás asesores. `auth` solo comprueba que el token es válido.
router.get('/dashboard', authorize('dashboard', 'view'), validateQuery(dateRangeSchema), statsController.dashboard);

// Lo que requiere acción hoy. Sustantivo, en singular porque es un resumen
// —no una colección—, así que no se pagina.
router.get('/attention', authorize('dashboard', 'view'), statsController.attention);

// El informe de la pestaña Estadísticas (spec 053): mismo rango que /dashboard, comparado con el periodo
// anterior. Sustituye a /asesor-performance, /top-clients y /category-distribution, que no filtraban fechas.
router.get('/report', authorize('dashboard', 'view'), validateQuery(dateRangeSchema), statsController.report);

// Acepta el mismo rango de fechas que /dashboard para que la modal muestre el
// mismo periodo que la pantalla desde la que se abre.
router.get('/credit-breakdown', authorize('dashboard', 'view'), validateQuery(dateRangeSchema), statsController.creditBreakdown);

// IVA del rango: total y lista paginada de ventas. Mismo rango que /dashboard.
router.get('/iva', authorize('dashboard', 'view'), validateQuery(dateRangeSchema), paginate, statsController.iva);

// Se retiró GET /sales-history: el controlador era un placeholder que devolvía
// `{ message: 'stats salesHistory placeholder' }` y no tenía consumidores.

module.exports = router;
