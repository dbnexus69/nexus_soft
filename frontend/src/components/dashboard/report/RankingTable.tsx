import type { ReactNode } from 'react';

export interface RankingRow {
  key: string;
  name: string;
  /** El valor que da el largo de la barra, relativo al primero. */
  value: number;
  /** Las celdas numéricas, en el orden de `columns`. */
  cells: ReactNode[];
}

interface RankingTableProps {
  caption: string;
  nameHeader: string;
  columns: string[];
  rows: RankingRow[];
}

/**
 * Un ranking del informe (spec 053): posición, nombre con una barra proporcional al primero y columnas
 * numéricas alineadas a la derecha. Cada valor está escrito, así que la barra solo ayuda a comparar de un
 * vistazo: no hace falta pasar el puntero para leer nada.
 */
export function RankingTable({ caption, nameHeader, columns, rows }: RankingTableProps) {
  const max = Math.max(...rows.map(row => row.value), 0);
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm tabular-nums">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-slate-200 text-left text-xs font-bold uppercase tracking-wider text-slate-600 dark:border-slate-800 dark:text-slate-400">
            <th scope="col" className="w-8 pb-2 pr-2">#</th>
            <th scope="col" className="pb-2 pr-3">{nameHeader}</th>
            {columns.map(column => <th key={column} scope="col" className="whitespace-nowrap pb-2 pl-3 text-right">{column}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={row.key} className="border-b border-slate-200 last:border-b-0 dark:border-slate-800">
              <td className="py-2.5 pr-2 font-bold text-slate-500 dark:text-slate-400">{index + 1}</td>
              <td className="min-w-[9rem] py-2.5 pr-3">
                <span className="block truncate font-semibold text-primary dark:text-white">{row.name}</span>
                <span className="mt-1.5 block h-1.5 rounded-full bg-highlight/10" aria-hidden="true">
                  <span className="block h-full rounded-full bg-highlight" style={{ width: `${max > 0 ? (row.value / max) * 100 : 0}%` }} />
                </span>
              </td>
              {row.cells.map((cell, cellIndex) => (
                <td key={columns[cellIndex]} className="whitespace-nowrap py-2.5 pl-3 text-right text-slate-700 dark:text-slate-300">{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
