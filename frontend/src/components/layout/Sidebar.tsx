import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Moon, RefreshCw, Sun, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { usePermissions } from '../../context/PermissionsContext';
import { useTheme } from '../../context/ThemeContext';
import { useRefreshCurrentPage } from '../../hooks/useRefreshCurrentPage';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { getVisibleLinks, type NavigationLink } from './navigation';
import { RailTooltip } from './RailTooltip';
import { SidebarLink } from './SidebarLink';
import { SidebarSubmenu } from './SidebarSubmenu';
import { SidebarUserProfile } from './SidebarUserProfile';

interface SidebarProps {
  isDesktop: boolean;
  isMobileOpen: boolean;
  /** Riel contraído; solo se da en escritorio. */
  isCollapsed: boolean;
  onClose: () => void;
  onToggleCollapsed: () => void;
}

/**
 * La navegación (spec 052): un único `<aside>` de borde a borde que en
 * escritorio se contrae a un riel, y en móvil es un cajón. Sigue al tema
 * (blanco en claro, `#0b0f19` en oscuro) y todo su color sale de los tokens
 * `nav-*` de `index.css`. Tiene que seguir siendo `<aside>`: las reglas
 * globales del modo oscuro excluyen `aside *`, así que no le repintan nada.
 */
export function Sidebar({ isDesktop, isMobileOpen, isCollapsed, onClose, onToggleCollapsed }: SidebarProps) {
  const { user, logout, marca, perfil } = useAuth();
  const { canView, canEdit } = usePermissions();
  const { isDarkMode, toggleDarkMode } = useTheme();
  const { refresh, isRefreshing } = useRefreshCurrentPage();

  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  const { main, admin } = getVisibleLinks({
    canView,
    canEdit,
    isSuperadmin: user?.role === 'superadmin',
    isImpersonating: Boolean(perfil?.suplantando),
  });

  // El cajón móvil recibe el foco al abrirse y lo devuelve al botón que lo abrió al cerrarse.
  useEffect(() => {
    if (isDesktop || !isMobileOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    closeButtonRef.current?.focus();
    return () => previous?.focus();
  }, [isDesktop, isMobileOpen]);

  const handleLogout = async () => {
    setIsLoggingOut(true);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    logout();
  };

  // Al navegar desde el cajón móvil, se cierra; en escritorio no hay nada que cerrar.
  const onNavigate = isDesktop ? undefined : onClose;
  // Un enlace con `children` (Configuración) es un submenú desplegable; el resto, un enlace directo.
  const renderItem = (link: NavigationLink) => (
    <li key={link.to}>
      {link.children ? (
        <SidebarSubmenu link={{ ...link, children: link.children }} isCollapsed={isCollapsed} onNavigate={onNavigate} />
      ) : (
        <SidebarLink link={link} isCollapsed={isCollapsed} onNavigate={onNavigate} />
      )}
    </li>
  );
  const sectionLabelClass = 'px-3 pb-2 text-xs font-bold uppercase tracking-wider text-nav-subtle';
  const themeLabel = isDarkMode ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro';
  const toolClass =
    'flex h-10 min-w-10 items-center justify-center gap-2 rounded-xl bg-nav-fg/[0.04] px-2.5 text-sm font-semibold text-nav-muted transition-colors hover:bg-nav-hover hover:text-nav-fg disabled:opacity-50 disabled:hover:bg-nav-fg/[0.04] motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-nav-accent';

  const refreshButton = (
    <button
      type="button"
      onClick={refresh}
      disabled={isRefreshing}
      aria-busy={isRefreshing}
      aria-label={isCollapsed ? 'Actualizar datos' : undefined}
      className={`${toolClass} ${isCollapsed ? '' : 'flex-1'}`}
    >
      <RefreshCw size={17} aria-hidden="true" className={isRefreshing ? 'animate-spin text-nav-accent motion-reduce:animate-none' : ''} />
      {!isCollapsed && <span>Actualizar</span>}
    </button>
  );
  const themeButton = (
    <button type="button" onClick={toggleDarkMode} aria-label={themeLabel} className={toolClass}>
      {isDarkMode ? <Sun size={17} aria-hidden="true" className="text-amber-400" /> : <Moon size={17} aria-hidden="true" />}
    </button>
  );

  // El logo y el nombre llevan al Dashboard, como el logo de casi cualquier aplicación. En el riel, con tooltip.
  const brandLink = (
    <Link
      to="/"
      onClick={onNavigate}
      aria-label={`Ir al Dashboard de ${marca?.nombre ?? 'DB NEXUS'}`}
      className={`flex min-w-0 items-center gap-3 rounded-xl p-1 transition-colors hover:bg-nav-hover motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-nav-accent ${
        isCollapsed ? '' : 'flex-1'
      }`}
    >
      {marca?.logoUrl ? (
        // El contorno hace visible el redondeo aunque el logo no llene su caja: en el riel, un logo 2:1
        // queda centrado en 40 × 40 y sin él las esquinas redondeadas no tocarían nada visible.
        <img src={marca.logoUrl} alt="" className={`select-none object-contain rounded-lg ring-1 ring-nav-line ${isCollapsed ? 'h-10 w-10' : 'h-10 w-auto max-w-[6rem]'}`} />
      ) : (
        <img src="/db_nexus_icon.png" alt="" className="h-10 w-auto select-none object-contain dark:invert" />
      )}
      {!isCollapsed && (
        <span className="min-w-0 flex-1 truncate font-heading text-base font-black tracking-tight text-nav-fg">
          {marca?.nombre ?? <>DB <span className="font-bold text-accent">NEXUS</span></>}
        </span>
      )}
    </Link>
  );

  return (
    <>
      <aside
        aria-label="Navegación principal"
        inert={!isDesktop && !isMobileOpen}
        className={`fixed inset-y-0 left-0 z-50 flex w-72 flex-col border-r border-nav-line bg-nav font-body text-nav-muted shadow-2xl transition-[width,transform] duration-300 ease-out motion-reduce:transition-none ${
          isMobileOpen ? 'translate-x-0' : '-translate-x-full'
        } md:translate-x-0 md:shadow-none ${isCollapsed ? 'md:w-[4.75rem]' : 'md:w-64'}`}
      >
        {/* El logo y el nombre son los de la agencia en la que estás. El `invert` (solo en oscuro) vale para el logo
            de la casa, que es monocromo sobre fondo claro; el de un cliente se pinta tal cual lo subió. */}
        <div className={`flex min-h-[4.5rem] items-center gap-3 pb-3 pt-4 ${isCollapsed ? 'justify-center' : 'px-3'}`}>
          {isCollapsed ? <RailTooltip label="Ir al Dashboard">{brandLink}</RailTooltip> : brandLink}
          {!isDesktop && (
            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              aria-label="Cerrar el menú"
              className="rounded-lg p-2 text-nav-subtle transition-colors hover:bg-nav-hover hover:text-nav-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-nav-accent"
            >
              <X size={20} aria-hidden="true" />
            </button>
          )}
        </div>

        <nav className="custom-scrollbar min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 pb-3">
          {!isCollapsed && <p className={sectionLabelClass}>Operación</p>}
          <ul className="space-y-1">
            {main.map(renderItem)}
          </ul>

          {admin.length > 0 && (
            <div className="mt-6">
              {/* Administración es una sección siempre visible, sin desplegable; en el riel queda un separador. */}
              {isCollapsed ? (
                <div aria-hidden="true" className="mx-3 mb-3 h-px bg-nav-line" />
              ) : (
                <p className={sectionLabelClass}>Administración</p>
              )}
              <ul aria-label="Administración" className="space-y-1">
                {admin.map(renderItem)}
              </ul>
            </div>
          )}
        </nav>

        <div className="space-y-2 border-t border-nav-line p-3">
          {isCollapsed ? (
            <div className="flex flex-col items-center gap-1.5">
              <RailTooltip label="Actualizar datos">{refreshButton}</RailTooltip>
              <RailTooltip label={themeLabel}>{themeButton}</RailTooltip>
            </div>
          ) : (
            <div className="flex gap-1.5">
              {refreshButton}
              {themeButton}
            </div>
          )}
          <SidebarUserProfile
            profile={perfil}
            isCollapsed={isCollapsed}
            onLogoutClick={() => setIsConfirmOpen(true)}
            onNavigate={onNavigate}
          />
        </div>

        {isDesktop && (
          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-label={isCollapsed ? 'Expandir el menú' : 'Contraer el menú'}
            aria-expanded={!isCollapsed}
            className="absolute -right-3 top-7 flex h-7 w-7 items-center justify-center rounded-full border border-nav-line bg-nav text-nav-muted shadow-md transition-colors hover:text-nav-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-nav-accent"
          >
            {isCollapsed ? <ChevronRight size={15} aria-hidden="true" /> : <ChevronLeft size={15} aria-hidden="true" />}
          </button>
        )}
      </aside>

      <ConfirmDialog
        isOpen={isConfirmOpen}
        title="Cerrar sesión"
        confirmLabel="Cerrar sesión"
        busy={isLoggingOut}
        onConfirm={handleLogout}
        onCancel={() => !isLoggingOut && setIsConfirmOpen(false)}
      >
        Se cerrará tu sesión y volverás a la pantalla de entrada.
      </ConfirmDialog>
    </>
  );
}
