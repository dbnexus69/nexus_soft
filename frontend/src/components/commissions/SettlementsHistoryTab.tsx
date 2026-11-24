import type { CommissionSettlement } from '../../types';
import type { Paginacion } from '../../api/tipos';
import { formatCurrency } from '../../utils/formatters';
import { DataTable } from '../ui/DataTable';
import { TableRow, TableCell } from '../ui/Table';

interface Props {
  settlements: CommissionSettlement[];
  meta: Paginacion;
  loading: boolean;
  onPageChange: (page: number) => void;
}

/**
 * «Pagos realizados». Lee la lista del hook de comisiones, la que se refresca al
 * liquidar (antes se leía una segunda copia de DataContext que nadie actualizaba).
 */
export function SettlementsHistoryTab({ settlements, meta, loading, onPageChange }: Props) {
  return (
    <DataTable
      label="Pagos realizados a comisionistas"
      minWidth="750px"
      columns={[
        { key: 'date', label: 'Fecha' },
        { key: 'agent', label: 'Comisionista' },
        { key: 'method', label: 'Pagado con' },
        { key: 'reference', label: 'Referencia' },
        { key: 'amount', label: 'Monto', align: 'right' },
      ]}
      loading={loading}
      emptyMessage="Todavía no hay pagos registrados."
      pagination={{ currentPage: meta.page, totalPages: meta.totalPages, total: meta.total, perPage: meta.perPage, onPageChange }}
    >
      {settlements.map(s => (
        <TableRow key={s.id}>
          <TableCell><span className="font-mono text-xs text-gray-600 dark:text-slate-300">{s.date}</span></TableCell>
          <TableCell><span className="font-semibold text-gray-800 dark:text-white">{s.agentName}</span></TableCell>
          <TableCell>
            {s.paymentSource
              ? <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-semibold text-gray-600 dark:bg-slate-800 dark:text-slate-300">{s.paymentSource}</span>
              : <span className="text-xs text-gray-500 dark:text-slate-400">Sin medio</span>}
          </TableCell>
          <TableCell>
            <span className="text-xs text-gray-500 dark:text-slate-400">{s.reference || 'Sin referencia'}</span>
            {s.notes && <span className="mt-0.5 block line-clamp-1 text-xs italic text-gray-500 dark:text-slate-400">{s.notes}</span>}
          </TableCell>
          <TableCell className="text-right">
            <span className="font-bold tabular-nums text-gray-800 dark:text-white">{formatCurrency(s.amount)}</span>
          </TableCell>
        </TableRow>
      ))}
    </DataTable>
  );
}
