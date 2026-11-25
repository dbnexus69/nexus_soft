import { memo, type ReactElement, type ReactNode } from "react";
import {
  Plane, BedDouble, ShieldCheck, Package, BookCheck, FileText, Smartphone,
  Car, Warehouse, Compass, Ship, Users, Utensils, Stamp, BookOpen, Dog, PencilLine,
} from "lucide-react";
import { formatCurrency, formatDate, formatDateTime, formatDayTime, formatTime } from "../../../utils/formatters";
import { SupplierDocumentChip } from "../SupplierDocumentChip";

/**
 * Forma propia de cada categoría de servicio.
 *
 * El detalle de venta pintaba las quince categorías con la MISMA rejilla de
 * etiqueta/valor a cuatro columnas. Pero un vuelo es una secuencia de tramos,
 * una estancia es un rango de fechas con huéspedes y una mascota es un animal
 * con un medio de transporte: aplanarlos en la misma rejilla borra justo lo que
 * distingue a cada uno y obliga a leer etiqueta por etiqueta.
 *
 * Aquí cada categoría declara dos cosas:
 *   `resumen`  lo que identifica al servicio en una línea, sin abrirlo
 *   `Detalle`  cómo se despliega, con la estructura que le corresponde
 */

const guion = "—";

/** Une partes descartando las vacías, para no dejar separadores huérfanos. */
const unir = (partes: (string | number | null | undefined)[], sep = " · ") =>
  partes.filter(p => p !== null && p !== undefined && p !== "" && p !== 0).join(sep);

const ESTADO_CHECKIN: Record<string, string> = {
  pendiente: "Check-in pendiente", realizado: "Check-in realizado", cancelado: "Check-in cancelado",
};

const fecha = (v?: string | null) => (v ? formatDate(v) : null);

/** Rango de fechas con las horas disponibles; si falta un extremo, muestra solo el conocido. */
const formatRange = (startDate?: string | null, endDate?: string | null, startTime?: string | null, endTime?: string | null) => {
  const start = startDate ? formatDayTime(startDate, startTime) : null;
  const end = endDate ? formatDayTime(endDate, endTime) : null;
  if (start && end) return `${start} – ${end}`;
  return start || end;
};

// ── Piezas de presentación ──────────────────────────────────────────────────

/**
 * Dato suelto. Se usa para lo que de verdad no tiene estructura; el resto de
 * cada categoría se pinta con su propia forma.
 */
const Dato = memo(function Dato({ etiqueta, valor }: { etiqueta: string; valor: any }) {
  const v = valor === null || valor === undefined || valor === "" ? guion : valor;
  return (
    <div className="min-w-0">
      <dt className="text-xs leading-tight text-accent dark:text-slate-400">{etiqueta}</dt>
      <dd className="text-sm font-medium text-primary dark:text-white break-words">{String(v)}</dd>
    </div>
  );
});

const Datos = memo(function Datos({ items }: { items: [string, any][] }) {
  const visibles = items.filter(([, v]) => v !== null && v !== undefined && v !== "");
  if (visibles.length === 0) return null;
  return (
    <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-3">
      {visibles.map(([k, v]) => <Dato key={k} etiqueta={k} valor={v} />)}
    </dl>
  );
});

/**
 * Lista de personas. Aparece en cinco categorías con nombres de campo
 * distintos (`guests`, `travelers`, `passengers`), así que se normaliza aquí.
 */
// `tramos`: en un tiquete, para poner junto a cada pasajero su reserva y su asiento en cada tramo (spec 012).
const Personas = memo(function Personas({ titulo, gente, tramos }: { titulo: string; gente?: any[]; tramos?: any[] }) {
  if (!gente?.length) return null;
  return (
    <div>
      <p className="text-xs text-accent dark:text-slate-400 mb-1.5">{titulo}</p>
      <ul className="flex flex-wrap gap-1.5">
        {gente.map((p, i) => (
          <li
            key={p.docNumber || p.id || i}
            className="text-xs bg-white dark:bg-slate-800 border border-gray-border dark:border-slate-700 rounded-full pl-2.5 pr-2 py-1 text-primary dark:text-slate-200"
          >
            {p.name || p.nombreCompleto || guion}
            {p.docNumber || p.nroDocumento ? (
              <span className="text-accent dark:text-slate-500 ml-1.5">{p.docNumber || p.nroDocumento}</span>
            ) : null}
            {tramos ? (
              <span className="text-accent dark:text-slate-500 ml-1.5">
                {unir([
                  p.nroReserva ? `Reserva ${p.nroReserva}` : null,
                  ...tramos.map((l, k) => {
                    const asiento = (p.asientos || []).find((a: any) => Number(a.tramo) === k + 1)?.asiento || l.seat;
                    return asiento ? `${l.origin}→${l.destination} ${asiento}` : null;
                  }),
                ])}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
});

/**
 * Los tramos de un vuelo, como la secuencia que son.
 *
 * Aquí la numeración sí significa algo —es el orden en que se vuelan— a
 * diferencia de los `01 / 02 / 03` decorativos. El hilo vertical a la
 * izquierda es lo que convierte una lista en un itinerario.
 */
const Tramos = memo(function Tramos({ legs }: { legs?: any[] }) {
  if (!legs?.length) return null;
  return (
    <ol className="relative pl-4 space-y-3 before:absolute before:left-[3px] before:top-2 before:bottom-2 before:w-px before:bg-highlight/30">
      {legs.map((l, i) => (
        <li key={i} className="relative">
          <span className="absolute -left-4 top-[7px] w-[7px] h-[7px] rounded-full bg-highlight" />
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <span className="font-mono text-sm font-semibold text-primary dark:text-white tabular-nums">
              {l.origin || "???"} {l.time || ""}
              <span className="text-accent mx-1.5">→</span>
              {l.destination || "???"} {l.arrivalTime || ""}
            </span>
            <span className="text-xs text-accent dark:text-slate-400">
              {unir([l.date ? formatDate(l.date) : null, l.flightNumber, l.airline,
                     l.seat ? `asiento ${l.seat}` : null, l.ticketNumber])}
            </span>
            {l.checkinStatus && (
              <span className="text-xs text-accent dark:text-slate-400">
                {ESTADO_CHECKIN[l.checkinStatus] || l.checkinStatus}
                {l.checkinStatus === "cancelado" && l.checkinReason ? `: ${l.checkinReason}` : ""}
              </span>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
});

/** Nota larga: observaciones, condiciones médicas, restricciones. */
const Nota = memo(function Nota({ titulo, texto }: { titulo: string; texto?: string | null }) {
  if (!texto) return null;
  return (
    <div className="border-l-2 border-highlight/40 pl-3">
      <p className="text-xs text-accent dark:text-slate-400">{titulo}</p>
      <p className="text-sm text-primary dark:text-slate-200 leading-relaxed">{texto}</p>
    </div>
  );
});

// Texto pequeño: necesita 4,5:1. Los tokens `warning`/`success`/`danger` como texto
// sobre su propio tinte se quedan en 2–4:1, así que se usa el tono 800 en claro y el 300 en oscuro.
const CHECKIN_COLORS: Record<string, string> = {
  pendiente: "text-amber-800 bg-amber-50 border-amber-200 dark:text-amber-300 dark:bg-amber-500/10 dark:border-amber-500/30",
  realizado: "text-green-800 bg-green-50 border-green-200 dark:text-green-300 dark:bg-green-500/10 dark:border-green-500/30",
  cancelado: "text-red-800 bg-red-50 border-red-200 dark:text-red-300 dark:bg-red-500/10 dark:border-red-500/30",
};

/** Noches entre dos días `AAAA-MM-DD`; null si falta alguno o no cuadran. */
const nightsBetween = (start?: string | null, end?: string | null) => {
  if (!start || !end) return null;
  const n = Math.round((Date.parse(end.slice(0, 10)) - Date.parse(start.slice(0, 10))) / 86_400_000);
  return n > 0 ? `${n} ${n === 1 ? "noche" : "noches"}` : null;
};

/** Salida → llegada de un trayecto; si se llega el mismo día, la llegada lleva solo la hora. */
const legTimes = (day?: string | null, time?: string | null, arrivalDay?: string | null, arrivalTime?: string | null) => {
  if (!day) return null;
  const start = formatDayTime(day, time);
  const end = !arrivalDay ? null
    : arrivalDay === day && arrivalTime ? formatTime(arrivalTime)
    : formatDayTime(arrivalDay, arrivalTime);
  return end ? `${start} → ${end}` : start;
};

/**
 * Duración de un trayecto («1 h 55»), solo si se conocen salida y llegada completas (día y hora).
 * Los dos extremos son horas de reloj de Bogotá (sin cambio de horario), así que se leen como UTC
 * explícito: la resta no depende de la zona del navegador. `slice` por si el día llega como ISO completo.
 */
const legDuration = (day?: string | null, time?: string | null, arrivalDay?: string | null, arrivalTime?: string | null) => {
  if (!day || !time || !arrivalDay || !arrivalTime) return null;
  const at = (d: string, t: string) => Date.parse(`${d.slice(0, 10)}T${t}Z`);
  const min = Math.round((at(arrivalDay, arrivalTime) - at(day, time)) / 60_000);
  if (!(min > 0)) return null;
  const h = Math.floor(min / 60), m = min % 60;
  return h ? `${h} h${m ? ` ${String(m).padStart(2, "0")}` : ""}` : `${m} min`;
};

/**
 * Un paso del itinerario: el paquete se lee en el orden en que se viaja
 * (ida → hotel → regreso), unido por un hilo vertical. Cada código va en la
 * línea de abajo del paso al que pertenece.
 */
const TimelineStep = ({ icon: Icon, title, extra, checkin, reason, detail, codes }: {
  icon: typeof Plane; title: string | null; extra?: string | null;
  checkin?: string | null; reason?: string | null;
  detail?: string; codes: [string, any][];
}) => {
  const visibleCodes = codes.filter(([, v]) => v);
  return (
    <li className="relative pl-8 pb-4 last:pb-0">
      <span className="absolute left-0 top-0 grid place-items-center w-[22px] h-[22px] rounded-full bg-highlight-soft dark:bg-highlight-soft/40 text-highlight">
        <Icon size={13} aria-hidden />
      </span>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="text-sm font-medium text-primary dark:text-white tabular-nums">
          {title}
          {extra ? <span className="font-normal text-slate-600 dark:text-slate-400"> · {extra}</span> : null}
        </p>
        {checkin && ESTADO_CHECKIN[checkin] ? (
          <span className={`text-xs font-medium border rounded-full px-2 py-0.5 ${CHECKIN_COLORS[checkin] || ""}`}>
            {ESTADO_CHECKIN[checkin]}{checkin === "cancelado" && reason ? `: ${reason}` : ""}
          </span>
        ) : null}
      </div>
      {detail || visibleCodes.length ? (
        <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400 break-words">
          {detail}
          {visibleCodes.map(([k, v], i) => (
            <span key={k}>
              {detail || i > 0 ? " · " : ""}{k}{" "}
              <span className="font-mono text-[13px] font-semibold text-primary dark:text-white select-all">{v}</span>
            </span>
          ))}
        </p>
      ) : null}
    </li>
  );
};

const Bloque = ({ children }: { children: ReactNode }) => (
  <div className="space-y-4">{children}</div>
);

// ── Etiquetas legibles de los enums ─────────────────────────────────────────

const MODO_VUELO: Record<string, string> = {
  one_way: "Solo ida", round_trip: "Ida y vuelta", multi_city: "Multidestino",
};
const TAMANO_MASCOTA: Record<string, string> = {
  pequeno: "Pequeño", mediano: "Mediano", grande: "Grande", gigante: "Gigante",
};
const TRANSPORTE_MASCOTA: Record<string, string> = {
  cabina: "En cabina", bodega: "En bodega", terrestre: "Terrestre",
};

// ── El catálogo de formas ───────────────────────────────────────────────────

export interface Resumen {
  /** Lo que identifica al servicio: la ruta, el hotel, el nombre del titular. */
  titulo: string;
  /** Segunda línea: para quién y con qué referencia. */
  meta: string;
  /** Cuándo. Se alinea en su propia columna para poder escanear la fecha. */
  cuando: string | null;
}

/** «Corregir» un servicio de la venta (spec 045); lo comparten la fila del servicio y los incluidos de un paquete. */
export function BotonCorregir({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mt-1 inline-flex items-center gap-1.5 rounded-lg border border-gray-border dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-primary dark:text-slate-200 hover:bg-gray-light dark:hover:bg-slate-800 transition-colors motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-highlight/50"
    >
      <PencilLine size={14} aria-hidden /> Corregir
    </button>
  );
}

interface Forma {
  label: string;
  Icono: typeof Plane;
  resumen: (x: any) => Resumen;
  /** `onCorrect` (spec 045): solo el paquete lo usa, para corregir cada servicio que incluye. */
  Detalle: (props: { item: any; onCorrect?: (item: any) => void }) => ReactElement;
}

export const FORMAS: Record<string, Forma> = {
  ticket: {
    label: "Tiquetería",
    Icono: Plane,
    resumen: (t) => {
      const legs: any[] = t.legs || [];
      // La ruta completa, no solo el origen: es lo que identifica un vuelo.
      // Solo se repite el origen si no es donde terminó el tramo anterior: en un
      // multidestino (A→B, C→D) B no puede perderse.
      const paradas: string[] = [];
      for (const l of legs) {
        if (l.origin && paradas[paradas.length - 1] !== l.origin) paradas.push(l.origin);
        if (l.destination) paradas.push(l.destination);
      }
      const ruta = paradas.join(" → ");
      const pax = (t.passengers || []).map((p: any) => p.name || p.nombreCompleto).filter(Boolean);
      return {
        titulo: ruta || t.flightNumber || "Vuelo",
        meta: unir([pax.join(", "), t.reservationNumber, MODO_VUELO[t.flightMode]]),
        cuando: fecha(legs[0]?.date),
      };
    },
    Detalle: ({ item: t }) => (
      <Bloque>
        <Tramos legs={t.legs} />
        <Datos items={[
          ["Aerolínea", t.airlineName || t.airline],
          ["Reserva", t.reservationNumber],
          ["Tiquete", t.ticketNumber],
          ["Equipaje", t.baggagePlanName],
          ["Modo", MODO_VUELO[t.flightMode] || t.flightMode],
          ["Check-in", ESTADO_CHECKIN[t.checkinStatus] || t.checkinStatus],
        ]} />
        <Personas titulo="Pasajeros" gente={t.passengers} tramos={t.legs || []} />
      </Bloque>
    ),
  },

  hotel: {
    label: "Hotelería",
    Icono: BedDouble,
    resumen: (h) => ({
      titulo: h.hotelName || "Alojamiento",
      meta: unir([h.destination, h.reservationNumber,
                  h.roomCount ? `${h.roomCount} hab.` : null]),
      cuando: formatRange(h.startDate, h.endDate, h.startTime, h.endTime),
    }),
    Detalle: ({ item: h }) => (
      <Bloque>
        <Datos items={[
          ["Destino", h.destination],
          ["Tipo", h.hotelType],
          ["Habitación", unir([h.roomType, h.roomCount ? `x${h.roomCount}` : null], " ")],
          ["Régimen", h.mealPlan],
          ["Reserva", h.reservationNumber],
          ["Entrada / salida", formatRange(h.startDate, h.endDate, h.startTime, h.endTime)],
        ]} />
        <Personas titulo="Huéspedes" gente={h.guests} />
        {/* Una venta guardada no trae observaciones de hotel; una cotización sí (viene tal cual del formulario). */}
        <Nota titulo="Observaciones" texto={h.observations} />
      </Bloque>
    ),
  },

  insurance: {
    label: "Seguro",
    Icono: ShieldCheck,
    resumen: (s) => ({
      titulo: s.insuranceType || "Asistencia",
      // `coverageAmount`/`contactNumber` es como queda una venta ya guardada; `coverage`/`phone`
      // es el campo crudo del formulario (cotización, o venta aún sin guardar).
      meta: unir([(s.coverageAmount ?? s.coverage) ? `Cobertura ${formatCurrency(s.coverageAmount ?? s.coverage)}` : null,
                  s.coverageDays ? `${s.coverageDays} días` : null]),
      cuando: formatRange(s.startDate, s.endDate),
    }),
    Detalle: ({ item: s }) => (
      <Bloque>
        <Datos items={[
          ["Plan", s.insuranceType],
          ["Cobertura", (s.coverageAmount ?? s.coverage) ? formatCurrency(s.coverageAmount ?? s.coverage) : null],
          ["Días", s.coverageDays],
          ["Vigencia", formatRange(s.startDate, s.endDate)],
          ["Contacto", s.contactNumber ?? s.phone],
        ]} />
        <Personas titulo="Asegurados" gente={s.members ?? s.passengers} />
      </Bloque>
    ),
  },

  plan: {
    label: "Paquete",
    Icono: Package,
    resumen: (p) => {
      // `packageName`/`travelersCount` es como queda una venta ya guardada; `planName` +
      // `adultsCount`/`childrenCount` por separado es el formulario crudo (cotización).
      const viajeros = p.travelersCount ?? ((Number(p.adultsCount) || 0) + (Number(p.childrenCount) || 0) || null);
      return {
        titulo: p.packageName || p.planName || "Paquete",
        meta: unir([p.destination, viajeros ? `${viajeros} viajeros` : null]),
        cuando: formatRange(p.startDate, p.endDate),
      };
    },
    Detalle: ({ item: p, onCorrect }) => {
      // Los hijos del paquete (tiquetes, hoteles, seguros…) se muestran dentro de él.
      const incluidos = Object.entries(p.includedProducts || {}) as [string, any[]][];
      const viajeros = p.travelersCount ?? ((Number(p.adultsCount) || 0) + (Number(p.childrenCount) || 0) || null);
      const people: any[] | undefined = p.travelers ?? p.guests;
      const isGround = p.transportType === "Terrestre";
      const hasTransport = p.airline || p.flightNumber || p.flightDepartureDate || p.flightReturnDate || p.ticketNumber || p.confirmationNumber;
      const hasStay = p.hotelName || p.destination || p.startDate || p.reservationNumber;
      const carrier = unir([p.airline, p.flightNumber], " ") || undefined;
      // Tiquete y confirmación son del vuelo entero, no de un trayecto: van juntos en el paso de ida.
      // Cada código va donde lo pide `PlanForm`: la reserva con el hotel.
      const transportCodes: [string, any][] = isGround
        ? [["Silla / puesto", p.ticketNumber], ["Código de reserva", p.confirmationNumber]]
        : [["Tiquete", p.ticketNumber], ["Confirmación", p.confirmationNumber]];
      // Fechas y viajeros van aquí aunque la cabecera ya los diga: en móvil la
      // columna de fechas se oculta, y un segundo paquete no tiene cabecera.
      return (
        <Bloque>
          {/* Spec 060: hotel y transporte de un paquete por proveedor están en su documento. */}
          {p.packageType === "supplier" ? (
            p.supplierDocument
              ? <SupplierDocumentChip document={p.supplierDocument} />
              : <p className="text-xs text-slate-600 dark:text-slate-400">Paquete por proveedor, sin documento del catálogo.</p>
          ) : null}
          {hasStay || hasTransport ? (
            <ol className="relative before:absolute before:left-[10.5px] before:top-3 before:bottom-3 before:w-px before:bg-highlight/30">
              {hasTransport ? (
                <TimelineStep icon={isGround ? Car : Plane}
                  title={legTimes(p.flightDepartureDate, p.flightDepartureTime, p.flightDepartureArrivalDate, p.flightDepartureArrivalTime) || (isGround ? "Ida" : "Vuelo de ida")}
                  extra={legDuration(p.flightDepartureDate, p.flightDepartureTime, p.flightDepartureArrivalDate, p.flightDepartureArrivalTime)}
                  checkin={p.checkinStatusOutbound} reason={p.checkinReasonOutbound}
                  detail={unir([isGround ? "Ida terrestre" : "Ida", carrier])} codes={transportCodes} />
              ) : null}
              {hasStay ? (
                <TimelineStep icon={BedDouble} title={p.hotelName || p.destination || "Estadía"}
                  extra={nightsBetween(p.startDate, p.endDate)}
                  detail={unir([p.hotelName ? p.destination : null, formatRange(p.startDate, p.endDate)])}
                  codes={[["Reserva", p.reservationNumber]]} />
              ) : null}
              {p.flightReturnDate ? (
                <TimelineStep icon={isGround ? Car : Plane}
                  title={legTimes(p.flightReturnDate, p.flightReturnTime, p.flightReturnArrivalDate, p.flightReturnArrivalTime)}
                  extra={legDuration(p.flightReturnDate, p.flightReturnTime, p.flightReturnArrivalDate, p.flightReturnArrivalTime)}
                  checkin={p.checkinStatusReturn} reason={p.checkinReasonReturn}
                  detail={unir([isGround ? "Regreso terrestre" : "Regreso", carrier])} codes={[]} />
              ) : null}
            </ol>
          ) : null}
          {people?.length ? (
            <p className="text-sm text-primary dark:text-slate-200">
              <span className="text-xs text-slate-600 dark:text-slate-400 mr-1.5">Viajeros</span>
              {people.map((v, i) => {
                const doc = v.docNumber || v.nroDocumento;
                return (
                  <span key={doc || v.id || i}>
                    {i > 0 ? ", " : ""}{v.name || v.nombreCompleto || guion}
                    {doc ? <span className="text-slate-600 dark:text-slate-400"> ({doc})</span> : null}
                  </span>
                );
              })}
            </p>
          ) : viajeros ? (
            <p className="text-sm text-primary dark:text-slate-200">{viajeros} viajeros</p>
          ) : null}
          <Nota titulo="Observaciones" texto={p.observations} />
          {incluidos.map(([slug, items]) => {
            const forma = FORMAS[slug];
            if (!forma) return null;
            return items.map((item, i) => (
              <div key={`${slug}-${item.id || i}`} className="border-l-2 border-highlight/40 pl-3 space-y-2">
                <p className="text-xs text-accent dark:text-slate-400">Incluye: {forma.label}</p>
                <p className="text-sm font-medium text-primary dark:text-white">{forma.resumen(item).titulo}</p>
                <forma.Detalle item={item} />
                {/* Un servicio incluido es su propia línea de la venta: se corrige por separado (spec 045). */}
                {onCorrect && item.detalleId ? <BotonCorregir onClick={() => onCorrect(item)} /> : null}
              </div>
            ));
          })}
        </Bloque>
      );
    },
  },

  checkin: {
    label: "Check-in",
    Icono: BookCheck,
    resumen: (c) => ({
      titulo: c.flightOrReservation || "Check-in",
      meta: unir([c.seat ? `Asiento ${c.seat}` : null, c.baggage, c.phone]),
      cuando: c.travelDate ? formatDayTime(c.travelDate, c.travelTime) : null,
    }),
    Detalle: ({ item: c }) => (
      <Bloque>
        <Datos items={[
          ["Vuelo / reserva", c.flightOrReservation],
          ["Fecha de viaje", c.travelDate ? formatDayTime(c.travelDate, c.travelTime) : null],
          ["Asiento", c.seat],
          ["Equipaje", c.baggage],
          ["Teléfono", c.phone],
          // `usesWheelchair` en una venta guardada; `needsWheelchair` es el campo crudo del formulario.
          ["Silla de ruedas", (c.usesWheelchair ?? c.needsWheelchair) ? "Sí" : null],
        ]} />
        <Nota titulo="Necesidades especiales" texto={c.specialNeeds} />
      </Bloque>
    ),
  },

  migration: {
    label: "Documentación migratoria",
    Icono: FileText,
    resumen: (m) => ({
      titulo: m.requestedDocType || "Trámite migratorio",
      meta: unir([m.destinationCountry, m.nationality, m.passportNumber]),
      cuando: fecha(m.passportExpiry),
    }),
    Detalle: ({ item: m }) => (
      <Datos items={[
        ["Documento solicitado", m.requestedDocType],
        ["País destino", m.destinationCountry],
        ["Nacionalidad", m.nationality],
        ["Tipo de documento", m.docType],
        ["Pasaporte", m.passportNumber],
        ["Vence", fecha(m.passportExpiry)],
      ]} />
    ),
  },

  simcard: {
    label: "SIM card",
    Icono: Smartphone,
    resumen: (s) => ({
      titulo: unir([s.simType, s.dataPlan], " · ") || "SIM card",
      meta: unir([s.destinationCountry, s.tripDuration, s.deliveryMethod]),
      cuando: s.arrivalDate ? formatDayTime(s.arrivalDate, s.arrivalTime) : null,
    }),
    Detalle: ({ item: s }) => (
      <Datos items={[
        ["Tipo", s.simType],
        ["Plan de datos", s.dataPlan],
        ["País destino", s.destinationCountry],
        ["Llegada", s.arrivalDate ? formatDayTime(s.arrivalDate, s.arrivalTime) : null],
        ["Duración", s.tripDuration],
        ["Entrega", s.deliveryMethod],
      ]} />
    ),
  },

  car: {
    label: "Renta de vehículo",
    Icono: Car,
    resumen: (c) => ({
      titulo: c.vehicleCategory || "Vehículo",
      meta: unir([c.mainDriver, c.pickupLocation]),
      cuando: formatRange(c.pickupDate, c.returnDate),
    }),
    Detalle: ({ item: c }) => (
      <Bloque>
        <Datos items={[
          ["Categoría", c.vehicleCategory],
          ["Conductor", c.mainDriver],
          ["Licencia", c.licenseNumber],
          ["Recogida", c.pickupDate ? formatDayTime(c.pickupDate, c.pickupTime) : null],
          ["Devolución", c.returnDate ? formatDayTime(c.returnDate, c.returnTime) : null],
          ["Lugar", c.pickupLocation],
          ["Seguro", c.insuranceType],
          ["Garantía", c.guaranteeCreditCard],
          ["Conductores extra", c.additionalDrivers],
        ]} />
      </Bloque>
    ),
  },

  finca: {
    label: "Finca",
    Icono: Warehouse,
    resumen: (f) => ({
      titulo: f.fincaName || "Finca",
      // `city`/`address` en una venta guardada; `fincaCity`/`fincaAddress` es el formulario crudo.
      meta: unir([f.city ?? f.fincaCity, f.responsibleName,
                  unir([f.adultsCount ? `${f.adultsCount} adultos` : null,
                        f.childrenCount ? `${f.childrenCount} niños` : null], ", ")]),
      cuando: formatRange(f.checkInDate, f.checkOutDate),
    }),
    Detalle: ({ item: f }) => (
      <Bloque>
        <Datos items={[
          ["Finca", f.fincaName],
          ["Ciudad", f.city ?? f.fincaCity],
          ["Dirección", f.address ?? f.fincaAddress],
          ["Responsable", unir([f.responsibleName, f.docNumber])],
          ["Entrada", f.checkInDate ? formatDayTime(f.checkInDate, f.checkInTime) : null],
          ["Salida", f.checkOutDate ? formatDayTime(f.checkOutDate, f.checkOutTime) : null],
          ["Ocupantes", unir([f.adultsCount ? `${f.adultsCount} adultos` : null,
                              f.childrenCount ? `${f.childrenCount} niños` : null], ", ")],
          ["Mascotas", f.hasPets ? (f.petType || "Sí") : null],
          ["Servicios", f.additionalServices],
        ]} />
        <Nota titulo="Observaciones" texto={f.observations} />
      </Bloque>
    ),
  },

  tour: {
    label: "Tour",
    Icono: Compass,
    resumen: (t) => ({
      // `tourName` en una venta guardada; `selectedTour` es el campo crudo del formulario.
      titulo: t.tourName || t.selectedTour || "Tour",
      meta: unir([t.passengerName,
                  unir([t.adultsCount ? `${t.adultsCount} adultos` : null,
                        t.childrenCount ? `${t.childrenCount} niños` : null], ", "),
                  t.guideLanguage]),
      cuando: fecha(t.preferredDate),
    }),
    Detalle: ({ item: t }) => (
      <Bloque>
        <Datos items={[
          ["Tour", t.tourName ?? t.selectedTour],
          ["Fecha", fecha(t.preferredDate)],
          ["Participantes", unir([t.adultsCount ? `${t.adultsCount} adultos` : null,
                                  t.childrenCount ? `${t.childrenCount} niños` : null], ", ")],
          ["Edades", t.childrenAges],
          ["Idioma del guía", t.guideLanguage],
          ["Transporte", t.needsTransport ? "Incluido" : null],
          ["Punto de recogida", t.pickupPoint],
          ["Teléfono", t.phone],
        ]} />
        <Nota titulo="Condiciones médicas" texto={t.medicalConditions} />
        <Nota titulo="Observaciones" texto={t.observations} />
        <Personas titulo="Participantes" gente={t.guests} />
      </Bloque>
    ),
  },

  cruise: {
    label: "Crucero",
    Icono: Ship,
    resumen: (c) => ({
      titulo: c.shipName || c.cruiseLine || "Crucero",
      meta: unir([c.cruiseLine, c.cabinCategory, c.nights ? `${c.nights} noches` : null], ", "),
      cuando: fecha(c.itinerary?.[0]?.date),
    }),
    Detalle: ({ item: c }) => (
      <Bloque>
        <Datos items={[
          ["Naviera", c.cruiseLine],
          ["Barco", c.shipName],
          ["N° reserva", c.reservationNumber || "Pendiente"],
          ["Camarote", unir([c.cabinCategory, c.cabinNumber ? `N° ${c.cabinNumber}` : "por asignar"], " — ")],
          ["Noches", c.nights],
          // La primera parada es el embarque y la última el desembarque — por el orden, sin un campo aparte.
          ["Itinerario", (c.itinerary || []).map((p: { port?: string; date?: string }) => `${p.port || "—"}${p.date ? ` (${formatDate(p.date.slice(0, 10))})` : ""}`).join("  →  ")],
          ["Plan de comidas", c.diningPlan],
          ["Propinas", c.gratuitiesIncluded ? "Incluidas" : null],
          ["Adultos", c.adultsCount], ["Niños", c.childrenCount],
          ["Teléfono", c.phone],
        ]} />
        <Nota titulo="Observaciones" texto={c.observations} />
        <Personas titulo="Pasajeros del camarote" gente={c.guests} />
      </Bloque>
    ),
  },

  convention: {
    label: "Evento",
    Icono: Users,
    resumen: (c) => ({
      // `venueName` en una venta guardada; `placeName` es el campo crudo del formulario.
      titulo: c.venueName || c.placeName || c.eventType || "Evento",
      meta: unir([c.organization, c.city,
                  c.estimatedAttendance ? `${c.estimatedAttendance} asistentes` : null]),
      cuando: formatRange(c.startDate, c.endDate),
    }),
    Detalle: ({ item: c }) => (
      <Bloque>
        <Datos items={[
          ["Sede", c.venueName ?? c.placeName],
          ["Organización", c.organization],
          ["Contacto", unir([c.contactName, c.email])],
          ["Tipo", c.eventType],
          ["Fechas", formatRange(c.startDate, c.endDate)],
          ["Asistencia", c.estimatedAttendance],
          ["Espacio", c.requiredSpace],
          ["Ciudad", c.city],
          ["Dirección", c.address],
          ["Equipo AV", c.avEquipment],
          ["Servicio de alimentación", c.hasCatering ? (c.cateringNotes || "Sí") : null],
        ]} />
      </Bloque>
    ),
  },

  restaurant: {
    label: "Restaurante",
    Icono: Utensils,
    resumen: (r) => ({
      titulo: r.reservationName || "Reserva",
      meta: unir([r.peopleCount ? `${r.peopleCount} personas` : null,
                  r.menuType, r.specialOccasion]),
      cuando: (r.date ?? r.dateTime) ? formatDayTime(r.date ?? r.dateTime, r.time) : null,
    }),
    Detalle: ({ item: r }) => (
      <Bloque>
        <Datos items={[
          ["A nombre de", r.reservationName],
          ["Fecha y hora", (r.date ?? r.dateTime) ? formatDayTime(r.date ?? r.dateTime, r.time) : null],
          ["Personas", r.peopleCount],
          ["Mesa", r.tablePreference],
          ["Menú", r.menuType],
          ["Ocasión", r.specialOccasion],
          ["Teléfono", r.phone],
        ]} />
        <Nota
          titulo="Restricciones alimentarias"
          texto={Array.isArray(r.dietaryRestrictions) ? r.dietaryRestrictions.join(", ") : r.dietaryRestrictions}
        />
      </Bloque>
    ),
  },

  visa: {
    label: "Visa",
    Icono: Stamp,
    resumen: (v) => ({
      titulo: unir([v.visaType, v.countryApplying], " · ") || "Visa",
      meta: unir([v.fullName, v.passportNumber]),
      cuando: fecha(v.estimatedTravelDate),
    }),
    Detalle: ({ item: v }) => (
      <Datos items={[
        ["Solicitante", v.fullName],
        ["Tipo de visa", v.visaType],
        ["País", v.countryApplying],
        ["Nacionalidad", v.nationality],
        ["Documento", unir([v.docType, v.passportNumber])],
        ["Pasaporte vence", fecha(v.passportExpiry)],
        ["Nacimiento", fecha(v.birthDate)],
        ["Viaje estimado", fecha(v.estimatedTravelDate)],
        ["Correo", v.email],
      ]} />
    ),
  },

  passport: {
    label: "Pasaporte",
    Icono: BookOpen,
    resumen: (p) => ({
      titulo: p.fullName || "Pasaporte",
      meta: unir([p.processType || p.tramiteType, p.idNumber, p.residenceCity]),
      cuando: fecha(p.estimatedTravelDate),
    }),
    Detalle: ({ item: p }) => (
      <Datos items={[
        ["Titular", p.fullName],
        ["Documento", p.idNumber],
        ["Tipo de trámite", p.processType || p.tramiteType],
        ["Nacimiento", fecha(p.birthDate)],
        ["Ciudad de residencia", p.residenceCity],
        ["Viaje estimado", fecha(p.estimatedTravelDate)],
        ["Teléfono", p.phone],
      ]} />
    ),
  },

  pet: {
    label: "Servicio de mascotas",
    Icono: Dog,
    resumen: (m) => ({
      titulo: unir([m.petName, m.species], " · ") || "Mascota",
      meta: unir([m.breed, TAMANO_MASCOTA[m.size] || m.size,
                  TRANSPORTE_MASCOTA[m.travelType || m.transportType] || m.travelType,
                  m.transportCompany]),
      cuando: fecha(m.travelDate),
    }),
    Detalle: ({ item: m }) => (
      <Bloque>
        <Datos items={[
          ["Nombre", m.petName],
          ["Especie", m.species],
          ["Raza", m.breed],
          ["Peso", m.weight ? `${m.weight} kg` : null],
          ["Tamaño", TAMANO_MASCOTA[m.size] || m.size],
          ["Cómo viaja", TRANSPORTE_MASCOTA[m.travelType || m.transportType] || m.travelType],
          ["Transportadora", m.transportCompany],
          ["Fecha de viaje", fecha(m.travelDate)],
          ["País destino", m.destinationCountry],
          ["Teléfono", m.phone],
        ]} />
        <Nota titulo="Condiciones médicas" texto={m.medicalConditions} />
        <Nota titulo="Observaciones" texto={m.observations} />
      </Bloque>
    ),
  },
};

/** Forma de reserva, para una categoría que no esté en el catálogo. */
export const FORMA_GENERICA: Forma = {
  label: "Servicio",
  Icono: Package,
  resumen: (x) => ({
    titulo: x.name || x.nombre || "Servicio",
    meta: unir([x.supplier]),
    cuando: null,
  }),
  Detalle: ({ item }) => (
    <Datos items={Object.entries(item)
      .filter(([k, v]) => typeof v !== "object" && !["id", "parentDetalleId"].includes(k))
      .map(([k, v]) => [k, v] as [string, any])} />
  ),
};

export const formaDe = (slug: string) => FORMAS[slug] || FORMA_GENERICA;
