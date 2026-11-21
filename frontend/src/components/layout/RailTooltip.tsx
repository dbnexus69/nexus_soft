import { useState, type ReactNode, type SyntheticEvent } from 'react';
import { createPortal } from 'react-dom';

/**
 * Etiqueta de un icono del riel contraído (spec 052). Se pinta en un portal con
 * posición fija para que el desplazamiento del `<nav>` no la recorte. Es solo
 * visual: el nombre accesible ya va dentro del control como texto `sr-only`.
 */
export function RailTooltip({ label, isDisabled = false, children }: { label: string; isDisabled?: boolean; children: ReactNode }) {
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);

  const show = (event: SyntheticEvent<HTMLElement>) => {
    if (isDisabled) return;
    const rect = event.currentTarget.getBoundingClientRect();
    setPosition({ top: rect.top + rect.height / 2, left: rect.right + 12 });
  };
  const hide = () => setPosition(null);

  return (
    <div
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      onClick={hide}
      onKeyDown={(event) => { if (event.key === 'Escape') hide(); }}
    >
      {children}
      {position && !isDisabled &&
        createPortal(
          <div
            aria-hidden="true"
            style={{ top: position.top, left: position.left }}
            className="pointer-events-none fixed z-[60] -translate-y-1/2 whitespace-nowrap rounded-lg bg-slate-900 px-2.5 py-1.5 font-body text-xs font-semibold text-white shadow-lg ring-1 ring-white/10"
          >
            {label}
          </div>,
          document.body,
        )}
    </div>
  );
}
