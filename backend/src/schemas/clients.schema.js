const { z } = require('zod');
const {
  mensajeDocumento,
  normalizarNombre, mensajeNombre,
  mensajeTelefono,
} = require('../utils/datosPersona');
const {
  idTipoDocumento, tipoDocumentoPorTexto, avatar, numeroDocumento, nacimiento, clearableEmail, clearablePhone, clearableBirthDate,
} = require('./personaCampos');
const { normalizarDestinos, MAX_LARGO } = require('../utils/destinos');

// Las reglas viven en utils/datosPersona.js; aquí solo se cablean. El servicio recibe `req.validatedBody`, ya normalizado.

const validar = (mensaje) => (valor, ctx) => {
  const m = mensaje(valor);
  if (m) ctx.addIssue({ code: z.ZodIssueCode.custom, message: m });
};

// El formulario manda '' o null para "no puesto".
const vacioAUndefined = (v) => (v === '' || v === null ? undefined : v);

// La dirección (2026-11-29): opcional y texto libre, recortada y de hasta 200 caracteres, sin saltos de línea ni
// caracteres de control. Al crear, vacía es «no puesta»; al editar, vacía llega como `null` y se borra (spec 046).
const MAX_DIRECCION = 200;
const textoDeDireccion = z.string({ invalid_type_error: 'La dirección tiene que ser texto' })
  .trim()
  .max(MAX_DIRECCION, `Máximo ${MAX_DIRECCION} caracteres`)
  .refine((v) => !/[\u0000-\u001f\u007f]/.test(v), 'La dirección no puede llevar saltos de línea ni caracteres especiales');
const direccion = z.preprocess(vacioAUndefined, textoDeDireccion.optional());
const clearableDireccion = z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), textoDeDireccion.nullable().optional());

const nombre = z
  .string({ required_error: 'Obligatorio', invalid_type_error: 'Obligatorio' })
  .transform(normalizarNombre)
  .superRefine(validar(mensajeNombre));

const campos = {
  firstName: nombre,
  lastName: nombre,
  // El contrato es `docTypeId` (el id de `tipos_documento`); `docType` (abreviatura o nombre) sigue valiendo.
  docTypeId: idTipoDocumento,
  docType: tipoDocumentoPorTexto,
  docNumber: numeroDocumento,
  email: z.preprocess(vacioAUndefined, z.string().trim().toLowerCase().max(180, 'Máximo 180 caracteres').email('Email inválido').optional()),
  phone: z.preprocess(vacioAUndefined, z.string().trim().superRefine(validar(mensajeTelefono)).optional()),
  birthDate: nacimiento,
  address: direccion,
  avatar,
  // Destinos de preferencia (spec 017), del más viejo al más nuevo: el último es el
  // reciente. Sale ya normalizado (recortado, sin repetidos); en PUT reemplaza la lista.
  destinations: z.array(z.string({ invalid_type_error: 'Debe ser texto' })).transform((lista, ctx) => {
    const { destinos, errores } = normalizarDestinos(lista);
    for (const e of errores) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: e.field === '' ? [] : [Number(e.field)], message: e.message });
    }
    return destinos;
  }).optional(),
};

// El número solo se puede juzgar sabiendo el tipo: por eso viajan juntos.
// Con el tipo por id, la regla del número la aplica el servicio (necesita la base para saber la abreviatura).
function tipoYNumeroJuntos(d, ctx) {
  const hayTipo = d.docType !== undefined || d.docTypeId !== undefined;
  const hayNumero = d.docNumber !== undefined;
  if (!hayTipo && !hayNumero) return;
  if (hayTipo !== hayNumero) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [hayTipo ? 'docNumber' : 'docTypeId'],
      message: 'El tipo y el número de documento se envían juntos',
    });
    return;
  }
  if (d.docTypeId === undefined) {
    const m = mensajeDocumento(d.docType, d.docNumber);
    if (m) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['docNumber'], message: m });
  }
}

// Un cliente nuevo lleva siempre documento: si falta el tipo, el número o los dos, se dice cada uno.
function conDocumento(d, ctx) {
  let falta = false;
  if (d.docNumber === undefined) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['docNumber'], message: 'El número de documento es obligatorio' });
    falta = true;
  }
  if (d.docType === undefined && d.docTypeId === undefined) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['docTypeId'], message: 'Seleccione el tipo de documento' });
    falta = true;
  }
  if (!falta) tipoYNumeroJuntos(d, ctx);
}

const createClientSchema = z.object({ ...campos, docNumber: numeroDocumento.optional() }).superRefine(conDocumento);

// Al editar, correo, teléfono y nacimiento vacíos se borran (spec 046); el documento sigue siendo obligatorio.
const updateClientSchema = z.object({ ...campos, email: clearableEmail, phone: clearablePhone, birthDate: clearableBirthDate, address: clearableDireccion })
  .partial().superRefine(tipoYNumeroJuntos);

// Activar o desactivar: el estado que se quiere, no «lo contrario de lo que haya». Con el estado, confirmar
// «Desactivar» nunca activa a un cliente que otra persona ya desactivó. Sin cuerpo sigue invirtiendo, como antes.
const statusClientSchema = z.object({ status: z.enum(['active', 'inactive']).optional() }).strict();

// `destination` filtra por el destino reciente; con `destinationAll=true`, por
// cualquiera de los del cliente (spec 017). El resto de la query lo valida `paginate`.
const textoDeDestino = z.string().trim().max(MAX_LARGO, `Máximo ${MAX_LARGO} caracteres`).optional();
const listClientsQuerySchema = z.object({
  destination: textoDeDestino,
  destinationAll: z.enum(['true', 'false']).optional(),
}).passthrough();
const destinationsQuerySchema = z.object({ search: textoDeDestino }).passthrough();

module.exports = {
  statusClientSchema,
  createClientSchema,
  updateClientSchema,
  listClientsQuerySchema,
  destinationsQuerySchema,
};
