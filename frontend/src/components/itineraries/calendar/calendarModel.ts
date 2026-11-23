import type { Flight, CruiseCalendarEvent } from '../../../types';
import { getFlightStatus, rowStatusKey, type RowStatusKey } from '../checkinUi';

// El modelo del calendario de vuelos: qué días pinta el mes y qué hay en cada uno.
// Sin React, para que la rejilla y la agenda solo pinten.

export const MONTH_NAMES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
export const WEEKDAY_SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

export type Direction = 'ida' | 'regreso';

/** Un vuelo o un crucero en un día. `kind` los distingue sin mirar qué campos traen. */
export type CalendarEvent =
  | { kind: 'flight'; id: string; date: string; time: string; flight: Flight }
  | { kind: 'cruise'; id: string; date: string; time: string; cruise: CruiseCalendarEvent };

/**
 * Lo que se muestra en el punto de un día: el estado del check-in, o crucero.
 * Sin «urgente»: `GET /flights` no trae la ventana de crítico de la agencia (solo
 * `/flights/checkins`), así que el calendario no lo distingue de pendiente.
 */
export type EventTone = Exclude<RowStatusKey, 'urgente'> | 'cruise';

export interface MonthCell {
  /** `AAAA-MM-DD`; es también la clave de React y de `eventsByDay`. */
  key: string;
  day: number;
  inMonth: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');

export const dayKey = (year: number, month: number, day: number) => `${year}-${pad(month + 1)}-${pad(day)}`;

/** Primer y último día del mes, como días de Bogotá para `dateFrom`/`dateTo`. */
export function monthRange(year: number, month: number) {
  const lastDay = new Date(year, month + 1, 0).getDate();
  return { from: dayKey(year, month, 1), to: dayKey(year, month, lastDay) };
}

/**
 * Las celdas del mes, completando semanas con los días vecinos. Son 35 o 42
 * según en qué día empiece: el esqueleto usa este mismo número para que la
 * rejilla no salte al llegar los datos (antes eran 35 fijas).
 */
export function buildMonthCells(year: number, month: number): MonthCell[] {
  const first = new Date(year, month, 1);
  const total = Math.ceil((first.getDay() + new Date(year, month + 1, 0).getDate()) / 7) * 7;
  return Array.from({ length: total }, (_, i) => {
    const date = new Date(year, month, 1 - first.getDay() + i);
    return { key: dayKey(date.getFullYear(), date.getMonth(), date.getDate()), day: date.getDate(), inMonth: date.getMonth() === month };
  });
}

/** Agrupa por día una sola vez (antes cada celda filtraba el mes entero), ordenado por hora. */
export function groupByDay(flights: Flight[], cruises: CruiseCalendarEvent[], direction: Direction) {
  const events: CalendarEvent[] = [
    ...flights.filter(f => f.type === direction).map(f => ({ kind: 'flight' as const, id: f.id, date: f.date, time: f.time || '', flight: f })),
    ...cruises.filter(c => c.type === direction).map(c => ({ kind: 'cruise' as const, id: c.id, date: c.date, time: '', cruise: c })),
  ];
  const byDay = new Map<string, CalendarEvent[]>();
  for (const event of events) {
    const list = byDay.get(event.date);
    if (list) list.push(event); else byDay.set(event.date, [event]);
  }
  for (const list of byDay.values()) list.sort((a, b) => a.time.localeCompare(b.time));
  return byDay;
}

export function eventTone(event: CalendarEvent): EventTone {
  if (event.kind === 'cruise') return 'cruise';
  const { isOverdue } = getFlightStatus(event.flight);
  const key = rowStatusKey(event.flight.checkin, isOverdue, false);
  return key === 'urgente' ? 'pendiente' : key;
}

/** Color del punto de cada tono; los mismos colores que el resto de la pantalla. */
export const TONE_DOT: Record<EventTone, string> = {
  cancelado: 'bg-red-500',
  realizado: 'bg-green-500',
  vencido: 'bg-amber-500',
  pendiente: 'bg-slate-400',
  cruise: 'bg-cyan-500',
};

export const TONE_LABEL: Record<EventTone, string> = {
  cancelado: 'Cancelado',
  realizado: 'Realizado',
  vencido: 'Vencido',
  pendiente: 'Pendiente',
  cruise: 'Crucero',
};

/** «sábado 21 de noviembre», para la agenda y las etiquetas accesibles. */
export function longDayLabel(key: string) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' });
}

/** Año y mes (0–11) de un `AAAA-MM-DD`. */
export function monthOf(key: string) {
  const [y, m] = key.split('-').map(Number);
  return { year: y, month: m - 1 };
}
