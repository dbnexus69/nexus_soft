const { z } = require('zod');
const { dayQuery, dayOnly, idQuery } = require('./common.schema');
const { diaDeColombia, fechaEnColombia, storedDay } = require('../utils/fechas');
// La misma regla de precio que usa la venta al guardar: si aquí se calculara
// aparte, la validación podría discrepar de lo que acaba en la base.
const { precioProducto } = require('../services/saleTotals');
const { productArrays: productArraysDe } = require('./productArrays');

// Los ids llegan del frontend como string o número según el formulario.
const id = z.union([z.string(), z.number()]).nullable().optional();
const idRequerido = (que) => z.union([z.string().min(1), z.number()], {
  errorMap: () => ({ message: `${que} es obligatorio` }),
});
const dinero = z.coerce.number().min(0, 'No puede ser negativo').optional();
/**
 * El vencimiento de un crédito: un día `AAAA-MM-DD` que exista, y no anterior a hoy en Bogotá, como en el asistente
 * y en el cobro. Antes valía cualquier texto: uno que no fuera fecha llegaba a Prisma como `Invalid Date`. Al editar,
 * `null` (o vacío) lo quita, y el servicio decide si la venta puede quedar sin él.
 *
 * Un instante con hora (`2027-12-31T00:00:00.000Z`), como lo aceptaba el contrato anterior, se reduce al día con que
 * se lee la columna (`storedDay`), así que se guarda y se enseña igual que antes.
 */
const aDiaGuardado = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v.trim()) && storedDay(v.trim())) || v;
const vencimientoCredito = z.preprocess(aDiaGuardado, z.union([z.null(), dayOnly])).refine(
  v => !v || v >= fechaEnColombia(new Date()),
  'La fecha de vencimiento no puede ser anterior a hoy',
);

// passthrough, igual que el schema de la venta: sin él Zod recorta las claves
// que no estén declaradas. El wizard envía `method` con el id del método de
// pago, y al no figurar aquí se perdía en silencio: el pago se guardaba sin
// método asociado.
// Spec 069: el reparto de un abono entre servicios, con la parte del proveedor y la de la agencia. Que sume el monto
// y quepa en cada servicio lo comprueba `services/paymentAllocations.js`, que conoce lo ya abonado.
const MAX_ALLOCATIONS = 200;
const allocationParts = {
  supplierAmount: z.coerce.number().min(0, 'No puede ser negativo').default(0),
  agencyAmount: z.coerce.number().min(0, 'No puede ser negativo').default(0),
};
// Al crear la venta las líneas aún no tienen id: se nombran por su lista del cuerpo y su posición.
const newSaleAllocationSchema = z.object({
  lineRef: z.object({
    field: z.string().regex(/^[a-zA-Z]+Data$/, 'Lista de servicios inválida'),
    index: z.number().int().min(0),
  }),
  ...allocationParts,
});
const allocationSchema = z.object({
  lineId: z.string().min(1, 'Falta el servicio'),
  ...allocationParts,
});

const paymentSchema = z.object({
  amount: z.coerce.number().positive('El monto debe ser mayor que cero'),
  allocations: z.array(newSaleAllocationSchema).max(MAX_ALLOCATIONS).optional(),
  method: id,
  methodId: id,
  methodName: z.string().nullable().optional(),
  reference: z.string().nullable().optional(),
  // Solo en una venta con fecha anterior (spec 047): el día del abono, entre la fecha de la venta y hoy.
  date: dayOnly,
}).passthrough();

// Cada producto se valida con el esquema de su categoría (dinero no negativo,
// forma de pasajeros y tramos, enums). Antes solo se comprobaba que fuese una
// lista: `z.array(z.any())` dejaba pasar un `ta` negativo y un tipo de hotel
// fuera del enum, que tumbaba el alta con un 500. Un error nombra el producto:
// `hotelData.0.hotelType`. Las claves salen del catálogo, así que añadir una
// categoría no obliga a tocar este archivo.
const productArrays = productArraysDe({ mensajeMax: 'Demasiados productos de este tipo en una venta' });

const baseSale = {
  quoteId: z.number().int().positive().optional(),
  // Spec 068: el borrador que se completa. La venta lo borra en su misma transacción.
  draftId: z.number().int().positive().optional(),
  // Spec 047: el día de la venta, si es anterior a hoy (exige `sales.backdate`). No es el `date` que el asistente
  // ya enviaba (la fecha del navegador), que se ignora.
  saleDate: dayOnly,
  clientId: idRequerido('El cliente'),
  asesorId: id,
  responsableId: id,
  total: z.coerce.number().min(0, 'El total no puede ser negativo'),
  ta: dinero,
  supplierCost: dinero,
  paymentMethod: id,
  payments: z.array(paymentSchema).optional(),
  // Solo informa a `esVentaACredito`: el estado lo decide `recalcularVenta`. Anular es `voidSale`, con motivo y
  // permiso `sales.delete`; aceptarlo aquí creaba ventas ya anuladas que el recálculo conservaba.
  status: z.enum(['credito', 'abonado', 'pagado'], {
    errorMap: () => ({ message: 'Estado inválido. Una venta se anula con POST /sales/:id/cancellation' }),
  }).optional(),
  isCredit: z.boolean().optional(),
  creditDueDate: vencimientoCredito,
  observations: z.string().nullable().optional(),
  commissionAgentId: id,
  commissionAgentAmount: dinero,
  commissionAgentRetentionPercentage: z.coerce.number().min(0).max(100).optional(),
  commissionAgentNetPayment: dinero,
  products: z.array(z.any()).optional(),
  ...productArrays,
};

// passthrough: el schema valida y normaliza lo que conoce, pero no descarta el
// resto del payload. Sin esto, Zod recortaría campos que el servicio sí usa.
const CLAVES_PRODUCTO = Object.keys(productArrays);

/**
 * ¿Es una venta a crédito? Lo dice el dinero, no una casilla.
 *
 * La regla anterior era `!s.isCredit || !!s.creditDueDate`: la fecha se exigía
 * solo si el cliente enviaba `isCredit: true`. Como el asistente pone ese
 * indicador a false en cuanto se elige el estado "pagado" a mano, bastaba con
 * declarar una venta pagada sin pagarla para colar un crédito sin fecha. Y un
 * crédito sin fecha de vencimiento es incobrable por construcción: no vence
 * nunca, no entra en ningún tramo de antigüedad y no aparece en ninguna alerta.
 * Hay una así en la base, con 1.250.000 pendientes.
 *
 * Ahora se compara lo que se paga contra lo que suman los productos. El
 * indicador y el estado declarado siguen contando —si el cliente dice que es
 * un crédito, lo es— pero ya no pueden decir que NO lo es.
 */
function esVentaACredito(s) {
  if (s.isCredit === true) return true;
  if (s.status === 'credito' || s.status === 'abonado') return true;

  const productos = CLAVES_PRODUCTO.reduce((total, clave) => {
    const lista = Array.isArray(s[clave]) ? s[clave] : [];
    return total + lista.reduce((suma, item) => suma + precioProducto(item), 0);
  }, 0);
  const pagado = (s.payments || []).reduce((suma, p) => suma + (Number(p.amount) || 0), 0);

  // Media unidad de céntimo de tolerancia: los importes son coma flotante y una
  // venta pagada al completo no debe caer del lado del crédito por un redondeo.
  return productos > 0 && pagado < productos - 0.005;
}

const createSaleSchema = z.object(baseSale).passthrough().refine(
  s => !esVentaACredito(s) || !!s.creditDueDate,
  {
    message: 'Una venta a crédito necesita fecha de vencimiento: sin ella la deuda no vence nunca y no se puede reclamar',
    path: ['creditDueDate'],
  }
);

// En una actualización todo es opcional salvo lo que venga.
/**
 * `PUT /sales/:id` solo acepta la cabecera, y solo lo que no se deriva.
 *
 * El schema anterior era `{...baseSale, clientId, total}.partial()`: declaraba
 * el total, el estado, los pagos y los quince arrays de producto. O sea, todo
 * lo que el servicio ahora rechaza. Declarar un campo que no se va a guardar
 * es la misma mentira que contaba el endpoint cuando devolvía 200 sin escribir.
 *
 * `passthrough` es deliberado: lo que no esté aquí llega al servicio, que lo
 * rechaza nombrándolo y diciendo por dónde se cambia (`CAMPOS_EDITABLES` y
 * `NO_EDITABLES` en sales.service). Con `strict` el mensaje sería el genérico
 * de Zod y quien mande `total` no sabría que lo suman los productos.
 */
const updateSaleSchema = z.object({
  clientId: id,
  responsableId: id,
  paymentMethod: id,
  commissionAgentId: id,
  commissionAgentAmount: dinero,
  commissionAgentRetentionPercentage: z.coerce.number().min(0).max(100).optional(),
  commissionAgentNetPayment: dinero,
  isCredit: z.boolean().optional(),
  creditDueDate: vencimientoCredito,
  observations: z.string().nullable().optional(),
}).passthrough();

const registerPaymentSchema = z.object({
  // Spec 071: o se registra un ingreso nuevo (`amount`/`isTotal`) o se aplica el sin aplicar de un
  // ingreso ya existente de la misma venta (`ingresoId`) — nunca los dos, nunca ninguno.
  amount: z.coerce.number().positive('El monto debe ser mayor que cero').optional(),
  ingresoId: z.string().uuid('El id del ingreso no es válido').optional(),
  // Vacío o ausente: el ingreso queda sin aplicar (spec 071, no hace falta repartirlo ya); lo decide
  // `checkAllocations` — nunca puede sumar más que lo disponible.
  allocations: z.array(allocationSchema).max(MAX_ALLOCATIONS).optional(),
  isTotal: z.boolean().optional(),
  // Nombre o id del método de pago: el servicio acepta las dos formas.
  method: z.union([z.string(), z.number()]).nullable().optional(),
  reference: z.string().nullable().optional(),
  // `currentPaidAmount` y `saleTotal` estaban declarados aquí y el servicio los
  // usaba para calcular el estado de cobro. Se retiraron de la lógica por ser
  // cifras de dinero decididas por el cliente; el contrato deja de anunciarlas.
}).refine(d => Boolean(d.ingresoId) !== Boolean(d.amount || d.isTotal), {
  message: 'Manda "amount" (o "isTotal") para un ingreso nuevo, o "ingresoId" para aplicar uno ya existente — nunca los dos ni ninguno',
  path: ['ingresoId'],
});

// Sin contar los espacios de los lados, que se quitan: «   a» no es un motivo.
const voidSaleSchema = z.object({
  reason: z.string({ required_error: 'Indica el motivo de la anulación' }).trim()
    .min(3, 'El motivo de la anulación lleva al menos 3 caracteres')
    .max(255, 'El motivo de la anulación no puede pasar de 255 caracteres'),
});

const reviewStatusSchema = z.object({
  isReviewed: z.boolean(),
});

// Corregir un servicio (spec 045): la versión de la venta al abrir el formulario y el servicio en la forma
// del formulario de su categoría. `item` se valida después con el esquema de su categoría, que depende de la
// línea guardada, así que aquí solo se exige que sea un objeto.
const correctLineSchema = z.object({
  version: z.coerce.number().int().min(1),
  item: z.object({}).passthrough(),
});

// ── Filtros por query del listado y de la cartera ──────────────────────────
// Un parámetro vacío (`?status=`) es lo mismo que no mandarlo.
const opcional = (esquema) => z.preprocess(v => (v === '' ? undefined : v), esquema.optional());
const ESTADOS_VENTA = ['credito', 'abonado', 'pagado', 'prestamo', 'anulado'];
const busqueda = opcional(z.string().trim().max(100, 'La búsqueda no puede pasar de 100 caracteres'));

/**
 * `GET /sales`. Antes solo se miraban las fechas: un `status` fuera del enum llegaba al SQL como
 * `?::"SaleStatus"` y respondía 500, y un id que no era número se volvía `NaN`. Las fechas son días de
 * Colombia (`rangoDeDias`), y "desde" no puede ser posterior a "hasta".
 */
const listSalesQuerySchema = z.object({
  search: busqueda,
  status: opcional(z.enum(ESTADOS_VENTA, { errorMap: () => ({ message: `Estado inválido. Válidos: ${ESTADOS_VENTA.join(', ')}` }) })),
  dateFrom: opcional(dayQuery),
  dateTo: opcional(dayQuery),
  asesorId: idQuery,
  clientId: idQuery,
  responsableId: idQuery,
  commissionAgentId: idQuery,
  sortBy: opcional(z.enum(['numero', 'creadoAt', 'date', 'total', 'status', 'clientName'], { errorMap: () => ({ message: 'Orden inválido. Válidos: numero, creadoAt, date, total, status, clientName' }) })),
  sortOrder: opcional(z.enum(['asc', 'desc'], { errorMap: () => ({ message: 'Sentido inválido. Válidos: asc, desc' }) })),
}).passthrough().refine(
  q => !q.dateFrom || !q.dateTo || diaDeColombia(q.dateFrom) <= diaDeColombia(q.dateTo),
  { message: 'La fecha inicial no puede ser posterior a la final', path: ['dateFrom'] }
);

/** `GET /sales/credit`: estado, tramo y orden ya los valida el servicio; aquí, el largo de la búsqueda. */
const creditQuerySchema = z.object({
  search: busqueda,
  // Spec 058: un solo cliente, para que un aviso de la campana lleve a su crédito.
  clientId: z.coerce.number({ invalid_type_error: 'Debe ser un número' }).int('Debe ser un número entero').positive('Debe ser mayor que cero').optional(),
}).passthrough();

// Spec 062: incluir los vouchers de la reserva de cada línea en el envío o la descarga del voucher. Solo `true` los
// incluye: sin cuerpo o sin el campo es el voucher solo, como antes, porque un correo a un cliente no se deshace.
const sendVoucherSchema = z.object({
  includeReservationVouchers: z.boolean({ invalid_type_error: 'includeReservationVouchers es true o false' }).optional(),
  // El envío al crear la venta (interruptor «Enviar Vouchers al Cliente»): solo los vouchers de esas líneas.
  reservationVoucherLineIds: z.array(z.string().uuid('línea inválida')).min(1, 'indica al menos una línea').max(200, 'demasiadas líneas').optional(),
}).strict('solo se admiten includeReservationVouchers y reservationVoucherLineIds').optional();

const queryFlag = (name) => z.enum(['true', 'false'], { errorMap: () => ({ message: `${name} es true o false` }) }).optional();
const voucherQuerySchema = z.object({
  includeReservationVouchers: queryFlag('includeReservationVouchers'),
}).passthrough();

module.exports = {
  sendVoucherSchema,
  voucherQuerySchema,
  correctLineSchema,
  listSalesQuerySchema,
  creditQuerySchema,
  createSaleSchema,
  updateSaleSchema,
  registerPaymentSchema,
  voidSaleSchema,
  reviewStatusSchema,
  // Spec 071: el reparto de un préstamo es el mismo de un abono (lineId ya existente), reusado por
  // `schemas/balances.schema.js` en vez de duplicar la forma.
  allocationSchema,
  MAX_ALLOCATIONS,
};
