import { SKELETON } from './Skeleton';

// La paginación vive en un único sitio: components/ui/Pagination.tsx

interface TableProps {
  children: React.ReactNode;
  className?: string;
  /** Ancho mínimo antes de desplazar en horizontal (CSS, p. ej. `46rem`); por defecto, 36rem. */
  minWidth?: string;
}

/**
 * Filas fantasma mientras carga, en vez de sustituir la pantalla entera: la
 * cabecera se queda quieta y el alto no salta. `DataTable` las pinta solo con
 * `loading` y ninguna fila, para que una recarga no haga parpadear los datos.
 */
export function SkeletonRows({ columnas, filas }: { columnas: number; filas: number }) {
  return (
    <>
      {Array.from({ length: filas }, (_, i) => (
        <tr key={i}>
          <td colSpan={columnas} className="px-4 py-3">
            <div className={`${SKELETON} h-6`} />
          </td>
        </tr>
      ))}
    </>
  );
}

export function Table({ children, className = '', minWidth }: TableProps) {
  return (
    <div className={`overflow-x-auto ${className}`}>
      <table className="w-full min-w-[36rem]" style={minWidth ? { minWidth } : undefined}>
        {children}
      </table>
    </div>
  );
}

interface TableRowProps {
  children: React.ReactNode;
  onClick?: () => void;
  className?: string;
}

export function TableRow({ children, onClick, className = '' }: TableRowProps) {
  return (
    <tr className={`hover:bg-slate-50 dark:hover:bg-white/5 transition-colors ${onClick ? 'cursor-pointer' : ''} ${className}`} onClick={onClick}>
      {children}
    </tr>
  );
}

interface TableCellProps extends React.TdHTMLAttributes<HTMLTableCellElement> {
  children: React.ReactNode;
  className?: string;
}

export function TableCell({ children, className = '', ...props }: TableCellProps) {
  return <td className={`px-4 py-3 text-sm dark:text-slate-300 ${className}`} {...props}>{children}</td>;
}