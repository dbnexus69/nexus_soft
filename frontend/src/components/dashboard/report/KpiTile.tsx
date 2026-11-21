import { SKELETON } from '../../ui/Skeleton';
import { formatPercent, type Change } from './reportFormat';

interface KpiTileProps {
  label: string;
  value: string;
  change: Change;
  /** El periodo comparado, ya escrito para leer: «1–21 oct 2026». */
  comparedTo: string | null;
  isLoading?: boolean;
}

/**
 * Una cifra clave del informe con su variación (spec 053). La variación lleva flecha, signo y texto, y el
 * color solo acompaña: subir es verde y bajar rojo, nunca la única pista. Sin base (periodo anterior en
 * cero) no se inventa un porcentaje.
 */
export function KpiTile({ label, value, change, comparedTo, isLoading = false }: KpiTileProps) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-2xl border border-slate-200 bg-white px-4 py-4 dark:border-slate-800 dark:bg-slate-900">
      <span className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">{label}</span>
      {isLoading ? (
        <>
          <span className={`${SKELETON} h-7 w-32`} aria-hidden />
          <span className={`${SKELETON} h-4 w-24`} aria-hidden />
        </>
      ) : (
        <>
          <span className="truncate font-heading text-2xl font-semibold tabular-nums text-primary dark:text-white">{value}</span>
          <ChangeLine change={change} comparedTo={comparedTo} />
        </>
      )}
    </div>
  );
}

function ChangeLine({ change, comparedTo }: { change: Change; comparedTo: string | null }) {
  if (change.kind === 'none') return null;
  if (change.kind === 'noBase') {
    return <span className="text-xs text-slate-600 dark:text-slate-400">Sin datos del periodo anterior</span>;
  }
  const up = change.value > 0;
  const flat = Math.round(change.value * 10) === 0;
  const tone = flat
    ? 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
    : up
      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400'
      : 'bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-400';
  return (
    <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs">
      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-bold tabular-nums ${tone}`}>
        <span aria-hidden="true">{flat ? '=' : up ? '▲' : '▼'}</span>
        {formatPercent(change.value)}
        <span className="sr-only">{flat ? 'sin cambio' : up ? 'más' : 'menos'}</span>
      </span>
      {comparedTo && <span className="text-slate-600 dark:text-slate-400">frente a {comparedTo}</span>}
    </span>
  );
}
