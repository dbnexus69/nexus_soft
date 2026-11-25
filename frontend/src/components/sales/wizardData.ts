import {
  SaleProductId,
  TicketData,
  HotelData,
  InsuranceData,
  PlanData,
  CheckInData,
  MigrationData,
  SimCardData,
  CarRentalData,
  FincaData,
  TourData,
  CruiseData,
  ConventionData,
  RestaurantData,
  VisaData,
  PassportData,
  PetServiceData,
  GuestInfo,
} from "../../types";

import imgTiqueteria from "../../assets/tiqueteria.webp";
import imgHoteleria from "../../assets/hoteleria.webp";
import imgSeguros from "../../assets/seguros.webp";
import imgPlanes from "../../assets/planes.webp";
import type { Client } from "../../types";

export const PRODUCT_IMAGES: Record<string, string> = {
  ticket: imgTiqueteria,
  hotel: imgHoteleria,
  insurance: imgSeguros,
  plan: imgPlanes,
};

export interface PaymentData {
  amount: number;
  methodId: string;
  methodName: string;
  reference: string;
  /** Spec 047: el día del abono en una venta con fecha anterior; vacío = el de la venta. */
  date?: string;
}

export interface WizardFormData {
  clientId: string;
  /** Registro completo del cliente elegido en el selector. El catálogo ya no
   *  viaja entero al navegador, así que no se puede volver a buscar por nombre. */
  clientData?: ClienteDelFormulario;
  commissionAgentId: string;
  commissionAgentName: string;
  responsableId?: string;
  responsableName?: string;
  commissionAgentPercentage: string;
  commissionAgentAmount: string;
  commissionAgentRetentionPercentage: string;
  commissionAgentNetPayment: string;
  asesorId: string;
  asesorName: string;
  selectedProducts: SaleProductId[];
  observations: string;
  paymentMethod: string;
  payments?: PaymentData[];
  total: string;
  ta: string;
  iva: string;
  supplierCost: string;
  status: string;
  isCredit: boolean;
  creditDueDate: string;
  /** Spec 047: el día de la venta si es anterior a hoy (solo con `sales.backdate`); vacío = hoy. */
  saleDate?: string;
  tickets: TicketData[];
  hotels: HotelData[];
  insurances: InsuranceData[];
  plans: PlanData[];
  checkIns: CheckInData[];
  migrations: MigrationData[];
  simCards: SimCardData[];
  carRentals: CarRentalData[];
  fincas: FincaData[];
  tours: TourData[];
  cruises: CruiseData[];
  conventions: ConventionData[];
  restaurants: RestaurantData[];
  visas: VisaData[];
  passports: PassportData[];
  petServices: PetServiceData[];
}

export interface WizardProps {
  onClose: () => void;
  onSuccess: (msg: string) => void;
}

export const INITIAL_TICKET = (client?: ClienteDelFormulario): TicketData => ({
  airline: "",
  supplier: "",
  reservationNumber: "",
  flightNumber: "",
  departureDate: "",
  arrivalDate: "",
  supplierCost: 0,
  ta: 0,
  incluyeIva: true,
  supplierPaymentMethod: "",
  baggagePlan: "",
  ticketNumber: "",
  seatNumber: "",
  flightMode: "one_way",
  hasStops: false,
  returnHasStops: false,
  outboundStops: [],
  returnStops: [],
  legs: [{ origin: "", destination: "", flightNumber: "", seat: "", date: "", airline: "", baggagePlan: "" }],
  // Sin cliente (cotizando, spec 007) no hay titular que ponerle: un pasajero en
  // blanco con `esTitular: true` igual exige su número de reserva al validar en una
  // venta. En una venta real siempre hay cliente para este punto (el paso 1 lo
  // exige antes de llegar aquí), así que esto no le cambia nada a ese camino.
  passengers: client ? [
    {
      name: client?.name || "",
      docType: client?.docType || "",
      docNumber: client?.docNumber || "",
      birthDate: client?.birthDate ? client.birthDate.split('T')[0] : "",
      esTitular: true,
      asiento: "",
      nroReserva: "",
      nroTiquete: ""
    }
  ] : [],
});

export const INITIAL_HOTEL = (client?: ClienteDelFormulario): HotelData => ({
  hotelName: "",
  destination: "",
  supplier: "",
  reservationNumber: "",
  startDate: "",
  endDate: "",
  supplierCost: 0,
  ta: 0,
  incluyeIva: true,
  supplierPaymentMethod: "",
  hotelType: "",
  observations: "",
  // Sin cliente (cotizando, spec 007) no hay huésped que precargar.
  guests: client ? [
    {
      name: client?.name || "",
      docType: client?.docType || "",
      docNumber: client?.docNumber || "",
    },
  ] : [],
});

export const INITIAL_INSURANCE = (client?: ClienteDelFormulario): InsuranceData => ({
  insuranceType: "",
  phone: client?.phone || "",
  supplier: "",
  supplierCost: 0,
  ta: 0,
  incluyeIva: true,
  supplierPaymentMethod: "",
  coverage: 0,
  coverageDays: 0,
  startDate: "",
  endDate: "",
  // Sin cliente (cotizando, spec 007) no hay asegurado que precargar.
  members: client ? [
    {
      name: client?.name || "",
      docType: client?.docType || "",
      docNumber: client?.docNumber || "",
    },
  ] : [],
});

export const INITIAL_PLAN = (client?: ClienteDelFormulario): PlanData => ({
  planName: "",
  packageId: "",
  packageName: "",
  packageRateId: "",
  hotelName: "",
  supplier: "",
  supplierCost: 0,
  ta: 0,
  incluyeIva: true,
  supplierPaymentMethod: "",
  reservationNumber: "",
  confirmationNumber: "",
  observations: "",
  flightNumber: "",
  ticketNumber: "",
  adultsCount: 2,
  childrenCount: 0,
  startDate: "",
  endDate: "",
  flightDepartureDate: "",
  flightDepartureArrivalDate: "",
  flightReturnDate: "",
  flightReturnArrivalDate: "",
  hotelCheckIn: "",
  hotelCheckOut: "",
  airline: "",
  // Sin cliente (cotizando, spec 007) no hay huésped que precargar.
  guests: client ? [
    {
      name: client?.name || "",
      docType: client?.docType || "",
      docNumber: client?.docNumber || "",
    },
  ] : [],
  packageType: "own",
  voucher: undefined,
  sendVoucher: false,
});

export const INITIAL_CHECKIN = (client?: ClienteDelFormulario): CheckInData => ({
  passengerName: client?.name || "",
  docType: client?.docType || "CC",
  docNumber: client?.docNumber || "",
  flightOrReservation: "",
  travelDate: "",
  seat: "",
  baggage: "",
  phone: client?.phone || "",
  specialNeeds: "",
  needsWheelchair: false,
  voucher: undefined,
  sendVoucher: false,
  supplierName: "",
  supplierCost: 0,
  ta: 0,
  incluyeIva: true,
});

export const INITIAL_MIGRATION = (client?: ClienteDelFormulario): MigrationData => ({
  passengerName: client?.name || "",
  birthDate: client?.birthDate ? client.birthDate.split('T')[0] : "",
  nationality: "",
  docType: client?.docType || "CC",
  docNumber: client?.docNumber || "",
  passportExpiry: "",
  destinationCountry: "",
  requestedDocType: "Visa Turismo",
  email: client?.email || "",
  voucher: undefined,
  sendVoucher: false,
  supplierName: "",
  supplierCost: 0,
  ta: 0,
  incluyeIva: true,
});

export const INITIAL_SIMCARD = (client?: ClienteDelFormulario): SimCardData => ({
  passengerName: client?.name || "",
  docType: client?.docType || "CC",
  docNumber: client?.docNumber || "",
  destinationCountry: "",
  arrivalDate: "",
  tripDuration: "",
  dataPlan: "",
  simType: "eSIM",
  deliveryMethod: "Correo Electrónico",
  email: client?.email || "",
  voucher: undefined,
  sendVoucher: false,
  supplierName: "",
  supplierCost: 0,
  ta: 0,
  incluyeIva: true,
});

export const INITIAL_CAR_RENTAL = (client?: ClienteDelFormulario): CarRentalData => ({
  mainDriver: client?.name || "",
  licenseNumber: "",
  pickupDate: "",
  returnDate: "",
  pickupLocation: "Aeropuerto",
  vehicleCategory: "compacto",
  additionalDrivers: 0,
  insuranceType: "basic",
  guaranteeCreditCard: "",
  voucher: undefined,
  sendVoucher: false,
  supplierName: "",
  supplierCost: 0,
  ta: 0,
  incluyeIva: true,
});

export const INITIAL_FINCA = (client?: ClienteDelFormulario): FincaData => ({
  fincaName: "",
  fincaAddress: "",
  fincaCity: "",
  observations: "",
  responsibleName: client?.name || "",
  docType: client?.docType || "CC",
  docNumber: client?.docNumber || "",
  checkInDate: "",
  checkOutDate: "",
  adultsCount: 2,
  childrenCount: 0,
  hasPets: false,
  petType: "",
  additionalServices: [],
  phone: client?.phone || "",
  voucher: undefined,
  sendVoucher: false,
  supplierName: "",
  supplierCost: 0,
  ta: 0,
  incluyeIva: true,
});

export const INITIAL_TOUR = (client?: ClienteDelFormulario): TourData => ({
  passengerName: client?.name || "",
  selectedTour: "",
  preferredDate: "",
  adultsCount: 2,
  childrenCount: 0,
  childrenAges: "",
  guideLanguage: "español",
  needsTransport: false,
  pickupPoint: "",
  medicalConditions: "",
  phone: client?.phone || "",
  observations: "",
  voucher: undefined,
  sendVoucher: false,
  supplierName: "",
  supplierCost: 0,
  ta: 0,
  incluyeIva: true,
  // Sin cliente (cotizando, spec 007) no hay acompañante que precargar.
  guests: client ? [{ name: client?.name || "", docType: client?.docType || "CC", docNumber: client?.docNumber || "" }] : [],
  vouchers: [],
});

export const INITIAL_CRUISE = (client?: ClienteDelFormulario): CruiseData => ({
  cruiseLine: "",
  shipName: "",
  reservationNumber: "",
  cabinCategory: "",
  cabinNumber: "",
  nights: undefined,
  itinerary: [],
  diningPlan: "",
  gratuitiesIncluded: false,
  adultsCount: 2,
  childrenCount: 0,
  phone: client?.phone || "",
  observations: "",
  voucher: undefined,
  sendVoucher: false,
  supplierName: "",
  supplierCost: 0,
  ta: 0,
  incluyeIva: true,
  guests: client ? [{ name: client?.name || "", docType: client?.docType || "CC", docNumber: client?.docNumber || "" }] : [],
  vouchers: [],
});

export const INITIAL_CONVENTION = (client?: ClienteDelFormulario): ConventionData => ({
  city: "",
  address: "",
  placeName: "",
  organization: "",
  contactName: client?.name || "",
  startDate: "",
  endDate: "",
  estimatedAttendance: 0,
  requiredSpace: "sala A",
  eventType: "congreso",
  avEquipment: [],
  hasCatering: false,
  cateringNotes: "",
  email: client?.email || "",
  voucher: undefined,
  sendVoucher: false,
  supplierName: "",
  supplierCost: 0,
  ta: 0,
  incluyeIva: true,
});

export const INITIAL_RESTAURANT = (client?: ClienteDelFormulario): RestaurantData => ({
  reservationName: client?.name || "",
  dateTime: "",
  peopleCount: 2,
  tablePreference: "interior",
  menuType: "à la carte",
  dietaryRestrictions: [],
  specialOccasion: "cumpleaños",
  phone: client?.phone || "",
  voucher: undefined,
  sendVoucher: false,
  supplierName: "",
  supplierCost: 0,
  ta: 0,
  incluyeIva: true,
});

export const INITIAL_VISA = (client?: ClienteDelFormulario): VisaData => ({
  fullName: client?.name || "",
  birthDate: client?.birthDate ? client.birthDate.split('T')[0] : "",
  nationality: "",
  docType: client?.docType || "CC",
  docNumber: client?.docNumber || "",
  passportExpiration: "",
  countryApplying: "",
  visaType: "turista",
  estimatedTravelDate: "",
  email: client?.email || "",
  voucher: undefined,
  sendVoucher: false,
  supplierName: "",
  supplierCost: 0,
  ta: 0,
  incluyeIva: true,
});

export const INITIAL_PASSPORT = (client?: ClienteDelFormulario): PassportData => ({
  fullName: client?.name || "",
  idNumber: client?.docNumber || "",
  birthDate: client?.birthDate ? client.birthDate.split('T')[0] : "",
  residenceCity: "",
  processType: "primera vez",
  estimatedTravelDate: "",
  phone: client?.phone || "",
  voucher: undefined,
  sendVoucher: false,
  supplierName: "",
  supplierCost: 0,
  ta: 0,
  incluyeIva: true,
});

export const INITIAL_PET_SERVICE = (client?: ClienteDelFormulario): PetServiceData => ({
  ownerName: client?.name || "",
  petName: "",
  species: "perro",
  breed: "",
  weight: 0,
  size: "mediano",
  travelType: "cabina",
  travelDate: "",
  destinationCountry: "",
  medicalConditions: "",
  phone: client?.phone || "",
  transportCompany: "",
  observations: "",
  voucher: undefined,
  sendVoucher: false,
  supplierName: "",
  supplierCost: 0,
  ta: 0,
  incluyeIva: true,
});

/**
 * Cuando el cliente se elige o cambia en el Paso 1 y ya había líneas de producto creadas (p. ej. una
 * cotización sin cliente convertida en venta), el `INITIAL_X(client)` de esas líneas ya corrió sin
 * cliente y no se repite solo. Esto repone al cliente como primer viajero en cualquier línea que
 * todavía no tenga ninguno — nunca pisa una línea que ya tiene gente cargada.
 */
export function conClienteComoPrimerViajero(form: WizardFormData, client?: ClienteDelFormulario): WizardFormData {
  if (!client) return form;
  const siVacio = (items: any[], campo: string, inicial: (c: ClienteDelFormulario) => any) =>
    items.map((item) => (item[campo]?.length > 0 ? item : { ...item, [campo]: inicial(client)[campo] }));

  return {
    ...form,
    tickets: siVacio(form.tickets, "passengers", INITIAL_TICKET),
    hotels: siVacio(form.hotels, "guests", INITIAL_HOTEL),
    insurances: siVacio(form.insurances, "members", INITIAL_INSURANCE),
    plans: siVacio(form.plans, "guests", INITIAL_PLAN),
    tours: siVacio(form.tours, "guests", INITIAL_TOUR),
    cruises: siVacio(form.cruises, "guests", INITIAL_CRUISE),
  };
}

export const INITIAL_FORM: WizardFormData = {
  clientId: "",
  clientData: undefined,
  commissionAgentId: "",
  commissionAgentName: "",
  responsableId: "",
  responsableName: "",
  commissionAgentPercentage: "",
  commissionAgentAmount: "",
  commissionAgentRetentionPercentage: "0",
  commissionAgentNetPayment: "0",
  asesorId: "",
  asesorName: "",
  selectedProducts: [],
  observations: "",
  paymentMethod: "",
  payments: [],
  total: "",
  ta: "",
  iva: "",
  supplierCost: "",
  status: "",
  isCredit: false,
  creditDueDate: "",
  saleDate: "",
  tickets: [],
  hotels: [],
  insurances: [],
  plans: [],
  checkIns: [],
  migrations: [],
  simCards: [],
  carRentals: [],
  fincas: [],
  tours: [],
  cruises: [],
  conventions: [],
  restaurants: [],
  visas: [],
  passports: [],
  petServices: [],
};

/** Lo que reciben los pasos del asistente para cambiar un campo del formulario. */
/**
 * El valor de un campo del formulario, o una función que lo calcula sobre el valor vigente. La función es para
 * los cambios que llegan después de una espera (cargar el detalle de un paquete, leer un archivo): con un valor
 * armado desde el render en curso pisaban lo que el usuario editó mientras tanto.
 */
export type FieldValue<K extends keyof WizardFormData> = WizardFormData[K] | ((current: WizardFormData[K]) => WizardFormData[K]);

export type SetField = <K extends keyof WizardFormData>(key: K, value: FieldValue<K>) => void;

/** El valor que queda en el campo: el dado, o el que calcula la función sobre el vigente. */
export function resolveField<K extends keyof WizardFormData>(value: FieldValue<K>, current: WizardFormData[K]): WizardFormData[K] {
  return typeof value === "function" ? (value as (c: WizardFormData[K]) => WizardFormData[K])(current) : value;
}

/** El cliente de la venta tal como lo ven los formularios de producto (puede faltar mientras se elige). */
export type ClienteDelFormulario = Partial<Client> | null | undefined;

// ── Borradores anteriores a la spec 048 ────────────────────────────────────────────────────────────────────
// Un momento guardado en un solo campo (`2026-12-12T15:00:00-05:00`), partido en el día y la hora de Bogotá.
// Sin zona, la hora escrita ya es de Bogotá; con zona, se convierte.
function splitLegacyMoment(value: string): [string, string] {
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(value)) return [value.slice(0, 10), value.slice(11, 16)];
  const d = new Date(value);
  if (isNaN(d.getTime())) return [value.slice(0, 10), ''];
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Bogota', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
  return [day, time];
}

/**
 * Un servicio de un borrador anterior a la spec 048, con cada momento en dos campos: un `…Date`/`date` que trae
 * hora (`T…`) y no tiene su `…Time` se parte, y el `dateTime` del restaurante pasa a `date` + `time`. Un día sin
 * hora nunca trae `T`. También los tramos. Misma regla que `splitLegacyItem` del servidor (`utils/fechas.js`).
 */
export function splitLegacyItem<T>(item: T): T {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
  const src = item as Record<string, any>;
  const out: Record<string, any> = { ...src };
  const timeKeyOf = (k: string) => (k === 'date' ? 'time' : `${k.slice(0, -4)}Time`);
  for (const [k, v] of Object.entries(src)) {
    if (!(k === 'date' || k.endsWith('Date')) || typeof v !== 'string' || !v.includes('T') || out[timeKeyOf(k)]) continue;
    [out[k], out[timeKeyOf(k)]] = splitLegacyMoment(v);
  }
  if (typeof src.dateTime === 'string' && src.dateTime && !src.date) {
    [out.date, out.time] = splitLegacyMoment(src.dateTime);
    delete out.dateTime;
  }
  for (const k of ['legs', 'outboundStops', 'returnStops']) if (Array.isArray(src[k])) out[k] = src[k].map(splitLegacyItem);
  if (src.returnLeg) out.returnLeg = splitLegacyItem(src.returnLeg);
  return out as T;
}

