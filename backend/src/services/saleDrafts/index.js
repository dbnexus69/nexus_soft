const prisma = require('../../config/db');
const { transaccion } = require('../../config/db');
const { createSaleDraftService } = require('./service');
const { consumeSaleDraft } = require('./consume');

/**
 * Borradores de venta en el servidor (spec 068). Un borrador no es una venta: vive en `sale_drafts` y la venta
 * nace en `POST /sales` con `draftId`, que lo consume (`consume.js`).
 *
 * Aquí se arma el servicio con sus dependencias reales; `service.js` no las importa para poder probarlo sin base.
 */
module.exports = {
  saleDrafts: createSaleDraftService({ db: prisma, transaccion }),
  consumeSaleDraft,
};
