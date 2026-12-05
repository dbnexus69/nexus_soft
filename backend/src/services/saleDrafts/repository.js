/**
 * El acceso a `sale_drafts`, y nada más (spec 068).
 *
 * Recibe el cliente con el que trabajar: `prisma` fuera de una transacción o el `tx` de `transaccion(...)`
 * dentro. Así el mismo repositorio sirve para la venta que consume un borrador en su propia transacción, y las
 * pruebas pueden darle al servicio un doble sin base de datos.
 *
 * Toda lectura o escritura de un borrador va filtrada por su dueño: un borrador ajeno no se distingue de uno que
 * no existe. La agencia no se filtra aquí: la pone la RLS (`.claude/rules/database.md`).
 */
function createSaleDraftRepository(db) {
  const summaryColumns = (summary) => ({
    client_name: summary.clientName,
    total: summary.total,
    services_count: summary.servicesCount,
    is_ready: summary.isReady,
  });

  return {
    listByUser(userId) {
      return db.sale_drafts.findMany({
        where: { user_id: userId },
        orderBy: { updated_at: 'desc' },
        select: { id: true, client_name: true, total: true, services_count: true, is_ready: true, created_at: true, updated_at: true },
      });
    },

    findOwned(id, userId) {
      return db.sale_drafts.findFirst({
        where: { id, user_id: userId },
        select: { id: true, data: true, updated_at: true },
      });
    },

    countByUser(userId) {
      return db.sale_drafts.count({ where: { user_id: userId } });
    },

    /**
     * Bloquea la fila del usuario hasta que termine la transacción: sin esto, dos guardados a la vez cuentan los
     * mismos 19 borradores y los dos caben. Solo vale dentro de `transaccion`.
     */
    async lockUser(userId) {
      await db.$queryRaw`SELECT id FROM usuarios WHERE id = ${userId} FOR UPDATE`;
    },

    insert({ userId, data, summary }) {
      return db.sale_drafts.create({
        data: { user_id: userId, data, ...summaryColumns(summary) },
        select: { id: true, updated_at: true },
      });
    },

    /** Cuántas filas cambió: 0 si no existe o es de otro. */
    async updateOwned(id, userId, { data, summary, updatedAt }) {
      const { count } = await db.sale_drafts.updateMany({
        where: { id, user_id: userId },
        data: { data, ...summaryColumns(summary), updated_at: updatedAt },
      });
      return count;
    },

    /** Cuántas filas borró: 0 si no existe o es de otro. */
    async deleteOwned(id, userId) {
      const { count } = await db.sale_drafts.deleteMany({ where: { id, user_id: userId } });
      return count;
    },
  };
}

module.exports = { createSaleDraftRepository };
