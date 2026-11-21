import type { LucideIcon } from 'lucide-react';
// Iconos elegidos por el usuario entre los candidatos de `docs/specs/052-sidebar-de-navegacion/propuestas/iconos-sidebar.html`.
import {
  BookUser,
  Building2,
  ChartPie,
  Earth,
  FilePenLine,
  HandCoins,
  Handshake,
  Receipt,
  Settings,
  UserCog,
} from 'lucide-react';
import type { RolePermissions } from '../../types';
import { CATALOGS } from '../config/catalogs';

/**
 * Fuente única de la navegación (spec 052): los enlaces del sidebar, quién ve
 * cada uno y el título de cada pantalla salen de aquí. Antes vivían repetidos
 * en `Sidebar.tsx` (dos veces) y en `Header.tsx`, que se había quedado sin los
 * títulos de las pantallas nuevas.
 */
export interface NavigationLink {
  to: string;
  icon: LucideIcon;
  label: string;
  /** Módulo cuyo permiso decide si se ve; `superadmin` es del sistema, no delegable. */
  permission: keyof RolePermissions | 'superadmin';
  /** Submenú desplegable: el enlace se convierte en un botón que muestra estas pantallas. */
  children?: NavigationChild[];
}

export interface NavigationChild {
  to: string;
  label: string;
}

/** Los módulos de Configuración salen de su propia definición de catálogos, no de una lista aparte (spec 052). */
export const CONFIG_SECTIONS: NavigationChild[] = CATALOGS.map(catalog => ({
  to: `/config/${catalog.seccion}`,
  label: catalog.etiqueta,
}));

export const MAIN_LINKS: NavigationLink[] = [
  { to: '/', icon: ChartPie, label: 'Dashboard', permission: 'dashboard' },
  { to: '/sales', icon: Receipt, label: 'Ventas', permission: 'sales' },
  { to: '/quotes', icon: FilePenLine, label: 'Cotizaciones', permission: 'quotes' },
  { to: '/clients', icon: BookUser, label: 'Clientes', permission: 'clients' },
  { to: '/flights', icon: Earth, label: 'Vuelos', permission: 'itineraries' },
  { to: '/commissions', icon: Handshake, label: 'Comisionistas', permission: 'commissions' },
];

export const ADMIN_LINKS: NavigationLink[] = [
  { to: '/companies', icon: Building2, label: 'Agencias', permission: 'superadmin' },
  { to: '/users', icon: UserCog, label: 'Usuarios', permission: 'users' },
  { to: '/responsables', icon: HandCoins, label: 'Deudores', permission: 'responsables' },
  { to: '/config', icon: Settings, label: 'Configuración', permission: 'config', children: CONFIG_SECTIONS },
];

/**
 * El icono de un módulo, el mismo en el sidebar y en el encabezado de su página: así no se separan.
 * Recibe la ruta del enlace (`'/sales'`); una ruta que no está en la navegación es un error de programación.
 */
export function getLinkIcon(to: string): LucideIcon {
  const link = [...MAIN_LINKS, ...ADMIN_LINKS].find(candidate => candidate.to === to);
  if (!link) throw new Error(`No navigation link for ${to}`);
  return link.icon;
}

interface VisibilityRules {
  canView: (module: keyof RolePermissions) => boolean;
  canEdit: (module: keyof RolePermissions) => boolean;
  isSuperadmin: boolean;
  isImpersonating: boolean;
}

/** Los enlaces que ve quien opera, con las mismas guardas que sus rutas en `App.tsx` (spec 025). */
export function getVisibleLinks({ canView, canEdit, isSuperadmin, isImpersonating }: VisibilityRules) {
  const isVisible = (link: NavigationLink) => {
    // Agencias es del sistema: dentro de una agencia suplantada no se ofrece (se sale primero con el botón rojo).
    if (link.permission === 'superadmin') return isSuperadmin && !isImpersonating;
    // Gestión Interna pide editar, igual que su ruta: todos los roles tienen `config.view` para leer los catálogos.
    if (link.permission === 'config') return canEdit('config');
    return canView(link.permission);
  };
  return { main: MAIN_LINKS.filter(isVisible), admin: ADMIN_LINKS.filter(isVisible) };
}

const PAGE_TITLES: Record<string, string> = {
  '/': 'Dashboard',
  '/stats': 'Estadísticas',
  '/sales': 'Ventas',
  '/quotes': 'Cotizaciones',
  '/clients': 'Clientes',
  '/flights': 'Vuelos',
  '/commissions': 'Comisionistas',
  '/companies': 'Agencias',
  '/users': 'Usuarios',
  '/responsables': 'Deudores',
  '/config': 'Configuración',
  '/empresa': 'Mi empresa',
};

/** El título es el de la pantalla, no el del módulo: `/config/airlines` es «Configuración». */
export function getPageTitle(pathname: string): string {
  const screen = `/${pathname.split('/')[1] ?? ''}`;
  return PAGE_TITLES[screen] ?? 'Nexus';
}

/** Estadísticas es una pestaña del Dashboard, así que lo marca como activo. */
export function isLinkActive(to: string, pathname: string): boolean {
  if (to === '/') return pathname === '/' || pathname === '/stats';
  return pathname === to || pathname.startsWith(`${to}/`);
}
