import { useRef, type ReactNode } from 'react';
import { Search, X } from 'lucide-react';

interface ListSearch {
  value: string;
  onChange: (value: string) => void;
  onClear?: () => void;
  placeholder: string;
  label?: string;
  maxLength?: number;
}

interface ListToolbarProps {
  title: string;
  search?: ListSearch;
  actions?: ReactNode;
  filters?: ReactNode;
}

/** Búsqueda al frente: cada módulo conserva sus filtros, permisos y actualización de datos. */
export function ListToolbar({ title, search, actions, filters }: ListToolbarProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="list-toolbar space-y-4 border-b border-gray-border p-4 sm:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between sm:gap-6">
        <div className="w-full min-w-0 flex-1 space-y-1">
          <h2 className={search ? 'text-xs font-medium text-slate-600 dark:text-slate-400' : 'font-heading text-base font-medium text-primary dark:text-white'}>{title}</h2>
          {search && (
            <div role="search" aria-label={`Búsqueda en ${title.toLowerCase()}`} className="flex h-10 items-center gap-2 border-b border-accent-dark focus-within:border-highlight focus-within:shadow-[inset_0_-1px_0_rgb(var(--highlight-rgb))]">
              <Search size={16} className="shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true" />
              <input
                ref={inputRef}
                type="search"
                value={search.value}
                onChange={event => search.onChange(event.target.value)}
                placeholder={search.placeholder}
                aria-label={search.label || `Buscar en ${title.toLowerCase()}`}
                maxLength={search.maxLength}
                className="h-full min-w-0 flex-1 border-0 bg-transparent py-0 text-base text-primary outline-none placeholder:text-slate-500 dark:text-white dark:placeholder:text-slate-400 [&::-webkit-search-cancel-button]:appearance-none"
              />
              {search.value && (
                <button
                  type="button"
                  aria-label="Limpiar búsqueda"
                  onClick={() => {
                    if (search.onClear) search.onClear(); else search.onChange('');
                    inputRef.current?.focus();
                  }}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-highlight dark:text-slate-400 dark:hover:text-white"
                >
                  <X size={16} aria-hidden="true" />
                </button>
              )}
            </div>
          )}
        </div>
        {actions}
      </div>
      {filters && <div className="list-toolbar-filters flex flex-wrap items-center gap-3">{filters}</div>}
    </div>
  );
}
