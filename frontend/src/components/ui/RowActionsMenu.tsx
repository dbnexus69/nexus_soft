import { useEffect, useLayoutEffect, useRef, useState, type ComponentType, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal } from 'lucide-react';

export interface RowMenuItem {
  label: string;
  icon: ComponentType<{ size?: number; className?: string }>;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
}

/**
 * Las acciones secundarias de una fila o tarjeta, en un menú `⋯` (check-in,
 * comisionistas). La fila deja a la vista solo su acción principal y el resto
 * vive aquí. Teclado: Enter
 * o espacio abre, flechas recorren, Escape cierra y devuelve el foco al botón.
 *
 * El menú se pinta en `document.body` con posición fija junto al botón: dentro
 * de una tabla (`overflow-x-auto`) o de un panel con `overflow-hidden` quedaba
 * recortado dentro de la fila. Se abre hacia arriba si abajo no cabe, y se
 * cierra al desplazar o cambiar el tamaño de la ventana, porque ya no
 * acompañaría al botón.
 */
export function RowActionsMenu({ items, label }: { items: RowMenuItem[]; label: string }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ top: number; right: number } | null>(null);

  useLayoutEffect(() => {
    if (!open) { setPosition(null); return; }
    const trigger = triggerRef.current?.getBoundingClientRect();
    if (!trigger) return;
    const menuHeight = menuRef.current?.offsetHeight ?? 0;
    const gap = 4;
    const fitsBelow = trigger.bottom + gap + menuHeight <= window.innerHeight;
    setPosition({
      top: fitsBelow ? trigger.bottom + gap : Math.max(gap, trigger.top - gap - menuHeight),
      right: document.documentElement.clientWidth - trigger.right,
    });
  }, [open]);

  // El foco entra al menú cuando ya está colocado: mientras se mide está oculto y no lo admite.
  useEffect(() => {
    if (open && position) itemRefs.current.find(b => b && !b.disabled)?.focus();
  }, [open, position]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!rootRef.current?.contains(target) && !menuRef.current?.contains(target)) setOpen(false);
    };
    const onViewportChange = (e: Event) => {
      // El desplazamiento dentro del propio menú no lo cierra.
      if (menuRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('scroll', onViewportChange, true);
    window.addEventListener('resize', onViewportChange);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('scroll', onViewportChange, true);
      window.removeEventListener('resize', onViewportChange);
    };
  }, [open]);

  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  const onMenuKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' || e.key === 'Tab') {
      if (e.key === 'Escape') e.preventDefault();
      close();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const enabled = itemRefs.current.filter((b): b is HTMLButtonElement => !!b && !b.disabled);
    const index = enabled.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === 'ArrowDown' ? index + 1 : index - 1;
    enabled[(next + enabled.length) % enabled.length]?.focus();
  };

  if (items.length === 0) return null;

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(o => !o)}
        className="flex h-9 w-9 items-center justify-center rounded-lg border border-gray-border text-gray-500 transition-colors hover:bg-gray-100 hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
      >
        <MoreHorizontal size={18} />
      </button>
      {open && createPortal(
        <div
          ref={menuRef}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKeyDown}
          // Hasta medir el botón se pinta sin verse, para saber su alto y si cabe abajo.
          style={position ? { top: position.top, right: position.right } : { top: 0, right: 0, visibility: 'hidden' }}
          className="fixed z-[110] min-w-56 rounded-xl border border-gray-border bg-[#ffffff] p-1 shadow-lg dark:border-slate-700 dark:bg-slate-900"
        >
          {items.map((item, i) => (
            <button
              key={item.label}
              ref={el => { itemRefs.current[i] = el; }}
              role="menuitem"
              type="button"
              disabled={item.disabled}
              // El foco vuelve al botón `⋯` antes de la acción: al desmontarse el
              // menú quedaba en `document.body`. Si la acción saca la fila de la
              // lista, `CheckinList` lo lleva a otro sitio al recargar.
              onClick={() => { close(); item.onSelect(); }}
              className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors focus-visible:outline-none disabled:opacity-50 ${
                item.danger
                  ? 'text-red-600 hover:bg-red-50 focus-visible:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40 dark:focus-visible:bg-red-950/40'
                  : 'text-gray-700 hover:bg-gray-100 focus-visible:bg-gray-100 dark:text-slate-200 dark:hover:bg-slate-800 dark:focus-visible:bg-slate-800'
              }`}
            >
              <item.icon size={16} className="shrink-0" />
              {item.label}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}
