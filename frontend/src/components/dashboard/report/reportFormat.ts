import type { ReportRange } from '../../../api/stats';

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** Variación de una cifra frente al periodo anterior (spec 053). */
export type Change =
  | { kind: 'none' }      // sin rango: no hay con qué comparar
  | { kind: 'noBase' }    // el periodo anterior fue cero: un porcentaje no significaría nada
  | { kind: 'percent'; value: number };

export function changeOf(current: number, previous: number | null | undefined): Change {
  if (previous === null || previous === undefined) return { kind: 'none' };
  if (previous === 0) return { kind: 'noBase' };
  return { kind: 'percent', value: ((current - previous) / previous) * 100 };
}

/** «+11,5 %» / «−3,2 %», con un decimal y el signo menos tipográfico. */
export function formatPercent(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  const text = Math.abs(rounded).toLocaleString('es-CO', { maximumFractionDigits: 1 });
  if (rounded === 0) return '0 %';
  return `${rounded > 0 ? '+' : '−'}${text} %`;
}

const parts = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return { y, m, d };
};

/** Un rango de días para leer: «1–21 oct 2026», «25 dic 2026 – 5 ene 2027», «21 nov 2026». */
export function formatDayRange(range: ReportRange | null): string | null {
  if (!range?.dateFrom || !range.dateTo) return null;
  const a = parts(range.dateFrom);
  const b = parts(range.dateTo);
  if (range.dateFrom === range.dateTo) return `${a.d} ${MONTHS[a.m - 1]} ${a.y}`;
  if (a.y === b.y && a.m === b.m) return `${a.d}–${b.d} ${MONTHS[a.m - 1]} ${a.y}`;
  if (a.y === b.y) return `${a.d} ${MONTHS[a.m - 1]} – ${b.d} ${MONTHS[b.m - 1]} ${b.y}`;
  return `${a.d} ${MONTHS[a.m - 1]} ${a.y} – ${b.d} ${MONTHS[b.m - 1]} ${b.y}`;
}
