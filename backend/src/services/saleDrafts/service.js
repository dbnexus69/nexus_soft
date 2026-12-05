const { NotFoundError } = require('../../errors/AppError');
const { momentFields } = require('../../utils/fechas');
const { createSaleDraftRepository } = require('./repository');
const { summarizeDraft } = require('./summary');
const { assertNotImpersonating, assertUnderLimit } = require('./rules');

/**
 * Los casos de uso de los borradores de venta (spec 068): listar, abrir, guardar y descartar los propios.
 *
 * Orquesta el repositorio y las reglas, sin saber de HTTP. Sus dependencias llegan por parámetro, con las reales
 * por defecto en `index.js`: las pruebas sin base le pasan un repositorio de mentira y un `transaccion` que solo
 * llama a la función.
 *
 * `scope` es el alcance que arma el controlador: `{ user, suplantando }`.
 *
 * `version` es el instante de la última escritura en milisegundos, opaco para el navegador: su copia local de un
 * borrador recuerda sobre qué versión se hizo, y al abrirlo solo gana si el servidor sigue en esa misma (si no,
 * alguien lo guardó después desde otro equipo).
 */
const saved = (id, updatedAt) => ({ id, version: updatedAt.getTime(), ...momentFields('updatedDate', updatedAt) });

function createSaleDraftService({ db, transaccion, repositoryFor = createSaleDraftRepository, now = () => new Date() }) {
  const repository = repositoryFor(db);

  /** Un id de la URL que no es un entero positivo es un borrador que no existe, no un 500. */
  const draftId = (id) => {
    const n = Number(id);
    if (!Number.isInteger(n) || n <= 0) throw new NotFoundError('Borrador no encontrado');
    return n;
  };

  return {
    async list(scope) {
      const rows = await repository.listByUser(scope.user.id);
      return rows.map((row) => ({
        id: row.id,
        clientName: row.client_name,
        total: row.total,
        servicesCount: row.services_count,
        isReady: row.is_ready,
        ...momentFields('createdDate', row.created_at),
        ...momentFields('updatedDate', row.updated_at),
      }));
    },

    async get(id, scope) {
      const row = await repository.findOwned(draftId(id), scope.user.id);
      if (!row) throw new NotFoundError('Borrador no encontrado');
      return { ...saved(row.id, row.updated_at), data: row.data };
    },

    /** `isReady` lo calcula el asistente al guardar: sin él, el borrador no está listo. */
    async create(data, scope, { isReady = false } = {}) {
      assertNotImpersonating(scope);
      const userId = scope.user.id;
      const created = await transaccion(async (tx) => {
        const txRepository = repositoryFor(tx);
        // Primero el cerrojo, después contar: si no, dos guardados a la vez pasan el tope.
        await txRepository.lockUser(userId);
        assertUnderLimit(await txRepository.countByUser(userId));
        return txRepository.insert({ userId, data, summary: { ...summarizeDraft(data), isReady } });
      });
      return saved(created.id, created.updated_at);
    },

    /** Reemplaza el formulario entero. Si se edita en dos pestañas, gana el último guardado. */
    async update(id, data, scope, { isReady = false } = {}) {
      assertNotImpersonating(scope);
      const updatedAt = now();
      const targetId = draftId(id);
      const changed = await repository.updateOwned(targetId, scope.user.id, { data, summary: { ...summarizeDraft(data), isReady }, updatedAt });
      if (!changed) throw new NotFoundError('Borrador no encontrado');
      return saved(targetId, updatedAt);
    },

    async remove(id, scope) {
      const removed = await repository.deleteOwned(draftId(id), scope.user.id);
      if (!removed) throw new NotFoundError('Borrador no encontrado');
    },
  };
}

module.exports = { createSaleDraftService };
