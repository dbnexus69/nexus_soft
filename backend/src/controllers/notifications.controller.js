const notificationsService = require('../services/notifications.service');
const { viewScopeOf } = require('../middleware/authorize');
const { success } = require('../utils/apiResponse');

/**
 * `GET /notifications` (spec 058). Junta dos módulos, así que no lleva un solo `authorize`: cada sección usa
 * el alcance de ver el suyo (`itineraries` para los check-ins, `sales` para los créditos), el mismo que
 * aplica su pantalla, y se omite si el usuario no puede verlo.
 */
exports.list = async (req, res, next) => {
  try {
    const data = await notificationsService.getNotifications({
      checkins: viewScopeOf(req.user, 'itineraries'),
      credits: viewScopeOf(req.user, 'sales'),
    });
    success(res, data);
  } catch (err) {
    next(err);
  }
};
