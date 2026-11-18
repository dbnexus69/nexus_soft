/**
 * El historial de correcciones (spec 045) en palabras de la pantalla.
 *
 * El servidor guarda cada cambio con la ruta del campo en el formulario (`outboundStops.0.flightNumber`), que
 * es lo estable y lo que se compara. Aquí solo se traduce para leerlo: «Número de vuelo (escala 1 de la ida):
 * cambió de AV102 a AV103». Lo guardado no cambia. Desde que el servidor guarda `contexto` (el nombre del pasajero y la
 * ruta del tramo de ese momento), se lee «Asiento (Ana Ruiz, MDE → CTG)»; las correcciones anteriores no lo traen y se
 * leen por posición («Asiento 2 (pasajero 1)»).
 */

// Las etiquetas de los formularios del asistente de venta. Un campo que falte se muestra como «Otro dato».
const FIELDS: Record<string, string> = {
  // Comunes
  supplier: "Proveedor", supplierName: "Proveedor", supplierCost: "Costo del proveedor", ta: "Ganancia (TA)",
  incluyeIva: "Lleva IVA", supplierPaymentMethod: "Método de pago al proveedor", observations: "Observaciones",
  observaciones: "Observaciones", confirmationNumber: "Número de confirmación", reservationNumber: "Número de reserva",
  destination: "Destino", destinationCountry: "País de destino", startDate: "Fecha de inicio", endDate: "Fecha de fin",
  travelDate: "Fecha de viaje", returnDate: "Fecha de regreso", date: "Fecha", dateTime: "Fecha y hora",
  city: "Ciudad", address: "Dirección", phone: "Teléfono", email: "Correo", contactName: "Contacto",
  nights: "Noches", adultsCount: "Adultos", childrenCount: "Menores", childrenAges: "Edad del menor",
  peopleCount: "Personas", specialNeeds: "Necesidades especiales",
  // Personas
  name: "Nombre", fullName: "Nombre", passengerName: "Pasajero", docType: "Tipo de documento",
  docNumber: "Número de documento", idNumber: "Número de documento", birthDate: "Fecha de nacimiento",
  nationality: "Nacionalidad", nacionalidad: "Nacionalidad", esTitular: "Titular", titular: "Titular",
  nroReserva: "Número de reserva", nroTiquete: "Número de tiquete", asiento: "Asiento", seat: "Asiento",
  passportExpiry: "Vencimiento del pasaporte", passportExpiration: "Vencimiento del pasaporte",
  medicalConditions: "Condiciones médicas", residenceCity: "Ciudad de residencia",
  // Tiquete y vuelos
  airline: "Aerolínea", flightMode: "Tipo de vuelo", flightNumber: "Número de vuelo", origin: "Origen",
  arrivalDate: "Llegada", baggagePlan: "Plan de equipaje", baggage: "Equipaje", ticketNumber: "Número de tiquete",
  hasStops: "Tiene escalas", returnHasStops: "El regreso tiene escalas", flightOrReservation: "Vuelo o reserva",
  flightDepartureDate: "Salida del vuelo de ida", flightDepartureArrivalDate: "Llegada del vuelo de ida",
  flightReturnDate: "Salida del vuelo de regreso", flightReturnArrivalDate: "Llegada del vuelo de regreso",
  // Hotel y paquete
  hotelName: "Hotel", hotelType: "Tipo de hotel", checkInDate: "Fecha de entrada", checkOutDate: "Fecha de salida",
  packageType: "Tipo de paquete", packageId: "Paquete", packageRateId: "Tarifa del paquete", planName: "Plan",
  transportType: "Tipo de transporte", transportCompany: "Empresa de transporte", diningPlan: "Plan de alimentación",
  // Seguro, migración, visa, pasaporte
  insuranceType: "Tipo de seguro", coverage: "Cobertura", coverageDays: "Días de cobertura", tripDuration: "Duración del viaje",
  processType: "Trámite", visaType: "Tipo de visa", countryApplying: "País", preferredDate: "Fecha preferida",
  estimatedTravelDate: "Fecha estimada de viaje", requestedDocType: "Documento solicitado", deliveryMethod: "Entrega",
  // SIM, auto, finca, tour
  simType: "Tipo de SIM", dataPlan: "Plan de datos", vehicleCategory: "Categoría del vehículo",
  pickupLocation: "Lugar de recogida", pickupDate: "Fecha de recogida", pickupPoint: "Punto de recogida",
  mainDriver: "Conductor principal", licenseNumber: "Número de licencia", guaranteeCreditCard: "Tarjeta de garantía",
  fincaName: "Finca", fincaAddress: "Dirección de la finca", fincaCity: "Ciudad de la finca", hasPets: "Lleva mascotas",
  selectedTour: "Tour", guideLanguage: "Idioma del guía", needsTransport: "Necesita transporte",
  // Crucero
  cruiseLine: "Naviera", shipName: "Barco", cabinCategory: "Categoría del camarote", cabinNumber: "Camarote",
  gratuitiesIncluded: "Propinas incluidas", port: "Puerto",
  // Convención, restaurante, mascota
  eventType: "Tipo de evento", venueName: "Lugar", organization: "Organización", organizacion: "Organización",
  estimatedAttendance: "Asistentes", requiredSpace: "Espacio", avEquipment: "Equipos audiovisuales",
  hasCatering: "Catering", cateringNotes: "Notas de catering", reservationName: "A nombre de",
  menuType: "Menú", tablePreference: "Mesa", dietaryRestrictions: "Restricciones alimentarias",
  specialOccasion: "Ocasión especial", petName: "Mascota", petType: "Tipo de mascota", species: "Especie",
  especie: "Especie", breed: "Raza", raza: "Raza", size: "Tamaño", tamanoMascota: "Tamaño", weight: "Peso",
  responsibleName: "Responsable", travelType: "Tipo de viaje",
};

// Elementos de una lista: cómo se llama el n-ésimo.
const LISTS: Record<string, (n: number) => string> = {
  legs: n => `tramo ${n} de la ida`,
  outboundStops: n => `escala ${n} de la ida`,
  returnStops: n => `escala ${n} del regreso`,
  passengers: n => `pasajero ${n}`,
  members: n => `integrante ${n}`,
  guests: n => `huésped ${n}`,
  personas: n => `persona ${n}`,
  itinerary: n => `parada ${n}`,
  asientos: n => `asiento ${n}`,
  additionalDrivers: n => `conductor adicional ${n}`,
  childrenAges: n => `menor ${n}`,
};

// Femeninos, para el artículo de un elemento entero agregado o quitado («Se quitó la escala 1 de la ida»).
const FEMININE = new Set(["outboundStops", "returnStops", "personas", "itinerary"]);
// Un tramo tiene salida y llegada, no «fecha».
const LEG_FIELDS: Record<string, string> = { date: "Salida", arrivalDate: "Llegada" };
const LEG_LISTS = new Set(["legs", "outboundStops", "returnStops", "returnLeg"]);
const PEOPLE_LISTS = new Set(["passengers", "guests", "members", "personas"]);

type Kind = "person" | "leg" | "seat" | "other";
export interface CorrectionChange {
  campo: string;
  antes: unknown;
  despues: unknown;
  contexto?: { pasajero?: string; tramo?: string };
}

const VALUES: Record<string, Record<string, string>> = {
  flightMode: { one_way: "Solo ida", round_trip: "Ida y regreso", multi_city: "Varios destinos" },
};

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// Las fechas se leen por su forma, que es la de su selector en `lineToForm`, no por el nombre del campo:
// un instante con zona (`DateTimePicker`) lleva siempre la hora, también a medianoche; un día solo
// (`AAAA-MM-DD`) no tiene hora; un día y hora sin zona (parada de crucero, spec 044) se muestra como se
// escribió, sin convertir de zona.
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const WALL_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(:\d{2}(\.\d+)?)?$/;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const dateTimeFormat = (timeZone: string) => new Intl.DateTimeFormat("es-CO", {
  timeZone, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true,
});
const BOGOTA = dateTimeFormat("America/Bogota");
const AS_WRITTEN = dateTimeFormat("UTC");

function readableDate(text: string): string | null {
  if (INSTANT.test(text)) {
    const date = new Date(text);
    return Number.isNaN(date.getTime()) ? null : BOGOTA.format(date);
  }
  const wall = text.match(WALL_TIME);
  if (wall) return AS_WRITTEN.format(new Date(Date.UTC(+wall[1], +wall[2] - 1, +wall[3], +wall[4], +wall[5])));
  const day = text.match(DAY);
  return day ? `${day[3]}/${day[2]}/${day[1]}` : null;
}

/** De la ruta, el campo y dónde está: `outboundStops.0.flightNumber` → «Número de vuelo» y «escala 1 de la ida». */
function describePath(path: string): { field: string; where: string[]; kinds: Kind[]; article: string; inLeg: boolean } {
  const parts = path.split(".");
  const where: string[] = [];
  const kinds: Kind[] = [];
  let field = "";
  let article = "";
  let inLeg = false;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const next = parts[i + 1];
    if (next !== undefined && /^\d+$/.test(next) && LISTS[part]) {
      where.push(LISTS[part](Number(next) + 1));
      kinds.push(PEOPLE_LISTS.has(part) ? "person" : LEG_LISTS.has(part) ? "leg" : part === "asientos" ? "seat" : "other");
      article = FEMININE.has(part) ? "la" : "el";
      inLeg = LEG_LISTS.has(part);
      i++;
    } else if (part === "returnLeg") {
      where.push("vuelo de regreso");
      kinds.push("leg");
      article = "el";
      inLeg = true;
    } else if (/^\d+$/.test(part)) {
      where.push(`elemento ${Number(part) + 1}`);
      kinds.push("other");
    } else {
      field = part;
    }
  }
  return { field, where: where.reverse(), kinds: kinds.reverse(), article, inLeg };
}

/** Un valor como se lee en pantalla: vacío es «—», fechas en hora de Bogotá, un objeto en una línea. */
function readable(value: unknown, field: string, cardName?: (id: string) => string | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Sí" : "No";
  if (typeof value === "object") {
    const o = value as Record<string, unknown>;
    if (o.origin && o.destination) return `${o.origin} → ${o.destination}`;
    if (o.port) return String(o.port);
    if (o.asiento) return String(o.asiento);
    return String(o.name || o.fullName || o.petName || "un elemento");
  }
  const text = String(value);
  if (field === "supplierPaymentMethod") return cardName?.(text) || text;
  if (VALUES[field]?.[text]) return VALUES[field][text];
  const date = readableDate(text);
  if (date) return date;
  if ((field === "supplierCost" || field === "ta") && !Number.isNaN(Number(text))) {
    return Number(text).toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
  }
  return text;
}

/**
 * Una línea del historial en lenguaje natural.
 * «Número de vuelo (escala 1 de la ida): cambió de AV102 a AV103», «Aerolínea: se agregó Aeroméxico»,
 * «Se agregó el pasajero 3: Luis Gil».
 */
export function describeCorrection(change: CorrectionChange, cardName?: (id: string) => string | undefined): string {
  const { field, where, kinds, article, inLeg } = describePath(change.campo);
  const before = readable(change.antes, field, cardName);
  const after = readable(change.despues, field, cardName);
  const empty = (v: string) => v === "—";

  // Un elemento entero de una lista que se agregó o se quitó (un pasajero, un tramo).
  if (!field) {
    const what = where.length ? `${article} ${where.join(", ")}` : "un elemento";
    if (empty(before)) return `Se agregó ${what}: ${after}`;
    if (empty(after)) return `Se quitó ${what}: ${before}`;
    return `${capitalize(what)}: cambió de ${before} a ${after}`;
  }

  const ctx = change.contexto;
  if (ctx) {
    // El pasajero por su nombre y el tramo por su ruta; el número de asiento sobra.
    const context = where.flatMap((w, i) => {
      if (kinds[i] === "person") return [ctx.pasajero || w];
      if (kinds[i] === "leg") return [ctx.tramo || w];
      return kinds[i] === "seat" ? [] : [w];
    });
    if (ctx.tramo && !kinds.includes("leg")) context.push(ctx.tramo);
    const label = (inLeg && LEG_FIELDS[field]) || FIELDS[field] || "Otro dato";
    const subject = context.length ? `${label} (${context.join(", ")})` : label;
    if (empty(before)) return `${subject}: se agregó ${after}`;
    if (empty(after)) return `${subject}: se quitó ${before}`;
    return `${subject}: cambió de ${before} a ${after}`;
  }

  // «Asiento 2 (pasajero 1)», no «Asiento (asiento 2, pasajero 1)».
  const ownItem = field === "asiento" && where[0]?.startsWith("asiento ");
  const label = ownItem ? capitalize(where[0]) : (inLeg && LEG_FIELDS[field]) || FIELDS[field] || "Otro dato";
  const context = ownItem ? where.slice(1) : where;
  const subject = context.length ? `${label} (${context.join(", ")})` : label;
  if (empty(before)) return `${subject}: se agregó ${after}`;
  if (empty(after)) return `${subject}: se quitó ${before}`;
  return `${subject}: cambió de ${before} a ${after}`;
}
