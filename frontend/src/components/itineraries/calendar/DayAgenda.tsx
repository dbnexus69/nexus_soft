import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Package, Plane, Ship, CalendarX, Copy, Check, UserCheck } from 'lucide-react';
import { SKELETON } from '../../ui/Skeleton';
import { useCanEditFlight } from '../useCanEditFlight';
import { TONE_LABEL, eventTone, longDayLabel, type CalendarEvent, type Direction, type EventTone } from './calendarModel';

interface Props {
  day: string;
  events: CalendarEvent[];
  loading: boolean;
  direction: Direction;
  /** Lleva el foco al título al montarse (cuando se abre en el panel). */
  focusOnMount?: boolean;
}

/** Pastilla de estado: sin mayúsculas sostenidas y con el color de su tono. */
const TONE_PILL: Record<EventTone, string> = {
  cancelado: 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300',
  realizado: 'bg-green-50 text-green-700 dark:bg-green-950/50 dark:text-green-300',
  vencido: 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300',
  pendiente: 'bg-gray-100 text-gray-600 dark:bg-slate-800 dark:text-slate-300',
  cruise: 'bg-cyan-50 text-cyan-700 dark:bg-cyan-950/50 dark:text-cyan-300',
};

/** Singular y plural de cada tono para el resumen del día («2 vencidos»). */
const TONE_COUNT: Record<EventTone, [string, string]> = {
  cancelado: ['cancelado', 'cancelados'],
  realizado: ['realizado', 'realizados'],
  vencido: ['vencido', 'vencidos'],
  pendiente: ['pendiente', 'pendientes'],
  cruise: ['crucero', 'cruceros'],
};
/** El orden del resumen: primero lo que hay que atender. */
const SUMMARY_ORDER: EventTone[] = ['vencido', 'pendiente', 'realizado', 'cancelado', 'cruise'];

const capitalizeFirst = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function StatusPill({ tone }: { tone: EventTone }) {
  return <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${TONE_PILL[tone]}`}>{TONE_LABEL[tone]}</span>;
}

/**
 * El detalle del día, como un pase de abordar por salida: el vuelo arriba, la
 * ruta en grande, los pasajeros con su documento y la reserva con botón de
 * copiar. Los pendientes y vencidos llevan a su check-in.
 */
export function DayAgenda({ day, events, loading, direction, focusOnMount = false }: Props) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  // Un fotograma después: el panel que lo contiene se hace visible en el mismo
  // render y, antes de eso, el título aún no puede recibir el foco.
  useEffect(() => {
    if (!focusOnMount) return;
    const frame = requestAnimationFrame(() => headingRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [focusOnMount]);

  const summary = SUMMARY_ORDER
    .map(tone => ({ tone, count: events.filter(e => eventTone(e) === tone).length }))
    .filter(s => s.count > 0);

  return (
    <section aria-labelledby="day-agenda-title" className="flex min-w-0 flex-col">
      <header className="border-b border-slate-200/60 px-4 pb-3 pt-4 dark:border-slate-800/85">
        {/* Solo la primera letra en mayúscula: `capitalize` daba «21 De Noviembre». */}
        <h3 id="day-agenda-title" ref={headingRef} tabIndex={focusOnMount ? -1 : undefined} className="pr-10 text-base font-bold text-primary outline-none dark:text-white">
          {capitalizeFirst(longDayLabel(day))}
        </h3>
        {!loading && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {summary.map(({ tone, count }) => (
              <span key={tone} className={`rounded-full px-2 py-0.5 text-xs font-semibold ${TONE_PILL[tone]}`}>
                {count} {TONE_COUNT[tone][count === 1 ? 0 : 1]}
              </span>
            ))}
            <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-semibold text-gray-600 dark:bg-slate-800 dark:text-slate-300">
              {direction === 'ida' ? 'Ida' : 'Regreso'}
            </span>
          </div>
        )}
      </header>

      <div className="p-4">
        {loading ? (
          <div className="space-y-3" aria-hidden="true">
            {[0, 1].map(i => <div key={i} className={`${SKELETON} h-36 w-full rounded-xl`} />)}
          </div>
        ) : events.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center text-sm text-gray-500 dark:text-slate-400">
            <CalendarX size={24} aria-hidden="true" className="opacity-60" />
            No hay salidas este día.
          </div>
        ) : (
          <ul className="space-y-3">
            {events.map(event => (
              <li key={event.id} className="rounded-xl border border-gray-border p-4 dark:border-slate-800">
                {event.kind === 'flight' ? <FlightPass event={event} /> : <CruisePass event={event} />}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

/** «MAD ┄✈┄ ACD». Sin los dos extremos se muestra `fallback`. */
function RouteLine({ origin, destination, fallback }: { origin?: string; destination?: string; fallback: string }) {
  if (!origin || !destination) {
    return <p className="mt-2 text-lg font-bold text-primary dark:text-white">{fallback}</p>;
  }
  return (
    <p className="mt-2 flex items-center gap-2 text-xl font-bold tracking-wide text-primary dark:text-white">
      <span>{origin}</span>
      <span className="flex flex-1 items-center gap-1 text-gray-400 dark:text-slate-500" aria-hidden="true">
        <span className="flex-1 border-t border-dashed border-current" />
        <Plane size={14} />
        <span className="flex-1 border-t border-dashed border-current" />
      </span>
      <span className="sr-only">a</span>
      <span>{destination}</span>
    </p>
  );
}

function FlightPass({ event }: { event: Extract<CalendarEvent, { kind: 'flight' }> }) {
  const { flight } = event;
  const canEditFlight = useCanEditFlight();
  const tone = eventTone(event);
  const isPlan = flight.source === 'plan';
  // El servidor manda los dos extremos sueltos; un paquete puede traer uno solo o ninguno.
  const { origin, destination } = flight;
  const fallback = isPlan
    ? [`Paquete ${flight.planName || ''}`.trim(), origin || destination].filter(Boolean).join(' · ')
    : flight.route || 'Vuelo sin ruta';
  const carrier = [flight.airline, flight.flightNumber].filter(Boolean).join(' ');
  // Los vuelos de grupo traen a todos en `passenger` y sus documentos en el mismo orden.
  // Si no cuadran (algún pasajero sin documento), van juntos bajo los nombres.
  const names = flight.passenger.split(',').map(n => n.trim()).filter(Boolean);
  const docs = (flight.passengerDocs ?? '').split(',').map(d => d.trim()).filter(Boolean);
  const docsPaired = docs.length === names.length;
  // Qué buscar en la pestaña de check-in: la reserva o, sin ella, el número de vuelo.
  const checkinSearch = flight.reservationNumber || flight.flightNumber || '';
  const pendingCheckin = tone === 'pendiente' || tone === 'vencido';

  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 text-sm text-gray-500 dark:text-slate-400">
          {isPlan && <Package size={14} aria-hidden="true" className="shrink-0 text-emerald-600 dark:text-emerald-400" />}
          <span className="font-semibold tabular-nums text-gray-700 dark:text-slate-200">{flight.time || '—'}</span>
          {carrier && <span className="truncate">· {carrier}</span>}
        </span>
        <StatusPill tone={tone} />
      </div>

      <RouteLine origin={origin} destination={destination} fallback={fallback} />
      {isPlan && flight.planName && origin && destination && <p className="text-xs text-gray-500 dark:text-slate-400">Paquete {flight.planName}</p>}

      <ul className="mt-3 space-y-1">
        {names.map((name, i) => (
          <li key={i} className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-semibold text-gray-800 dark:text-slate-100">{name}</span>
            {docsPaired && <span className="text-xs text-gray-500 dark:text-slate-400">{docs[i]}</span>}
          </li>
        ))}
        {docs.length > 0 && !docsPaired && <li className="text-xs text-gray-500 dark:text-slate-400">{flight.passengerDocs}</li>}
      </ul>

      {(flight.reservationNumber || pendingCheckin) && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-gray-border pt-3 dark:border-slate-800">
          {flight.reservationNumber ? <ReservationCode code={flight.reservationNumber} /> : <span />}
          {pendingCheckin && canEditFlight(flight) && (
            <Link
              // A la pestaña de check-in, con la lista buscada por esta reserva (trae
              // todos sus tramos, ida y regreso) o por el número de vuelo.
              to={`/flights?tab=checkin&status=pendiente${checkinSearch ? `&search=${encodeURIComponent(checkinSearch)}` : ''}`}
              className="flex h-8 items-center gap-1.5 rounded-lg bg-highlight px-3 text-sm font-semibold text-white transition-colors hover:bg-highlight/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-highlight dark:text-slate-950"
            >
              <UserCheck size={15} aria-hidden="true" /> Check-in
            </Link>
          )}
        </div>
      )}
    </>
  );
}

function ReservationCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Sin permiso de portapapeles: el código sigue a la vista para copiarlo a mano.
    }
  };
  return (
    <span className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-slate-400">
      Reserva
      <span className="rounded bg-gray-100 px-1.5 py-0.5 font-mono text-sm font-semibold text-gray-800 dark:bg-slate-800 dark:text-slate-100">{code}</span>
      <button
        type="button"
        onClick={copy}
        aria-label={`Copiar la reserva ${code}`}
        className="flex h-7 w-7 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100 hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
      >
        {copied ? <Check size={14} aria-hidden="true" className="text-green-600" /> : <Copy size={14} aria-hidden="true" />}
      </button>
      <span className="sr-only" aria-live="polite">{copied ? 'Reserva copiada' : ''}</span>
    </span>
  );
}

function CruisePass({ event }: { event: Extract<CalendarEvent, { kind: 'cruise' }> }) {
  const { cruise } = event;
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-sm text-gray-500 dark:text-slate-400">
          <Ship size={14} aria-hidden="true" className="text-cyan-600 dark:text-cyan-400" />
          {cruise.cruiseLine || 'Crucero'}
        </span>
        <StatusPill tone="cruise" />
      </div>
      <p className="mt-2 text-lg font-bold text-primary dark:text-white">{cruise.shipName || cruise.cruiseLine || 'Crucero'}</p>
      <p className="mt-1 text-sm text-gray-600 dark:text-slate-300">{cruise.type === 'ida' ? 'Embarque' : 'Desembarque'} en {cruise.port || '—'}</p>
      {cruise.clientName && <p className="mt-1 text-xs text-gray-500 dark:text-slate-400">Cliente: {cruise.clientName}</p>}
    </>
  );
}
