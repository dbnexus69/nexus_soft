const { z } = require('zod');
const { Prisma } = require('@prisma/client');
const { calcularIva } = require('../services/saleTotals');
const { parseCruiseStopDate, splitLegacyMoment } = require('../utils/fechas');
const { parseImporte, esIdPositivo, esFechaReal, esReserva, esTiquete, esVuelo, esAsiento, MENSAJES } = require('../utils/ticketRules');

/**
 * Validación de los productos de una venta, en su única puerta: `POST /sales`.
 *
 * La venta y sus productos se crean de una vez (el asistente arma el borrador
 * en el navegador y lo manda entero), así que cada lista de productos del
 * cuerpo —`ticketData`, `hotelData`…— se valida aquí, elemento a elemento.
 * Antes solo se comprobaba que fuesen listas (`z.array(z.any())`), y estas
 * reglas vivían en los POST de productos sueltos, que ninguna pantalla usaba y
 * se retiraron (spec 002): un `ta` de -500 bajaba el total de la venta sin
 * error, y un tipo de hotel fuera del enum tumbaba el alta con un 500.
 *
 * Lo que importa es el dinero: `precioProducto` mete `total`/`ta`/`supplierCost`
 * en `detalle_venta`, y de ahí salen el total de la venta y su estado de cobro.
 * Además, la FORMA de pasajeros y tramos, las fechas y los enums que
 * `createSale` escribe tal cual en columnas de Postgres.
 *
 * Las reglas comprueban y dejan pasar el original (`passthrough`, sin
 * transformar cantidades); las paradas de crucero descartan campos ajenos.
 * `createSale` recibe el cuerpo validado.
 */

const VALORES_ENUM = Object.fromEntries(
  Prisma.dmmf.datamodel.enums.map(e => [e.name, e.values.map(v => v.name)])
);

const vacio = (v) => v === null || v === undefined || v === '';

/** Importe: número no negativo. Se acepta como string, que es como llega. */
const dinero = z.union([z.string(), z.number()]).nullable().optional()
  .refine(v => vacio(v) || (Number.isFinite(Number(v)) && Number(v) >= 0),
    'debe ser un número no negativo');

/**
 * Costo del proveedor obligatorio, en tiquetes, hoteles, seguros y paquetes: tiene que venir, y puede ser 0 (un
 * servicio sin costo para la agencia). El asistente aplica la misma regla (`validateStep.ts`). En el resto de
 * categorías (visas, tours…) es dinero opcional.
 */
const costoObligatorio = z.union([z.string(), z.number()], {
  errorMap: () => ({ message: 'el costo del proveedor es obligatorio' }),
}).refine(v => !vacio(v) && Number.isFinite(Number(v)) && Number(v) >= 0, 'el costo del proveedor es obligatorio y no puede ser negativo');

/** Cantidad libre (peso, noches, personas): número, y no negativo. */
const cantidad = dinero;

/**
 * Importe de un tiquete (spec 076, D3): texto colombiano («1.500,75») o número JSON, con hasta 2 decimales.
 * Se convierte a número aquí, antes de `precioCuadra`, que lee el valor ya convertido.
 */
const importeDeTiquete = ({ obligatorio = false, mensajeVacio = 'el importe es obligatorio' } = {}) => z.union([z.string(), z.number()]).nullable().optional()
  .superRefine((v, ctx) => {
    if (vacio(v)) {
      if (obligatorio) ctx.addIssue({ code: z.ZodIssueCode.custom, message: mensajeVacio });
      return;
    }
    if (!parseImporte(v).ok) ctx.addIssue({ code: z.ZodIssueCode.custom, message: `debe ser ${MENSAJES.importe}` });
  })
  .transform(v => (vacio(v) ? null : parseImporte(v).value));

/**
 * Fecha interpretable. No se convierte: el handler la pasa por
 * `new Date(...)` o por `enHoraColombia(...)`, y este último espera la cadena
 * 'YYYY-MM-DD' tal como llega.
 */
const fecha = z.union([z.string(), z.number(), z.date()]).nullable().optional()
  .refine(v => vacio(v) || !Number.isNaN(new Date(v).getTime()), 'no es una fecha válida');

/**
 * La hora de un momento (spec 048): `HH:mm` de Bogotá, de 00:00 a 23:59. Va en su propio campo junto al día
 * (`startDate` + `startTime`); el día sigue aceptando el formato anterior (un instante con zona) para borradores y
 * cotizaciones guardadas antes.
 */
const timeOfDay = z.string().trim().nullable().optional()
  .refine(v => vacio(v) || /^([01]\d|2[0-3]):[0-5]\d$/.test(v), 'no es una hora válida (HH:mm, de 00:00 a 23:59)');

const cruiseStopDate = z.string().nullable().optional()
  .refine(v => vacio(v) || parseCruiseStopDate(v) !== null, 'no es un día válido (AAAA-MM-DD, con hora opcional de Bogotá)');
const integer = (min, max) => z.union([z.string().trim(), z.number()]).nullable().optional()
  .refine(v => vacio(v) ||
    ((typeof v !== 'string' || /^\d+$/.test(v)) && Number.isInteger(Number(v)) && Number(v) >= min && Number(v) <= max),
    `debe ser un número entero entre ${min} y ${max}`);

/**
 * Correo con un dominio válido (`nombre@dominio.tld`, con un TLD de al menos dos letras). La misma expresión vive en
 * `frontend/src/components/sales/wizard/validateStep.ts` (`EMAIL_PATTERN`): cambia las dos a la vez.
 */
const EMAIL_PATTERN = /^(?!\.)(?!.*\.\.)[A-Za-z0-9_'+.-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/;
const correo = z.string().nullable().optional()
  .refine(v => vacio(v) || (v.trim().length <= 180 && EMAIL_PATTERN.test(v.trim())), 'no es un correo válido (nombre@dominio.com)');

const texto = (max) => z.string().max(max, `no puede pasar de ${max} caracteres`).nullable().optional();

/** Un valor del enum de Postgres, con los alias que el transform normaliza. */
const valorEnum = (nombre, alias = []) => {
  const validos = [...VALORES_ENUM[nombre], ...alias];
  return z.union([z.string(), z.number()]).nullable().optional()
    .refine(v => vacio(v) || validos.includes(String(v)),
      `debe ser uno de: ${validos.join(', ')}`);
};

/**
 * Un pasajero. `passthrough` porque cada categoría llama al titular a su
 * manera —`mainDriver`, `ownerName`, `responsibleName`— y el handler ya sabe
 * resolverlo; aquí solo se comprueba lo que se usa.
 */
const pasajero = z.object({
  name: texto(180),
  passengerName: texto(180),
  fullName: texto(180),
  docType: texto(20),
  docNumber: z.union([z.string().max(40), z.number()]).nullable().optional(),
  esTitular: z.boolean().optional(),
  asiento: texto(20),
  seat: texto(20),
  nroReserva: texto(60),
  nroTiquete: texto(60),
}).passthrough();

const tramo = z.object({
  origin: texto(10),
  destination: texto(10),
  date: fecha,
  time: timeOfDay,
  departureTime: timeOfDay,
  arrivalDate: fecha,
  arrivalTime: timeOfDay,
  flightNumber: texto(30),
  seat: texto(20),
  ticketNumber: texto(60),
}).passthrough();

/**
 * El sobre común a las quince categorías.
 *
 * Sin `supplierId` ni `supplierPaymentMethod`: el asistente manda el proveedor
 * y la tarjeta por NOMBRE, no por id, y exigir un id rechazaba cualquier venta
 * que los trajera.
 *
 * `passengers`, `guests` y `legs` se declaran como array a propósito. El
 * handler hace `for (const p of passengers)`, y una cadena también es
 * iterable: `passengers: "abc"` daba tres pasajeros llamados como el titular
 * de la venta, uno por letra, sin error ninguno.
 */
const SOBRE = {
  total: dinero,
  subtotal: dinero,
  ta: dinero,
  supplierCost: dinero,
  // Por servicio, no por venta/cotización entera (spec 041). Por defecto `true` (el de siempre):
  // solo lo apaga un `false` explícito.
  incluyeIva: z.boolean().optional(),
  nombre_servicio: texto(200),
  observations: texto(2000),
  startDate: fecha,
  endDate: fecha,
  // Spec 048: la hora de cada momento, en su propio campo. Un campo de una categoría que no lo usa se ignora.
  startTime: timeOfDay, endTime: timeOfDay,
  flightDepartureTime: timeOfDay, flightDepartureArrivalTime: timeOfDay, flightReturnTime: timeOfDay, flightReturnArrivalTime: timeOfDay,
  travelTime: timeOfDay, arrivalTime: timeOfDay, pickupTime: timeOfDay, returnTime: timeOfDay, checkInTime: timeOfDay, checkOutTime: timeOfDay,
  preferredTime: timeOfDay, date: fecha, time: timeOfDay,
  origin: texto(120),
  destination: texto(120),
  voucher_url: texto(500),
  passengers: z.array(pasajero).max(60, 'demasiados pasajeros').optional(),
  guests: z.array(pasajero).max(60, 'demasiados huéspedes').optional(),
  passengerInfo: pasajero.nullable().optional(),
  legs: z.array(tramo).max(24, 'demasiados tramos').optional(),
  returnLeg: tramo.nullable().optional(),
};

/**
 * Lo propio de cada categoría que no se puede dejar al azar: los enums de
 * Postgres y las cantidades. El resto de campos de cada transform son texto o
 * fecha y los cubre `comprobarColumnas`.
 */
// Un asiento por tramo (spec 012). Que el tramo exista en el tiquete lo comprueba `_validarTiquetes`.
const asientos = z.array(z.object({
  tramo: z.coerce.number().int('el tramo es un número entero').min(1, 'el tramo empieza en 1'),
  // Se recorta y pasa a mayúsculas antes de validar: «12a» se guarda como «12A».
  asiento: z.string().transform(s => s.trim().toUpperCase()).refine(esAsiento, `el asiento lleva ${MENSAJES.asiento} (ej. 12A)`),
})).nullable().optional()
  .refine(l => !l || new Set(l.map(a => Number(a.tramo))).size === l.length, 'un tramo tiene un solo asiento por pasajero');

/**
 * Los números de un tiquete, con las reglas del asistente (`ticketSchema.ts`): la reserva de 3 a 8 letras mayúsculas
 * o números, el tiquete de 8 a 16 caracteres y el vuelo de 3 a 6. Aquí solo el formato de lo que se escribe; que el
 * titular y cada tramo los lleven en una venta lo exige `productValidation.js::validarTiquetes`.
 */
// Se recorta antes de validar (y el resultado es el valor recortado): «  ABC123 » se guarda como «ABC123».
const recortado = () => z.string().nullable().optional()
  .transform(v => (typeof v === 'string' ? v.trim() : v));
const reservaTiquete = recortado()
  .refine(v => vacio(v) || esReserva(v), `la reserva lleva ${MENSAJES.reserva}`);
const numeroTiquete = recortado()
  .refine(v => vacio(v) || esTiquete(v), `el número de tiquete lleva ${MENSAJES.tiquete}`);
// Los ids de un catálogo (spec 076): número o texto de dígitos. Que existan y estén activos lo comprueba `productValidation.js`.
const idDeCatalogo = (nombre) => z.union([z.number(), z.string()]).nullable().optional()
  .refine(v => vacio(v) || esIdPositivo(v), `${nombre}: no es un id válido`)
  .transform(v => (vacio(v) ? null : Number(v)));
const fechaDeTramo = z.string().nullable().optional()
  .refine(v => vacio(v) || esFechaReal(v), `la fecha debe ser ${MENSAJES.fecha}`);
const tramoTiquete = tramo.extend({
  date: fechaDeTramo,
  arrivalDate: fechaDeTramo,
  originId: idDeCatalogo('el aeropuerto de origen'),
  destinationId: idDeCatalogo('el aeropuerto de destino'),
  airlineId: idDeCatalogo('la aerolínea del tramo'),
  baggagePlanId: idDeCatalogo('el plan de equipaje del tramo'),
  flightNumber: recortado()
    .refine(v => vacio(v) || esVuelo(v), `el número de vuelo lleva ${MENSAJES.vuelo}`),
  ticketNumber: numeroTiquete,
});
// En una cotización (spec 076) se acepta el tramo de antes: la fecha como instante ISO se parte en día y hora de
// Bogotá (como al leerla, `splitLegacyItem`) y su número de tiquete no exige el formato de la venta.
const fechasDeAntes = (tramoViejo) => {
  if (!tramoViejo || typeof tramoViejo !== 'object') return tramoViejo;
  const out = { ...tramoViejo };
  for (const [dia, hora] of [['date', 'time'], ['arrivalDate', 'arrivalTime']]) {
    const v = out[dia];
    if (typeof v !== 'string' || !v.includes('T') || !esFechaReal(v.slice(0, 10))) continue;
    const momento = splitLegacyMoment(v);
    if (!momento.day) continue;
    out[dia] = momento.day;
    out[hora] = out[hora] || momento.time;
  }
  return out;
};
const tramoTiqueteRelajado = z.preprocess(fechasDeAntes, tramoTiquete.extend({ ticketNumber: texto(60) }));
const tramosRelajados = z.array(tramoTiqueteRelajado).max(24, 'demasiados tramos').nullable().optional();
const TRAMOS_RELAJADOS = {
  legs: tramosRelajados, outboundStops: tramosRelajados, returnStops: tramosRelajados,
  returnLeg: tramoTiqueteRelajado.nullable().optional(),
};

const pasajeroTiquete = z.object({
  clientId: idDeCatalogo('el cliente del pasajero'),
  asientos,
  nroReserva: reservaTiquete,
  nroTiquete: numeroTiquete,
}).passthrough();

/**
 * Los números de un paquete propio (no «por proveedor»), con las reglas del asistente: son opcionales, pero si se
 * escriben conservan su formato. En transporte terrestre el vuelo es la placa y el tiquete el puesto: texto libre.
 */
function numerosDePaquete(x, ctx) {
  // Con un paquete del catálogo y sin tipo, el tipo lo decide el servidor después (spec 060): podría ser «por
  // proveedor», que no lleva estos números, así que no se le exigen.
  if (x.packageType === 'supplier' || (!x.packageType && !vacio(x.packageId))) return;
  const fallo = (campo, message) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [campo], message });
  const soloEspacios = (v) => typeof v === 'string' && v !== '' && !v.trim();
  const aereo = x.transportType !== 'Terrestre';
  if (soloEspacios(x.flightNumber)) fallo('flightNumber', 'no puede ser solo espacios');
  else if (aereo && !vacio(x.flightNumber) && !/^[A-Z0-9]{1,8}$/.test(String(x.flightNumber))) {
    fallo('flightNumber', 'el número de vuelo lleva hasta 8 letras mayúsculas o números, sin espacios');
  }
  if (soloEspacios(x.ticketNumber)) fallo('ticketNumber', 'no puede ser solo espacios');
  else if (aereo && !vacio(x.ticketNumber) && !/^\d{13,14}$/.test(String(x.ticketNumber))) {
    fallo('ticketNumber', 'el número de tiquete lleva de 13 a 14 dígitos');
  }
  const confirmacion = x.confirmationNumber == null ? '' : String(x.confirmationNumber);
  if (confirmacion.trim() && !/^[A-Z0-9]{6}$/.test(confirmacion)) {
    fallo('confirmationNumber', 'la confirmación lleva exactamente 6 letras mayúsculas o números');
  }
}

/** Reglas de una categoría que miran varios campos a la vez. */
const REGLAS_DE_CATEGORIA = { plan: numerosDePaquete };

const EXTRAS = {
  ticket: {
    flightMode: valorEnum('FlightMode'),
    supplierCost: importeDeTiquete({ obligatorio: true, mensajeVacio: 'el costo del proveedor es obligatorio' }),
    ta: importeDeTiquete({ obligatorio: true, mensajeVacio: 'la ganancia es obligatoria' }),
    airlineId: idDeCatalogo('la aerolínea'),
    supplierId: idDeCatalogo('el proveedor'),
    baggagePlanId: idDeCatalogo('el plan de equipaje'),
    passengers: z.array(pasajeroTiquete).nullable().optional(),
    legs: z.array(tramoTiquete).max(24, 'demasiados tramos').nullable().optional(),
    outboundStops: z.array(tramoTiquete).max(24, 'demasiados tramos').nullable().optional(),
    returnLeg: tramoTiquete.nullable().optional(),
    returnStops: z.array(tramoTiquete).max(24, 'demasiados tramos').nullable().optional(),
  },
  // `finca` era el valor que mandaba el formulario (el enum dice `fincas`); se
  // acepta por los borradores guardados antes de corregirlo, y `createSale` lo
  // traduce.
  hotel: { hotelType: valorEnum('TipoHotel', ['finca']), nights: cantidad, guestCount: cantidad, supplierCost: costoObligatorio },
  // El transform traduce "pequeño" con eñe al `pequeno` del enum.
  pet: { size: valorEnum('TamanoMascota', ['pequeño']), weight: cantidad },
  insurance: { travelers: cantidad, supplierCost: costoObligatorio },
  // `packageType` (spec 060): con un paquete del catálogo lo decide el servidor (su origen); sin él, el asistente.
  plan: { supplierCost: costoObligatorio, packageType: z.enum(['own', 'supplier'], { errorMap: () => ({ message: 'el tipo de paquete es own o supplier' }) }).optional() },
  simcard: { dataAmount: cantidad, days: cantidad, email: correo },
  migration: { email: correo },
  visa: { email: correo },
  car: { days: cantidad },
  finca: { nights: cantidad, guestCount: cantidad },
  tour: { people: cantidad },
  cruise: {
    itinerary: z.array(z.object({ port: texto(120), date: cruiseStopDate }).strict('solo se permiten port y date en una parada')).max(30, 'demasiadas paradas').nullable().optional(),
    nights: integer(0, 365).refine(v => v === undefined || (v !== null && v !== ''), 'omite las noches si no están informadas'), adultsCount: integer(1, 20), childrenCount: integer(0, 20),
  },
  convention: { attendees: cantidad, email: correo },
  restaurant: { people: cantidad },
};

/**
 * Un `total`/`subtotal` explícito tiene que ser costo + TA + IVA (spec 039, H6). Si no, se podía cobrar 1 por un
 * servicio de 1.500.000 con el IVA declarado sobre la TA real. El precio manda sobre el resto (`precioProducto`).
 */
function precioCuadra(x, ctx) {
  const ta = Number(x.ta) || 0;
  const esperado = ta + (Number(x.supplierCost) || 0) + calcularIva(ta, x.incluyeIva !== false);
  for (const campo of ['total', 'subtotal']) {
    const valor = Number(x[campo]);
    if (vacio(x[campo]) || !Number.isFinite(valor) || valor <= 0) continue;
    if (Math.abs(valor - esperado) > 0.01) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [campo], message: `no cuadra con costo + TA + IVA (${esperado})` });
    }
  }
}

/** Lo que se comprueba sobre el servicio entero: el precio y las reglas propias de su categoría. */
const reglasDe = (slug) => (x, ctx) => {
  precioCuadra(x, ctx);
  REGLAS_DE_CATEGORIA[slug]?.(x, ctx);
};

const ESQUEMAS = Object.fromEntries(
  Object.keys(require('../catalog/products').CATALOG).map(slug => [
    slug,
    z.object({ ...SOBRE, ...(EXTRAS[slug] || {}) }).passthrough().superRefine(reglasDe(slug)),
  ])
);

/**
 * La misma forma por categoría, pero sin nada obligatorio (spec 007): una cotización
 * no es una venta, así que el costo del proveedor —lo único que `EXTRAS` exige
 * (`costoObligatorio`, >= 0)— vuelve a ser dinero opcional como cualquier otro campo.
 * El resto de `EXTRAS` (enums, cantidades) ya era opcional y se queda igual: una
 * categoría o un valor fuera de catálogo sigue rechazándose si se manda, solo que
 * nada se exige por mandar.
 */
// En una cotización, el costo y la ganancia del tiquete son importes opcionales con su formato (spec 076).
const relajar = (slug, campo, regla) => {
  if (slug === 'ticket' && (campo === 'supplierCost' || campo === 'ta')) return importeDeTiquete();
  if (slug === 'ticket' && TRAMOS_RELAJADOS[campo]) return TRAMOS_RELAJADOS[campo];
  return campo === 'supplierCost' ? dinero : regla;
};
const EXTRAS_RELAJADOS = Object.fromEntries(
  Object.entries(EXTRAS).map(([slug, extra]) => [
    slug,
    Object.fromEntries(Object.entries(extra).map(([campo, regla]) => [campo, relajar(slug, campo, regla)])),
  ])
);
const ESQUEMAS_RELAJADOS = Object.fromEntries(
  Object.keys(require('../catalog/products').CATALOG).map(slug => [
    slug,
    z.object({ ...SOBRE, ...(EXTRAS_RELAJADOS[slug] || {}) }).passthrough().superRefine(reglasDe(slug)),
  ])
);

/**
 * El esquema de una categoría. Sin esquema es un fallo de programación.
 * `relajado`: la variante sin nada obligatorio que usa una cotización — ver
 * `ESQUEMAS_RELAJADOS`. Al convertir en venta, `POST /sales` valida con el esquema
 * normal (`sales.schema.js` no pasa `relajado`), así que ahí sí hace falta el costo.
 */
function esquemaDeCategoria(slug, { relajado = false } = {}) {
  const esquema = relajado ? ESQUEMAS_RELAJADOS[slug] : ESQUEMAS[slug];
  if (!esquema) throw new Error(`No hay esquema de producto para la categoría ${slug}`);
  return esquema;
}

module.exports = { esquemaDeCategoria, cruiseStopDate };
