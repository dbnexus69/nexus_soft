/**
 * Bloques de PDF por categoría de producto (spec 011/007), compartidos entre el voucher de una
 * venta y el PDF de una cotización: ambos describen el mismo objeto por categoría
 * (`TicketData`/`HotelData`...), así que el mapeo "qué campo se ve con qué etiqueta" vive en un
 * solo lugar. Añadir una categoría se hace aquí una vez, para los dos documentos a la vez.
 */
const { META } = require('../../catalog/products');
const { parseCruiseStopDate, enHoraColombia } = require('../../utils/fechas');
const { roundTripDirections } = require('../../utils/flightDirections');

// ── Formatos (hora de Bogotá, como el resto de la aplicación)
const ZONA = 'America/Bogota';
// 'AAAA-MM-DD' ya es un día de calendario (así llegan las fechas de los tramos): se pinta tal cual.
// Pasarlo por `new Date` lo leía como medianoche UTC, que en Bogotá es el día anterior: todos los vuelos
// del voucher salían un día antes. Un instante (con hora) sí se convierte a la hora de Bogotá.
const fecha = (v) => {
  if (!v) return null;
  const dia = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v));
  if (dia) return `${dia[3]}/${dia[2]}/${dia[1]}`;
  return new Intl.DateTimeFormat('es-CO', { timeZone: ZONA, day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(v));
};
// Spec 048: un momento llega como día + hora de Bogotá (`startDate` + `startTime`). Se arma el instante y se
// formatea igual que antes, así el PDF no cambia; un valor del formato anterior (un instante) va directo.
const fechaHora = (v, time) => {
  if (!v) return null;
  const instante = /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? enHoraColombia(v, time || '00:00') : new Date(v);
  return new Intl.DateTimeFormat('es-CO', { timeZone: ZONA, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(instante);
};
const dinero = (v) => new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(Number(v) || 0);
const nombres = (lista) => (lista || []).map(p => p?.name).filter(Boolean).join(', ');

// Un tour: va en su sección, o dentro del paquete al que pertenece.
// `tourName` es como queda una venta ya guardada (la transforma `catalog/products.js`); `selectedTour`
// es el campo crudo del formulario — una cotización, que nunca pasa por ese transform, solo trae este.
const campoTour = (t) => [
  ['Tour / actividad', t.tourName ?? t.selectedTour], ['Fecha y hora', fechaHora(t.preferredDate, t.preferredTime)],
  ['Pasajeros', nombres(t.guests) || t.passengerName],
  ['Adultos', t.adultsCount], ['Niños', t.childrenCount], ['Punto de recogida', t.pickupPoint],
  ['Idioma guía', t.guideLanguage], ['Transporte', t.needsTransport ? 'Incluido' : 'No requiere'], ['Observaciones', t.observations],
];

// El itinerario es [{ port, date }] en orden (así lo guarda el formulario): la primera parada es el
// embarque, la última el desembarque — igual de implícito que el primer/último tramo de un tiquete.
const cruiseItinerary = (stops) => (Array.isArray(stops) ? stops : [])
  .map(stop => {
    const parsed = parseCruiseStopDate(stop?.date);
    const day = parsed?.day.split('-').reverse().join('/');
    return `${stop?.port || '—'}${parsed ? ` (${day}${parsed.time ? ` ${parsed.time}` : ''})` : ''}`;
  }).join('  →  ');

const campoCrucero = (c) => [
  ['Naviera', c.cruiseLine], ['Barco', c.shipName], ['N° reserva', c.reservationNumber || 'Pendiente'],
  ['Camarote', [c.cabinCategory, c.cabinNumber ? `N° ${c.cabinNumber}` : 'por asignar'].filter(Boolean).join(' — ')],
  ['Noches', c.nights], ['Itinerario', cruiseItinerary(c.itinerary)],
  ['Plan de comidas', c.diningPlan], ['Propinas', c.gratuitiesIncluded ? 'Incluidas' : null],
  ['Pasajeros', nombres(c.guests)],
  ['Adultos', c.adultsCount], ['Niños', c.childrenCount], ['Observaciones', c.observations],
];

// ── El paquete por empresa (spec 054, opción A): encabezado con el plan, una ficha del hotel y otra del vuelo.
// Cada código va junto a su servicio (la reserva con el hotel; vuelo, confirmación y tiquete con el vuelo) y
// las noches y la duración de cada vuelo se calculan. Un dato vacío no se pinta (los cuatro códigos son
// opcionales, spec del 2026-11-21). El motor del PDF no redondea esquinas ni trae la flecha en Roboto.
const zoneFormat = (options) => new Intl.DateTimeFormat('es-CO', { timeZone: ZONA, ...options });
const clockFormat = zoneFormat({ hour: 'numeric', minute: '2-digit' });
const weekdayFormat = zoneFormat({ weekday: 'short' });
const dayFormat = zoneFormat({ year: 'numeric', month: '2-digit', day: '2-digit' });

/** El instante de un momento (día + hora de Bogotá, spec 048) o de un instante del formato anterior. */
function instantOf(day, time) {
  if (!day) return null;
  const at = /^\d{4}-\d{2}-\d{2}$/.test(String(day)) ? enHoraColombia(day, time || '00:00') : new Date(day);
  return at && !isNaN(at.getTime()) ? at : null;
}
/** Hay hora si se escribió (día + hora) o si el valor ya es un instante. */
const hasTime = (day, time) => Boolean(time) || (Boolean(day) && !/^\d{4}-\d{2}-\d{2}$/.test(String(day)));
/** El día de Bogotá como 'AAAA-MM-DD'. */
function bogotaDay(day) {
  if (!day) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(day))) return String(day);
  const at = instantOf(day);
  if (!at) return null;
  const parts = Object.fromEntries(dayFormat.formatToParts(at).map(x => [x.type, x.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
/** Noches entre la entrada y la salida del hotel (días de calendario); null si no se puede decir. */
function nightsBetween(start, end) {
  const [a, b] = [bogotaDay(start), bogotaDay(end)];
  if (!a || !b) return null;
  const nights = Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
  return nights > 0 ? nights : null;
}
/** «1 h 55 min» entre la salida y la llegada; null si falta un extremo o no es una duración razonable. */
function durationLabel(departure, arrival) {
  if (!departure || !arrival) return null;
  const minutes = Math.round((arrival - departure) / 60000);
  if (minutes <= 0 || minutes > 48 * 60) return null;
  const [h, m] = [Math.floor(minutes / 60), minutes % 60];
  return [h ? `${h} h` : null, m ? `${m} min` : null].filter(Boolean).join(' ');
}
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

const LABEL = { fontSize: 6.5, bold: true, characterSpacing: 0.6 };
const label = (text, c, extra = {}) => ({ text: text.toUpperCase(), ...LABEL, color: c.tenue, ...extra });
const codeText = (text, extra = {}) => ({ text: String(text), bold: true, fontSize: 9.5, characterSpacing: 1, ...extra });
/** Una ficha: cabecera gris con el nombre del servicio y un cuerpo con borde fino. */
const serviceCard = (title, aside, body, c) => ({
  table: {
    widths: ['*'],
    body: [
      [{ columns: [
        { text: title.toUpperCase(), bold: true, fontSize: 7.5, characterSpacing: 0.8, color: c.primario },
        { text: aside || '', fontSize: 7.5, color: c.tenue, alignment: 'right' },
      ], fillColor: c.fondo, margin: [8, 4, 8, 4] }],
      [{ stack: body, margin: [8, 8, 8, 6] }],
    ],
  },
  layout: { hLineColor: () => c.borde, vLineColor: () => c.borde, hLineWidth: () => 0.6, vLineWidth: () => 0.6, paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 0, paddingBottom: () => 0 },
});
/** Una fila de pares (etiqueta arriba, código abajo) separada por una línea punteada. */
function referenceRow(pairs, c) {
  const cells = pairs.filter(([, value]) => !vacio(value))
    .map(([name, value, plain]) => ({ stack: [label(name, c), plain ? { text: String(value), fontSize: 9 } : codeText(value)] }));
  if (!cells.length) return null;
  return {
    table: { widths: cells.map(() => '*'), body: [cells] },
    layout: { hLineWidth: (i) => (i === 0 ? 0.6 : 0), vLineWidth: () => 0, hLineColor: () => c.borde, hLineStyle: () => ({ dash: { length: 2, space: 2 } }), paddingLeft: () => 0, paddingTop: () => 6, paddingBottom: () => 0 },
    margin: [0, 8, 0, 0],
  };
}

/** Entrada, noches y salida en una fila (día, día de la semana y hora); null sin fechas. */
function stayRow(start, startTime, end, endTime, c) {
  if (!start && !end) return null;
  const nights = nightsBetween(start, end);
  const side = (day, time, align) => {
    if (!day) return { text: '' };
    const at = instantOf(day, time);
    const weekday = at ? weekdayFormat.format(at).replace(/\.$/, '') : null;
    const clock = at && hasTime(day, time) ? clockFormat.format(at) : null;
    return { stack: [label(align === 'right' ? 'Salida' : 'Entrada', c, { alignment: align }),
      { text: fecha(day), bold: true, fontSize: 11, alignment: align },
      { text: [weekday, clock].filter(Boolean).join(' · '), fontSize: 7.5, color: c.tenue, alignment: align }] };
  };
  return { columns: [
    side(start, startTime, 'left'),
    nights ? { width: 'auto', stack: [{ text: String(nights), bold: true, fontSize: 12, color: c.acento, alignment: 'center' }, { text: nights === 1 ? 'noche' : 'noches', fontSize: 7, color: c.tenue, alignment: 'center' }], margin: [4, 6, 4, 0] } : { width: 'auto', text: '' },
    side(end, endTime, 'right'),
  ], columnGap: 6 };
}

function stayBlock(p, c) {
  const hotel = [
    stayRow(p.startDate, p.startTime, p.endDate, p.endTime, c),
    referenceRow([['Código de reserva', p.reservationNumber]], c),
  ].filter(Boolean);
  if (!hotel.length && !p.hotelName) return null;
  if (!hotel.length) hotel.push({ text: p.hotelName, bold: true });
  return serviceCard('Hotel', p.hotelName, hotel, c);
}

function transportBlock(p, c) {
  const isLandTransport = p.transportType === 'Terrestre';
  const leg = (name, day, time, arrivalDay, arrivalTime) => {
    if (!day && !arrivalDay) return null;
    const [from, to] = [instantOf(day, time), instantOf(arrivalDay, arrivalTime)];
    const point = (d, t, at, align) => ({ stack: [
      { text: at && hasTime(d, t) ? clockFormat.format(at) : (d ? fecha(d) : '—'), bold: true, fontSize: 11, alignment: align },
      { text: at && hasTime(d, t) ? fecha(d) : '', fontSize: 7.5, color: c.tenue, alignment: align },
    ] });
    // Sin hora en los dos extremos no hay duración: la medianoche supuesta inventaba «24 h».
    const duration = hasTime(day, time) && hasTime(arrivalDay, arrivalTime) ? durationLabel(from, to) : null;
    return [
      { text: name, bold: true, fontSize: 7, characterSpacing: 0.8, color: c.acento, margin: [0, 5, 0, 0] },
      point(day, time, from, 'left'),
      duration ? {
        table: { widths: ['*'], body: [[{ text: duration, fontSize: 7, color: c.tenue, alignment: 'center' }]] },
        layout: { hLineWidth: (i) => (i === 1 ? 0.6 : 0), vLineWidth: () => 0, hLineColor: () => c.borde, paddingTop: () => 4, paddingBottom: () => 1 },
        margin: [6, 0, 6, 0],
      } : { text: '' },
      point(arrivalDay, arrivalTime, to, 'right'),
    ];
  };
  const rows = [
    leg('IDA', p.flightDepartureDate, p.flightDepartureTime, p.flightDepartureArrivalDate, p.flightDepartureArrivalTime),
    leg('REGRESO', p.flightReturnDate, p.flightReturnTime, p.flightReturnArrivalDate, p.flightReturnArrivalTime),
  ].filter(Boolean);
  const body = [];
  if (rows.length) {
    body.push({
      table: { widths: [44, 'auto', '*', 'auto'], body: rows },
      layout: { hLineWidth: (i, node) => (i > 0 && i < node.table.body.length ? 0.6 : 0), vLineWidth: () => 0, hLineColor: () => c.borde, paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 4, paddingBottom: () => 4 },
    });
  }
  const refs = referenceRow(isLandTransport
    ? [['Placa', p.flightNumber], ['Reserva', p.confirmationNumber], ['Puesto', p.ticketNumber, true]]
    : [['Vuelo', p.flightNumber], ['Confirmación', p.confirmationNumber], ['Tiquete', p.ticketNumber, true]], c);
  if (refs) body.push(refs);
  if (!body.length) return null;
  return serviceCard(isLandTransport ? 'Transporte' : 'Vuelo', p.airline, body, c);
}

/** Encabezado de un bloque (spec 054): nombre grande, subtítulo y etiquetas, sobre una línea del color principal. */
function blockHeader(title, subtitle, tags, c) {
  const pills = tags.filter(Boolean)
    .map(text => ({ text: text.toUpperCase(), bold: true, fontSize: 7, color: c.primario, fillColor: c.fondo, margin: [5, 2, 5, 1] }));
  return {
    table: { widths: ['*', 'auto'], body: [[
      { stack: [
        { text: String(title).toUpperCase(), bold: true, fontSize: 13, color: c.primario },
        ...(subtitle ? [{ text: subtitle, fontSize: 8, color: c.tenue, margin: [0, 1, 0, 0] }] : []),
      ] },
      pills.length ? {
        table: { body: [pills] },
        layout: { hLineColor: () => c.borde, vLineColor: () => c.borde, hLineWidth: () => 0.6, vLineWidth: () => 0.6, paddingLeft: () => 0, paddingRight: () => 0 },
        margin: [0, 4, 0, 0],
      } : { text: '' },
    ]] },
    layout: { hLineWidth: (i) => (i === 1 ? 1.5 : 0), vLineWidth: () => 0, hLineColor: () => c.primario, paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 0, paddingBottom: () => 6 },
  };
}

/** El paquete por empresa en el voucher y en la cotización (spec 054, opción A). */
function packageBlock(p, c) {
  const people = [
    Number(p.adultsCount) > 0 ? plural(Number(p.adultsCount), 'adulto', 'adultos') : null,
    Number(p.childrenCount) > 0 ? plural(Number(p.childrenCount), 'niño', 'niños') : null,
  ].filter(Boolean);
  const nights = nightsBetween(p.startDate, p.endDate);
  const header = blockHeader(p.planName || p.packageName || 'Paquete', [p.hotelName, p.airline].filter(Boolean).join(' · '),
    [nights ? plural(nights, 'noche', 'noches') : null, ...people], c);
  const cards = [stayBlock(p, c), transportBlock(p, c)].filter(Boolean);
  const grid = cards.length === 2
    ? { columns: [{ width: '44%', stack: [cards[0]] }, { width: '*', stack: [cards[1]] }], columnGap: 10 }
    : cards[0];
  const extra = rejilla([['Pasajeros', nombres(p.guests)], ['Observaciones', p.observations]], c);
  // Solo el encabezado y las fichas van juntos: tienen tamaño acotado. Pasajeros (hasta 60) y observaciones
  // pueden ocupar más de una página, y un bloque `unbreakable` que no cabe en una página desaparece del PDF.
  return {
    stack: [
      { stack: [header, ...(grid ? [{ ...grid, margin: [0, 8, 0, 0] }] : [])], unbreakable: true },
      ...(extra ? [{ ...extra, margin: [0, 8, 0, 0] }] : []),
    ],
    margin: [0, 0, 0, 10],
  };
}

// ── El alojamiento (spec 055, opción A): el mismo lenguaje que el paquete. Encabezado con el hotel, destino y
// tipo, una ficha de la estadía con su número de reserva y otra con los huéspedes.
const HOTEL_TYPE_LABELS = {
  hotel: 'Hotel', hotel_turistico: 'Hotel Turístico', resort: 'Resort / Todo Incluido', boutique: 'Hotel Boutique',
  apartamento: 'Apartamento / AirBnB', hostal: 'Hostal / Albergue', fincas: 'Finca / Casa Rural', finca: 'Finca / Casa Rural',
};
// Con más huéspedes la ficha va debajo, a todo el ancho y fuera del grupo que no se parte: una lista larga puede
// pasar de página (un bloque `unbreakable` que no cabe en una página desaparece del PDF).
const MAX_GUESTS_BESIDE = 6;

/** Los huéspedes, uno por fila; la cabecera se repite si la lista pasa de página. */
function guestsCard(names, c) {
  if (!names.length) return null;
  return {
    table: {
      widths: ['*'], headerRows: 1,
      body: [
        [{ columns: [
          { text: 'HUÉSPEDES', bold: true, fontSize: 7.5, characterSpacing: 0.8, color: c.primario },
          { text: String(names.length), fontSize: 7.5, color: c.tenue, alignment: 'right' },
        ], fillColor: c.fondo, margin: [8, 4, 8, 4] }],
        ...names.map(name => [{ text: name, fontSize: 9, margin: [8, 4, 8, 4] }]),
      ],
    },
    layout: { hLineColor: () => c.borde, vLineColor: () => c.borde, hLineWidth: () => 0.6, vLineWidth: () => 0.6, paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 0, paddingBottom: () => 0 },
  };
}

function lodgingBlock(h, c) {
  const names = (h.guests || []).map(g => g?.name).filter(Boolean);
  const nights = nightsBetween(h.startDate, h.endDate);
  const typeLabel = HOTEL_TYPE_LABELS[h.hotelType] || h.hotelType;
  const header = blockHeader(h.hotelName || 'Alojamiento', [h.destination, typeLabel].filter(Boolean).join(' · '),
    [nights ? plural(nights, 'noche', 'noches') : null, names.length ? plural(names.length, 'huésped', 'huéspedes') : null], c);
  const stayBody = [
    stayRow(h.startDate, h.startTime, h.endDate, h.endTime, c),
    referenceRow([['N° de reserva', h.reservationNumber]], c),
  ].filter(Boolean);
  const stay = stayBody.length ? serviceCard('Estadía', h.destination, stayBody, c) : null;
  const guests = guestsCard(names, c);
  const beside = Boolean(stay && guests && names.length <= MAX_GUESTS_BESIDE);
  const grid = beside ? { columns: [{ width: '58%', stack: [stay] }, { width: '*', stack: [guests] }], columnGap: 10 } : stay;
  const below = [beside ? null : guests, rejilla([['Observaciones', h.observations]], c)].filter(Boolean);
  return {
    stack: [
      { stack: [header, ...(grid ? [{ ...grid, margin: [0, 8, 0, 0] }] : [])], unbreakable: true },
      ...below.map(node => ({ ...node, margin: [0, 8, 0, 0] })),
    ],
    margin: [0, 0, 0, 10],
  };
}

// ── Secciones por categoría: [clave de la venta, título, (producto) => [[etiqueta, valor], …], bloque propio?]
// El cuarto elemento, opcional, pinta el servicio a su manera; si no lo hay o devuelve null, va la rejilla
// de pares en una tarjeta (`sectionBlock`).
// `planData` va primero: un paquete es el servicio principal de la línea (todo lo demás cuelga de
// él, spec 015), así que debe imprimirse antes que cualquier categoría suelta — nunca después.
// El paquete no imprime el proveedor: es una decisión de compra de la agencia, no un dato para el cliente.
const SECCIONES = [
  // Los pares son los del paquete por proveedor (solo el nombre: spec 060, ajuste 2026-11-28 — lo
  // demás, costo/ganancia/IVA, ya va en la tabla de precios, y el documento aparte); el de empresa
  // tiene su propio bloque (spec 054).
  ['planData', 'PAQUETES', (p) => [
    ['Plan', p.planName || p.packageName],
  ], (p, c) => (p.packageType === 'supplier' ? null : packageBlock(p, c))],
  // Sin pares: el alojamiento siempre se pinta con su bloque (spec 055).
  ['hotelData', 'ALOJAMIENTO', null, lodgingBlock],
  ['tourData', 'ACTIVIDADES Y TOURS', campoTour],
  ['cruiseData', 'CRUCEROS', campoCrucero],
  // `coverageAmount`/`contactNumber` es como queda una venta ya guardada; `coverage`/`phone` es el
  // campo crudo del formulario. `members` nunca se renombra al guardar una venta (queda en el
  // genérico `passengers`), así que sin el resto solo servía para una cotización.
  ['insuranceData', 'SEGURO MÉDICO / ASISTENCIA', (s) => [
    ['Tipo de seguro', s.insuranceType],
    ['Cobertura', (s.coverageAmount ?? s.coverage) ? dinero(s.coverageAmount ?? s.coverage) : null],
    ['Días de cobertura', s.coverageDays],
    ['Vigencia desde', fecha(s.startDate)], ['Vigencia hasta', fecha(s.endDate)],
    ['Teléfono', s.phone ?? s.contactNumber], ['Proveedor', s.supplier],
    ['Asegurados', nombres(s.members ?? s.passengers)],
  ]],
  ['carRentalData', 'RENTA DE VEHÍCULOS', (c) => [
    ['Conductor principal', c.mainDriver], ['N° licencia', c.licenseNumber], ['Categoría', c.vehicleCategory],
    ['Recogida', fecha(c.pickupDate)], ['Devolución', fecha(c.returnDate)], ['Lugar de recogida', c.pickupLocation],
    ['Tipo de seguro', c.insuranceType === 'all_risk' ? 'Todo riesgo' : (c.insuranceType ? 'Básico' : null)],
    ['Conductores adicionales', c.additionalDrivers], ['Tarjeta de garantía', c.guaranteeCreditCard],
  ]],
  // `passportNumber` es como queda una venta ya guardada; `docNumber` es el campo crudo del formulario.
  ['visaData', 'TRÁMITE DE VISAS', (v) => [
    ['Solicitante', v.fullName], ['Nacionalidad', v.nationality], ['N° pasaporte', v.passportNumber ?? v.docNumber],
    ['País al que aplica', v.countryApplying], ['Tipo de visa', v.visaType], ['Viaje estimado', fecha(v.estimatedTravelDate)],
  ]],
  // `city`/`address` es como queda una venta ya guardada; `fincaCity`/`fincaAddress` es el formulario crudo.
  ['fincaData', 'ALOJAMIENTO (FINCAS)', (f) => [
    ['Finca', f.fincaName], ['Ciudad / destino', f.city ?? f.fincaCity], ['Dirección', f.address ?? f.fincaAddress],
    ['Responsable', f.responsibleName], ['Documento', f.docNumber],
    ['Entrada', fecha(f.checkInDate)], ['Salida', fecha(f.checkOutDate)], ['Adultos', f.adultsCount], ['Niños', f.childrenCount],
    ['Mascotas', f.hasPets ? `Sí${f.petType ? ` - ${f.petType}` : ''}` : 'No'],
  ]],
  // `passportNumber` es como queda una venta ya guardada; `docNumber` es el campo crudo del formulario.
  ['migrationData', 'TRÁMITES MIGRATORIOS', (m) => [
    ['Pasajero', m.passengerName], ['Nacionalidad', m.nationality], ['Trámite / documento', m.requestedDocType],
    ['N° pasaporte', m.passportNumber ?? m.docNumber], ['Vencimiento', fecha(m.passportExpiry)], ['País destino', m.destinationCountry],
  ]],
  ['simCardData', 'SIM CARDS / CONECTIVIDAD', (s) => [
    ['Pasajero', s.passengerName], ['País destino', s.destinationCountry], ['Llegada', fecha(s.arrivalDate)],
    ['Plan de datos', s.dataPlan], ['Tipo de SIM', s.simType], ['Método de entrega', s.deliveryMethod],
  ]],
  // `venueName` es como queda una venta ya guardada; `placeName` es el campo crudo del formulario.
  // `city`/`address` no se habían agregado nunca: ni el nombre del lugar ni dónde queda.
  ['conventionData', 'EVENTOS Y CONVENCIONES', (c) => [
    ['Sede', c.venueName ?? c.placeName], ['Ciudad', c.city], ['Dirección', c.address],
    ['Organización / evento', c.organization], ['Contacto', c.contactName], ['Tipo de evento', c.eventType],
    ['Inicio', fecha(c.startDate)], ['Fin', fecha(c.endDate)], ['Asistentes', c.estimatedAttendance],
    ['Espacio requerido', c.requiredSpace], ['Servicio de alimentación', c.hasCatering ? `Sí${c.cateringNotes ? ` - ${c.cateringNotes}` : ''}` : 'No'],
  ]],
  ['passportData', 'TRÁMITE DE PASAPORTES', (p) => [
    ['Titular', p.fullName], ['N° identificación', p.idNumber], ['Ciudad de residencia', p.residenceCity],
    ['Tipo de trámite', p.processType], ['Viaje estimado', fecha(p.estimatedTravelDate)], ['Teléfono', p.phone],
  ]],
  ['petServiceData', 'TRANSPORTE DE MASCOTAS', (m) => [
    ['Dueño', m.ownerName], ['Mascota', m.petName], ['Especie / raza', [m.species, m.breed].filter(Boolean).join(' / ')],
    ['Peso / tamaño', [m.weight != null ? `${m.weight} kg` : null, m.size].filter(Boolean).join(' - ')],
    ['Tipo de viaje', m.travelType], ['Ruta / destino', m.destinationCountry], ['Fecha', fecha(m.travelDate)],
  ]],
  ['checkInData', 'ASISTENCIA CHECK-IN', (c) => [
    ['Pasajero', c.passengerName], ['Documento', c.docType && c.docNumber ? `${c.docType}: ${c.docNumber}` : c.docNumber],
    ['Vuelo / reserva', c.flightOrReservation], ['Fecha de viaje', fecha(c.travelDate)], ['Silla', c.seat],
    ['Equipaje', c.baggage], ['Necesidades especiales', c.specialNeeds],
  ]],
  ['restaurantData', 'RESERVAS DE RESTAURANTES', (r) => [
    ['Reserva a nombre', r.reservationName], ['Fecha y hora', fechaHora(r.date ?? r.dateTime, r.time)], ['N° personas', r.peopleCount],
    ['Mesa preferida', r.tablePreference], ['Tipo de menú', r.menuType],
    ['Restricciones', Array.isArray(r.dietaryRestrictions) ? r.dietaryRestrictions.join(', ') : r.dietaryRestrictions],
    ['Ocasión especial', r.specialOccasion],
  ]],
];

const vacio = (v) => v === null || v === undefined || v === '' || v === '—';

/** Pares etiqueta/valor en una rejilla de dos columnas. */
function rejilla(pares, c) {
  const celdas = pares.filter(([, v]) => !vacio(v)).map(([etiqueta, valor]) => ({
    stack: [{ text: etiqueta.toUpperCase(), style: 'etiqueta', color: c.tenue }, { text: String(valor), style: 'valor' }],
    margin: [0, 0, 8, 6],
  }));
  if (!celdas.length) return null;
  if (celdas.length % 2) celdas.push({ text: '' });
  const filas = [];
  for (let i = 0; i < celdas.length; i += 2) filas.push([celdas[i], celdas[i + 1]]);
  return { table: { widths: ['*', '*'], body: filas }, layout: 'noBorders' };
}

const titulo = (texto, c) => ({ text: texto, style: 'seccion', color: c.acento, margin: [0, 14, 0, 6] });
const tarjeta = (contenido, c) => ({
  table: { widths: ['*'], body: [[{ stack: contenido, margin: [8, 8, 8, 2] }]] },
  layout: { hLineColor: () => c.borde, vLineColor: () => c.borde, hLineWidth: () => 0.6, vLineWidth: () => 0.6 },
  margin: [0, 0, 0, 6],
});

/** Cómo se pinta un servicio de una sección: su bloque propio si lo tiene, o sus pares en una tarjeta. */
function sectionBlock([, , fields, ownBlock], item, c) {
  const own = ownBlock?.(item, c);
  if (own) return own;
  const grid = fields && rejilla(fields(item), c);
  return grid ? tarjeta([grid], c) : null;
}


// ── El itinerario de un tiquete (spec 056, opción A): el mismo lenguaje que paquete y alojamiento. Encabezado con
// la ruta, la aerolínea y la reserva; una ficha de vuelos con una fila por tramo (duración calculada) y la escala
// entre tramos seguidos; y una ficha de pasajeros con un asiento por tramo. Las rutas van con raya (–): la flecha
// no está en la Roboto que incrusta pdfmake.
const MAX_SEAT_COLUMNS = 4;

/**
 * Los tramos de un tiquete en orden, cada uno con la clave de su asiento (`asientos[].tramo`, spec 012) y su
 * sentido. Una venta guardada trae todos en `legs` y, si es ida y vuelta, se parten por el mayor hueco, como en
 * el calendario de vuelos; el formulario (cotización) los trae ya partidos en ida, escalas y regreso.
 */
function ticketLegs(t) {
  const formShape = Boolean(t.outboundStops?.length || t.returnLeg || t.returnStops?.length);
  const all = [...(t.legs || []), ...(t.outboundStops || []), ...(t.returnLeg ? [t.returnLeg] : []), ...(t.returnStops || [])]
    .map((leg, k) => ({ ...leg, seatKey: Number(leg.orden ?? k + 1) }));
  const departure = (l) => instantOf(l.date, l.time ?? l.departureTime);
  const arrival = (l) => instantOf(l.arrivalDate || l.date, l.arrivalTime);
  let returnFrom = all.length;
  if (formShape) {
    returnFrom = (t.legs?.length || 0) + (t.outboundStops?.length || 0);
  } else if (t.flightMode === 'round_trip' && all.length > 1) {
    const directions = roundTripDirections(all.map((l, k) => ({ id: k, orden: l.seatKey, salida: departure(l), llegada: arrival(l), sentido: l.direction })));
    const first = all.findIndex((_, k) => directions[k] === 'regreso');
    if (first > 0) returnFrom = first;
  }
  return { all, outbound: all.slice(0, returnFrom), inbound: all.slice(returnFrom), departure, arrival };
}

/** Los tiquetes de una venta: los sueltos y los que van dentro de un paquete (`includedProducts.ticket`). */
const ticketsOf = (sale) => [...(sale.ticketData || []), ...(sale.planData || []).flatMap(plan => plan.includedProducts?.ticket || [])];

function ticketBlock(t, airports, c) {
  const { all, outbound, inbound, departure, arrival } = ticketLegs(t);
  const roundTrip = t.flightMode === 'round_trip' || inbound.length > 0;
  const info = (code) => airports[code] || {};
  const city = (code, fallback) => info(code).city || fallback || code || '—';
  // La base no guarda el huso de cada aeropuerto y las horas son las locales: entre dos husos la resta daría una
  // duración falsa. Solo se calcula dentro de Colombia, que tiene uno solo. La escala sí es fiable siempre: sus
  // dos horas son del mismo aeropuerto.
  const sameZone = (l) => [l.origin, l.destination].every(code => String(info(code).country || '').trim().toLowerCase() === 'colombia');
  // Una venta guardada trae los nombres en `airlineName`/`baggagePlanName` (y en `airline`/`baggagePlan` sus ids);
  // el formulario de una cotización trae los nombres en `airline`/`baggagePlan`.
  const named = (v) => (v && !/^\d+$/.test(String(v)) ? String(v) : null);
  const mainAirline = t.airlineName || named(t.airline) || all.map(l => named(l.airline)).find(Boolean) || null;
  const baggage = t.baggagePlanName || named(t.baggagePlan);
  const first = outbound[0];
  const last = outbound[outbound.length - 1];
  const title = first && last ? `${city(first.origin, first.originCity)} – ${city(last.destination, last.destinationCity)}` : 'Tiquete aéreo';
  const stops = [outbound, inbound].reduce((sum, group) => sum + Math.max(0, group.length - 1), 0);
  const people = t.passengers || [];
  const header = blockHeader(title,
    [mainAirline, t.reservationNumber ? `Reserva ${t.reservationNumber}` : null, baggage ? `Equipaje ${baggage}` : null].filter(Boolean).join(' · '),
    [all.length ? (roundTrip ? 'Ida y regreso' : 'Solo ida') : null, all.length ? (stops ? plural(stops, 'escala', 'escalas') : 'Directo') : null,
      people.length ? plural(people.length, 'pasajero', 'pasajeros') : null], c);

  // Vuelos: por cada sentido, una fila con su nombre y su fecha, sus tramos y, entre dos tramos, la escala.
  const rows = [];
  const dayOf = (l) => [departure(l) ? weekdayFormat.format(departure(l)).replace(/\.$/, '') : null, fecha(l.date)].filter(Boolean).join(' ');
  const groupRow = (name, l) => rows.push([{ text: [name, l?.date ? dayOf(l) : null].filter(Boolean).join(' · ').toUpperCase(), colSpan: 4, ...LABEL, color: c.primario, margin: [0, 6, 0, 0] }, {}, {}, {}]);
  const point = (code, cityName, day, time, otherDay, align) => {
    const at = instantOf(day, time);
    const clock = at && hasTime(day, time) ? clockFormat.format(at) : null;
    const extraDay = day && otherDay && day !== otherDay ? fecha(day) : null;
    return { stack: [
      { text: code || '—', bold: true, fontSize: 13, alignment: align },
      { text: [clock, extraDay].filter(Boolean).join(' · ') || ' ', fontSize: 8.5, alignment: align },
      { text: cityName || ' ', fontSize: 7.5, color: c.tenue, alignment: align },
    ] };
  };
  const legRow = (l, groupDay) => {
    const time = l.time ?? l.departureTime;
    const duration = sameZone(l) && hasTime(l.date, time) && hasTime(l.arrivalDate || l.date, l.arrivalTime) ? durationLabel(departure(l), arrival(l)) : null;
    const otherAirline = named(l.airline) && named(l.airline) !== mainAirline ? named(l.airline) : null;
    rows.push([
      { stack: [{ text: l.flightNumber || '—', bold: true, fontSize: 9, color: c.acento }, ...(otherAirline ? [{ text: otherAirline, fontSize: 7, color: c.tenue }] : [])], margin: [0, 3, 0, 0] },
      point(l.origin, city(l.origin, l.originCity), l.date, time, groupDay, 'left'),
      duration ? {
        table: { widths: ['*'], body: [[{ text: duration, fontSize: 7, color: c.tenue, alignment: 'center' }]] },
        layout: { hLineWidth: (i) => (i === 1 ? 0.6 : 0), vLineWidth: () => 0, hLineColor: () => c.borde, paddingTop: () => 6, paddingBottom: () => 1 },
        margin: [6, 0, 6, 0],
      } : { text: '' },
      point(l.destination, city(l.destination, l.destinationCity), l.arrivalDate || l.date, l.arrivalTime, l.date, 'right'),
    ]);
  };
  // La escala es la espera en el aeropuerto entre dos tramos seguidos del mismo sentido; sin horas, solo el lugar.
  const layoverRow = (prev, next) => {
    const wait = hasTime(prev.arrivalDate || prev.date, prev.arrivalTime) && hasTime(next.date, next.time ?? next.departureTime)
      ? durationLabel(arrival(prev), departure(next)) : null;
    rows.push([{ text: `Escala en ${city(next.origin, next.originCity)}${wait ? ` · ${wait} entre vuelos` : ''}`, colSpan: 4, fontSize: 7.5, color: c.tenue, alignment: 'center', margin: [0, 1, 0, 1] }, {}, {}, {}]);
  };
  const addGroup = (name, group) => {
    if (!group.length) return;
    groupRow(name, group[0]);
    group.forEach((l, k) => { if (k) layoverRow(group[k - 1], l); legRow(l, group[0].date); });
  };
  addGroup(roundTrip ? 'Ida' : null, outbound);
  addGroup('Regreso', inbound);
  // Una sola tabla, con la cabecera repetida: un itinerario largo, o una página con imágenes altas de encabezado
  // y pie, pasa de página entre filas. Agrupado en un bloque que no se parte desaparecía del PDF.
  const flights = rows.length ? {
    table: {
      headerRows: 1, widths: [52, 'auto', '*', 'auto'],
      body: [
        [{ columns: [
          { text: 'VUELOS', bold: true, fontSize: 7.5, characterSpacing: 0.8, color: c.primario },
          { text: plural(all.length, 'tramo', 'tramos'), fontSize: 7.5, color: c.tenue, alignment: 'right' },
        ], colSpan: 4, fillColor: c.fondo, margin: [4, 2, 4, 2] }, {}, {}, {}],
        ...rows,
      ],
    },
    layout: {
      hLineWidth: (i, node) => (i === 0 || i === node.table.body.length ? 0.6 : 0),
      vLineWidth: (i, node) => (i === 0 || i === node.table.widths.length ? 0.6 : 0),
      hLineColor: () => c.borde, vLineColor: () => c.borde,
      paddingLeft: (i) => (i === 0 ? 8 : 0), paddingRight: (i, node) => (i === node.table.widths.length - 1 ? 8 : 0), paddingTop: () => 2, paddingBottom: () => 2,
    },
  } : null;

  return {
    stack: [
      { ...header, unbreakable: true },
      ...(flights ? [{ ...flights, margin: [0, 8, 0, 0] }] : []),
      ...(people.length ? [{ ...passengersCard(t, all, c), margin: [0, 8, 0, 0] }] : []),
    ],
    margin: [0, 0, 0, 10],
  };
}

/**
 * Los pasajeros del tiquete: documento, tiquete y un asiento por tramo (una columna por tramo hasta cuatro; con
 * más, una columna con todos). La reserva de cada uno solo sale si alguno no tiene la del tiquete (spec 012: sin
 * la suya, la del titular o la del tiquete). Columnas sin ningún dato no se pintan.
 */
function passengersCard(t, legs, c) {
  const people = t.passengers || [];
  const holder = people.find(p => p.esTitular) || people[0];
  const reservationOf = (p) => p.nroReserva || holder?.nroReserva || t.reservationNumber || null;
  const seatOf = (p, l, k) => {
    const own = (Array.isArray(p.asientos) ? p.asientos : []).find(a => Number(a.tramo) === l.seatKey)?.asiento;
    return own || l.seat || (k === 0 ? p.asiento : null) || null;
  };
  const docOf = (p) => p.docNumber || p.nroDocumento || null;
  const anySeat = people.some(p => legs.some((l, k) => seatOf(p, l, k)));
  const columns = [
    { title: 'Pasajero', width: '*', cell: (p) => ({ text: [{ text: p.name || p.nombreCompleto || '—' }, ...(p.esTitular ? [{ text: '  · titular', color: c.tenue, fontSize: 7.5 }] : [])] }) },
    people.some(docOf) && { title: 'Documento', width: 'auto', cell: (p) => docOf(p) || '—' },
    people.some(p => reservationOf(p) && reservationOf(p) !== t.reservationNumber) && { title: 'Reserva', width: 'auto', cell: (p) => reservationOf(p) || '—' },
    people.some(p => p.nroTiquete) && { title: 'Tiquete', width: 'auto', cell: (p) => p.nroTiquete || '—' },
    ...(anySeat && legs.length <= MAX_SEAT_COLUMNS
      ? legs.map((l, k) => ({ title: `${l.origin || '—'} – ${l.destination || '—'}`, width: 'auto', align: 'center', cell: (p) => (seatOf(p, l, k) ? { text: seatOf(p, l, k), bold: true } : { text: '—', color: c.tenue }) }))
      : anySeat ? [{ title: 'Asientos', width: 'auto', cell: (p) => {
        const lines = legs.map((l, k) => (seatOf(p, l, k) ? { text: [{ text: `${l.origin} – ${l.destination}  `, color: c.tenue }, { text: seatOf(p, l, k), bold: true }], noWrap: true } : null)).filter(Boolean);
        return lines.length ? { stack: lines } : { text: '—', color: c.tenue };
      } }] : []),
  ].filter(Boolean);
  const titleRow = [{ columns: [
    { text: 'PASAJEROS', bold: true, fontSize: 7.5, characterSpacing: 0.8, color: c.primario },
    { text: String(people.length), fontSize: 7.5, color: c.tenue, alignment: 'right' },
  ], colSpan: columns.length, fillColor: c.fondo, margin: [4, 2, 4, 2] }, ...columns.slice(1).map(() => ({}))];
  const headRow = columns.map(col => ({ text: col.title.toUpperCase(), ...LABEL, color: c.tenue, alignment: col.align || 'left' }));
  return {
    table: {
      headerRows: 2, widths: columns.map(col => col.width),
      body: [titleRow, headRow, ...people.map(p => columns.map(col => ({ fontSize: 8.5, alignment: col.align || 'left', ...(() => { const v = col.cell(p); return typeof v === 'string' ? { text: v } : v; })() })))],
    },
    layout: {
      hLineWidth: (i, node) => (i === 0 || i === node.table.body.length ? 0.6 : i > 2 ? 0.4 : 0),
      vLineWidth: (i, node) => (i === 0 || i === node.table.widths.length ? 0.6 : 0),
      hLineColor: () => c.borde, vLineColor: () => c.borde,
      paddingLeft: () => 6, paddingRight: () => 6, paddingTop: () => 4, paddingBottom: () => 4,
    },
  };
}

// Lo que cuelga de un paquete (`includedProducts`, por slug): cada servicio con el formato de su sección.
function bloquesDeHijos(plan, aeropuertos, c) {
  const bloques = [];
  for (const [slug, lista] of Object.entries(plan.includedProducts || {})) {
    if (!lista?.length) continue;
    const { label, responseKey } = META[slug];
    const seccion = SECCIONES.find(([clave]) => clave === responseKey);
    const items = slug === 'ticket'
      ? lista.map(t => ticketBlock(t, aeropuertos, c))
      : lista.map(x => sectionBlock(seccion, x, c)).filter(Boolean);
    if (items.length) bloques.push(titulo(`${label} incluido en ${plan.planName || plan.packageName || 'el paquete'}`, c), ...items);
  }
  return bloques;
}

module.exports = {
  fecha, fechaHora, dinero, nombres,
  SECCIONES, vacio, rejilla, titulo, tarjeta, sectionBlock, packageBlock, lodgingBlock, nightsBetween, durationLabel, ticketBlock, ticketsOf, bloquesDeHijos, cruiseItinerary,
};
