import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { isLinkActive, type NavigationChild, type NavigationLink } from './navigation';
import { RailTooltip } from './RailTooltip';
import { sidebarIconClass, sidebarItemClass } from './SidebarLink';

interface SidebarSubmenuProps {
  link: NavigationLink & { children: NavigationChild[] };
  /** Riel contraído de escritorio: el submenú se abre como panel flotante a la derecha. */
  isCollapsed: boolean;
  onNavigate?: () => void;
}

/**
 * Un enlace con submenú desplegable (spec 052), hoy Configuración y sus
 * módulos. Expandido, el botón despliega la lista debajo; en el riel abre un
 * panel flotante en un portal, para que el desplazamiento del `<nav>` no lo
 * recorte. El panel se cierra con Escape (y el foco vuelve al botón), al pulsar
 * fuera, al sacar el foco de él, al elegir un módulo y al redimensionar la ventana.
 */
export function SidebarSubmenu({ link, isCollapsed, onNavigate }: SidebarSubmenuProps) {
  const { pathname } = useLocation();
  const isActive = isLinkActive(link.to, pathname);
  const [isOpen, setIsOpen] = useState(isActive);
  const [flyoutPosition, setFlyoutPosition] = useState<{ top: number; left: number; maxHeight: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const flyoutRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const Icon = link.icon;
  const isFlyoutOpen = isCollapsed && flyoutPosition !== null;

  // Estar en uno de sus módulos despliega la lista; fuera de ellos se respeta lo que eligió el usuario.
  useEffect(() => {
    if (isActive) setIsOpen(true);
  }, [isActive]);

  // Al salir del riel el panel flotante deja de tener sentido.
  useEffect(() => {
    if (!isCollapsed) setFlyoutPosition(null);
  }, [isCollapsed]);

  useEffect(() => {
    if (!isFlyoutOpen) return;
    flyoutRef.current?.querySelector<HTMLElement>('a')?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setFlyoutPosition(null);
      buttonRef.current?.focus();
    };
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!flyoutRef.current?.contains(target) && !buttonRef.current?.contains(target)) setFlyoutPosition(null);
    };
    // Su posición y su altura máxima se calculan al abrirse; al cambiar el tamaño de la ventana dejarían de
    // valer (podría volver a salirse), así que se cierra. Si el foco estaba dentro, vuelve al botón.
    const onResize = () => {
      const hadFocus = flyoutRef.current?.contains(document.activeElement) ?? false;
      setFlyoutPosition(null);
      if (hadFocus) buttonRef.current?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('resize', onResize);
    };
  }, [isFlyoutOpen]);

  const toggle = () => {
    if (!isCollapsed) {
      setIsOpen((open) => !open);
      return;
    }
    if (isFlyoutOpen) {
      setFlyoutPosition(null);
      return;
    }
    const rect = buttonRef.current!.getBoundingClientRect();
    // El panel no se sale por abajo: se sube lo justo para quedar a 12 px del borde de la ventana. Si ni así
    // cabe (una ventana baja, como un móvil en horizontal), su altura se limita a la ventana y la lista se desplaza.
    const margin = 12;
    const estimatedHeight = 56 + link.children.length * 38;
    const top = Math.max(margin, Math.min(rect.top, window.innerHeight - margin - estimatedHeight));
    setFlyoutPosition({ top, left: rect.right + margin, maxHeight: window.innerHeight - top - margin });
  };

  const closeAndNavigate = () => {
    setFlyoutPosition(null);
    onNavigate?.();
  };

  const childLink = (child: NavigationChild, inFlyout: boolean) => {
    const isChildActive = pathname === child.to;
    return (
      <li key={child.to}>
        <Link
          to={child.to}
          onClick={closeAndNavigate}
          aria-current={isChildActive ? 'page' : undefined}
          className={`relative flex min-h-9 items-center rounded-lg px-3 text-sm transition-colors motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-nav-accent ${
            isChildActive ? 'bg-nav-fg/[0.06] font-semibold text-nav-fg' : 'font-medium text-nav-muted hover:bg-nav-hover hover:text-nav-fg'
          } ${
            isChildActive && !inFlyout
              ? 'before:absolute before:-left-[0.8125rem] before:inset-y-1.5 before:w-0.5 before:rounded-full before:bg-nav-accent'
              : ''
          }`}
        >
          {child.label}
        </Link>
      </li>
    );
  };

  const button = (
    <button
      ref={buttonRef}
      type="button"
      onClick={toggle}
      aria-expanded={isCollapsed ? isFlyoutOpen : isOpen}
      aria-controls={listId}
      className={sidebarItemClass(isActive, isCollapsed)}
    >
      <Icon size={19} aria-hidden="true" className={sidebarIconClass(isActive)} />
      <span className={isCollapsed ? 'sr-only' : 'flex-1 truncate text-left'}>{link.label}</span>
      {!isCollapsed && (
        <ChevronDown
          size={16}
          aria-hidden="true"
          className={`shrink-0 text-nav-subtle transition-transform motion-reduce:transition-none ${isOpen ? 'rotate-180' : ''}`}
        />
      )}
    </button>
  );

  if (!isCollapsed) {
    return (
      <>
        {button}
        {isOpen && (
          <ul id={listId} aria-label={link.label} className="ml-[1.4rem] mt-1 space-y-0.5 border-l border-nav-line pl-3">
            {link.children.map((child) => childLink(child, false))}
          </ul>
        )}
      </>
    );
  }

  return (
    <>
      {/* El envoltorio no cambia al abrir: si cambiara, el botón se volvería a montar y Escape no podría devolverle el foco. */}
      <RailTooltip label={link.label} isDisabled={isFlyoutOpen}>{button}</RailTooltip>
      {isFlyoutOpen &&
        createPortal(
          <div
            ref={flyoutRef}
            style={{ top: flyoutPosition.top, left: flyoutPosition.left, maxHeight: flyoutPosition.maxHeight }}
            onBlur={(event) => {
              const next = event.relatedTarget as Node | null;
              if (next && !flyoutRef.current?.contains(next) && next !== buttonRef.current) setFlyoutPosition(null);
            }}
            className="custom-scrollbar fixed z-[60] w-60 overflow-y-auto overscroll-contain rounded-2xl border border-nav-line bg-nav p-2 font-body shadow-xl shadow-slate-900/10 dark:shadow-black/50"
          >
            <p className="px-3 pb-2 pt-1 text-xs font-bold uppercase tracking-wider text-nav-subtle">{link.label}</p>
            <ul id={listId} aria-label={link.label} className="space-y-0.5">
              {link.children.map((child) => childLink(child, true))}
            </ul>
          </div>,
          document.body,
        )}
    </>
  );
}
