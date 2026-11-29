const { z } = require('zod');
const {
  normalizarDocumento, normalizarNombre, mensajeNombre, mensajeTelefono, mensajeNacimiento,
} = require('../utils/datosPersona');

// Los campos de una persona, con sus reglas (utils/datosPersona.js), para los esquemas
// de clientes, usuarios, comisionistas y responsables. Aquí solo se cablean.

const validar = (mensaje) => (valor, ctx) => {
  const m = mensaje(valor);
  if (m) ctx.addIssue({ code: z.ZodIssueCode.custom, message: m });
};

// El formulario manda '' o null para "no puesto".
const vacioAUndefined = (v) => (v === '' || v === null ? undefined : v);

const nombre = z
  .string({ required_error: 'Obligatorio', invalid_type_error: 'Obligatorio' })
  .transform(normalizarNombre)
  .superRefine(validar(mensajeNombre));

// Un número de solo espacios queda vacío al normalizarlo: no es un documento (spec 046).
const numeroDocumento = z
  .string({ required_error: 'El número de documento es obligatorio', invalid_type_error: 'El número de documento es obligatorio' })
  .transform(normalizarDocumento)
  .refine((v) => v !== '', 'El número de documento es obligatorio');

// Opcional: vacío o de solo espacios es «no puesto».
const blankToUndefined = (v) => (v === null || (typeof v === 'string' && !v.trim()) ? undefined : v);
const numeroDocumentoOpcional = z.preprocess(blankToUndefined, numeroDocumento.optional());

// La abreviatura o el nombre del tipo, de las rutas anteriores a `docTypeId`.
// Recortado antes de mirar si está vacío: un tipo de solo espacios es "sin tipo", no un tipo.
const tipoDocumentoPorTexto = z.preprocess(
  (v) => (typeof v === 'string' ? v.trim() || undefined : vacioAUndefined(v)),
  z.string().optional(),
);

// El id del tipo de documento (`tipos_documento.id`); llega como número o como texto del <select>.
const idTipoDocumento = z.preprocess(
  (v) => (v === '' || v === null ? undefined : v),
  z.coerce.number({ invalid_type_error: 'Seleccione el tipo de documento' }).int('Seleccione el tipo de documento').positive('Seleccione el tipo de documento').optional(),
);

const email = z.preprocess(vacioAUndefined, z.string().trim().toLowerCase().max(180, 'Máximo 180 caracteres').email('Email inválido').optional());
const telefono = z.preprocess(vacioAUndefined, z.string().trim().superRefine(validar(mensajeTelefono)).optional());
// La fecha entera, no solo su comienzo (spec 046): `mensajeNacimiento` mira el prefijo `AAAA-MM-DD`, así que
// «1990-05-20xyz» pasaba y llegaba a Prisma como Invalid Date. Vale el día o el instante ISO completo, que es lo
// que devuelve la API y reenvía el formulario al editar.
const FULL_DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/;
const isFullDate = (v) => FULL_DATE.test(v) && !Number.isNaN(new Date(v).getTime());
const birthDateRule = z.string().superRefine((v, ctx) => {
  const m = mensajeNacimiento(v) || (isFullDate(v) ? null : 'Fecha inválida');
  if (m) ctx.addIssue({ code: z.ZodIssueCode.custom, message: m });
});
const nacimiento = z.preprocess(vacioAUndefined, birthDateRule.optional());

// Al editar (spec 046): un opcional vacío borra el dato (`null`); el campo que no viene no se toca (`undefined`).
// Al crear se sigue usando la versión de arriba, donde el vacío es «no puesto».
const emptyToNull = (v) => (v === '' ? null : v);
const clearableEmail = z.preprocess(emptyToNull, z.string().trim().toLowerCase().max(180, 'Máximo 180 caracteres').email('Email inválido').nullable().optional());
const clearablePhone = z.preprocess(emptyToNull, z.string().trim().superRefine(validar(mensajeTelefono)).nullable().optional());
const clearableBirthDate = z.preprocess(emptyToNull, birthDateRule.nullable().optional());

/** El tipo y el número se juzgan juntos: el número solo vale para un tipo. Basta con que venga `docTypeId` o `docType`. */
function tipoYNumeroJuntos(d, ctx) {
  const hayTipo = d.docType !== undefined || d.docTypeId !== undefined;
  const hayNumero = d.docNumber !== undefined;
  if (hayTipo === hayNumero) return;
  ctx.addIssue({
    code: z.ZodIssueCode.custom,
    path: [hayTipo ? 'docNumber' : 'docTypeId'],
    message: 'El tipo y el número de documento se envían juntos',
  });
}

/**
 * Avatar (spec 036): una URL del selector de la pantalla (`AvatarPicker.tsx`, hoy de api.dicebear.com), acotada.
 * Antes era cualquier texto sin largo: cabía hasta el tope de 5 MB del JSON y viajaba en cada listado.
 */
const ORIGEN_AVATARES = 'api.dicebear.com';
const avatar = z.string().trim().max(300, 'El avatar es demasiado largo')
  .url('El avatar tiene que ser una URL')
  .refine((u) => { try { return new URL(u).hostname === ORIGEN_AVATARES; } catch { return false; } },
    'El avatar tiene que ser uno del selector')
  .nullable().optional();

/**
 * La dirección de una persona (2026-11-29; `personas.direccion`): opcional y texto libre, recortada, de hasta
 * 200 caracteres, sin saltos de línea ni caracteres de control. La piden clientes y deudores. Al crear, vacía es
 * «no puesta»; al editar, vacía llega como `null` y se borra (spec 046).
 */
const MAX_DIRECCION = 200;
const textoDeDireccion = z.string({ invalid_type_error: 'La dirección tiene que ser texto' })
  .trim()
  .max(MAX_DIRECCION, `Máximo ${MAX_DIRECCION} caracteres`)
  .refine((v) => !/[\u0000-\u001f\u007f]/.test(v), 'La dirección no puede llevar saltos de línea ni caracteres especiales');
const direccion = z.preprocess(vacioAUndefined, textoDeDireccion.optional());
const clearableDireccion = z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? null : v), textoDeDireccion.nullable().optional());

module.exports = {
  validar, vacioAUndefined, nombre, numeroDocumento, numeroDocumentoOpcional, tipoDocumentoPorTexto, idTipoDocumento, email, telefono,
  nacimiento, tipoYNumeroJuntos, avatar, clearableEmail, clearablePhone, clearableBirthDate, direccion, clearableDireccion,
};
