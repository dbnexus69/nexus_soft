import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import { Card } from '../ui/Card';
import { RightPanel } from '../layout/RightPanel';
import { todayInBogota } from '../../utils/formatters';
import { CalendarToolbar } from './calendar/CalendarToolbar';
import { ChipMonthGrid } from './calendar/ChipMonthGrid';
import { DayAgenda } from './calendar/DayAgenda';
import { useMonthFlights } from './calendar/useMonthFlights';
import { buildMonthCells, groupByDay, monthOf, type Direction } from './calendar/calendarModel';

/**
 * El calendario de vuelos del mes: una rejilla con las salidas de cada día como
 * chips y, al pulsar uno, el detalle del día en el panel derecho de la
 * aplicación (`RightPanel`), que empuja la página en vez de taparla. `refreshKey` cambia
 * cuando hay que releerlo (el botón de refrescar y los cambios de check-in).
 *
 * Este componente solo coordina: la carga está en `useMonthFlights`, el cálculo
 * del mes en `calendarModel` y cada parte de la pantalla en `calendar/`.
 */
export function FlightCalendar({ refreshKey, active = true }: { refreshKey: number; active?: boolean }) {
  // «Hoy» siempre en Bogotá, como las fechas de los vuelos (antes el botón Hoy
  // usaba la fecha del navegador y el resaltado la de Bogotá).
  const today = todayInBogota();
  const [{ year, month }, setVisibleMonth] = useState(() => monthOf(today));
  // Día cuyo detalle está abierto, y el botón que lo abrió (para devolverle el foco).
  const [openDay, setOpenDay] = useState<string | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const [direction, setDirection] = useState<Direction>('ida');

  const { flights, cruises, loading, error, cruisesError, retry } = useMonthFlights(year, month, refreshKey);

  const cells = useMemo(() => buildMonthCells(year, month), [year, month]);
  const eventsByDay = useMemo(() => groupByDay(flights, cruises, direction), [flights, cruises, direction]);
  const counts = useMemo(() => ({
    ida: flights.filter(f => f.type === 'ida').length,
    regreso: flights.filter(f => f.type === 'regreso').length,
  }), [flights]);

  // Al cambiar de mes se cierra el panel: su día ya no está en la rejilla.
  // Al dejar la pestaña del calendario el panel se cierra (las dos pestañas siguen
  // montadas): si no, al volver se reabría solo y se llevaba el foco.
  useEffect(() => { if (!active) setOpenDay(null); }, [active]);

  const showMonth = (nextYear: number, nextMonth: number) => {
    setVisibleMonth({ year: nextYear, month: nextMonth });
    setOpenDay(null);
  };

  const openDetail = (key: string, button: HTMLElement) => {
    trigger.current = button;
    setOpenDay(key);
  };
  // Al cerrar, el foco vuelve al chip que abrió el panel.
  const closeDetail = () => {
    setOpenDay(null);
    requestAnimationFrame(() => trigger.current?.focus());
  };

  return (
    <div className="animate-fade-in space-y-4">
      {error && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          <span className="flex items-center gap-2"><AlertCircle size={16} /> {error}</span>
          <button onClick={retry} className="font-bold underline underline-offset-2 hover:opacity-80">Reintentar</button>
        </div>
      )}

      {cruisesError && !error && (
        <div role="status" className="flex items-center justify-between gap-3 rounded-xl border border-cyan-200 bg-cyan-50 px-4 py-3 text-sm text-cyan-800 dark:border-cyan-800 dark:bg-cyan-950/40 dark:text-cyan-200">
          <span className="flex items-center gap-2"><AlertCircle size={16} /> No se pudieron cargar los cruceros de este mes.</span>
          <button onClick={retry} className="font-bold underline underline-offset-2 hover:opacity-80">Reintentar</button>
        </div>
      )}

      <Card className="overflow-hidden">
        <CalendarToolbar
          year={year}
          month={month}
          onMonthChange={showMonth}
          onToday={() => { const t = monthOf(today); showMonth(t.year, t.month); }}
          direction={direction}
          onDirectionChange={setDirection}
          counts={counts}
        />
        <ChipMonthGrid cells={cells} eventsByDay={eventsByDay} today={today} openDay={openDay} loading={loading} onOpenDay={openDetail} />
      </Card>

      <RightPanel open={openDay !== null} label="Detalle del día">
        {openDay && (
          <div className="relative" onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); closeDetail(); } }}>
            <button
              type="button"
              onClick={closeDetail}
              aria-label="Cerrar detalle del día"
              className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <X size={16} />
            </button>
            {/* `key`: al elegir otro día el panel se rehace y el foco pasa a su título. */}
            <DayAgenda key={openDay} day={openDay} events={eventsByDay.get(openDay) ?? []} loading={loading} direction={direction} focusOnMount />
          </div>
        )}
      </RightPanel>
    </div>
  );
}
