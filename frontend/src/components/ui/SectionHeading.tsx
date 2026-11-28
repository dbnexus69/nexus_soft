import type { ReactNode } from 'react';

interface SectionHeadingProps {
  children: ReactNode;
  /** Nivel del título dentro de la página o la modal. */
  as?: 'h2' | 'h3' | 'h4';
  /** Solo si el icono identifica algo (el tipo de servicio), nunca de adorno. */
  icon?: ReactNode;
  description?: ReactNode;
  /** Acciones a la derecha del título, p. ej. «Agregar». */
  actions?: ReactNode;
  className?: string;
}

/**
 * Título de una sección dentro de un panel (spec 064, regla 1): minúscula normal del español, 14 px,
 * semibold y en el color del texto. Sustituye a los rótulos `uppercase tracking-widest` con icono.
 * Trae su margen inferior; quien lo usa no añade otro.
 */
export function SectionHeading({ children, as: Tag = 'h3', icon, description, actions, className = '' }: SectionHeadingProps) {
  return (
    <div className={`mb-4 flex items-start justify-between gap-3 ${className}`}>
      <div className="min-w-0">
        <Tag className="flex items-center gap-2 text-sm font-semibold text-[var(--color-text-main)]">
          {icon && <span className="shrink-0 text-slate-500 dark:text-slate-400" aria-hidden="true">{icon}</span>}
          {children}
        </Tag>
        {description && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}
