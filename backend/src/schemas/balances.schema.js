const { z } = require('zod');
const { allocationSchema, MAX_ALLOCATIONS } = require('./sales.schema');

/**
 * Esquemas de préstamos, devoluciones, reversiones y anulaciones (spec 071).
 *
 * El motivo de una reversión o una anulación usa el mismo criterio que `voidSaleSchema`: 3 a 255
 * caracteres, sin los espacios de los lados (plan.md, Global Constraints).
 */
const motivo = z.string({ required_error: 'Indica el motivo' }).trim()
  .min(3, 'El motivo lleva al menos 3 caracteres')
  .max(255, 'El motivo no puede pasar de 255 caracteres');

/**
 * `POST /balance-loans`: aplica `monto` a una venta con reparto. `origen: 'ta'` lo adelanta la agencia con cargo a
 * la T.A de esa venta (sin `ventaOrigenId`); `origen: 'venta'` (el de antes, y el predeterminado) lo saca del sin
 * aplicar de `ventaOrigenId`.
 */
const createLoanSchema = z.object({
  origen: z.enum(['venta', 'ta']).default('venta'),
  ventaOrigenId: z.coerce.number().int().positive('Falta la venta de origen').nullable().optional(),
  ventaDestinoId: z.coerce.number().int().positive('Falta la venta de destino'),
  monto: z.coerce.number().positive('El monto debe ser mayor que cero'),
  allocations: z.array(allocationSchema).max(MAX_ALLOCATIONS),
}).refine(d => d.origen !== 'venta' || d.ventaOrigenId != null, {
  message: 'Falta la venta de origen',
  path: ['ventaOrigenId'],
}).refine(d => d.origen !== 'ta' || d.ventaOrigenId == null, {
  message: 'Un préstamo de la T.A no lleva venta de origen',
  path: ['ventaOrigenId'],
});

/**
 * `POST /balance-loans/:id/repayments`: devuelve (parte de) un préstamo. `ventaFuenteId` solo con
 * `fuente: 'saldo'` — de qué otra venta de quien devuelve sale el saldo trasladado.
 */
const repaymentSchema = z.object({
  monto: z.coerce.number().positive('El monto debe ser mayor que cero'),
  fuente: z.enum(['efectivo', 'saldo'], { required_error: 'Indica la fuente de la devolución (efectivo o saldo)' }),
  metodoPagoId: z.coerce.number().int().positive().nullable().optional(),
  referencia: z.string().nullable().optional(),
  ventaFuenteId: z.coerce.number().int().positive().nullable().optional(),
}).refine(d => d.fuente !== 'saldo' || d.ventaFuenteId != null, {
  message: 'Falta la venta de la que sale el saldo trasladado',
  path: ['ventaFuenteId'],
});

/** `POST /balance-loans/:id/revert`, `POST /cash-receipts/:id/anular`, `.../revert`. */
const revertSchema = z.object({ motivo });
const anularSchema = z.object({ motivo });

module.exports = { createLoanSchema, repaymentSchema, revertSchema, anularSchema };
