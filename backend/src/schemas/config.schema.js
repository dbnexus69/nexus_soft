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

// Con su mensaje en español también cuando el campo no llega o no es texto: si no, Zod responde «Required».
const text = (max = 255) => z.string({ invalid_type_error: 'Escribe un texto' }).trim().max(max, `Hasta ${max} caracteres`);
const opcional = (max = 255) => text(max).nullable().optional();
const requiredText = (max, message) =>
  z.string({ required_error: message, invalid_type_error: message }).trim().min(1, message).max(max, `Hasta ${max} caracteres`);
const requiredName = requiredText(160, 'El nombre es obligatorio');
/** Id de una relación: llega como número o como cadena según el formulario. */
const idRel = z.union([z.coerce.number().int().positive(), z.literal('')]).nullable().optional();

/** Entero de 0 a `max`, opcional; un vacío del formulario llega como `undefined` o `null`. */
const cantidad = (max, message) =>
  z.number({ invalid_type_error: message }).int(message).min(0, message).max(max, message).nullable().optional();
const dinero = z.number({ invalid_type_error: 'Escribe un valor en pesos' })
  .min(0, 'No puede ser negativo').max(10000000000, 'El valor es demasiado alto').nullable().optional();
/** Un valor de la lista, o vacío (sin elegir). */
const vacioOEnum = (valores, message) =>
  z.enum([...valores, ''], { errorMap: () => ({ message }) }).nullable().optional();
// Los de los enums `TipoHotel` y `RegimenAlimenticio` de la base (`hotel_turistico` es antiguo: el
// formulario no lo ofrece, pero un paquete que lo tenga se tiene que poder volver a guardar).
const TIPOS_DE_HOTEL = ['hotel', 'hotel_turistico', 'resort', 'boutique', 'apartamento', 'hostal', 'fincas'];
const REGIMENES = ['solo_desayuno', 'media_pension', 'todo_incluido', 'full', 'sin_alimentacion'];
/** Un tramo de la plantilla de un paquete. 8 caracteres de número, lo que copia la venta (`PlanForm.tsx`). */
const tramoDePaquete = z.object({
  origin: opcional(60),
  destination: opcional(60),
  flightNumber: z.string().trim().max(8, 'Hasta 8 caracteres').nullable().optional(),
}).passthrough();

const COBERTURA = z.enum(['Nacional', 'Internacional', 'Ambos']);
const ESTADO = z.enum(['Activo', 'Inactivo']);
const PICK_AIRLINE = 'Elige la aerolínea de la lista';
const PICK_BAGGAGE_PLAN = 'Elige un plan de equipaje de la lista';
/** Tipos de medio de pago de la agencia (`PaymentSourceType`). Los usan el formulario y el filtro. */
const TIPOS_DE_MEDIO = ['credit_card', 'debit_card', 'bank_account', 'cash', 'other'];
/**
 * Tipos de proveedor: la lista cerrada del formulario y del filtro (`frontend/src/utils/supplierTypes.ts`; un tipo
 * nuevo va en los dos lados). El campo (`proveedores.tipo`) sigue siendo texto libre, así que una fila vieja puede
 * traer otra cosa: se usa solo para el filtro del listado (`?type=`), no para validar al crear o editar.
 */
const SUPPLIER_TYPES = ['Hotel', 'Operador', 'Operador Internacional', 'Aerolinea', 'Consolidadores', 'Asistencia de viajes'];

/**
 * Spec 067: si cada pieza va incluida, con costo o no incluida. Al editar se acepta sin estado (`null`), porque
 * las políticas anteriores a la spec no lo tienen; al crear es obligatorio (`ESQUEMAS_ALTA`).
 */
const BAGGAGE_ALLOWANCES = ['included', 'extra_cost', 'not_included'];
const PICK_ALLOWANCE = 'Elige si va incluido, con costo o no incluido';
const allowance = z.enum(BAGGAGE_ALLOWANCES, { errorMap: () => ({ message: PICK_ALLOWANCE }) });
const BAGGAGE = z.object({
  airlineId: z.coerce.number({ invalid_type_error: PICK_AIRLINE, required_error: PICK_AIRLINE })
    .int(PICK_AIRLINE).positive(PICK_AIRLINE),
  fareType: requiredText(120, 'El tipo de tarifa es obligatorio'),
  personalItem: opcional(120),
  carryOn: opcional(120),
  checkedBag: opcional(120),
  personalItemStatus: allowance.nullable().optional(),
  carryOnStatus: allowance.nullable().optional(),
  checkedBagStatus: allowance.nullable().optional(),
  notes: opcional(1000),
}).passthrough();

const ESQUEMAS = {
  // Medio de pago de la agencia (docs/designs/medios-de-pago-de-la-agencia.md).
  // Ya no lleva forma de pago: el tipo la sustituye.
  'cards': z.object({
    name: requiredName,
    type: z.enum(TIPOS_DE_MEDIO, {
      errorMap: () => ({ message: 'Elige el tipo de medio' }),
    }),
    // Opcionales: una cuenta o la caja pueden no tenerlos. Vacío es «sin dígitos»,
    // no un error: el campo escrito y luego borrado llega como ''.
    lastFourDigits: z.union([z.literal(''), text(4).regex(/^\d{4}$/, 'Son los cuatro últimos dígitos')]).nullable().optional(),
    description: opcional(500),
    status: ESTADO.optional(),
  }).passthrough(),

  'payment-methods': z.object({ name: requiredName }).passthrough(),

  'document-types': z.object({
    name: requiredName,
    abbreviation: requiredText(10, 'La abreviatura es obligatoria'),
  }).passthrough(),

  'airlines': z.object({
    name: requiredName,
    code: text(3).regex(/^[A-Za-z0-9]{2,3}$/, 'El código IATA son 2 o 3 caracteres').nullable().optional(),
    type: COBERTURA.optional(),
    website: opcional(300),
  }).passthrough(),

  'suppliers': z.object({
    name: requiredName,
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
    name: requiredName,
    // `codigo_iata` es único y NO acepta null en la base, así que aquí es
    // obligatorio: sin él la creación fallaba con un error de Prisma.
    abbreviation: requiredText(4, 'El código IATA son 3 letras').min(3, 'El código IATA son 3 letras'),
    city: opcional(120),
    country: opcional(120),
    type: COBERTURA.optional(),
    status: ESTADO.optional(),
  }).passthrough(),

  // La aerolínea va por id, nunca por nombre: el nombre no es único en el catálogo y uno repetido
  // atribuía la política a cualquiera de las dos. `config.service.js` comprueba que el id exista.
  'baggage': BAGGAGE,

  // Spec 060: `origin` decide si el resto del detalle se llena a mano (`own`, como siempre) o viene de
  // un documento de proveedor (`supplier`) — el documento es opcional, se puede subir después.
  // Sin `default`: `config.service.js` ya trata la ausencia como `own`, y un valor por defecto aquí
  // pasaría a `own` un paquete de proveedor en una edición parcial.
  //
  // Lo de dentro del paquete se valida aquí, con su campo, en vez de llegar tal cual a Prisma: un texto
  // donde va un número era un 500 y un negativo se guardaba. Cada objeto conserva sus claves no
  // declaradas (`passthrough`), porque el formulario reenvía el paquete completo que leyó.
  'packages': z.object({
    name: requiredName,
    destination: requiredText(160, 'El destino es obligatorio'),
    origin: z.enum(['own', 'supplier']).optional(),
    documentId: idRel,
    nights: cantidad(365, 'Escribe las noches, de 0 a 365'),
    includedServices: opcional(4000),
    notIncluded: opcional(4000),
    accommodation: z.object({
      hotel: opcional(160),
      supplier: opcional(160),
      hotelType: vacioOEnum(TIPOS_DE_HOTEL, 'Elige un tipo de hotel de la lista'),
      mealPlan: vacioOEnum(REGIMENES, 'Elige un régimen de la lista'),
    }).passthrough().nullable().optional(),
    flight: z.object({
      // Aéreo: `airlineId`, del catálogo. Terrestre: `airline`, la empresa de transporte en texto libre.
      airline: opcional(160),
      airlineId: z.union([z.coerce.number().int(PICK_AIRLINE).positive(PICK_AIRLINE), z.literal('')], {
        errorMap: () => ({ message: PICK_AIRLINE }),
      }).nullable().optional(),
      transportType: z.enum(['Aereo', 'Terrestre'], { errorMap: () => ({ message: 'Elige aéreo o terrestre' }) }).nullable().optional(),
      // Por id: el texto "<aerolínea> - <tarifa>" se quedaba viejo al renombrar o borrar el plan.
      baggagePlanId: z.union([z.coerce.number().int(PICK_BAGGAGE_PLAN).positive(PICK_BAGGAGE_PLAN), z.literal('')], {
        errorMap: () => ({ message: PICK_BAGGAGE_PLAN }),
      }).nullable().optional(),
      legs: z.array(tramoDePaquete).max(10, 'Hasta 10 tramos de ida').nullable().optional(),
      returnLeg: tramoDePaquete.nullable().optional(),
    }).passthrough().nullable().optional(),
    rates: z.object({
      supplierCost: dinero,
      ta: dinero,
      incluyeIva: z.boolean().optional(),
    }).passthrough().nullable().optional(),
    medicalAssistance: z.object({
      amountUsd: cantidad(10000000, 'Escribe la cobertura en dólares, sin decimales'),
      coverageDays: cantidad(365, 'Escribe los días, de 0 a 365'),
    }).passthrough().nullable().optional(),
  }).passthrough().superRefine((d, ctx) => {
    if (d.origin === 'supplier') return;
    // Las noches viven en la fila del hotel y los días en la de la asistencia: sin hotel o sin monto se
    // perdían al guardar sin avisar.
    if (d.nights > 0 && !d.accommodation?.hotel?.trim()) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['accommodation', 'hotel'], message: 'Escribe el hotel: las noches se guardan con él' });
    }
    if (d.medicalAssistance?.coverageDays > 0 && !(d.medicalAssistance?.amountUsd > 0)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['medicalAssistance', 'amountUsd'], message: 'Escribe la cobertura: los días se guardan con ella' });
    }
  }),
};

/** Al crear, lo mismo que `ESQUEMAS` salvo lo que solo es obligatorio en un alta. */
const ESQUEMAS_ALTA = {
  ...ESQUEMAS,
  'baggage': BAGGAGE.extend({
    personalItemStatus: allowance,
    carryOnStatus: allowance,
    checkedBagStatus: allowance,
  }),
};

module.exports = { ESQUEMAS, ESQUEMAS_ALTA, TIPOS_DE_MEDIO, SUPPLIER_TYPES };
