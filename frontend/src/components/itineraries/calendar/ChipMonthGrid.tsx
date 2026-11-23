import type { MouseEvent } from 'react';
import { Package, Ship } from 'lucide-react';
import { SKELETON } from '../../ui/Skeleton';
import { WEEKDAY_SHORT, TONE_DOT, TONE_LABEL, eventTone, longDayLabel, type CalendarEvent, type EventTone, type MonthCell } from './calendarModel';

interface Props {
  cells: MonthCell[];
  eventsByDay: Map<string, CalendarEvent[]>;
  today: string;
  /** Día con el panel de detalle abierto, o null. */
  openDay: string | null;
  loading: boolean;
  /** Abre el detalle del día; `trigger` es el botón pulsado, para devolverle el foco al cerrar. */
  onOpenDay: (key: string, trigger: HTMLElement) => void;
}

/** Cuántos chips caben en una celda antes de pasar a «+N más». */
const MAX_CHIPS = 3;
const LEGEND: EventTone[] = ['vencido', 'pendiente', 'realizado', 'cancelado', 'cruise'];

/** Borde izquierdo de cada chip, del color de su estado (los mismos que los puntos). */
const TONE_BORDER: Record<EventTone, string> = {
  cancelado: 'border-l-red-500',
  realizado: 'border-l-green-500',
  vencido: 'border-l-amber-500',
  pendiente: 'border-l-slate-400',
  cruise: 'border-l-cyan-500',
};

const chipLabel = (event: CalendarEvent) =>
  event.kind === 'cruise' ? (event.cruise.shipName || event.cruise.cruiseLine || 'Crucero') : event.flight.passenger.split(',')[0].trim();

/**
 * La rejilla densa (opción B): cada día muestra hasta tres salidas como chips con
 * la hora, el primer pasajero y el estado en el borde. Pulsar un chip o «+N más»
 * abre el detalle del día; antes el detalle solo estaba en el `title`.
 *
 * En móvil no caben chips: la celda enseña el número de salidas y abre el mismo detalle.
 */
export function ChipMonthGrid({ cells, eventsByDay, today, openDay, loading, onOpenDay }: Props) {
  const open = (key: string) => (e: MouseEvent<HTMLElement>) => onOpenDay(key, e.currentTarget);

  return (
    <div className="p-3 sm:p-4">
      <div className="grid grid-cols-7 gap-px text-center text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400" aria-hidden="true">
        {WEEKDAY_SHORT.map(d => <div key={d} className="py-1.5">{d}</div>)}
      </div>
      <div className="grid grid-cols-7 gap-px overflow-hidden rounded-lg border border-gray-border bg-gray-border dark:border-slate-800 dark:bg-slate-800">
        {cells.map(cell => {
          const base = 'min-h-16 sm:min-h-24 p-1.5';
          if (loading) {
            return (
              <div key={cell.key} className={`${base} bg-[#ffffff] dark:bg-[#131524]`}>
                <div className={`${SKELETON} h-3.5 w-5`} />
              </div>
            );
          }
          if (!cell.inMonth) {
            return <div key={cell.key} aria-hidden="true" className={`${base} bg-gray-50 text-xs text-gray-400 dark:bg-slate-900/60 dark:text-slate-600`}>{cell.day}</div>;
          }
          const events = eventsByDay.get(cell.key) ?? [];
          const isToday = cell.key === today;
          const dayLabel = `${longDayLabel(cell.key)}${isToday ? ', hoy' : ''}`;
          return (
            <div
              key={cell.key}
              className={`${base} flex flex-col gap-1 bg-[#ffffff] dark:bg-[#131524] ${cell.key === openDay ? 'outline outline-2 -outline-offset-2 outline-highlight' : ''}`}
            >
              <div className="flex items-center justify-between">
                <span
                  aria-current={isToday ? 'date' : undefined}
                  className={`flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs font-semibold tabular-nums ${isToday ? 'bg-highlight text-white dark:text-slate-950' : 'text-gray-600 dark:text-slate-300'}`}
                >
                  {cell.day}
                </span>
                {events.length > 0 && (
                  <button
                    type="button"
                    onClick={open(cell.key)}
                    aria-label={`${dayLabel}: ${events.length === 1 ? '1 salida' : `${events.length} salidas`}`}
                    className="rounded-full bg-gray-100 px-1.5 text-[11px] font-semibold tabular-nums text-gray-600 hover:bg-gray-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight sm:hidden dark:bg-slate-800 dark:text-slate-300"
                  >
                    {events.length}
                  </button>
                )}
              </div>
              <ul className="hidden space-y-1 sm:block">
                {events.slice(0, MAX_CHIPS).map(event => {
                  const tone = eventTone(event);
                  const isPlan = event.kind === 'flight' && event.flight.source === 'plan';
                  return (
                    <li key={event.id}>
                      <button
                        type="button"
                        onClick={open(cell.key)}
                        aria-label={`${dayLabel}. ${event.time ? `${event.time}, ` : ''}${chipLabel(event)}, ${TONE_LABEL[tone].toLowerCase()}. Ver detalle del día`}
                        className={`flex w-full items-center gap-1 rounded border-l-[3px] bg-gray-50 px-1.5 py-0.5 text-left text-xs text-gray-800 transition-colors hover:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight dark:bg-slate-800/70 dark:text-slate-100 dark:hover:bg-slate-800 ${TONE_BORDER[tone]}`}
                      >
                        {event.time && <span className="shrink-0 tabular-nums text-gray-500 dark:text-slate-400">{event.time}</span>}
                        {event.kind === 'cruise' && <Ship size={11} aria-hidden="true" className="shrink-0 text-cyan-600 dark:text-cyan-400" />}
                        {isPlan && <Package size={11} aria-hidden="true" className="shrink-0 text-emerald-600 dark:text-emerald-400" />}
                        <span className="truncate font-medium">{chipLabel(event)}</span>
                      </button>
                    </li>
                  );
                })}
                {events.length > MAX_CHIPS && (
                  <li>
                    <button
                      type="button"
                      onClick={open(cell.key)}
                      aria-label={`${dayLabel}: ver las ${events.length} salidas`}
                      className="w-full rounded px-1.5 text-left text-xs font-semibold text-highlight hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight"
                    >
                      +{events.length - MAX_CHIPS} más
                    </button>
                  </li>
                )}
              </ul>
            </div>
          );
        })}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500 dark:text-slate-400" aria-label="Leyenda">
        {LEGEND.map(tone => (
          <li key={tone} className="flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-full ${TONE_DOT[tone]}`} aria-hidden="true" />
            {TONE_LABEL[tone]}
          </li>
        ))}
      </ul>
    </div>
  );
}
