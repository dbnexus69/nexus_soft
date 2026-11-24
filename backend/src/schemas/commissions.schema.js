const { z } = require('zod');
const {
  numeroDocumentoOpcional, tipoDocumentoPorTexto, idTipoDocumento, telefono, tipoYNumeroJuntos, avatar,
} = require('./personaCampos');

const createAgentSchema = z.object({
  name: z.string({ required_error: 'Nombre es requerido' }),
  type: z.string().nullable().optional(),
  docTypeId: idTipoDocumento,
  docType: tipoDocumentoPorTexto,
  docNumber: numeroDocumentoOpcional,
  phone: telefono,
  email: z.string().email('Email inválido').nullable().optional().or(z.literal('')),
  paymentThreshold: z.coerce.number({ invalid_type_error: 'El mínimo para retirar es un número' }).min(0, 'El mínimo para retirar no puede ser negativo').optional(),
  status: z.string().optional(),
  avatar,
  banco: z.string().nullable().optional(),
  tipoCuenta: z.string().nullable().optional(),
  numeroCuenta: z.string().nullable().optional()
}).superRefine(tipoYNumeroJuntos); // el nombre no se restringe a letras: un comisionista puede ser una empresa

const updateAgentSchema = z.object({
  name: z.string().optional(),
  type: z.string().optional(),
  docTypeId: idTipoDocumento,
  docType: tipoDocumentoPorTexto,
  docNumber: numeroDocumentoOpcional,
  phone: telefono,
  email: z.string().email('Email inválido').nullable().optional().or(z.literal('')),
  paymentThreshold: z.coerce.number({ invalid_type_error: 'El mínimo para retirar es un número' }).min(0, 'El mínimo para retirar no puede ser negativo').optional(),
  status: z.string().optional(),
  avatar,
  banco: z.string().nullable().optional(),
  tipoCuenta: z.string().nullable().optional(),
  numeroCuenta: z.string().nullable().optional()
}).superRefine(tipoYNumeroJuntos);

const createSettlementSchema = z.object({
  agentId: z.number({ required_error: 'ID de agente es requerido' }),
  // Lo calcula el servidor con las ventas pendientes. Si llega, es la cifra que
  // vio el operador y debe coincidir (si no, 409).
  amount: z.number().optional(),
  date: z.string().optional(),
  // Id del medio de la agencia del que sale el pago (`tarjetas_agencia`). Obligatorio: hay que saber
  // siempre de dónde salió el dinero. Las liquidaciones anteriores pueden no tenerlo.
  paymentSourceId: z.union([
    // Hasta nueve cifras: un id mayor no cabe en el `INTEGER` de la columna y Prisma daría un 500.
    z.number().int('Elige el medio de pago').positive('Elige el medio de pago').max(999999999, 'Elige el medio de pago'),
    z.string().trim().regex(/^[1-9]\d{0,8}$/, 'Elige el medio de pago'),
  ], { errorMap: () => ({ message: 'Elige el medio de pago' }) }),
  // La clave anterior traía un id de `metodos_pago`. Una pestaña con el frontend
  // viejo lo seguiría mandando, y ese id podría coincidir con el de un medio de
  // la misma agencia: mejor un 422 que un pago registrado con el medio equivocado.
  paymentMethod: z.undefined({
    invalid_type_error: 'La pantalla de liquidación está desactualizada. Recarga la página y elige el medio de pago.',
  }),
  reference: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  salesIds: z.array(z.number()).optional()
});

module.exports = {
  createAgentSchema,
  updateAgentSchema,
  createSettlementSchema
};
