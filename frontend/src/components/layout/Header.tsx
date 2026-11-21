import { useLocation } from 'react-router-dom';
import { Menu } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getPageTitle } from './navigation';

interface HeaderProps {
  onMenuToggle: () => void;
}

/**
 * Encabezado de móvil (spec 052): abre el cajón de navegación y dice dónde
 * estás. Actualizar y el tema viven en el pie del sidebar, igual que en
 * escritorio, y las pestañas de Dashboard están en su propia página.
 */
export function Header({ onMenuToggle }: HeaderProps) {
  const { pathname } = useLocation();
  const { marca } = useAuth();

  return (
    <header className="sticky top-0 z-40 flex items-center gap-3 border-b border-slate-200 bg-white/85 px-4 py-3.5 backdrop-blur-md transition-colors duration-300 dark:border-slate-800/60 dark:bg-[#090b11]/85">
      <button
        type="button"
        onClick={onMenuToggle}
        aria-label="Abrir el menú"
        className="-ml-1.5 rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-primary dark:hover:bg-slate-800/50 dark:hover:text-white"
      >
        <Menu size={20} aria-hidden="true" />
      </button>
      <div className="flex min-w-0 items-center gap-2 font-body text-sm">
        {/* La raíz de la ruta es la agencia, no el producto: quien trabaja aquí trabaja en su agencia. */}
        <span className="hidden truncate font-bold text-slate-600 dark:text-slate-400 sm:inline">{marca?.nombre ?? 'NEXUS'}</span>
        <span className="hidden text-slate-400 dark:text-slate-600 sm:inline" aria-hidden="true">/</span>
        <span className="truncate font-heading font-bold text-primary dark:text-amber-400">{getPageTitle(pathname)}</span>
      </div>
    </header>
  );
}
