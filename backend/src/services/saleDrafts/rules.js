const { AppError, BadRequestError } = require('../../errors/AppError');

/**
 * Las reglas de negocio de los borradores de venta (spec 068), puras: sin base ni HTTP.
 *
 * Una regla nueva (una caducidad, por ejemplo) se añade aquí y se compone en `service.js` sin tocar el
 * repositorio ni el controlador.
 */

/** Cuántos borradores puede tener un usuario: los datos personales de ventas a medias no se acumulan sin fin. */
const MAX_DRAFTS_PER_USER = 20;

/**
 * Suplantando no se guardan borradores. El dueño es obligatorio (solo él lo ve) y el id de quien suplanta es de
 * otra agencia: no cabe en la clave ajena compuesta (`.claude/rules/security.md`).
 */
function assertNotImpersonating(scope) {
  if (scope?.suplantando) {
    throw new BadRequestError('Al suplantar una agencia no se guardan borradores de venta', 'DRAFT_WHILE_IMPERSONATING');
  }
}

/** Con el tope alcanzado, hay que completar o descartar alguno antes de guardar otro. */
function assertUnderLimit(count) {
  if (count >= MAX_DRAFTS_PER_USER) {
    const message = `Tienes ${MAX_DRAFTS_PER_USER} borradores: completa o descarta alguno antes de guardar otro`;
    throw new AppError(message, 422, 'DRAFT_LIMIT_REACHED', [{ field: 'data', message }]);
  }
}

module.exports = { MAX_DRAFTS_PER_USER, assertNotImpersonating, assertUnderLimit };
