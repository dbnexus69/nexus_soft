const { Prisma } = require('@prisma/client');
const prisma = require('../config/db');
const { BadRequestError } = require('../errors/AppError');

// Columna fija por dueño, como fragmento de SQL escrito aquí: nunca se arma con texto de fuera.
// Al cliente también le cuenta lo que sus ventas recibieron prestado y aún no reponen (estado `prestamo`):
// ese préstamo ya pagó servicios, así que no aparece en el pendiente propio de la venta. Al deudor no.
const OWNERS = {
  cliente: {
    column: Prisma.sql`v.cliente_id`,
    loans: Prisma.sql`+ CASE WHEN v.status = 'prestamo'
      THEN COALESCE((SELECT s.recibido_prestamo_pendiente FROM app_saldos_venta(v.id) s), 0) ELSE 0 END`,
    label: 'el cliente',
  },
  responsable: { column: Prisma.sql`v.responsable_id`, loans: Prisma.empty, label: 'el responsable' },
};

/**
 * No se desactiva a quien debe en sus propias ventas (`credito`, `abonado`, `prestamo`). Para un deudor es
 * la misma suma que muestra Deudores (`responsables.service.js::listResponsables`, `deudaTotal`). Con `tx`,
 * dentro de la transacción que desactiva, después de bloquear la fila.
 */
async function ensureNoDebt(owner, id, tx = prisma) {
  const { column, loans, label } = OWNERS[owner];
  const [fila] = await tx.$queryRaw`
    SELECT SUM(app_sale_pending_balance(v.monto_total, v.monto_pagado_credito) ${loans}) AS "deuda"
    FROM ventas v
    WHERE ${column} = ${id} AND v.status IN ('credito', 'abonado', 'prestamo') AND v.deleted_at IS NULL`;
  const deuda = Number(fila?.deuda) || 0;
  if (deuda > 0) {
    throw new BadRequestError(`No se puede desactivar: ${label} tiene una deuda de $${deuda.toLocaleString('es-CO')}`);
  }
}

module.exports = { ensureNoDebt };
