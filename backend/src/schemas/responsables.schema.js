const { z } = require('zod');
const {
  nombre, numeroDocumentoOpcional, tipoDocumentoPorTexto, idTipoDocumento, telefono, email, nacimiento, tipoYNumeroJuntos,
  clearableEmail, clearablePhone,
} = require('./personaCampos');

// El contrato del tipo de documento es `docTypeId` (el id de `tipos_documento`); `docType` sigue
// aceptando la abreviatura o el nombre de antes. Las reglas de personas, en ./personaCampos.
// Documento, teléfono y correo son opcionales. Al crear, vacío es «no puesto»; al editar, el correo y el
// teléfono vacíos llegan como `null` y se borran (spec 046, igual que clientes y usuarios). El documento
// vacío al editar no se toca: la persona es compartida (spec 024) y otro rol puede necesitarlo.
const campos = {
  docTypeId: idTipoDocumento,
  docType: tipoDocumentoPorTexto,
  docNumber: numeroDocumentoOpcional,
  phone: telefono,
  email,
  birth_date: nacimiento,
};

const createResponsableSchema = z.object({
  firstName: nombre,
  lastName: nombre,
  ...campos,
}).superRefine(tipoYNumeroJuntos);

const updateResponsableSchema = z.object({
  firstName: nombre.optional(),
  lastName: nombre.optional(),
  ...campos,
  email: clearableEmail,
  phone: clearablePhone,
  status: z.enum(['active', 'inactive']).optional()
}).superRefine(tipoYNumeroJuntos);

// Activar o desactivar (spec 033): solo el estado, nada de la persona.
const statusResponsableSchema = z.object({ status: z.enum(['active', 'inactive']) }).strict();

module.exports = {
  createResponsableSchema,
  updateResponsableSchema,
  statusResponsableSchema
};
