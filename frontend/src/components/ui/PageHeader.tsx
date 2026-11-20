import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

interface PageHeaderTab {
  id: string;
  label: ReactNode;
  icon?: LucideIcon;
  onSelect: () => void;
}

interface PageHeaderProps {
  id: string;
  title: string;
  description?: string;
  icon?: LucideIcon;
  actions?: ReactNode;
  tabs?: PageHeaderTab[];
  activeTab?: string;
}

/** Encabezado compartido. Con pestañas, el módulo enlaza su panel a `${id}-panel` y `${id}-tab-${activeTab}`. */
export function PageHeader({ id, title, description, icon: Icon, actions, tabs, activeTab }: PageHeaderProps) {
  return (
    <header id={id} className="mb-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3.5 sm:items-center">
          {Icon && (
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-highlight-soft text-highlight-ink">
              <Icon size={24} aria-hidden="true" />
            </span>
          )}
          <div className="min-w-0">
            <h1 className="font-heading text-2xl font-semibold tracking-tight text-primary dark:text-white sm:text-3xl">
              {title}
            </h1>
            {description && <p className="mt-1.5 max-w-prose text-sm leading-relaxed text-slate-600 dark:text-slate-400">{description}</p>}
          </div>
        </div>
        {actions && <div className="flex shrink-0 flex-wrap items-center gap-3">{actions}</div>}
      </div>

      {tabs && tabs.length > 0 && (
        <div role="tablist" aria-label={`Vistas de ${title}`} className="mt-6 flex flex-wrap gap-x-6 border-b border-gray-border">
          {tabs.map((tab, index) => {
            const selected = activeTab === tab.id;
            const TabIcon = tab.icon;
            return (
              <button
                key={tab.id}
                id={`${id}-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`${id}-panel`}
                tabIndex={selected ? 0 : -1}
                onClick={tab.onSelect}
                onKeyDown={(event) => {
                  let nextIndex: number;
                  switch (event.key) {
                    case 'ArrowRight': nextIndex = (index + 1) % tabs.length; break;
                    case 'ArrowLeft': nextIndex = (index + tabs.length - 1) % tabs.length; break;
                    case 'Home': nextIndex = 0; break;
                    case 'End': nextIndex = tabs.length - 1; break;
                    default: return;
                  }
                  event.preventDefault();
                  const buttons = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
                  tabs[nextIndex].onSelect();
                  buttons?.[nextIndex]?.focus();
                }}
                className={`-mb-px flex min-h-11 items-center gap-2 border-b-[3px] py-3 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-highlight motion-reduce:transition-none ${
                  selected
                    ? 'border-highlight text-highlight-ink'
                    : 'border-transparent text-slate-600 hover:text-primary dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                {TabIcon && <TabIcon size={18} aria-hidden="true" />}
                {tab.label}
              </button>
            );
          })}
        </div>
      )}
    </header>
  );
}
