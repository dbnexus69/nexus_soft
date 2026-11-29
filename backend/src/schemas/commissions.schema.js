const { z } = require('zod');
const {
  numeroDocumentoOpcional, tipoDocumentoPorTexto, idTipoDocumento, telefono, tipoYNumeroJuntos, avatar,
  email, clearableEmail, clearablePhone,
} = require('./personaCampos');
const { dateRangeSchema, idQuery } = require('./common.schema');

// El nombre o la razón social: no se restringe a letras, porque un comisionista puede ser una empresa.
// El tope es el del formulario (`AgentForm.tsx`).
const nombreDelComisionista = z
  .string({ required_error: 'El nombre es obligatorio', invalid_type_error: 'El nombre es obligatorio' })
  .trim()
  .min(1, 'El nombre es obligatorio')
  .max(160, 'Máximo 160 caracteres');

// Un texto libre y opcional (categoría, datos bancarios): vacío es `null`, así al editar se borra.
const textoOpcional = (max) => z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
  z.string({ invalid_type_error: 'Tiene que ser texto' }).trim().max(max, `Máximo ${max} caracteres`).nullable().optional(),
);

// La columna es el enum `AgentStatus`: otro valor llegaba a Prisma y respondía 500.
const estado = z.enum(['Activo', 'Inactivo'], { errorMap: () => ({ message: 'El estado es Activo o Inactivo' }) }).optional();

const minimoParaRetirar = z.coerce
  .number({ invalid_type_error: 'El mínimo para retirar es un número' })
  .min(0, 'El mínimo para retirar no puede ser negativo')
  .optional();

// Los campos que comparten crear y editar. Teléfono y correo siguen las reglas de las personas; al editar,
// vaciarlos los borra (spec 046), al crear vacío es «no puesto».
const camposComunes = {
  type: textoOpcional(50),
  docTypeId: idTipoDocumento,
  docType: tipoDocumentoPorTexto,
  docNumber: numeroDocumentoOpcional,
  paymentThreshold: minimoParaRetirar,
  status: estado,
  avatar,
  banco: textoOpcional(100),
  tipoCuenta: textoOpcional(30),
  // Solo dígitos y hasta 20, como el formulario: la cuenta se copia a mano para transferir (Nequi y Daviplata son el celular).
  numeroCuenta: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string({ invalid_type_error: 'Tiene que ser texto' }).trim()
      .regex(/^\d{1,20}$/, 'Solo números, hasta 20 dígitos').nullable().optional(),
  ),
};

const createAgentSchema = z.object({
  ...camposComunes,
  name: nombreDelComisionista,
  phone: telefono,
  email,
}).superRefine(tipoYNumeroJuntos);

const updateAgentSchema = z.object({
  ...camposComunes,
  name: nombreDelComisionista.optional(),
  phone: clearablePhone,
  email: clearableEmail,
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

// `GET /commissions/settlements`: el rango de fechas de siempre y el comisionista (el panel de su detalle).
// Un `.and()` no sirve: el lado de `passthrough` conserva `agentId: ''` y el otro lo vuelve `undefined`, y zod no
// sabe unirlos.
const listSettlementsQuerySchema = dateRangeSchema.superRefine((q, ctx) => {
  const agentId = idQuery.safeParse(q.agentId);
  if (!agentId.success) agentId.error.issues.forEach(issue => ctx.addIssue({ ...issue, path: ['agentId'] }));
});

module.exports = {
  createAgentSchema,
  updateAgentSchema,
  createSettlementSchema,
  listSettlementsQuerySchema
};
