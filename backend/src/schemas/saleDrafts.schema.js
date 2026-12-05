const { z } = require('zod');

/** Lo que cabe en un borrador: un formulario sin archivos no se acerca; uno con vouchers en base64 sí lo pasaría. */
const MAX_DRAFT_BYTES = 512 * 1024;

/**
 * El cuerpo de guardar un borrador de venta (spec 068): `{ data, isReady }`, el formulario del asistente tal cual y
 * si ya cumple todo lo que exige una venta (lo calcula el asistente con su validación; es solo una indicación).
 *
 * Sus campos no se validan: en un borrador todo es opcional, y la validación de verdad es la de `POST /sales` al
 * completarlo. Solo se exige que sea un objeto y que no pase del tope, para que nadie guarde megas en la base.
 */
const saveSaleDraftSchema = z.object({
  data: z.record(z.unknown(), { invalid_type_error: 'data debe ser el formulario del asistente (un objeto)' })
    .refine((data) => Buffer.byteLength(JSON.stringify(data), 'utf8') <= MAX_DRAFT_BYTES, {
      message: `El borrador no puede pasar de ${MAX_DRAFT_BYTES / 1024} KB; los vouchers no se guardan en él`,
    }),
  isReady: z.boolean({ invalid_type_error: 'isReady es true o false' }).optional(),
}).strict('solo se admiten data e isReady');

module.exports = { saveSaleDraftSchema, MAX_DRAFT_BYTES };
