import { useEffect, useRef, useState } from 'react';
import { AlertCircle, CreditCard, Info } from 'lucide-react';
import * as api from '../../api/commissions';
import type { CommissionAgent } from '../../types';
import type { Paginacion } from '../../api/tipos';
import { formatCurrency } from '../../utils/formatters';
import { Pagination } from '../ui/Pagination';
import { SKELETON } from '../ui/Skeleton';
import { paymentMinimum } from './commissionRules';

const PER_PAGE = 10;

/**
 * «Por pagar»: los comisionistas que ya llegaron a su mínimo, pedidos al servidor
 * (`?ready=true`) con su propia página. Antes salía de la página cargada en
 * «Comisionistas», con su búsqueda, y se quedaban fuera los de otras páginas.
 * Se monta al abrir la pestaña, así que cada visita la relee; `refreshKey` la relee
 * estando abierta (tras un rechazo al liquidar porque cambió el acumulado).
 */
export function PayablesTab({ onSettle, refreshKey = 0 }: { onSettle?: (agent: CommissionAgent) => void; refreshKey?: number }) {
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<CommissionAgent[]>([]);
  const [meta, setMeta] = useState<Paginacion>({ page: 1, perPage: PER_PAGE, total: 0, totalPages: 0, hasNext: false, hasPrev: false });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const request = useRef(0);

  useEffect(() => {
    const current = ++request.current;
    setLoading(true);
    setError(null);
    api.listCommissionAgents({ ready: true, page, perPage: PER_PAGE })
      .then(res => {
        if (current !== request.current) return;
        const totalPages = res.meta?.totalPages || 0;
        if (totalPages > 0 && page > totalPages) { setPage(totalPages); return; }
        setRows(res.data || []);
        if (res.meta) setMeta(res.meta);
      })
      .catch((err: any) => {
        if (current !== request.current) return;
        setRows([]);
        setError(err?.response?.data?.error?.message || 'No se pudieron cargar los pagos pendientes.');
      })
      .finally(() => { if (current === request.current) setLoading(false); });
  }, [page, retry, refreshKey]);

  return (
    <div className="space-y-4">
      {error ? (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
          <span className="flex items-center gap-2"><AlertCircle size={16} aria-hidden="true" /> {error}</span>
          <button onClick={() => setRetry(n => n + 1)} className="font-bold underline underline-offset-2 hover:opacity-80">Reintentar</button>
        </div>
      ) : loading && rows.length === 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2" aria-busy="true" aria-label="Cargando pagos pendientes">
          {[0, 1].map(i => <div key={i} className={`${SKELETON} h-24 rounded-xl`} />)}
        </div>
      ) : rows.length > 0 ? (
        <ul className={`grid grid-cols-1 gap-4 md:grid-cols-2 ${loading ? 'opacity-60' : ''}`} aria-busy={loading}>
          {rows.map(agent => (
            <li key={agent.id} className="flex items-center justify-between gap-3 rounded-xl border border-gray-border p-4 dark:border-slate-800">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gray-100 font-bold text-gray-600 dark:bg-slate-800 dark:text-slate-300">
                  {agent.avatar ? <img src={agent.avatar} alt="" className="h-full w-full object-cover" /> : (agent.name || 'C').charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <p className="truncate font-bold text-primary dark:text-white">{agent.name || 'Comisionista'}</p>
                  <p className="text-xl font-bold tabular-nums text-primary dark:text-white">{formatCurrency(agent.accumulated)}</p>
                  <p className="text-xs text-gray-500 dark:text-slate-400">Mínimo para retirar: {formatCurrency(paymentMinimum(agent))}</p>
                </div>
              </div>
              {onSettle && <button
                type="button"
                onClick={() => onSettle(agent)}
                className="flex h-9 shrink-0 items-center rounded-lg bg-highlight px-3 text-sm font-semibold text-white transition-colors hover:bg-highlight/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-highlight dark:text-slate-950"
              >
                Liquidar
              </button>}
            </li>
          ))}
        </ul>
      ) : (
        <div className="flex flex-col items-center rounded-xl border border-dashed border-gray-border py-14 text-center dark:border-slate-700">
          <CreditCard size={28} aria-hidden="true" className="text-gray-400 dark:text-slate-500" />
          <p className="mt-3 font-bold text-primary dark:text-white">Todo al día</p>
          <p className="mt-1 text-sm text-gray-500 dark:text-slate-400">Ningún comisionista ha llegado a su mínimo para retirar.</p>
        </div>
      )}

      {!error && <Pagination currentPage={meta.page} totalPages={meta.totalPages} total={meta.total} perPage={meta.perPage} loading={loading} onPageChange={setPage} />}

      <p className="flex items-start gap-2 text-xs text-gray-500 dark:text-slate-400">
        <Info size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
        La liquidación se habilita cuando el neto acumulado (después de la retención de cada venta) llega al mínimo para retirar de cada comisionista. Se define en su ficha; si no tiene uno, es de $50.000.
      </p>
    </div>
  );
}
