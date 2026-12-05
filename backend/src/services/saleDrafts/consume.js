const { ConflictError } = require('../../errors/AppError');
const { createSaleDraftRepository } = require('./repository');

/**
 * Lo único que necesita `createSale` de los borradores (spec 068): quitar el que se acaba de completar.
 *
 * Va dentro de la transacción de la venta: si la venta falla, el borrador sigue; si se crea, el borrador ya no
 * está. Que no borre nada —ya se completó en otra pestaña, se descartó o es de otro— es un 409 que deshace la
 * venta entera, igual que convertir dos veces una cotización.
 */
async function consumeSaleDraft(tx, draftId, userId) {
  const id = Number(draftId);
  const removed = Number.isInteger(id) && id > 0
    ? await createSaleDraftRepository(tx).deleteOwned(id, userId)
    : 0;
  if (!removed) {
    throw new ConflictError('El borrador ya no existe: puede que ya se haya completado o descartado', 'DRAFT_GONE');
  }
}

module.exports = { consumeSaleDraft };
