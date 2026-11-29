import { AlertCircle, Coins } from 'lucide-react';
import type { CommissionAgent, CommissionAgentsSummary } from '../../types';
import type { Paginacion } from '../../api/tipos';
import { Pagination } from '../ui/Pagination';
import { SKELETON } from '../ui/Skeleton';
import { AgentsSummary } from './AgentsSummary';
import { AgentCard } from './AgentCard';

interface Props {
  agents: CommissionAgent[];
  meta: Paginacion & { summary?: CommissionAgentsSummary };
  loading: boolean;
  /** Si falló la carga: no es una lista vacía, se avisa y se deja reintentar. */
  error: string | null;
  onRetry: () => void;
  searching: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  onPageChange: (page: number) => void;
  onDetails: (agent: CommissionAgent) => void;
  onEdit: (agent: CommissionAgent) => void;
  onDelete: (agent: CommissionAgent) => void;
  /** Sin él no hay «Liquidar»: liquidar es `commissions.create`. */
  onSettle?: (agent: CommissionAgent) => void;
}

/**
 * La pestaña «Comisionistas»: el resumen arriba y una tarjeta por comisionista,
 * paginadas y buscadas en el servidor (antes solo se veía la primera página y la
 * búsqueda filtraba esa página en el navegador).
 */
export function AgentsTab({ agents, meta, loading, error, onRetry, searching, canCreate, canEdit, canDelete, onPageChange, ...handlers }: Props) {
  return (
    <div className="space-y-5">
      {/* Con error no se enseñan las cifras ni la paginación de la carga anterior. */}
      <AgentsSummary summary={error ? undefined : meta.summary} loading={loading} />

      {error ? (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          <span className="flex items-center gap-2"><AlertCircle size={16} aria-hidden="true" /> {error}</span>
          <button onClick={onRetry} className="font-bold underline underline-offset-2 hover:opacity-80">Reintentar</button>
        </div>
      ) : loading && agents.length === 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3" aria-busy="true" aria-label="Cargando comisionistas">
          {[0, 1, 2].map(i => <div key={i} className={`${SKELETON} h-52 rounded-xl`} />)}
        </div>
      ) : agents.length === 0 ? (
        <div className="flex flex-col items-center rounded-xl border border-dashed border-gray-border py-14 text-center dark:border-slate-700">
          <Coins size={32} aria-hidden="true" className="text-gray-400 dark:text-slate-500" />
          <h3 className="mt-3 font-bold text-primary dark:text-white">{searching ? 'Sin coincidencias' : 'Todavía no hay comisionistas'}</h3>
          <p className="mt-1 max-w-xs text-sm text-gray-500 dark:text-slate-400">
            {searching ? 'Ningún comisionista coincide con la búsqueda.' : canCreate ? 'Añade el primero con «Nuevo comisionista».' : 'Aún no se ha registrado ninguno.'}
          </p>
        </div>
      ) : (
        <ul className={`grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 ${loading ? 'opacity-60' : ''}`} aria-busy={loading}>
          {agents.map(agent => (
            <li key={agent.id}>
              <AgentCard agent={agent} canEdit={canEdit} canDelete={canDelete} {...handlers} />
            </li>
          ))}
        </ul>
      )}

      {!error && <Pagination
        currentPage={meta.page}
        totalPages={meta.totalPages}
        total={meta.total}
        perPage={meta.perPage}
        loading={loading}
        onPageChange={onPageChange}
        className="pt-1"
      />}
    </div>
  );
}
