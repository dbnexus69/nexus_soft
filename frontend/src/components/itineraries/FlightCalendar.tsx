import { useState, useMemo, useEffect } from 'react';
import { ChevronLeft, ChevronRight, PlaneTakeoff, PlaneLanding, AlertCircle, Package, Ship } from 'lucide-react';
import { Card, CardBody } from '../ui/Card';
import { SKELETON } from '../ui/Skeleton';
import * as api from '../../api';
import { fetchAllPages } from '../../api/fetchAll';
import type { Flight, CruiseCalendarEvent } from '../../types';
import { STATUS_DOT, STATUS_TITLE, getFlightStatus } from './checkinUi';

const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const DAYS = ['Dom', 'Lun', 'Mar', 'Mie', 'Jue', 'Vie', 'Sab'];

/** El calendario de vuelos del mes (ida o regreso), con su propia carga. `refreshKey` cambia cuando hay que releerlo. */
export function FlightCalendar({ refreshKey }: { refreshKey: number }) {
  const [isLoading, setIsLoading] = useState(true);
  // Reintentar tras un fallo de carga.
  const [retryCount, setRetryCount] = useState(0);
  const [calendarTab, setCalendarTab] = useState<'ida' | 'regreso'>('ida');
  const [currentMonth, setCurrentMonth] = useState(new Date().getMonth());
  const [currentYear, setCurrentYear] = useState(new Date().getFullYear());
  const [expandedDays, setExpandedDays] = useState<Set<string>>(new Set());

  // ── Datos del calendario: solo los vuelos del mes visible ────────────────
  // Antes se traían todos los vuelos y se filtraba el mes en el navegador.
  const [monthFlights, setMonthFlights] = useState<Flight[]>([]);
  // Cruceros del mismo mes, solo para verlos (spec 042) — carga aparte, sin check-in.
  const [monthCruises, setMonthCruises] = useState<CruiseCalendarEvent[]>([]);
  const [cruisesError, setCruisesError] = useState(false);
  // Mes al que corresponden `monthFlights` y fallo de la última carga: sin ellos,
  // cambiar de mes dejaba los días vacíos "como si no hubiera vuelos" mientras
  // llegaba la respuesta, y un error de red se veía igual que un mes sin vuelos.
  const [loadedMonth, setLoadedMonth] = useState<string | null>(null);
  const [calendarError, setCalendarError] = useState<string | null>(null);
  const monthKey = `${currentYear}-${currentMonth}`;

  useEffect(() => {
    // El rango se manda como días (AAAA-MM-DD): el servidor los toma como días de
    // Bogotá. Con `toISOString()` de fechas locales del navegador el mes se
    // corría según la zona de quien lo mira.
    const pad = (n: number) => String(n).padStart(2, '0');
    const lastDay = new Date(currentYear, currentMonth + 1, 0).getDate();
    const rangeStart = `${currentYear}-${pad(currentMonth + 1)}-01`;
    const rangeEnd = `${currentYear}-${pad(currentMonth + 1)}-${pad(lastDay)}`;
    let alive = true;
    setCalendarError(null);
    setCruisesError(false);
    // `fetchAllPages`, no `perPage: 100` a pelo: el backend topa perPage en 100
    // y aquí no se leía `meta.totalPages`, así que un mes con más de cien
    // tramos perdía el resto sin decir nada — los días afectados salían vacíos
    // en el calendario como si no hubiera vuelos. El rango es un mes, así que
    // recorrer sus páginas está acotado por construcción.
    Promise.all([
      fetchAllPages<Flight>(api.listFlights, { dateFrom: rangeStart, dateTo: rangeEnd }),
      // Si los cruceros fallan (p. ej. la migración no está aplicada todavía), no tumba el
      // calendario de vuelos: se ven los vuelos igual, solo sin cruceros ese mes.
      api.listCruisesCalendar({ dateFrom: rangeStart, dateTo: rangeEnd }).catch((err) => {
        console.error('[CRUISE_CALENDAR_FAILED]', err?.message);
        return null;
      }),
    ])
      .then(([flights, cruises]) => {
        if (!alive) return;
        setMonthFlights(flights.data);
        setMonthCruises(cruises ?? []);
        setCruisesError(cruises === null);
        setLoadedMonth(monthKey);
      })
      .catch((err: any) => {
        if (!alive) return;
        setMonthFlights([]);
        setMonthCruises([]);
        setCalendarError(err?.response?.data?.error?.message || 'No se pudieron cargar los vuelos del mes.');
      })
      .finally(() => { if (alive) setIsLoading(false); });
    return () => { alive = false; };
    // refreshKey: el botón de refrescar de la cabecera y los cambios de check-in.
  }, [currentMonth, currentYear, refreshKey, retryCount]);

  const flightsIda = monthFlights.filter(f => f.type === 'ida');
  const flightsRegreso = monthFlights.filter(f => f.type === 'regreso');

  const currentMonthFlights = useMemo(() => {
    return monthFlights
      .filter(f => f.type === calendarTab)
      .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  }, [monthFlights, calendarTab]);

  const currentMonthCruises = useMemo(() => {
    return monthCruises
      .filter(c => c.type === calendarTab)
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [monthCruises, calendarTab]);

  const getDaysInMonth = (month: number, year: number) => new Date(year, month + 1, 0).getDate();
  const getFirstDayOfMonth = (month: number, year: number) => new Date(year, month, 1).getDay();

  const changeMonth = (delta: number) => {
    let newMonth = currentMonth + delta;
    let newYear = currentYear;
    if (newMonth > 11) { newMonth = 0; newYear++; }
    if (newMonth < 0) { newMonth = 11; newYear--; }
    setCurrentMonth(newMonth);
    setCurrentYear(newYear);
  };

  const calendarDays = useMemo(() => {
    const daysInMonth = getDaysInMonth(currentMonth, currentYear);
    const firstDay = getFirstDayOfMonth(currentMonth, currentYear);
    const daysInPrevMonth = getDaysInMonth(currentMonth - 1, currentYear);
    const days: { day: number; month: number; year: number; flights: Flight[]; cruises: CruiseCalendarEvent[] }[] = [];

    // Rellenar días del mes anterior
    for (let i = firstDay - 1; i >= 0; i--) {
      const day = daysInPrevMonth - i;
      const prevMonth = currentMonth === 0 ? 11 : currentMonth - 1;
      const prevYear = currentMonth === 0 ? currentYear - 1 : currentYear;
      days.push({ day, month: prevMonth, year: prevYear, flights: [], cruises: [] });
    }

    // Días del mes actual
    for (let i = 1; i <= daysInMonth; i++) {
      const dateStr = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}-${String(i).padStart(2, '0')}`;
      const dayFlights = monthFlights.filter(f => f.date === dateStr && f.type === calendarTab);
      const dayCruises = monthCruises.filter(c => c.date === dateStr && c.type === calendarTab);
      days.push({ day: i, month: currentMonth, year: currentYear, flights: dayFlights, cruises: dayCruises });
    }

    // Rellenar días del mes siguiente
    while (days.length % 7 !== 0) {
      const nextMonth = currentMonth === 11 ? 0 : currentMonth + 1;
      const nextYear = currentMonth === 11 ? currentYear + 1 : currentYear;
      days.push({ day: days.length - firstDay - daysInMonth + 1, month: nextMonth, year: nextYear, flights: [], cruises: [] });
    }

    return days;
  }, [currentMonth, currentYear, monthFlights, monthCruises, calendarTab]);

  const toggleDay = (dayKey: string) => {
    setExpandedDays(prev => {
      const next = new Set(prev);
      if (next.has(dayKey)) next.delete(dayKey);
      else next.add(dayKey);
      return next;
    });
  };

  const getDayKey = (day: number, month: number, year: number) => 
    `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

  // "Hoy" según Bogotá, como las fechas de los vuelos.
  const todayStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());

  const calendarLoading = !calendarError && (isLoading || loadedMonth !== monthKey);
  const retry = () => setRetryCount(t => t + 1);

  return (
    <div className="animate-fade-in space-y-6">
      {calendarError && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <span className="flex items-center gap-2"><AlertCircle size={16} /> {calendarError}</span>
          <button onClick={retry} className="font-bold underline underline-offset-2 hover:text-red-900">Reintentar</button>
        </div>
      )}

      {cruisesError && !calendarError && (
        <div role="status" className="flex items-center justify-between gap-3 rounded-xl border border-cyan-200 bg-cyan-50 px-4 py-3 text-sm text-cyan-800 dark:border-cyan-800 dark:bg-cyan-950/40 dark:text-cyan-200">
          <span className="flex items-center gap-2"><AlertCircle size={16} /> No se pudieron cargar los cruceros de este mes.</span>
          <button onClick={retry} className="font-bold underline underline-offset-2 hover:opacity-80">Reintentar</button>
        </div>
      )}

      {/* Controles del Calendario */}
      {/* Una sola barra dentro de la tarjeta: a la izquierda el mes (anterior,
          mes/año, siguiente y Hoy); a la derecha qué se muestra (ida/regreso).
          Antes el selector ida/regreso flotaba centrado fuera de la tarjeta, y
          la leyenda «Mostrando Salidas» repetía lo que ya dice la pestaña activa. */}
      <Card className="overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-200/60 p-3 sm:flex-row sm:items-center sm:justify-between sm:px-4 dark:border-slate-800/85">
          <div className="flex items-center gap-2">
            <div className="flex items-center rounded-lg border border-gray-border dark:border-slate-700">
              <button
                onClick={() => changeMonth(-1)}
                aria-label="Mes anterior"
                className="flex h-9 w-9 items-center justify-center rounded-l-lg text-gray-500 transition-colors hover:bg-gray-100 hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <ChevronLeft size={18} />
              </button>
              <select
                value={currentMonth}
                onChange={(e) => setCurrentMonth(Number(e.target.value))}
                aria-label="Mes"
                className="h-9 cursor-pointer border-x border-gray-border bg-transparent px-2 text-sm font-bold text-primary outline-none hover:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight dark:border-slate-700 dark:text-white dark:hover:bg-slate-800 [&>option]:dark:bg-slate-900"
              >
                {MONTHS.map((m, i) => (
                  <option key={m} value={i}>{m}</option>
                ))}
              </select>
              <select
                value={currentYear}
                onChange={(e) => setCurrentYear(Number(e.target.value))}
                aria-label="Año"
                className="h-9 cursor-pointer border-r border-gray-border bg-transparent px-2 text-sm font-bold text-primary outline-none hover:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight dark:border-slate-700 dark:text-white dark:hover:bg-slate-800 [&>option]:dark:bg-slate-900"
              >
                {Array.from({ length: 11 }, (_, i) => new Date().getFullYear() - 3 + i).map(y => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
              <button
                onClick={() => changeMonth(1)}
                aria-label="Mes siguiente"
                className="flex h-9 w-9 items-center justify-center rounded-r-lg text-gray-500 transition-colors hover:bg-gray-100 hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <ChevronRight size={18} />
              </button>
            </div>
            <button
              onClick={() => { setCurrentMonth(new Date().getMonth()); setCurrentYear(new Date().getFullYear()); }}
              className="h-9 rounded-lg border border-gray-border px-3 text-sm font-semibold text-gray-600 transition-colors hover:bg-gray-100 hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              Hoy
            </button>
          </div>

          {/* Ida / regreso: control segmentado con el número de vuelos del mes. */}
          <div role="group" aria-label="Tipo de vuelo" className="flex rounded-lg bg-gray-100 p-1 dark:bg-slate-900">
            {([
              { id: 'ida', label: 'Ida', Icon: PlaneTakeoff, count: flightsIda.length, on: 'text-blue-600 dark:text-blue-300', badge: 'bg-blue-100 dark:bg-blue-950' },
              { id: 'regreso', label: 'Regreso', Icon: PlaneLanding, count: flightsRegreso.length, on: 'text-indigo-600 dark:text-indigo-300', badge: 'bg-indigo-100 dark:bg-indigo-950' },
            ] as const).map(({ id, label, Icon, count, on, badge }) => {
              const active = calendarTab === id;
              return (
                <button
                  key={id}
                  onClick={() => setCalendarTab(id)}
                  aria-pressed={active}
                  className={`flex h-8 flex-1 items-center justify-center gap-2 rounded-md px-3 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight sm:flex-initial ${active ? `bg-[#ffffff] shadow-sm dark:bg-slate-700 ${on}` : 'text-gray-500 hover:text-gray-800 dark:text-slate-400 dark:hover:text-slate-200'}`}
                >
                  <Icon size={15} aria-hidden="true" />
                  {label}
                  <span className={`min-w-5 rounded-full px-1.5 text-xs tabular-nums ${active ? badge : 'bg-gray-200 text-gray-600 dark:bg-slate-800 dark:text-slate-300'}`}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <CardBody className="p-0">
          {/* Desktop Calendar Grid */}
          <div className="hidden sm:block">
            <div className="grid grid-cols-7 bg-gray-50/50 dark:bg-slate-900/50">
              {DAYS.map(day => (
                <div key={day} className="py-3 text-center text-xs font-bold text-gray-500 dark:text-slate-500 uppercase tracking-widest border-r border-gray-border/50 dark:border-slate-700 last:border-r-0">
                  {day}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 border-t border-gray-border/50 dark:border-slate-700">
              {/* Celdas fantasma con la misma altura que las de verdad, así
                  la rejilla no cambia de tamaño cuando llegan los vuelos. */}
              {calendarLoading
                ? Array.from({ length: 35 }, (_, i) => (
                    <div
                      key={`hueco-${i}`}
                      className="min-h-[140px] border-r border-b border-gray-border/50 p-2 dark:border-slate-700"
                    >
                      <div className={`${SKELETON} h-4 w-6`} />
                    </div>
                  ))
                : calendarDays.map((item, i) => {
                const isOtherMonth = item.month !== currentMonth;
                const dayKey = getDayKey(item.day, item.month, item.year);
                const isExpanded = expandedDays.has(dayKey);
                const isToday = dayKey === todayStr;
                const dayFlights = item.flights;
                const dayItems = [...dayFlights, ...item.cruises];
                const displayItems = isExpanded ? dayItems : dayItems.slice(0, 3);
                
                return (
                  <div
                    key={i}
                    className={`min-h-[140px] p-2 border-r border-b border-gray-border/50 dark:border-slate-700 relative group transition-colors ${isOtherMonth ? 'bg-gray-50/30 dark:bg-slate-800/20' : 'bg-white dark:bg-slate-800 hover:bg-primary/[0.02] dark:hover:bg-slate-700/50'}`}
                  >
                    <div className={`text-xs font-bold mb-2 flex items-center justify-center w-7 h-7 rounded-full transition-all ${isToday ? 'bg-primary text-white shadow-lg shadow-primary/20 scale-110' : isOtherMonth ? 'text-gray-300 dark:text-slate-600' : 'text-gray-500 dark:text-slate-300'}`}>
                      {item.day}
                    </div>

                    <div className="space-y-1">
                      {displayItems.map(dayItem => {
                        if ('shipName' in dayItem) {
                          const cruise = dayItem;
                          return (
                            <div
                              key={cruise.id}
                              title={`${cruise.cruiseLine || 'Crucero'} — ${cruise.shipName || ''}\n${cruise.type === 'ida' ? 'Embarque' : 'Desembarque'} en ${cruise.port || '—'}\nCliente: ${cruise.clientName || '—'}`}
                              className="px-2 py-1 rounded-md text-xs font-semibold border flex items-center gap-1 shadow-sm transition-transform hover:scale-[1.02] bg-cyan-50 dark:bg-cyan-950/40 border-cyan-100 dark:border-cyan-800/50 text-cyan-700 dark:text-cyan-300"
                            >
                              <Ship size={10} className="shrink-0" />
                              <span className="truncate flex-1">{cruise.shipName || cruise.cruiseLine || 'Crucero'}</span>
                            </div>
                          );
                        }
                        const flight = dayItem;
                        const docInfo = flight.passengerDocs ? `\n${flight.passengerDocs}` : '';
                        const isPlan = flight.source === 'plan';
                        return (
                        <div
                          key={flight.id}
                          title={`${isPlan ? 'Paquete: ' : ''}${flight.passenger}${docInfo}\nHora: ${flight.time}\nCheck-in: ${isPlan ? 'N/A (Paquete)' : flight.checkin}${flight.reservationNumber ? `\nReserva: ${flight.reservationNumber}` : ''}${isPlan ? `\nPlan: ${flight.route}` : ''}${isPlan && flight.additionalPassengers ? `\nAcompañantes: ${flight.additionalPassengers}` : ''}`}
                          className={`px-2 py-1 rounded-md text-xs font-semibold border flex items-center gap-1 shadow-sm transition-transform hover:scale-[1.02] ${
                             isPlan
                               ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-100 dark:border-emerald-800/50 text-emerald-700 dark:text-emerald-300'
                               : flight.type === 'ida' 
                                 ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-100 dark:border-blue-800/50 text-blue-700 dark:text-blue-300' 
                                 : 'bg-indigo-50 dark:bg-indigo-950/40 border-indigo-100 dark:border-indigo-800/50 text-indigo-800 dark:text-indigo-300'
                           }`}
                        >
                          {isPlan ? <Package size={10} className="shrink-0" /> : flight.type === 'ida' ? <PlaneTakeoff size={10} className="shrink-0" /> : <PlaneLanding size={10} className="shrink-0" />}
                          <span className="truncate flex-1">{flight.passenger}</span>
                          <span className="opacity-60 shrink-0">{flight.time}</span>
                          {(() => {
                             const { isCanceled, isDone, isOverdue } = getFlightStatus(flight);
                             return (
                               <span title={STATUS_TITLE(isCanceled, isDone, isOverdue)}
                                 className={`w-1.5 h-1.5 rounded-full shrink-0 ${STATUS_DOT(isCanceled, isDone, isOverdue)}`}
                               />
                             );
                           })()}
                        </div>
                        );
                      })}
                    </div>

                    {dayItems.length > 3 && (
                      <button
                        onClick={() => toggleDay(dayKey)}
                        className="mt-2 w-full py-1 text-xs font-bold text-accent uppercase tracking-tighter hover:bg-accent/5 rounded transition-colors border border-accent/10"
                      >
                        {isExpanded ? 'Ver menos' : `+${dayItems.length - 3} más`}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Mobile List View */}
          <div className="block sm:hidden p-4 space-y-4 bg-gray-50/30 dark:bg-slate-900/30">
            {currentMonthFlights.length > 0 ? (
              <div className="space-y-3">
                {currentMonthFlights.map(flight => {
                  const parts = flight.date.split('-');
                  const dayStr = parts[2] || '';
                  const dayOfWeekIndex = new Date(flight.date + 'T00:00:00').getDay();
                  const dayOfWeek = DAYS[isNaN(dayOfWeekIndex) ? 0 : dayOfWeekIndex];
                  
                  return (
                    <div key={flight.id} className="p-3 bg-white rounded-xl border border-gray-100 shadow-sm flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="flex flex-col items-center justify-center bg-primary/5 text-primary rounded-lg w-10 h-10 shrink-0 font-bold">
                          <span className="text-xs uppercase font-semibold text-gray-500 leading-none">{dayOfWeek}</span>
                          <span className="text-sm font-heading leading-tight mt-0.5">{Number(dayStr) || dayStr}</span>
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-bold text-gray-800 truncate">{flight.passenger}</span>
                            {flight.passengerDocs && (
                              <span className="text-xs bg-gray-100 text-gray-500 px-1 py-0.2 rounded shrink-0 border border-gray-200">
                                {flight.passengerDocs}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-gray-500 truncate mt-0.5">{flight.route} · {flight.time} · {flight.airline}</p>
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        {(() => {
                          const { isCanceled, isDone, isOverdue } = getFlightStatus(flight);
                          return (
                            <>
                              {flight.source === 'plan' && <Package size={14} className="text-emerald-500" />}
                              <span title={STATUS_TITLE(isCanceled, isDone, isOverdue)}
                                className={`w-2 h-2 rounded-full ${STATUS_DOT(isCanceled, isDone, isOverdue)}`}
                              />
                              <span className={`text-xs font-semibold uppercase tracking-wider ${isCanceled ? 'text-red-500 dark:text-red-400' : 'text-gray-500'}`}>
                                {isCanceled ? 'Cancelado' : isDone ? 'Listo' : isOverdue ? 'Vencido' : 'Pendiente'}
                              </span>
                            </>
                          );
                        })()}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              currentMonthCruises.length === 0 && (
                <div className="text-center py-8 text-gray-500">
                  <p className="text-xs">No hay vuelos programados para este mes.</p>
                </div>
              )
            )}

            {currentMonthCruises.length > 0 && (
              <div className="space-y-3">
                {currentMonthCruises.map(cruise => {
                  const parts = cruise.date.split('-');
                  const dayStr = parts[2] || '';
                  const dayOfWeekIndex = new Date(cruise.date + 'T00:00:00').getDay();
                  const dayOfWeek = DAYS[isNaN(dayOfWeekIndex) ? 0 : dayOfWeekIndex];
                  return (
                    <div key={cruise.id} className="p-3 bg-white rounded-xl border border-cyan-100 shadow-sm flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="flex flex-col items-center justify-center bg-cyan-50 text-cyan-700 rounded-lg w-10 h-10 shrink-0 font-bold">
                          <span className="text-xs uppercase font-semibold leading-none">{dayOfWeek}</span>
                          <span className="text-sm font-heading leading-tight mt-0.5">{Number(dayStr) || dayStr}</span>
                        </div>
                        <div className="min-w-0">
                          <span className="text-xs font-bold text-gray-800 truncate block">{cruise.shipName || cruise.cruiseLine || 'Crucero'}</span>
                          <p className="text-xs text-gray-500 truncate mt-0.5">{cruise.cruiseLine} · {cruise.type === 'ida' ? 'Embarque' : 'Desembarque'} en {cruise.port || '—'}</p>
                        </div>
                      </div>
                      <Ship size={16} className="text-cyan-500 shrink-0" />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
