import { Children, type ComponentProps, type ReactNode } from 'react';
import { Table, TableRow, TableCell, SkeletonRows } from './Table';
import { Pagination } from './Pagination';
import SortIcon from './SortIcon';

export interface DataTableColumn {
  key: string;
  label: string;
  sortKey?: string;
  align?: 'left' | 'right';
}

export type DataTablePagination = Omit<ComponentProps<typeof Pagination>, 'loading' | 'className'>;

interface DataTableProps {
  label: string;
  columns: DataTableColumn[];
  /** Una fila por elemento: su cantidad decide entre filas, carga y vacío. */
  children: ReactNode;
  loading?: boolean;
  emptyMessage?: ReactNode;
  sort?: { key: string; direction: 'asc' | 'desc'; onChange: (key: string) => void };
  pagination?: DataTablePagination;
  /** Ancho mínimo de la tabla antes de desplazar (CSS); por defecto el de `Table`. */
  minWidth?: string;
}

/** Cada módulo entrega sus filas. El orden y la página se resuelven donde ya se obtenían los datos. */
export function DataTable({ label, columns, children, loading = false, emptyMessage = 'No hay resultados. Prueba ajustando los filtros.', sort, pagination, minWidth }: DataTableProps) {
  const rowCount = Children.toArray(children).length;
  return (
    <div aria-busy={loading}>
      {loading && <p role="status" className="sr-only">Cargando {label.toLowerCase()}…</p>}
      <Table minWidth={minWidth}>
        <caption className="sr-only">{label}</caption>
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50 dark:border-white/10 dark:bg-white/5">
            {columns.map(column => {
              const active = !!sort && column.sortKey === sort.key;
              return (
                <th
                  key={column.key}
                  scope="col"
                  aria-sort={active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : undefined}
                  className={`px-4 py-3 text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-400 ${column.align === 'right' ? 'text-right' : 'text-left'}`}
                >
                  {column.sortKey && sort ? (
                    <button
                      type="button"
                      onClick={() => sort.onChange(column.sortKey!)}
                      className="inline-flex min-h-8 items-center gap-1.5 rounded-sm text-left hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-highlight dark:hover:text-white"
                    >
                      {column.label}
                      <span aria-hidden="true"><SortIcon field={column.sortKey} currentSort={sort.key} sortOrder={sort.direction} /></span>
                    </button>
                  ) : column.label}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 text-sm dark:divide-white/5">
          {loading && rowCount === 0 ? <SkeletonRows columnas={columns.length} filas={5} /> : rowCount === 0 ? (
            <TableRow>
              <TableCell colSpan={columns.length} className="py-10 text-center text-slate-500 dark:text-slate-400">{emptyMessage}</TableCell>
            </TableRow>
          ) : children}
        </tbody>
      </Table>
      {pagination && <Pagination {...pagination} loading={loading} className="mt-0 border-t border-slate-200 px-4 py-3 dark:border-white/10" />}
    </div>
  );
}
