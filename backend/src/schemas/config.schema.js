const { z } = require('zod');
const { idTipoDocumento, numeroDocumentoOpcional, tipoYNumeroJuntos } = require('./personaCampos');

/**
 * Validación de los catálogos de Gestión Interna.
 *
 * Antes no había ninguna: `POST /config/:section` aceptaba cualquier cuerpo y
 * el `reverseTransform` hacía `d.name || 'Sin nombre'`, así que un cuerpo vacío
 * CREABA un registro llamado "Sin nombre" en vez de responder 422. El catálogo
 * se llenaba de basura sin que nadie se enterara.
 *
 * Cada sección declara su esquema. Los campos que el frontend ya envía se
 * aceptan tal cual; lo que se añade es que el nombre sea obligatorio y que las
 * claves ajenas se puedan pasar por id además de por nombre.
 */

const texto = (max = 255) => z.string().trim().max(max);
const opcional = (max = 255) => texto(max).nullable().optional();
const nombre = texto(160).min(1, 'El nombre es obligatorio');
// Un importe del catálogo: un número o una cadena numérica decimal, no negativo. Vacío (`null`, `''`, o un `NaN` que el
// navegador manda como `null`) es «no puesto». Sin `z.coerce`: convertía `true`, `false`, `[]` y `[123]` en números.
const NUMERO_EN_TEXTO = /^-?\d+(\.\d+)?$/;
const importe = z.preprocess(
  (v) => {
    if (typeof v !== 'string') return v;
    const t = v.trim();
    if (t === '') return null;
    return NUMERO_EN_TEXTO.test(t) ? Number(t) : v;
  },
  z.number({ invalid_type_error: 'Debe ser un número' }).finite('Debe ser un número').min(0, 'No puede ser negativo').nullable(),
).optional();
/** Id de una relación: llega como número o como cadena según el formulario. */
const idRel = z.union([z.coerce.number().int().positive(), z.literal('')]).nullable().optional();

const COBERTURA = z.enum(['Nacional', 'Internacional', 'Ambos']);
const ESTADO = z.enum(['Activo', 'Inactivo']);
/** Tipos de medio de pago de la agencia (`PaymentSourceType`). Los usan el formulario y el filtro. */
const TIPOS_DE_MEDIO = ['credit_card', 'debit_card', 'bank_account', 'cash', 'other'];

const ESQUEMAS = {
  // Medio de pago de la agencia (docs/designs/medios-de-pago-de-la-agencia.md).
  // Ya no lleva forma de pago: el tipo la sustituye.
  'cards': z.object({
    name: nombre,
    type: z.enum(TIPOS_DE_MEDIO, {
      errorMap: () => ({ message: 'Elige el tipo de medio' }),
    }),
    // Opcionales: una cuenta o la caja pueden no tenerlos. Vacío es «sin dígitos»,
    // no un error: el campo escrito y luego borrado llega como ''.
    lastFourDigits: z.union([z.literal(''), texto(4).regex(/^\d{4}$/, 'Son los cuatro últimos dígitos')]).nullable().optional(),
    description: opcional(500),
    status: ESTADO.optional(),
  }).passthrough(),

  'payment-methods': z.object({ name: nombre }).passthrough(),

  'document-types': z.object({
    name: nombre,
    abbreviation: texto(10).min(1, 'La abreviatura es obligatoria'),
  }).passthrough(),

  'airlines': z.object({
    name: nombre,
    code: texto(3).regex(/^[A-Za-z0-9]{2,3}$/, 'El código IATA son 2 o 3 caracteres').nullable().optional(),
    type: COBERTURA.optional(),
    website: opcional(300),
  }).passthrough(),

  'suppliers': z.object({
    name: nombre,
    type: opcional(80),
    email: z.string().trim().email('Correo inválido').max(160).nullable().optional().or(z.literal('')),
    phone: opcional(40),
    website: opcional(300),
    observations: opcional(1000),
    // Spec 037, fase 0: el NIT (u otro documento) con que se relaciona en el software contable.
    // Opcionales; la regla del número según el tipo la aplica `config.service.js` con `validarDocumento`.
    // `null` en los dos quita el documento al editar (vacío es "no lo toques").
    docTypeId: z.union([z.literal(null), idTipoDocumento]),
    docNumber: z.union([z.literal(null), numeroDocumentoOpcional]),
  }).passthrough().superRefine(tipoYNumeroJuntos),

  'airports': z.object({
    name: nombre,
    // `codigo_iata` es único y NO acepta null en la base, así que aquí es
    // obligatorio: sin él la creación fallaba con un error de Prisma.
    abbreviation: texto(4).min(3, 'El código IATA son 3 letras').max(4),
    city: opcional(120),
    country: opcional(120),
    type: COBERTURA.optional(),
    status: ESTADO.optional(),
  }).passthrough(),

  'baggage': z.object({
    airlineId: idRel,
    airlineName: opcional(160),
    fareType: texto(120).min(1, 'El tipo de tarifa es obligatorio'),
    personalItem: opcional(120),
    carryOn: opcional(120),
    checkedBag: opcional(120),
    notes: opcional(1000),
  }).passthrough()
    // `aerolinea_id` es obligatorio en la base y antes se caía a la aerolínea
    // número 1 cuando el nombre no casaba, atribuyendo la política a quien no
    // era. Ahora hay que decir de quién es, por id o por nombre.
    .refine(d => d.airlineId || d.airlineName, {
      message: 'Indica la aerolínea de la política',
      path: ['airlineName'],
    }),

  // Spec 060: `origin` decide si el detalle se llena a mano (`own`, como siempre) o viene de un documento de
  // proveedor (`supplier`); el documento es opcional y se puede subir después. Sin `origin` es propio al crear, y al
  // editar no cambia el origen.
  'packages': z.object({
    name: nombre,
    destination: texto(160).min(1, 'El destino es obligatorio'),
    origin: z.enum(['own', 'supplier'], { errorMap: () => ({ message: 'El origen es own o supplier' }) }).optional(),
    documentId: idRel,
    // El proveedor de uno por proveedor, por id: se guarda aunque no haya documento (2026-11-27).
    supplierId: idRel,
    // Los importes del catálogo (spec 065): la tarifa por persona de uno propio y el costo, la ganancia y el IVA de
    // uno por proveedor. Antes entraban sin validar: un negativo se guardaba y un texto llegaba a Prisma (500).
    rates: z.object({
      adult: importe, child: importe, supplierCost: importe, ta: importe,
      incluyeIva: z.boolean({ invalid_type_error: 'El IVA es sí o no' }).optional(),
    }).passthrough().nullable().optional(),
  }).passthrough(),
};

// Documentos de proveedor (spec 065): el proveedor va por id, y el nombre del documento es opcional (sin él, el del
// archivo). El cuerpo de la subida es multipart: `multer` lo deja en `req.body` como texto.
const supplierId = z.coerce.number({ invalid_type_error: 'El proveedor no es válido' })
  .int('El proveedor no es válido').positive('El proveedor no es válido');
const supplierDocumentsQuerySchema = z.object({ supplierId }).passthrough();
const supplierDocumentUploadSchema = z.object({ supplierId, name: texto(160).min(1).optional() });

module.exports = { ESQUEMAS, TIPOS_DE_MEDIO, supplierDocumentsQuerySchema, supplierDocumentUploadSchema };
