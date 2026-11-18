const { z } = require('zod');
const { contrasena } = require('./contrasena');
const {
  nombre, numeroDocumentoOpcional, tipoDocumentoPorTexto, idTipoDocumento, telefono, nacimiento, tipoYNumeroJuntos, avatar,
  clearablePhone, clearableBirthDate,
} = require('./personaCampos');

// Un usuario nuevo lleva siempre documento (spec 046), como un cliente: si falta el tipo, el número o los dos, se dice cada uno.
function requireDocument(d, ctx) {
  const missingNumber = d.docNumber === undefined;
  const missingType = d.docType === undefined && d.docTypeId === undefined;
  if (missingNumber) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['docNumber'], message: 'El número de documento es obligatorio' });
  if (missingType) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['docTypeId'], message: 'Seleccione el tipo de documento' });
  if (!missingNumber && !missingType) tipoYNumeroJuntos(d, ctx);
}

const createUserSchema = z.object({
  name: z.string().optional(),
  firstName: nombre.optional(),
  lastName: nombre.optional(),
  // En minúsculas, como lo busca el login (`app_identidad_por_correo`): con mayúsculas la cuenta no podía entrar.
  email: z.string({ required_error: 'Email es requerido' }).trim().toLowerCase().email('Email inválido'),
  password: contrasena,
  role: z.string({ required_error: 'Rol es requerido' }),
  phone: telefono,
  docTypeId: idTipoDocumento,
  docType: tipoDocumentoPorTexto,
  docNumber: numeroDocumentoOpcional,
  birth_date: nacimiento,
  birthDate: nacimiento, // el que lee el servicio; birth_date queda por compatibilidad
  avatar,
  status: z.enum(['active', 'inactive']).optional()
}).superRefine(requireDocument);

const updateUserSchema = z.object({
  name: z.string().optional(),
  firstName: nombre.optional(),
  lastName: nombre.optional(),
  email: z.string().trim().toLowerCase().email('Email inválido').optional(),
  password: contrasena.optional(),
  role: z.string().optional(),
  // Al editar, teléfono y nacimiento vacíos se borran (spec 046).
  phone: clearablePhone,
  docTypeId: idTipoDocumento,
  docType: tipoDocumentoPorTexto,
  docNumber: numeroDocumentoOpcional,
  birth_date: clearableBirthDate,
  birthDate: clearableBirthDate, // el que lee el servicio; birth_date queda por compatibilidad
  avatar,
  status: z.enum(['active', 'inactive']).optional()
}).superRefine(tipoYNumeroJuntos);

module.exports = {
  createUserSchema,
  updateUserSchema
};
