import type { LucideIcon } from 'lucide-react';
import {
  BadgePercent,
  Building2,
  Compass,
  Contact,
  FileText,
  Globe,
  HandCoins,
  Settings2,
  Users,
  Wallet,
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
  { to: '/', icon: Compass, label: 'Dashboard', permission: 'dashboard' },
  { to: '/sales', icon: Wallet, label: 'Ventas', permission: 'sales' },
  { to: '/quotes', icon: FileText, label: 'Cotizaciones', permission: 'quotes' },
  { to: '/clients', icon: Contact, label: 'Clientes', permission: 'clients' },
  { to: '/flights', icon: Globe, label: 'Vuelos', permission: 'itineraries' },
  { to: '/commissions', icon: BadgePercent, label: 'Comisionistas', permission: 'commissions' },
];

export const ADMIN_LINKS: NavigationLink[] = [
  { to: '/companies', icon: Building2, label: 'Agencias', permission: 'superadmin' },
  { to: '/users', icon: Users, label: 'Usuarios', permission: 'users' },
  { to: '/responsables', icon: HandCoins, label: 'Deudores', permission: 'responsables' },
  { to: '/config', icon: Settings2, label: 'Configuración', permission: 'config', children: CONFIG_SECTIONS },
];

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
