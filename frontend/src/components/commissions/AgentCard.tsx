import type { ReactNode } from 'react';
import { FileText, Pencil, Trash2 } from 'lucide-react';
import type { CommissionAgent } from '../../types';
import { formatCurrency } from '../../utils/formatters';
import { RowActionsMenu, type RowMenuItem } from '../ui/RowActionsMenu';
import { canWithdraw, paymentMinimum } from './commissionRules';

interface Props {
  agent: CommissionAgent;
  canEdit: boolean;
  canDelete: boolean;
  onDetails: (agent: CommissionAgent) => void;
  onEdit: (agent: CommissionAgent) => void;
  onDelete: (agent: CommissionAgent) => void;
  /** Sin él no hay «Liquidar»: liquidar es `commissions.create`. */
  onSettle?: (agent: CommissionAgent) => void;
}

/**
 * Un comisionista como tarjeta: el acumulado en grande, la barra hacia su mínimo
 * con lo que falta en palabras y, si ya llegó, «Liquidar». Ver detalle a la vista;
 * editar y eliminar en el menú `⋯`.
 */
/**
 * La barra del acumulado hacia el mínimo para retirar, con lo que falta en palabras. La misma en la tarjeta y en el
 * panel del comisionista; `action` va al lado de la frase (el panel pone ahí «Liquidar»).
 */
export function MinimumProgress({ agent, action }: { agent: CommissionAgent; action?: ReactNode }) {
  const minimum = paymentMinimum(agent);
  const accumulated = Number(agent.accumulated || 0);
  const ready = canWithdraw(agent);
  const progress = Math.min(Math.round((accumulated / minimum) * 100), 100);
  return (
    <>
      <div
        role="progressbar"
        aria-label={`Acumulado hacia el mínimo para retirar de ${formatCurrency(minimum)}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress}
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-slate-800"
      >
        <div className={`h-full rounded-full ${ready ? 'bg-green-500' : 'bg-slate-400 dark:bg-slate-500'}`} style={{ width: `${progress}%` }} />
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-3">
        <p className="text-xs text-gray-500 dark:text-slate-400">
          {ready ? `Llegó a su mínimo de ${formatCurrency(minimum)}` : `Faltan ${formatCurrency(minimum - accumulated)} para su mínimo de ${formatCurrency(minimum)}`}
        </p>
        {action}
      </div>
    </>
  );
}

export function AgentCard({ agent, canEdit, canDelete, onDetails, onEdit, onDelete, onSettle }: Props) {
  const ready = canWithdraw(agent);
  const name = agent.name || 'Comisionista';
  const active = agent.status === 'Activo';

  const actions: RowMenuItem[] = [
    ...(canEdit ? [{ label: 'Editar', icon: Pencil, onSelect: () => onEdit(agent) }] : []),
    ...(canDelete ? [{ label: 'Eliminar', icon: Trash2, danger: true, onSelect: () => onDelete(agent) }] : []),
  ];

  return (
    <article aria-label={name} className="flex flex-col rounded-xl border border-gray-border bg-[#ffffff] p-4 transition-colors hover:border-gray-300 dark:border-slate-800 dark:bg-[#131524] dark:hover:border-slate-700">
      <div className="flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gray-100 text-base font-bold text-gray-600 dark:bg-slate-800 dark:text-slate-300">
          {agent.avatar ? <img src={agent.avatar} alt="" className="h-full w-full object-cover" /> : name.charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-bold text-primary dark:text-white">{name}</h3>
          <p className="truncate text-xs text-gray-500 dark:text-slate-400">
            {[agent.type, [agent.docType, agent.docNumber].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}
          </p>
        </div>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${active ? 'bg-green-50 text-green-700 dark:bg-green-950/50 dark:text-green-300' : 'bg-gray-100 text-gray-600 dark:bg-slate-800 dark:text-slate-400'}`}>
          {active ? 'Activo' : 'Inactivo'}
        </span>
      </div>

      <div className="mt-4">
        <p className="text-2xl font-bold tabular-nums text-primary dark:text-white">{formatCurrency(Number(agent.accumulated || 0))}</p>
        <MinimumProgress agent={agent} />
      </div>

      <div className="mt-4 flex items-center justify-between gap-2 border-t border-gray-border pt-3 dark:border-slate-800">
        <button
          type="button"
          onClick={() => onDetails(agent)}
          className="flex h-9 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-gray-600 hover:bg-gray-100 hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
        >
          <FileText size={15} aria-hidden="true" /> Ver detalle
        </button>
        <div className="flex items-center gap-2">
          {ready && onSettle && (
            <button
              type="button"
              onClick={() => onSettle(agent)}
              className="flex h-9 items-center rounded-lg bg-highlight px-3 text-sm font-semibold text-white transition-colors hover:bg-highlight/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-highlight dark:text-slate-950"
            >
              Liquidar
            </button>
          )}
          <RowActionsMenu items={actions} label={`Más acciones para ${name}`} />
        </div>
      </div>
    </article>
  );
}
