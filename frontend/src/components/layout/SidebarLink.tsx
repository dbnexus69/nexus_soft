import { Link, useLocation } from 'react-router-dom';
import { isLinkActive, type NavigationLink } from './navigation';
import { RailTooltip } from './RailTooltip';

/**
 * Las clases de una fila del sidebar, compartidas por `SidebarLink` y por el
 * botón de `SidebarSubmenu`. El activo lleva fondo, icono teal y una barra de
 * 3 px pegada al borde del panel (el `<nav>` tiene 12 px de margen). Al pasar
 * el puntero, la fila toma el gris neutro `nav-hover` y el texto y el icono
 * pasan a `nav-fg`, como en la variante C de la propuesta.
 */
export function sidebarItemClass(isActive: boolean, isCollapsed: boolean): string {
  return `relative flex h-11 w-full items-center gap-3 rounded-xl text-sm font-semibold transition-colors motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-nav-accent ${
    isCollapsed ? 'justify-center' : 'px-3'
  } ${
    isActive
      ? 'bg-nav-fg/[0.08] text-nav-fg before:absolute before:-left-3 before:inset-y-2.5 before:w-[3px] before:rounded-r before:bg-nav-accent'
      : 'text-nav-muted hover:bg-nav-hover hover:text-nav-fg'
  }`;
}

/** El icono de una fila: teal si está activa; si no, toma el color del texto. */
export function sidebarIconClass(isActive: boolean): string {
  return `shrink-0 ${isActive ? 'text-nav-accent' : ''}`;
}

interface SidebarLinkProps {
  link: NavigationLink;
  /** Riel contraído de escritorio: solo el icono, con la etiqueta en tooltip. */
  isCollapsed: boolean;
  onNavigate?: () => void;
}

/**
 * Un enlace del sidebar (spec 052), igual en los dos grupos, en el riel y en el
 * cajón móvil. Es `Link` y no `NavLink` porque el activo lo decide
 * `isLinkActive`: Estadísticas (`/stats`) marca Dashboard.
 */
export function SidebarLink({ link, isCollapsed, onNavigate }: SidebarLinkProps) {
  const { pathname } = useLocation();
  const isActive = isLinkActive(link.to, pathname);
  const Icon = link.icon;

  const anchor = (
    <Link
      to={link.to}
      onClick={onNavigate}
      aria-current={isActive ? 'page' : undefined}
      className={sidebarItemClass(isActive, isCollapsed)}
    >
      <Icon size={19} aria-hidden="true" className={sidebarIconClass(isActive)} />
      <span className={isCollapsed ? 'sr-only' : 'truncate'}>{link.label}</span>
    </Link>
  );

  return isCollapsed ? <RailTooltip label={link.label}>{anchor}</RailTooltip> : anchor;
}
