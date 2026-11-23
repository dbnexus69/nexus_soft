import { ChevronLeft, ChevronRight, PlaneTakeoff, PlaneLanding } from 'lucide-react';
import { MONTH_NAMES, type Direction } from './calendarModel';

interface Props {
  year: number;
  month: number;
  onMonthChange: (year: number, month: number) => void;
  onToday: () => void;
  direction: Direction;
  onDirectionChange: (direction: Direction) => void;
  counts: Record<Direction, number>;
}

const NAV_BUTTON = 'flex h-9 w-9 items-center justify-center text-gray-500 transition-colors hover:bg-gray-100 hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white';
const SELECT = 'h-9 cursor-pointer border-gray-border bg-transparent px-2 text-sm font-bold text-primary outline-none hover:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight dark:border-slate-700 dark:text-white dark:hover:bg-slate-800 [&>option]:dark:bg-slate-900';

const DIRECTIONS = [
  { id: 'ida', label: 'Ida', Icon: PlaneTakeoff, on: 'text-blue-600 dark:text-blue-300', badge: 'bg-blue-100 dark:bg-blue-950' },
  { id: 'regreso', label: 'Regreso', Icon: PlaneLanding, on: 'text-indigo-600 dark:text-indigo-300', badge: 'bg-indigo-100 dark:bg-indigo-950' },
] as const;

/** Barra del calendario: el mes a la izquierda y qué se muestra (ida/regreso) a la derecha. */
export function CalendarToolbar({ year, month, onMonthChange, onToday, direction, onDirectionChange, counts }: Props) {
  const shift = (delta: number) => {
    const date = new Date(year, month + delta, 1);
    onMonthChange(date.getFullYear(), date.getMonth());
  };
  const thisYear = new Date().getFullYear();

  return (
    <div className="flex flex-col gap-3 border-b border-slate-200/60 p-3 sm:flex-row sm:items-center sm:justify-between sm:px-4 dark:border-slate-800/85">
      <div className="flex items-center gap-2">
        <div className="flex items-center rounded-lg border border-gray-border dark:border-slate-700">
          <button onClick={() => shift(-1)} aria-label="Mes anterior" className={`${NAV_BUTTON} rounded-l-lg`}>
            <ChevronLeft size={18} />
          </button>
          <select value={month} onChange={e => onMonthChange(year, Number(e.target.value))} aria-label="Mes" className={`${SELECT} border-x`}>
            {MONTH_NAMES.map((name, i) => <option key={name} value={i}>{name}</option>)}
          </select>
          <select value={year} onChange={e => onMonthChange(Number(e.target.value), month)} aria-label="Año" className={`${SELECT} border-r`}>
            {Array.from({ length: 11 }, (_, i) => thisYear - 3 + i).map(y => <option key={y} value={y}>{y}</option>)}
          </select>
          <button onClick={() => shift(1)} aria-label="Mes siguiente" className={`${NAV_BUTTON} rounded-r-lg`}>
            <ChevronRight size={18} />
          </button>
        </div>
        <button
          onClick={onToday}
          className="h-9 rounded-lg border border-gray-border px-3 text-sm font-semibold text-gray-600 transition-colors hover:bg-gray-100 hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
        >
          Hoy
        </button>
      </div>

      <div role="group" aria-label="Tipo de vuelo" className="flex rounded-lg bg-gray-100 p-1 dark:bg-slate-900">
        {DIRECTIONS.map(({ id, label, Icon, on, badge }) => {
          const active = direction === id;
          return (
            <button
              key={id}
              onClick={() => onDirectionChange(id)}
              aria-pressed={active}
              className={`flex h-8 flex-1 items-center justify-center gap-2 rounded-md px-3 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight sm:flex-initial ${active ? `bg-[#ffffff] shadow-sm dark:bg-slate-700 ${on}` : 'text-gray-500 hover:text-gray-800 dark:text-slate-400 dark:hover:text-slate-200'}`}
            >
              <Icon size={15} aria-hidden="true" />
              {label}
              <span className={`min-w-5 rounded-full px-1.5 text-xs tabular-nums ${active ? badge : 'bg-gray-200 text-gray-600 dark:bg-slate-800 dark:text-slate-300'}`}>
                {counts[id]}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
