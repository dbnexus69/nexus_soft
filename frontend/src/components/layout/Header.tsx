import { useLocation } from 'react-router-dom';
import { Menu } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { usePermissions } from '../../context/PermissionsContext';
import { getPageTitle } from './navigation';
import { NotificationBell } from './NotificationBell';

interface HeaderProps {
  onMenuToggle: () => void;
}

/**
 * La barra superior. En móvil (spec 052) abre el cajón de navegación y dice dónde estás; Actualizar y el tema
 * viven en el pie del sidebar, igual que en escritorio. La campana de avisos (spec 058, propuesta C) va a la
 * derecha en los dos tamaños; en escritorio es lo único que lleva la barra, así que para quien no ve itinerarios
 * ni ventas (sin nada que avisar) la barra no se pinta en escritorio.
 */
export function Header({ onMenuToggle }: HeaderProps) {
  const { pathname } = useLocation();
  const { marca } = useAuth();
  const { canView } = usePermissions();
  const showBell = canView('itineraries') || canView('sales');

  return (
    <header className={`sticky top-0 z-40 flex items-center gap-3 border-b border-slate-200 bg-white/85 px-4 py-3.5 backdrop-blur-md transition-colors duration-300 dark:border-slate-800/60 dark:bg-[#090b11]/85 md:px-6 md:py-2 ${showBell ? '' : 'md:hidden'}`}>
      <button
        type="button"
        onClick={onMenuToggle}
        aria-label="Abrir el menú"
        className="-ml-1.5 rounded-lg p-2 text-slate-500 md:hidden transition-colors hover:bg-slate-100 hover:text-primary dark:hover:bg-slate-800/50 dark:hover:text-white"
      >
        <Menu size={20} aria-hidden="true" />
      </button>
      <div className="flex min-w-0 items-center gap-2 font-body text-sm md:hidden">
        {/* La raíz de la ruta es la agencia, no el producto: quien trabaja aquí trabaja en su agencia. */}
        <span className="hidden truncate font-bold text-slate-600 dark:text-slate-400 sm:inline">{marca?.nombre ?? 'NEXUS'}</span>
        <span className="hidden text-slate-400 dark:text-slate-600 sm:inline" aria-hidden="true">/</span>
        <span className="truncate font-heading font-bold text-primary dark:text-amber-400">{getPageTitle(pathname)}</span>
      </div>
      {showBell && <div className="ml-auto"><NotificationBell /></div>}
    </header>
  );
}
