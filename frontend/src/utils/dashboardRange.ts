/**
 * El rango de fechas del dashboard: atajos calculados con la fecha de hoy y qué se recuerda entre visitas.
 *
 * Se recuerda la INTENCIÓN, no solo las fechas: si el usuario eligió un atajo («Este mes», «Últimos 7 días»…)
 * se guarda cuál, y al volver se recalcula con la fecha de ese momento; un rango marcado a mano se guarda tal
 * cual y no se mueve. Antes se guardaban solo las dos fechas y el dashboard se quedaba para siempre en el mes
 * en que se eligió. La intención se decide únicamente cuando el usuario elige (`chooseRange`), nunca al abrir.
 *
 * Qué atajo se pulsó no se deduce de las fechas: el día 30 de un mes de 30 días, «Este mes» y «Últimos 30 días»
 * dan el mismo rango. El selector solo entrega fechas, así que el dashboard lee el texto del atajo pulsado
 * (`presetFromLabel`) y lo pasa a `chooseRange`; sin ese dato, el rango es a mano y queda fijo.
 *
 * Los atajos de la librería (`react-tailwindcss-datepicker` 2.0) se calculan una vez al cargar el módulo y
 * salen en inglés: con la pestaña abierta al cambiar de mes, su «This month» devolvía el mes anterior. Estos se
 * calculan en cada render, en español, y sus claves no coinciden con las de la librería (si coinciden, la
 * librería usa sus valores fijos e ignora los nuestros).
 */

export type PresetKey = 'day' | 'previousDay' | 'last7Days' | 'last30Days' | 'thisMonth' | 'lastMonth';

export interface DayRange {
  startDate: Date;
  endDate: Date;
}

export interface RangeSelection {
  /** `null`: sin filtro de fechas (el usuario vació el selector). */
  range: DayRange | null;
  /** El atajo elegido, que se recalcula con la fecha de hoy; `null` para un rango a mano. */
  preset: PresetKey | null;
}

/** Clave nueva: la anterior (`dashboard_date_range`) guardaba solo fechas y se descarta una vez. */
export const RANGE_STORAGE_KEY = 'dashboard_date_range_v2';
export const LEGACY_RANGE_STORAGE_KEY = 'dashboard_date_range';

const PRESET_LABELS: Record<PresetKey, string> = {
  day: 'Hoy',
  previousDay: 'Ayer',
  last7Days: 'Últimos 7 días',
  last30Days: 'Últimos 30 días',
  thisMonth: 'Este mes',
  lastMonth: 'Mes pasado',
};
const PRESET_KEYS = Object.keys(PRESET_LABELS) as PresetKey[];
const DEFAULT_PRESET: PresetKey = 'thisMonth';

/** Medianoche local del día, `offset` días después. */
const dayOf = (date: Date, offset = 0) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset);

/** El rango de un atajo con la fecha `today`. Los de N días incluyen hoy: «Últimos 7 días» son hoy y los 6 anteriores. */
export function presetRange(key: PresetKey, today: Date = new Date()): DayRange {
  const y = today.getFullYear();
  const m = today.getMonth();
  switch (key) {
    case 'day': return { startDate: dayOf(today), endDate: dayOf(today) };
    case 'previousDay': return { startDate: dayOf(today, -1), endDate: dayOf(today, -1) };
    case 'last7Days': return { startDate: dayOf(today, -6), endDate: dayOf(today) };
    case 'last30Days': return { startDate: dayOf(today, -29), endDate: dayOf(today) };
    case 'thisMonth': return { startDate: new Date(y, m, 1), endDate: new Date(y, m + 1, 0) };
    case 'lastMonth': return { startDate: new Date(y, m - 1, 1), endDate: new Date(y, m, 0) };
  }
}

/** Los atajos para `configs.shortcuts` del selector, calculados con la fecha `today`. */
export function presetShortcuts(today: Date = new Date()) {
  return Object.fromEntries(PRESET_KEYS.map(key => {
    const { startDate, endDate } = presetRange(key, today);
    return [key, { text: PRESET_LABELS[key], period: { start: startDate, end: endDate } }];
  }));
}

/** Un día real 'AAAA-MM-DD' como fecha local, o `null` si el formato o el día no existen (p. ej. 2026-02-30). */
export function fromDay(day: unknown): Date | null {
  if (typeof day !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return null;
  const [y, m, d] = match.slice(1).map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d ? date : null;
}

/** El día 'AAAA-MM-DD' de una fecha (o de una cadena que ya lo sea), o `null`. */
export function toDay(value: unknown): string | null {
  if (value instanceof Date) {
    if (isNaN(value.getTime())) return null;
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
  }
  return fromDay(value) ? (value as string) : null;
}

const sameRange = (a: DayRange | null, b: DayRange | null) =>
  toDay(a?.startDate) === toDay(b?.startDate) && toDay(a?.endDate) === toDay(b?.endDate);

/** El atajo cuyo texto es exactamente `label` (el del elemento pulsado en el selector), o `null`. */
export function presetFromLabel(label: string | null | undefined): PresetKey | null {
  const text = (label ?? '').trim();
  return PRESET_KEYS.find(key => PRESET_LABELS[key] === text) ?? null;
}

/**
 * Lo que eligió el usuario en el selector, con su intención. `clicked`: el atajo pulsado, si lo hubo; solo se
 * acepta si las fechas que llegaron son las de ese atajo hoy. Sin atajo pulsado, el rango es a mano y queda fijo
 * aunque coincida con un atajo.
 */
export function chooseRange(
  value: { startDate?: unknown; endDate?: unknown } | null,
  clicked: PresetKey | null = null,
  today: Date = new Date(),
): RangeSelection {
  const startDate = fromDay(toDay(value?.startDate));
  const endDate = fromDay(toDay(value?.endDate));
  if (!startDate || !endDate || startDate > endDate) return { range: null, preset: null };
  const range = { startDate, endDate };
  return { range, preset: clicked && sameRange(range, presetRange(clicked, today)) ? clicked : null };
}

/** Lo que se guarda: el atajo, o las dos fechas de un rango a mano. Sin rango no se guarda nada. */
export function serializeSelection({ range, preset }: RangeSelection): string | null {
  if (!range) return null;
  return JSON.stringify(preset ? { preset } : { startDate: toDay(range.startDate), endDate: toDay(range.endDate) });
}

/** El rango con que abre el dashboard. Lo guardado que no sea válido (día inexistente, fechas al revés) se descarta. */
export function loadSelection(stored: string | null, today: Date = new Date()): RangeSelection {
  const fallback = { range: presetRange(DEFAULT_PRESET, today), preset: DEFAULT_PRESET };
  try {
    const saved = JSON.parse(stored || 'null');
    if (PRESET_KEYS.includes(saved?.preset)) return { range: presetRange(saved.preset, today), preset: saved.preset };
    const startDate = fromDay(saved?.startDate);
    const endDate = fromDay(saved?.endDate);
    if (startDate && endDate && startDate <= endDate) return { range: { startDate, endDate }, preset: null };
  } catch { /* guardado corrupto: se usa el mes en curso */ }
  return fallback;
}

/** Con un atajo, su rango de hoy si cambió (p. ej. pasó el mes con la pestaña abierta); si no, `null`. */
export function refreshSelection(selection: RangeSelection, today: Date = new Date()): RangeSelection | null {
  if (!selection.preset) return null;
  const range = presetRange(selection.preset, today);
  return sameRange(range, selection.range) ? null : { range, preset: selection.preset };
}
