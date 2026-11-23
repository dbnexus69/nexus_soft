import { Wallet, BadgeCheck, Users } from 'lucide-react';
import type { CommissionAgentsSummary } from '../../types';
import { formatCurrency } from '../../utils/formatters';
import { SKELETON } from '../ui/Skeleton';

/**
 * Las tres cifras de arriba de la pestaña. Vienen del servidor (`meta.summary`)
 * y son de todos los comisionistas: sumar la página cargada daría totales cortos.
 */
export function AgentsSummary({ summary, loading }: { summary?: CommissionAgentsSummary; loading: boolean }) {
  const items = [
    { label: 'Acumulado por pagar', value: summary ? formatCurrency(summary.totalAccumulated) : null, Icon: Wallet, tone: 'text-gray-500 dark:text-slate-400' },
    { label: 'Listos para liquidar', value: summary?.readyCount, Icon: BadgeCheck, tone: summary?.readyCount ? 'text-green-600 dark:text-green-400' : 'text-gray-500 dark:text-slate-400' },
    { label: 'Comisionistas activos', value: summary?.activeCount, Icon: Users, tone: 'text-gray-500 dark:text-slate-400' },
  ];
  return (
    <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      {items.map(({ label, value, Icon, tone }) => (
        <div key={label} className="rounded-xl bg-gray-50 px-4 py-3 dark:bg-slate-800/60">
          <dt className="flex items-center gap-1.5 text-xs font-medium text-gray-500 dark:text-slate-400">
            <Icon size={14} aria-hidden="true" className={tone} /> {label}
          </dt>
          <dd className="mt-1 text-2xl font-bold tabular-nums text-primary dark:text-white">
            {loading && value == null ? <span className={`${SKELETON} inline-block h-7 w-24`} /> : value ?? '—'}
          </dd>
        </div>
      ))}
    </dl>
  );
}
