import { LuBookCheck } from "react-icons/lu";

/**
 * Los roles del sistema, en un solo sitio.
 *
 * Había dos listas: esta y la de `LoginResponse` en `api/auth.ts`. Al crear
 * `superadmin` solo se actualizó una, así que el usuario que entraba con ese
 * rol llegaba tipado como si no existiera y `isAdmin` lo dejaba fuera del menú
 * de administración.
 */
export type UserRole = "superadmin" | "admin" | "asesor" | "freelancer";

export interface User {
  /** El número que ve la agencia, que empieza en 1 en cada una. El `id` es
   *  global y sus huecos son las filas de las otras agencias. */
  numero?: number | null;
  /** La agencia a la que pertenece. El nombre viene resuelto: ver `Client`. */
  empresaId?: number;
  empresaNombre?: string | null;
  id: number;
  personaId?: number;
  firstName?: string;
  lastName?: string;
  name: string;
  docTypeId?: number | null;
  docType: string | null;
  docNumber: string;
  phone: string;
  birthDate?: string;
  email: string;
  password?: string;
  role: UserRole;
  status: "active" | "inactive";
  createdAt?: string;
  lastLogin?: string | null;
  lastLoginTime?: string | null;
  avatar?: string | null;
  permisos?: { modulo: string; accion: string }[];
}

/**
 * Forma de los permisos por rol, y debe coincidir con `MODULE_ACTIONS` y
 * `SCOPED_VIEW_MODULES` del backend (`roles.service.js`).
 *
 * `responsables` tiene alcance desde la spec 026, cuando su tabla tuvo dueño
 * (`creado_por_id`). `users` y `config` faltaban, y son configurables desde el backend.
 */
/** Alcance de una acción: toda la agencia, solo lo suyo o nada. */
export type Alcance = "all" | "own" | "none";

/**
 * Acciones con alcance en vez de sí/no. Espejo de `SCOPED_ACTIONS` en
 * `backend/src/utils/alcancePermisos.js`; cambiar los dos juntos (spec 020).
 */
export const SCOPED_ACTIONS: Record<string, string[]> = {
  dashboard: ['view'],
  // `correct`: corregir los servicios de una venta (spec 045).
  sales: ['view', 'edit', 'delete', 'correct'],
  quotes: ['view', 'edit', 'delete'],
  clients: ['view', 'edit'],
  responsables: ['view', 'edit'],
  itineraries: ['view', 'edit'],
};
export const tieneAlcance = (modulo: string, accion: string) => (SCOPED_ACTIONS[modulo] || []).includes(accion);

export interface RolePermissions {
  dashboard: { view: "all" | "own" | "none" };
  // `delete` faltaba y `authorize('sales','delete')` sí la exige: sin ella en el
  // tipo, la pantalla de permisos no la conocía y la descartaba al guardar.
  // Editar y borrar con alcance (spec 020).
  // `correct`: corregir los servicios de una venta (spec 045).
  // `backdate`: registrar una venta con fecha anterior (spec 047), sí/no.
  sales: { view: Alcance; create: boolean; edit: Alcance; delete: Alcance; correct: Alcance; backdate: boolean };
  quotes: { view: Alcance; create: boolean; edit: Alcance; delete: Alcance };
  clients: { view: Alcance; create: boolean; edit: Alcance };
  responsables: { view: Alcance; create: boolean; edit: Alcance };
  itineraries: { view: Alcance; edit: Alcance };
  commissions: { view: boolean; create: boolean; edit: boolean; delete: boolean };
  users: { view: boolean; create: boolean; edit: boolean; delete: boolean };
  config: { view: boolean; edit: boolean };
  /**
   * Reescribir los permisos de un rol. Solo `superadmin` la tiene.
   *
   * Es su propio módulo y no `config.edit`, que es la llave del catálogo
   * (aerolíneas, proveedores): quien puede añadir una aerolínea no debería
   * poder además reescribir los permisos de todos los roles.
   */
  permissions: { view: boolean; edit: boolean };
}

export const DEFAULT_ASESOR_PERMISSIONS: RolePermissions = {
  dashboard: { view: "own" },
  sales: { view: "own", create: true, edit: "own", delete: "none", correct: "none", backdate: false },
  quotes: { view: "own", create: true, edit: "own", delete: "none" },
  clients: { view: "own", create: true, edit: "own" },
  // El backend los niega por defecto; aquí concedían view/create/edit.
  responsables: { view: "none", create: false, edit: "none" },
  itineraries: { view: "own", edit: "none" },
  commissions: { view: false, create: false, edit: false, delete: false },
  users: { view: false, create: false, edit: false, delete: false },
  config: { view: true, edit: false },
  permissions: { view: false, edit: false },
};
export const DEFAULT_FREELANCER_PERMISSIONS: RolePermissions = {
  dashboard: { view: "own" },
  sales: { view: "own", create: true, edit: "own", delete: "none", correct: "none", backdate: false },
  quotes: { view: "own", create: true, edit: "own", delete: "none" },
  clients: { view: "own", create: true, edit: "own" },
  // Los que creó (spec 026).
  responsables: { view: "own", create: true, edit: "own" },
  itineraries: { view: "own", edit: "none" },
  commissions: { view: false, create: false, edit: false, delete: false },
  users: { view: false, create: false, edit: false, delete: false },
  config: { view: true, edit: false },
  permissions: { view: false, edit: false },
};

export const ADMIN_PERMISSIONS: RolePermissions = {
  dashboard: { view: "all" },
  sales: { view: "all", create: true, edit: "all", delete: "all", correct: "all", backdate: true },
  quotes: { view: "all", create: true, edit: "all", delete: "all" },
  clients: { view: "all", create: true, edit: "all" },
  responsables: { view: "all", create: true, edit: "all" },
  itineraries: { view: "all", edit: "all" },
  commissions: { view: true, create: true, edit: true, delete: true },
  users: { view: true, create: true, edit: true, delete: true },
  config: { view: true, edit: true },
  // El admin ve la pantalla pero no la guarda: eso es de superadmin.
  permissions: { view: true, edit: false },
};

/**
 * `superadmin`: el único que puede reescribir permisos. Se lo tiene el usuario
 * #1 (Admin Nexus) y su rol no es editable desde la interfaz — si alguien
 * pudiera quitarle permisos, nadie podría devolvérselos.
 */
export const SUPERADMIN_PERMISSIONS: RolePermissions = {
  ...ADMIN_PERMISSIONS,
  permissions: { view: true, edit: true },
};

export function normalizeRolePermissions(perms: Partial<RolePermissions>, baseTemplate: RolePermissions = DEFAULT_ASESOR_PERMISSIONS): RolePermissions {
  const normalized = JSON.parse(JSON.stringify(baseTemplate)) as RolePermissions;
  if (!perms) return normalized;

  // Se recorre la UNIÓN de lo que trae el servidor y lo que tiene la plantilla.
  //
  // Antes se recorrían solo las claves de la plantilla local, así que todo
  // permiso que el backend declarara y esta constante no conociera se caía por
  // el camino. Eran cinco —config.edit, sales.delete y las tres de users— y el
  // objeto recortado es el que se enviaba de vuelta en el PUT, que reemplaza
  // TODAS las filas del rol: abrir la pantalla de permisos y guardar borraba de
  // la base permisos que nadie había tocado.
  //
  // La plantilla se queda solo como valor por omisión cuando el servidor no
  // responde; ya no decide qué existe.
  const modulos = new Set([...Object.keys(normalized), ...Object.keys(perms)]);
  for (const mod of modulos as Set<keyof RolePermissions>) {
    if (perms[mod]) {
      const src = perms[mod] as any;
      const dst = ((normalized as any)[mod] ??= {}) as any;
      for (const key of new Set([...Object.keys(dst), ...Object.keys(src)])) {
        if (src[key] !== undefined) {
          const val = src[key];
          if (tieneAlcance(mod, key)) {
            // `true`/`false` de antes de la spec 020 valen 'all'/'none'.
            dst[key] = val === true || val === 'true' ? 'all' : val === false || val === 'false' ? 'none' : val;
          } else {
            dst[key] = typeof val === 'string' ? val !== 'none' && val !== 'false' : !!val;
          }
        }
      }
    }
  }
  return normalized;
}

export interface Client {
  /** El número que ve la agencia, que empieza en 1 en cada una. El `id` es
   *  global y sus huecos son las filas de las otras agencias. */
  numero?: number | null;
  /**
   * La agencia a la que pertenece.
   *
   * Llegan el id y el nombre juntos porque el id solo no se puede resolver:
   * `/companies/:id` es del superadministrador, así que un asesor recibiría un
   * número sin forma de traducirlo.
   */
  empresaId?: number;
  empresaNombre?: string | null;
  id: number;
  firstName: string;
  lastName: string;
  name: string;
  /** El id del tipo de documento (`tipos_documento`); `docType` es su abreviatura («CC»). */
  docTypeId?: number | null;
  docType: string;
  docNumber: string;
  phone: string;
  email: string;
  birthDate?: string;
  address?: string;
  status: "active" | "inactive";
  avatar?: string;
  /** Destinos de preferencia, del más viejo al más nuevo (spec 017). */
  destinations?: string[];
  /** El último añadido: el que se muestra y por el que se filtra. */
  recentDestination?: string | null;
  registrationDate: string;
  registrationTime?: string | null;
  createdBy?: number;
  /** Solo en el detalle (`GET /clients/:id?includeSales=true`): compras sin las anuladas, y su total. */
  salesCount?: number;
  salesTotal?: number;
}

export interface Responsable {
  /** El número que ve la agencia, que empieza en 1 en cada una. El `id` es
   *  global y sus huecos son las filas de las otras agencias. */
  numero?: number | null;
  id: number;
  personaId: number;
  firstName: string;
  lastName: string;
  name: string;
  docTypeId: number | null;
  docType: string | null;
  docNumber: string;
  phone: string;
  email: string;
  /** La dirección, para cobrarle (2026-11-29; `personas.direccion`). */
  address?: string | null;
  status: "active" | "inactive";
  creadoAt: string;
  creadoAtTime?: string | null;
  /** Quien lo creó (spec 026); vacío en los anteriores y en los creados suplantando. */
  createdBy?: number | null;
  deudaTotal: number;
  ventas?: any[];
}

export type SaleProductId =
  | "ticket"
  | "hotel"
  | "insurance"
  | "plan"
  | "checkin"
  | "migration"
  | "simcard"
  | "car"
  | "finca"
  | "tour"
  | "cruise"
  | "convention"
  | "restaurant"
  | "visa"
  | "passport"
  | "pet";

export interface SaleProductDef {
  id: SaleProductId;
  label: string;
  icon: string;
  group: "main" | "other";
}

export const SALE_PRODUCTS: SaleProductDef[] = [
  // --- Principales ---
  { id: "ticket", label: "Tiquetería", icon: "LuTicket", group: "main" },
  { id: "hotel", label: "Hotelería", icon: "LuBed", group: "main" },
  {
    id: "insurance",
    label: "Seguros de viaje",
    icon: "LuShieldCheck",
    group: "main",
  },
  { id: "plan", label: "Paquetes", icon: "LuPackage", group: "main" },
  // --- Otros ---
  {
    id: "checkin",
    label: "Check-in",
    icon: "LuBookCheck",
    group: "other",
  },
  {
    id: "migration",
    label: "Documentación migratoria",
    icon: "LuFileText",
    group: "other",
  },
  { id: "simcard", label: "SIM card", icon: "LuSmartphone", group: "other" },
  {
    id: "car",
    label: "Renta de vehículos",
    icon: "LuCar",
    group: "other",
  },
  {
    id: "finca",
    label: "Renta de fincas",
    icon: "LuWarehouse",
    group: "other",
  },
  { id: "tour", label: "Tours", icon: "LuCompass", group: "other" },
  { id: "cruise", label: "Cruceros", icon: "LuShip", group: "other" },
  {
    id: "convention",
    label: "Centros de convención",
    icon: "LuUsers",
    group: "other",
  },
  {
    id: "restaurant",
    label: "Restaurantes",
    icon: "LuUtensils",
    group: "other",
  },
  { id: "visa", label: "Visa", icon: "LuStamp", group: "other" },
  { id: "passport", label: "Pasaporte", icon: "LuBookOpen", group: "other" },
  {
    id: "pet",
    label: "Servicio de mascotas",
    icon: "LuDog",
    group: "other",
  },
];

export interface FlightLeg {
  /** Al corregir una venta (spec 045): el tramo guardado y su check-in. Un tramo nuevo no lo trae. */
  id?: string;
  checkinStatus?: string;
  origin: string;
  destination: string;
  /** Spec 076: los aeropuertos, la aerolínea y el plan se eligen por id de catálogo (select). */
  originId?: number | null;
  destinationId?: number | null;
  airlineId?: number | null;
  baggagePlanId?: number | null;
  flightNumber: string;
  seat: string;
  date: string;
  time?: string;
  arrivalDate?: string;
  arrivalTime?: string;
  ticketNumber?: string;
  airline?: string;
  baggagePlan?: string;
}

export interface GuestInfo {
  name: string;
  docType: string;
  docNumber: string;
}

export interface HotelData {
  hotelName: string;
  destination: string;
  supplier: string;
  reservationNumber: string;
  startDate: string;
  /** Spec 048: la hora de Bogotá (`HH:mm`) de `startDate`. */
  startTime?: string;
  endDate: string;
  /** Spec 048: la hora de Bogotá (`HH:mm`) de `endDate`. */
  endTime?: string;
  supplierCost: number;
  ta: number;
  /** Si este servicio lleva IVA (spec 041); por defecto sí. */
  incluyeIva?: boolean;
  supplierPaymentMethod: string;
  hotelType?: string;
  observations?: string;
  guests: GuestInfo[];
  linkedToPlanIndex?: number;
  /** Hasta 5 fotos del servicio, solo mientras se cotiza (spec 021) — rutas/URLs, nunca base64. */
  images?: string[];
  /** El id de `detalle_cotizacion` ya guardado — sin él, `ImagesField` no sabe a qué línea subir (spec 021). */
  lineId?: string;
}

export type PackageOrigin = 'own' | 'supplier';

/** Un voucher del proveedor de una línea de venta (spec 061): hasta 5 por línea, internos. */
export interface ProductVoucher {
  id: number;
  detalleId: string;
  fileName: string;
  mimeType: string;
  /** Nulo en los vouchers de antes de la spec 061. */
  size: number | null;
  createdAt: string;
}

/** Spec 061: el máximo de vouchers del proveedor por línea de venta (el servidor responde 409 al pasarlo). */
export const MAX_PRODUCT_VOUCHERS = 5;

export interface PlanData {
  planName: string;
  hotelName: string;
  supplierCost: number;
  ta: number;
  /** Si este servicio lleva IVA (spec 041); por defecto sí. */
  incluyeIva?: boolean;
  reservationNumber: string;
  flightNumber: string;
  ticketNumber: string;
  packageId?: number | string;
  packageName?: string;
  packageRateId?: number | string;
  confirmationNumber?: string;
  observations?: string;
  adultsCount?: number;
  childrenCount?: number;
  transportType?: string;
    startDate: string;
    /** Spec 048: la hora de Bogotá (`HH:mm`) de `startDate`. */
    startTime?: string;
  endDate: string;
  /** Spec 048: la hora de Bogotá (`HH:mm`) de `endDate`. */
  endTime?: string;
  flightDepartureDate?: string;
  /** Spec 048: la hora de Bogotá (`HH:mm`) de `flightDepartureDate`. */
  flightDepartureTime?: string;
  flightDepartureArrivalDate?: string;
  /** Spec 048: la hora de Bogotá (`HH:mm`) de `flightDepartureArrivalDate`. */
  flightDepartureArrivalTime?: string;
  flightReturnDate?: string;
  /** Spec 048: la hora de Bogotá (`HH:mm`) de `flightReturnDate`. */
  flightReturnTime?: string;
  flightReturnArrivalDate?: string;
  /** Spec 048: la hora de Bogotá (`HH:mm`) de `flightReturnArrivalDate`. */
  flightReturnArrivalTime?: string;
  hotelCheckIn?: string;
  hotelCheckOut?: string;
  supplierPaymentMethod: string;
  supplier: string;
  airline: string;
  guests: GuestInfo[];
  packageType?: PackageOrigin;
  voucher?: { name: string; base64: string };
  vouchers?: Array<{ name: string; base64: string }>;
  sendVoucher?: boolean;
  images?: string[];
  /** El id de `detalle_cotizacion` ya guardado — sin él, `ImagesField` no sabe a qué línea subir (spec 021). */
  lineId?: string;
}

export interface InsuranceData {
  insuranceType: string;
  phone: string;
  supplier: string;
  supplierCost: number;
  ta: number;
  /** Si este servicio lleva IVA (spec 041); por defecto sí. */
  incluyeIva?: boolean;
  supplierPaymentMethod: string;
  members: GuestInfo[];
  coverage: number;
  coverageDays: number;
  startDate: string;
  endDate: string;
  linkedToPlanIndex?: number;
  images?: string[];
  /** El id de `detalle_cotizacion` ya guardado — sin él, `ImagesField` no sabe a qué línea subir (spec 021). */
  lineId?: string;
}

export interface TicketData {
  /** Spec 076: la aerolínea, el proveedor y el plan se eligen por id (select); el nombre es para mostrar. */
  airlineId?: number | null;
  supplierId?: number | null;
  baggagePlanId?: number | null;
  airline: string;
  /** El nombre de la aerolínea tal como lo devuelve la API al leer la venta. */
  airlineName?: string | null;
  supplier: string;
  reservationNumber: string;
  flightNumber: string;
  departureDate: string;
  arrivalDate: string;
  /** `null` mientras no se escribe un importe válido (spec 076). */
  supplierCost: number | null;
  ta: number | null;
  /** Si este servicio lleva IVA (spec 041); por defecto sí. */
  incluyeIva?: boolean;
  supplierPaymentMethod: string;
  baggagePlan: string;
  ticketNumber: string;
  seatNumber: string;
  flightMode: 'one_way' | 'round_trip';
  hasStops: boolean;
  returnHasStops?: boolean;
  outboundStops?: FlightLeg[];
  returnStops?: FlightLeg[];
  legs: FlightLeg[];
  returnLeg?: FlightLeg;
  passengers: {
    name: string;
    /** Spec 076: el cliente del pasajero (select). El documento se toma de él. */
    clientId?: number | null;
    docType: string;
    docNumber: string;
    birthDate: string;
    esTitular?: boolean;
    /** Un asiento por tramo, por su orden en el tiquete (spec 012). `asiento` es de borradores viejos y se ignora. */
    /** `legId` (spec 045): al corregir, el tramo guardado al que pertenece el asiento. */
    asientos?: { tramo: number; asiento: string; legId?: string | null }[];
    asiento?: string;
    nroReserva?: string;
    nroTiquete?: string;
  }[];
  linkedToPlanIndex?: number;
  images?: string[];
  /** El id de `detalle_cotizacion` ya guardado — sin él, `ImagesField` no sabe a qué línea subir (spec 021). */
  lineId?: string;
}

export interface CheckInData {
  passengerName: string;
  docType: string;
  docNumber: string;
  flightOrReservation: string;
  travelDate: string;
  /** Spec 048: la hora de Bogotá (`HH:mm`) de `travelDate`. */
  travelTime?: string;
  seat: string;
  baggage: string;
  phone: string;
  specialNeeds: string;
  needsWheelchair: boolean;
  voucher?: { name: string; base64: string };
  sendVoucher?: boolean;
  supplierName?: string;
  supplierCost?: number;
  supplierPaymentMethod?: string;
  ta?: number;
  /** Si este servicio lleva IVA (spec 041); por defecto sí. */
  incluyeIva?: boolean;
  linkedToPlanIndex?: number;
  images?: string[];
  /** El id de `detalle_cotizacion` ya guardado — sin él, `ImagesField` no sabe a qué línea subir (spec 021). */
  lineId?: string;
}

export interface MigrationData {
  passengerName: string;
  birthDate: string;
  nationality: string;
  docType: string;
  docNumber: string;
  passportExpiry: string;
  destinationCountry: string;
  requestedDocType: string;
  email: string;
  voucher?: { name: string; base64: string };
  sendVoucher?: boolean;
  supplierName?: string;
  supplierCost?: number;
  supplierPaymentMethod?: string;
  ta?: number;
  /** Si este servicio lleva IVA (spec 041); por defecto sí. */
  incluyeIva?: boolean;
  linkedToPlanIndex?: number;
  images?: string[];
  /** El id de `detalle_cotizacion` ya guardado — sin él, `ImagesField` no sabe a qué línea subir (spec 021). */
  lineId?: string;
}

export interface SimCardData {
  passengerName: string;
  docType?: string;
  docNumber: string;
  destinationCountry: string;
  arrivalDate: string;
  /** Spec 048: la hora de Bogotá (`HH:mm`) de `arrivalDate`. */
  arrivalTime?: string;
  tripDuration: string;
  dataPlan: string;
  simType: string;
  deliveryMethod: string;
  email: string;
  voucher?: { name: string; base64: string };
  sendVoucher?: boolean;
  supplierName?: string;
  supplierCost?: number;
  supplierPaymentMethod?: string;
  ta?: number;
  /** Si este servicio lleva IVA (spec 041); por defecto sí. */
  incluyeIva?: boolean;
  linkedToPlanIndex?: number;
  images?: string[];
  /** El id de `detalle_cotizacion` ya guardado — sin él, `ImagesField` no sabe a qué línea subir (spec 021). */
  lineId?: string;
}

export interface CarRentalData {
  mainDriver: string;
  licenseNumber: string;
  pickupDate: string;
  /** Spec 048: la hora de Bogotá (`HH:mm`) de `pickupDate`. */
  pickupTime?: string;
  returnDate: string;
  /** Spec 048: la hora de Bogotá (`HH:mm`) de `returnDate`. */
  returnTime?: string;
  pickupLocation: string;
  vehicleCategory: string;
  additionalDrivers: number;
  insuranceType: string;
  guaranteeCreditCard: string;
  voucher?: { name: string; base64: string };
  sendVoucher?: boolean;
  supplierName?: string;
  supplierCost?: number;
  supplierPaymentMethod?: string;
  ta?: number;
  /** Si este servicio lleva IVA (spec 041); por defecto sí. */
  incluyeIva?: boolean;
  linkedToPlanIndex?: number;
  images?: string[];
  /** El id de `detalle_cotizacion` ya guardado — sin él, `ImagesField` no sabe a qué línea subir (spec 021). */
  lineId?: string;
}

export interface FincaData {
  fincaName: string;
  fincaAddress: string;
  fincaCity: string;
  observations: string;
  responsibleName: string;
  docType?: string;
  docNumber: string;
  checkInDate: string;
  /** Spec 048: la hora de Bogotá (`HH:mm`) de `checkInDate`. */
  checkInTime?: string;
  checkOutDate: string;
  /** Spec 048: la hora de Bogotá (`HH:mm`) de `checkOutDate`. */
  checkOutTime?: string;
  adultsCount: number;
  childrenCount: number;
  hasPets: boolean;
  petType: string;
  additionalServices: string[];
  phone: string;
  voucher?: { name: string; base64: string };
  sendVoucher?: boolean;
  supplierName?: string;
  supplierCost?: number;
  supplierPaymentMethod?: string;
  ta?: number;
  /** Si este servicio lleva IVA (spec 041); por defecto sí. */
  incluyeIva?: boolean;
  linkedToPlanIndex?: number;
  images?: string[];
  /** El id de `detalle_cotizacion` ya guardado — sin él, `ImagesField` no sabe a qué línea subir (spec 021). */
  lineId?: string;
}

export interface TourData {
  passengerName: string;
  selectedTour: string;
  preferredDate: string;
  /** Spec 048: la hora de Bogotá (`HH:mm`) de `preferredDate`. */
  preferredTime?: string;
  adultsCount: number;
  childrenCount: number;
  childrenAges: string;
  guideLanguage: string;
  needsTransport: boolean;
  pickupPoint: string;
  medicalConditions: string;
  phone: string;
  observations?: string;
  voucher?: { name: string; base64: string };
  sendVoucher?: boolean;
  supplierName?: string;
  supplierCost?: number;
  supplierPaymentMethod?: string;
  ta?: number;
  /** Si este servicio lleva IVA (spec 041); por defecto sí. */
  incluyeIva?: boolean;
  guests: GuestInfo[];
  vouchers?: Array<{ name: string; base64: string }>;
  linkedToPlanIndex?: number;
  images?: string[];
  /** El id de `detalle_cotizacion` ya guardado — sin él, `ImagesField` no sabe a qué línea subir (spec 021). */
  lineId?: string;
}

/** Una parada del itinerario de un crucero, en orden: la primera es el embarque, la última el desembarque. */
export interface CruiseStop {
  port: string;
  date: string;
}

export interface CruiseData {
  cruiseLine: string;
  shipName: string;
  reservationNumber?: string;
  cabinCategory: string;
  /** Vacío = camarote "garantizado": la categoría está fija, el número lo asigna la naviera más cerca de la fecha. */
  cabinNumber?: string;
  nights?: number;
  itinerary: CruiseStop[];
  diningPlan?: string;
  gratuitiesIncluded?: boolean;
  adultsCount: number;
  childrenCount: number;
  phone?: string;
  observations?: string;
  guests: GuestInfo[];
  voucher?: { name: string; base64: string };
  vouchers?: Array<{ name: string; base64: string }>;
  sendVoucher?: boolean;
  supplierName?: string;
  supplierCost?: number;
  supplierPaymentMethod?: string;
  ta?: number;
  /** Si este servicio lleva IVA (spec 041); por defecto sí. */
  incluyeIva?: boolean;
  linkedToPlanIndex?: number;
  images?: string[];
  /** El id de `detalle_cotizacion` ya guardado — sin él, `ImagesField` no sabe a qué línea subir (spec 021). */
  lineId?: string;
}

export interface ConventionData {
  city?: string;
  address?: string;
  placeName?: string;
  organization: string;
  contactName: string;
  startDate: string;
  /** Spec 048: la hora de Bogotá (`HH:mm`) de `startDate`. */
  startTime?: string;
  endDate: string;
  /** Spec 048: la hora de Bogotá (`HH:mm`) de `endDate`. */
  endTime?: string;
  estimatedAttendance: number;
  requiredSpace: string;
  eventType: string;
  avEquipment: string[];
  hasCatering: boolean;
  cateringNotes: string;
  email: string;
  voucher?: { name: string; base64: string };
  sendVoucher?: boolean;
  supplierName?: string;
  supplierCost?: number;
  supplierPaymentMethod?: string;
  ta?: number;
  /** Si este servicio lleva IVA (spec 041); por defecto sí. */
  incluyeIva?: boolean;
  linkedToPlanIndex?: number;
  images?: string[];
  /** El id de `detalle_cotizacion` ya guardado — sin él, `ImagesField` no sabe a qué línea subir (spec 021). */
  lineId?: string;
}

export interface RestaurantData {
  reservationName: string;
  /** Spec 048: el día y la hora de Bogotá; `dateTime` es el formato anterior (borradores). */
  date?: string;
  time?: string;
  dateTime?: string;
  peopleCount: number;
  tablePreference: string;
  menuType: string;
  dietaryRestrictions: string[];
  specialOccasion: string;
  phone: string;
  voucher?: { name: string; base64: string };
  sendVoucher?: boolean;
  supplierName?: string;
  supplierCost?: number;
  supplierPaymentMethod?: string;
  ta?: number;
  /** Si este servicio lleva IVA (spec 041); por defecto sí. */
  incluyeIva?: boolean;
  linkedToPlanIndex?: number;
  images?: string[];
  /** El id de `detalle_cotizacion` ya guardado — sin él, `ImagesField` no sabe a qué línea subir (spec 021). */
  lineId?: string;
}

export interface VisaData {
  fullName: string;
  birthDate: string;
  nationality: string;
  docType: string;
  docNumber: string;
  passportExpiration: string;
  countryApplying: string;
  visaType: string;
  estimatedTravelDate: string;
  email: string;
  voucher?: { name: string; base64: string };
  sendVoucher?: boolean;
  supplierName?: string;
  supplierCost?: number;
  supplierPaymentMethod?: string;
  ta?: number;
  /** Si este servicio lleva IVA (spec 041); por defecto sí. */
  incluyeIva?: boolean;
  linkedToPlanIndex?: number;
  images?: string[];
  /** El id de `detalle_cotizacion` ya guardado — sin él, `ImagesField` no sabe a qué línea subir (spec 021). */
  lineId?: string;
}

export interface PassportData {
  fullName: string;
  idNumber: string;
  birthDate: string;
  residenceCity: string;
  processType: string;
  estimatedTravelDate: string;
  phone: string;
  voucher?: { name: string; base64: string };
  sendVoucher?: boolean;
  supplierName?: string;
  supplierCost?: number;
  supplierPaymentMethod?: string;
  ta?: number;
  /** Si este servicio lleva IVA (spec 041); por defecto sí. */
  incluyeIva?: boolean;
  linkedToPlanIndex?: number;
  images?: string[];
  /** El id de `detalle_cotizacion` ya guardado — sin él, `ImagesField` no sabe a qué línea subir (spec 021). */
  lineId?: string;
}

export interface PetServiceData {
  ownerName: string;
  petName: string;
  species: string;
  breed: string;
  weight: number;
  size: string;
  travelType: string;
  travelDate: string;
  destinationCountry: string;
  medicalConditions: string;
  phone: string;
  transportCompany?: string;
  observations?: string;
  voucher?: { name: string; base64: string };
  sendVoucher?: boolean;
  supplierName?: string;
  supplierCost?: number;
  supplierPaymentMethod?: string;
  ta?: number;
  /** Si este servicio lleva IVA (spec 041); por defecto sí. */
  incluyeIva?: boolean;
  linkedToPlanIndex?: number;
  images?: string[];
  /** El id de `detalle_cotizacion` ya guardado — sin él, `ImagesField` no sabe a qué línea subir (spec 021). */
  lineId?: string;
}

export interface PaymentRecord {
  id: string;
  /** Spec 048: día (`AAAA-MM-DD`) y hora (`HH:mm`) de Bogotá. */
  date: string;
  time?: string;
  amount: number;
  method: string;
  reference?: string;
  /**
   * Spec 072: de dónde salió el dinero. `ingreso`: un abono del cliente (o la aplicación de su saldo);
   * `prestamo`: saldo prestado por otra venta; `prestamo_ta`: la agencia lo adelantó con cargo a la T.A de la venta
   * (spec 071, 2026-12-15); `legado`: un abono anterior a la spec 071.
   */
  source?: 'ingreso' | 'prestamo' | 'prestamo_ta' | 'legado';
  /** El número visible de la venta que prestó el dinero, si `source` es `prestamo`. */
  loanFromSale?: number | null;
  /** Spec 069: el reparto entre servicios; vacío en los abonos anteriores («sin repartir»). */
  allocations?: PaymentAllocation[];
  /** Spec 074: un pago revertido se sigue listando (tachado), no desaparece como una devolución anulada. */
  reverted?: boolean;
  revertedAt?: string | null;
  revertReason?: string | null;
  /**
   * El ingreso del que salió este abono (lo que el cliente transfirió). Tras revertir el abono, ESTE es el que se
   * anula si el monto o el método estaban mal — no el más antiguo de la venta. `null` en lo financiado por un
   * préstamo y en un abono legado sin revertir.
   */
  receipt?: { id: string; amount: number; voided: boolean } | null;
}

export interface PaymentAllocation {
  lineId: string;
  lineName?: string;
  /** Spec 072: la categoría, la ruta y el proveedor del servicio, para el detalle del pago. */
  categoryLabel?: string;
  route?: string | null;
  supplierId?: number | null;
  supplierName?: string | null;
  supplierAmount: number;
  agencyAmount: number;
}

/** Un servicio de la venta para repartir un abono (spec 069, `GET /sales/:id/payment-lines`). */
export interface PaymentLine {
  id: string;
  name: string;
  category: string;
  categoryLabel: string;
  /** Spec 072: para agrupar el reparto por proveedor. */
  supplierId: number | null;
  supplierName: string | null;
  /** Origen → destino, si el servicio los tiene. */
  route: string | null;
  parentId: string | null;
  /** Costo del proveedor y TA + IVA del servicio. */
  supplierTotal: number;
  agencyTotal: number;
  paidSupplier: number;
  paidAgency: number;
}

/** Saldos de dinero de una venta (spec 071, `GET /sales/:id/saldos`). */
export interface SaleBalances {
  total: number;
  aplicado: number;
  sinAplicar: number;
  prestadoPendiente: number;
  /** Lo que esta venta recibió en préstamo de otra y su cliente todavía no repone. */
  recibidoPrestamoPendiente: number;
  pendiente: number;
  /** La T.A de la venta que la agencia todavía puede prestarle (spec 071, 2026-12-15): su T.A neta menos lo prestado sin reponer. */
  taDisponible: number;
  /** El ingreso de esta misma venta que todavía tiene sin aplicar, o `null` si no hay ninguno. */
  ingresoDisponibleId: string | null;
  /**
   * Lo que se puede aplicar desde ese ingreso: lo que le queda a él, nunca el sin aplicar de toda la venta (la
   * aplicación lleva su método y su referencia). Si hay más, sale del siguiente ingreso, en otra aplicación.
   */
  ingresoDisponibleMonto: number;
}

/**
 * Un préstamo vigente que una venta prestó a otra, con algo todavía pendiente de reponer (spec 071).
 * `GET /sales/:id/loans` solo da los de esa venta como origen, para poder «Devolver»/«Revertir» uno
 * creado en una visita anterior (antes solo vivía en memoria del navegador).
 */
export interface SaleLoanSummary {
  id: number;
  ventaDestinoId: number;
  ventaDestinoNumero: number;
  clienteId: number;
  clienteName: string;
  monto: number;
  pendiente: number;
}

/**
 * Un préstamo vigente que una venta RECIBIÓ de otra, con algo todavía pendiente de reponer (spec
 * 071). `GET /sales/:id/loans-received` es el espejo de `SaleLoanSummary`/`GET /sales/:id/loans`: es
 * donde vive el estado `prestamo`, así que es donde se ofrece «Devolver»/«Revertir».
 */
export interface ReceivedLoanSummary {
  id: number;
  /** `ta`: la agencia lo adelantó con cargo a la T.A de esta venta, sin venta de origen (los tres campos de abajo, nulos). */
  origen: 'venta' | 'ta';
  ventaOrigenId: number | null;
  ventaOrigenNumero: number | null;
  clienteOrigenName: string | null;
  monto: number;
  pendiente: number;
  /**
   * La devolución vigente más reciente, la única que se puede revertir (de la más nueva a la más vieja), o `null`. Un
   * préstamo ya repuesto del todo sigue en la lista mientras tenga una, para poder deshacer esa reposición.
   */
  lastRepayment: { id: string; monto: number; createdAt: string } | null;
}

/** Saldo disponible y pendiente de recuperar de un cliente, sumado entre todas sus ventas (spec 071). */
export interface ClientBalances {
  disponible: number;
  pendienteRecuperar: number;
}

/**
 * Una línea de cotización: categoría, descripción y precio final (costo + ganancia + IVA).
 * `detalle` es el mismo objeto de categoría que usa el asistente de venta (`TicketData`,
 * `HotelData`...) — spec 007, replanificada para pedir los mismos datos que una venta.
 */
export interface QuoteLine {
  id: string;
  categoria: SaleProductId;
  descripcion: string;
  costoProveedor: number;
  ta: number;
  iva: number;
  precio: number;
  detalle?: Record<string, unknown> | null;
}

/**
 * Una cotización (spec 007). No es una venta: nada en ella es obligatorio, ni
 * siquiera el cliente — se exige recién al convertirla. Los totales se derivan al
 * leer, nunca se guardan ni se suman en el navegador.
 */
export interface Quote {
  id: number;
  numero?: number | null;
  name?: string | null;
  clientId: number | null;
  clientName?: string;
  asesorId: number;
  estado: "borrador" | "enviada" | "aceptada" | "rechazada" | "vencida";
  fechaVencimiento: string | null;
  observations?: string | null;
  ventaId?: number | null;
  creadoAt: string;
  creadoAtTime?: string | null;
  lines: QuoteLine[];
  totals: { costoProveedor: number; ta: number; iva: number; total: number };
}

export interface Sale {
  /**
   * El número que ve la agencia, propio de cada empresa y sin huecos.
   *
   * El `id` sigue siendo la clave interna y lo que va en la URL, pero no se
   * pinta: es un autoincremento global, y sus huecos son las ventas de las
   * demás agencias — contables por cualquiera que sepa restar.
   */
  numero?: number | null;
  id: number;
  clientId: number;
  clientName: string;
  clientEmail?: string;
  clientAvatar?: string;
  asesorId: number;
  asesorName: string;
  responsableId?: number;
  responsableName?: string;
  date: string;
  total: number;
  status: "credito" | "abonado" | "pagado" | "prestamo" | "anulado";
  category?: string;
  paymentMethod: string;
  observations?: string;
  products?: SaleProductId[];
  ticketData?: TicketData[];
  hotelData?: HotelData[];
  insuranceData?: InsuranceData[];
  planData?: PlanData[];
  checkInData?: CheckInData[];
  migrationData?: MigrationData[];
  simCardData?: SimCardData[];
  carRentalData?: CarRentalData[];
  fincaData?: FincaData[];
  tourData?: TourData[];
  cruiseData?: CruiseData[];
  conventionData?: ConventionData[];
  restaurantData?: RestaurantData[];
  visaData?: VisaData[];
  passportData?: PassportData[];
  petServiceData?: PetServiceData[];
  isCredit?: boolean;
  creditDueDate?: string;
  creditPaidAmount?: number;
  /** Lo que la venta recibió prestado y aún no repone (solo en estado `prestamo`; listado de ventas). */
  receivedLoanPending?: number;
  // Comisionista
  commissionAgentId?: number;
  commissionAgentName?: string;
  commissionAgentAmount?: number;
  commissionAgentRetentionPercentage?: number;
  commissionAgentNetPayment?: number;
  isSettled?: boolean;
  settlementDate?: string;
  ta?: number;
  iva?: number;
  supplierCost?: number;
  payments?: PaymentRecord[];
  servicesSummary?: Array<{ tipo: string; label: string; detail: string | null }>;
  isReviewed?: boolean;
  /** Sube con cada cambio de la venta; corregir un servicio la envía para detectar ediciones simultáneas (spec 045). */
  version?: number;
  /** Spec 047: cuándo se cargó de verdad la venta, y quién le puso una fecha anterior (nulo si no se la pusieron). */
  registeredDate?: string;
  registeredTime?: string;
  backdatedBy?: string | null;
  /** El último envío del voucher al cliente (spec 011). */
  lastVoucherSent?: { to: string; date: string; time: string } | null;
}

export interface Flight {
  id: string;
  originalTramoId?: string;
  pasajeroId?: string | null;
  email?: string | null;
  passenger: string;
  route: string;
  /** Código IATA (tiquete) o texto de la venta/paquete (plan); vacío si no se conoce. */
  origin?: string;
  destination?: string;
  airline: string;
  date: string;
  time: string;
  type: "ida" | "regreso";
  checkin: "pendiente" | "realizado" | "critico" | "cancelado";
  flightNumber?: string;
  seat?: string | null;
  reservationNumber?: string;
  source?: "ticket" | "plan";
  /** Nombre del paquete; solo en vuelos de plan (`source: "plan"`). */
  planName?: string;
  additionalPassengers?: number;
  // El backend ya devolvía estos campos y la pantalla los pintaba con
  // `(flight as any)`. Declararlos quita los casts y deja que el compilador
  // avise si el contrato cambia.
  saleId?: string | null;
  /** El asesor de la venta del vuelo (spec 020). */
  asesorId?: number | null;
  clientId?: string | null;
  clientName?: string | null;
  clientAvatar?: string | null;
  clientEmail?: string | null;
  clientDocType?: string | null;
  clientDocNumber?: string | null;
  // "CC 1020304050, PA AB123456": el de cada pasajero (o el del cliente si no hay pasajeros).
  passengerDocs?: string | null;
  checkinStatus?: "pendiente" | "realizado" | "critico" | "cancelado";
  checkinDate?: string | null;
  checkinTime?: string | null;
  checkinDocs?: { url: string; filename: string }[] | null;
  canceledDate?: string | null;
  canceledTime?: string | null;
  reasonCanceled?: string | null;
}

/**
 * Un crucero en el calendario de Itinerarios, solo para verlo (spec 042) — sin check-in, a
 * diferencia de `Flight`. `type: "ida"` es el embarque, `"regreso"` el desembarque.
 */
export interface CruiseCalendarEvent {
  id: string;
  date: string;
  type: "ida" | "regreso";
  shipName: string | null;
  cruiseLine: string | null;
  clientName: string | null;
  port: string | null;
}

/** Estados por los que se puede filtrar el listado de check-ins. */
export type CheckinStatusFilter = "pendiente" | "realizado" | "critico" | "cancelado";

/**
 * Contadores por estado que devuelve `GET /flights/checkins` en `meta.counts`.
 * `critico` es un subconjunto de `pendiente`, así que no suma en el total.
 */
export interface CheckinCounts {
  pendiente: number;
  realizado: number;
  cancelado: number;
  critico: number;
  total: number;
}

export interface CommissionAgent {
  id: number;
  numero?: number | null;
  name: string;
  type: string;
  docTypeId?: number | null;
  docType: string;
  docNumber: string;
  status: "Activo" | "Inactivo";
  phone?: string;
  email?: string;
  avatar?: string | null;
  banco?: string | null;
  tipoCuenta?: string | null;
  numeroCuenta?: string | null;
  accumulated: number;
  paymentThreshold?: number;
}

/** El resumen de todos los comisionistas que manda `GET /commissions/agents` en `meta.summary`. */
export interface CommissionAgentsSummary {
  totalAccumulated: number;
  /** Cuántos ya llegaron a su mínimo para retirar. */
  readyCount: number;
  activeCount: number;
}

export interface TravelPackage {
  id: number;
  name: string;
  destination: string;
  nights: number;
  /** Spec 060: `supplier` nace de un documento de proveedor y no llena el resto del detalle. */
  origin?: 'own' | 'supplier';
  documentId?: number;
  document?: { id: number; name: string; url: string; mimeType?: string; supplierId: number; supplierName?: string };
  flight: {
    /** El nombre de la aerolínea o, en terrestre, la empresa de transporte (texto libre). */
    airline: string;
    /** La aerolínea del catálogo que se elige y se guarda; solo en aéreo. */
    airlineId?: number | null;
    supplier?: string;
    route: string;
    /** El plan de equipaje que se elige y se guarda. */
    baggagePlanId?: number | null;
    /** Su nombre, «<aerolínea> - <tarifa>», solo para mostrarlo. */
    baggagePlan?: string | null;
    flightMode?: 'one_way' | 'round_trip';
    transportType?: string;
    legs?: {
      origin: string;
      destination: string;
      flightNumber: string;
      seat: string;
      date?: string;
    }[];
    returnLeg?: {
      origin: string;
      destination: string;
      flightNumber: string;
      seat: string;
      date?: string;
    };
  };
  accommodation: {
    hotel: string;
    hotelType: string;
    mealPlan: string;
    supplier?: string;
  };
  includedServices: string;
  notIncluded: string;
  medicalAssistance: {
    amountUsd: number;
    coverageDays: number;
  };
  /** Mismo bloque financiero que una línea de venta real, para cualquier origen (spec 060, ajuste 2026-11-28). */
  rates: {
    supplierCost?: number;
    ta?: number;
    incluyeIva?: boolean;
  };
}

export interface CommissionSettlement {
  id: number;
  agentId: number;
  agentName: string;
  amount: number;
  date: string;
  /** El medio de la agencia del que salió el pago, o la forma de pago en las liquidaciones anteriores. */
  paymentSource: string | null;
  reference?: string;
  notes?: string;
  salesIds: number[];
}

export interface ConfigData {
  /** Medios de pago de la agencia (la sección conserva el nombre de cuando solo eran tarjetas). */
  cards: {
    id: number;
    name: string;
    type: "credit_card" | "debit_card" | "bank_account" | "cash" | "other";
    /** Solo en los medios anteriores a `type`. */
    paymentMethod: string | null;
    lastFourDigits: string | null;
    status: "Activo" | "Inactivo";
    description: string;
  }[];
  paymentMethods: { id: number; name: string }[];
  documentTypes: { id: number; name: string; abbreviation: string }[];
  airlines: {
    id: number;
    name: string;
    code: string;
    type: "Nacional" | "Internacional";
    website: string;
    /** Spec 076: una aerolínea desactivada no se elige en un tiquete nuevo. */
    status?: "Activo" | "Inactivo";
  }[];
  suppliers: {
    id: number;
    name: string;
    type: string;
    email: string;
    phone: string;
    website: string;
    status?: "Activo" | "Inactivo";
  }[];
  airports: {
    id: number;
    name: string;
    abbreviation: string;
    city?: string;
    country?: string;
    location: string;
    type: "Nacional" | "Internacional" | "Ambos";
    status: "Activo" | "Inactivo";
  }[];
  baggage: {
    id: number;
    airlineId: number;
    airlineName: string;
    fareType: string;
    personalItem: string;
    carryOn: string;
    checkedBag: string;
    /** Spec 067: `null` en las políticas anteriores a la spec. */
    personalItemStatus?: BaggageAllowance | null;
    carryOnStatus?: BaggageAllowance | null;
    checkedBagStatus?: BaggageAllowance | null;
    notes: string;
  }[];
  packages: TravelPackage[];
  /** Los permisos del usuario conectado, tal como los aplica el servidor (`GET /auth/me/permissions`). */
  misPermisos?: RolePermissions | null;
  rolePermissions: {
    // `admin` faltaba aunque DataContext lo escribe en tiempo de ejecución
    // (`{ admin: normalizeRolePermissions(adminPerms, ADMIN_PERMISSIONS) }`).
    asesor: RolePermissions;
    freelancer: RolePermissions;
    admin: RolePermissions;
  };
}

/** Si una pieza de equipaje va incluida, con costo o no incluida en una tarifa (spec 067; enum `BaggageAllowance`). */
export type BaggageAllowance = 'included' | 'extra_cost' | 'not_included';

export interface AppData {
  users: User[];
  clients: Client[];
  responsables: Responsable[];
  // Las ventas no viven aquí: su listado, filtros y paginación están en
  // SalesContext, y los detalles se piden filtrados por cliente o asesor.
  commissionAgents: CommissionAgent[];
  config: ConfigData;
  salesHistory: MonthlySale[];
}

export interface MonthlySale {
  id: number;
  year: number;
  month: number;
  total: number;
  count: number;
  category: {
    hotels: number;
    flights: number;
    packages: number;
    insurance: number;
    transfers: number;
  };
}

export interface DashboardStats {
  totalRevenue: number;
  // La respuesta los devolvía y el tipo no los declaraba.
  totalOperations: number;
  salesGrowth: number;
  monthlyRevenue: number;
  pendingBalance: number;
  pendingCount: number;
  suppliersTotal: number;
  totalClients: number;
  activeClients: number;
  totalFlights: number;
  supplierCount: number;
  categoryDistribution: { name: string; value: number; percentage: number }[];
  carteraStatus: { name: string; value: number; color: string }[];
  monthlyTrend: { month: number; currentYear: number; previousYear: number }[];
  categoryBreakdown: Record<string, { count: number; revenue: number; personas?: number }>;
  creditProveedores?: number;
  creditTa?: number;
}

export interface CategoryData {
  name: string;
  value: number;
  percentage: number;
}

export interface CarteraData {
  name: string;
  value: number;
  color: string;
}

export interface TrendData {
  month: number;
  currentYear: number;
  previousYear: number;
}

export type SortField =
  | "date"
  | "clientName"
  | "asesorName"
  | "total"
  | "status";
export type SortDirection = "asc" | "desc";

export interface PaginationState {
  page: number;
  perPage: number;
  total: number;
}

export interface DesgloseCategorias {
  documentos: number;
  hoteles: number;
  planes: number;
  seguros: number;
  tiquetes: number;
  otros: number;
}

export interface KPIData {
  vuelosVendidos: number;
  ordenes: {
    total: number;
    desglose: DesgloseCategorias;
  };
  taIngresada: {
    total: number;
    desglose: DesgloseCategorias;
  };
  taPendiente: {
    total: number;
    desglose: DesgloseCategorias;
  };
  proveedores: {
    total: number;
    desglose: DesgloseCategorias;
  };
}

export const EMPTY_DESGLOSE: DesgloseCategorias = {
  documentos: 0,
  hoteles: 0,
  planes: 0,
  seguros: 0,
  tiquetes: 0,
  otros: 0,
};

export const CATEGORIA_LABELS: Record<keyof DesgloseCategorias, string> = {
  documentos: "Documentos",
  hoteles: "Hoteles",
  planes: "Paquetes",
  seguros: "Seguros",
  tiquetes: "Tiquetes",
  otros: "Otros",
};

/**
 * Resumen de `GET /stats/attention`: lo que requiere acción hoy.
 *
 * Cada bloque trae el conteo, el importe y lo justo para pintar una línea. La
 * lista completa vive en su pantalla, que es donde se resuelve.
 */
export interface AttentionSummary {
  overdueCredit: { count: number; amount: number; oldestDueDate: string | null };
  criticalCheckins: {
    count: number;
    /** Ventana de «crítico» de la agencia, en horas (spec 058). */
    windowHours: number;
    next: {
      departure: string;
      departureTime: string;
      /** `ticket` siempre trae ruta; `plan` puede llegar sin origen ni destino: el paquete no guarda aeropuertos. */
      source: 'ticket' | 'plan';
      origin: string | null;
      destination: string | null;
      planName: string | null;
      airline: string | null;
      flightNumber: string | null;
    } | null;
  };
  unreviewedSales: { count: number; amount: number };
}

/** Lo bloqueado por el check-in al corregir un servicio (spec 045). */
export interface CorrectionLock {
  legIds: string[];
  planDirections: string[];
  passengersLocked: boolean;
}

/** `GET /sales/:id/products/:lineId/correction` (spec 045). */
export interface LineCorrection {
  saleId: number;
  version: number;
  status: Sale['status'];
  category: SaleProductId;
  item: Record<string, any>;
  lock: CorrectionLock;
  legsWithCheckinDocs: string[];
  voucherSent: boolean;
}

/** Respuesta de `PUT /sales/:id/products/:lineId` (spec 045). */
export interface CorrectionResult {
  id: string;
  saleId: number;
  status: Sale['status'];
  version: number;
  changed: boolean;
  voucherSent: boolean;
}

/** Una entrada del historial de correcciones de una venta (spec 045). */
export interface CorrectionEntry {
  id: number;
  /** Spec 048: día y hora de Bogotá de la corrección. */
  date: string;
  time: string;
  author: string;
  category: SaleProductId;
  lineId: string;
  wasReviewed: boolean;
  /** Con `contexto` (nombre del pasajero y ruta del tramo) desde que el servidor lo guarda; las anteriores no lo traen. */
  changes: { campo: string; antes: unknown; despues: unknown; contexto?: { pasajero?: string; tramo?: string } }[];
}
