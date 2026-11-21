const { z } = require('zod');
const { productArrays } = require('./productArrays');
const { dayOnly } = require('./common.schema');

// Mismo cuerpo que una venta (`sales.schema.js`): un campo por categoría —`ticketData`,
// `hotelData`...—, cada uno validado con el esquema de su categoría (origen/destino,
// ida o ida y vuelta, fecha, hora...). Pero una cotización no es una venta: nada aquí
// es obligatorio, ni el cliente ni el costo del proveedor (`productArrays({relajado:
// true})` — ver `products.schema.js::esquemaDeCategoria`); eso se exige recién al
// convertirla, con la validación normal de `sales.schema.js`.
const id = z.union([z.string(), z.number()]).nullable().optional();

const createQuoteSchema = z.object({
  clientId: id,
  // Sin asesor explícito, el servicio lo toma de quien crea. Igual patrón que
  // `createSale`: rechaza si quien suplanta se quedaría como el asesor.
  asesorId: id,
  // Libre, para identificarla en la lista ("Cartagena plan para 2"); opcional como
  // el resto de la cabecera.
  name: z.string().trim().min(1).max(120).nullable().optional(),
  fechaVencimiento: z.string().nullable().optional(),
  observations: z.string().nullable().optional(),
  ...productArrays({ mensajeMax: 'Demasiados productos de este tipo en una cotización', relajado: true }),
}).passthrough();

// PUT reemplaza cabecera y líneas por igual: una cotización en borrador o enviada se
// reescribe entera (plan.md). El asesor no se reasigna al editar.
const updateQuoteSchema = createQuoteSchema.omit({ asesorId: true });

const respondSchema = z.object({ accepted: z.boolean() });

// "Enviar": `viaEmail: true` manda el PDF al correo del cliente; sin él (o `false`) solo cambia el
// estado. Un correo a un cliente no se deshace, así que nunca es lo que pasa por omisión. El cuerpo
// entero es opcional: un POST sin cuerpo es "por otro medio".
const sendQuoteSchema = z.object({ viaEmail: z.boolean().optional() }).optional();


// `.passthrough()`: `page`/`perPage`/`sortBy`/`sortOrder` los valida `paginate`,
// no este esquema (ver middleware/validate.js).
// Spec 051: la búsqueda tiene el mismo tope que el campo del navegador, y el vencimiento se filtra por
// días `AAAA-MM-DD` escritos (sin hora: `fecha_vencimiento` guarda solo el día).
const listQuotesQuerySchema = z.object({
  status: z.enum(['borrador', 'enviada', 'aceptada', 'rechazada']).optional(),
  search: z.string().trim().max(100, 'La búsqueda no puede pasar de 100 caracteres').optional(),
  expiresFrom: dayOnly,
  expiresTo: dayOnly,
}).passthrough().refine(
  q => !q.expiresFrom || !q.expiresTo || q.expiresFrom <= q.expiresTo,
  { message: 'La fecha inicial no puede ser posterior a la final', path: ['expiresFrom'] }
);

module.exports = { createQuoteSchema, updateQuoteSchema, respondSchema, sendQuoteSchema, listQuotesQuerySchema };
