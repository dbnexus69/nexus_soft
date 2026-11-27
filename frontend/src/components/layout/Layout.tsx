import { useEffect, useMemo, useState } from 'react';
import { Outlet } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { RightPanelContext } from './RightPanel';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { stopImpersonation } from '../../api';
import { borrarSesionLocal } from '../../utils/sesionLocal';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { readFlag, writeFlag } from '../../utils/localFlag';

const COLLAPSED_KEY = 'nexus.sidebar.collapsed';

export function Layout() {
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(() => readFlag(COLLAPSED_KEY, false));
  // `md` de Tailwind: desde ahí el sidebar queda fijo a la izquierda; por debajo es un cajón.
  const isDesktop = useMediaQuery('(min-width: 768px)');
  const isRail = isDesktop && isCollapsed;
  const { user, marca } = useAuth();
  const { error } = useToast();
  const [isStopping, setIsStopping] = useState(false);
  // Panel derecho (`RightPanel`): dónde se monta su contenido y si está abierto.
  const [rightPanelEl, setRightPanelEl] = useState<HTMLElement | null>(null);
  const [rightPanelOpen, setRightPanelOpen] = useState(false);
  const rightPanel = useMemo(() => ({ container: rightPanelEl, setOpen: setRightPanelOpen }), [rightPanelEl]);

  // Escape cierra el cajón móvil.
  useEffect(() => {
    if (!isMobileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsMobileOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isMobileOpen]);

  const toggleCollapsed = () => {
    const next = !isCollapsed;
    setIsCollapsed(next);
    writeFlag(COLLAPSED_KEY, next);
  };

  const handleStopImpersonation = async () => {
    // Solo se exige `suplantacionId`, que es lo que de verdad hace falta para
    // salir. Pedir además `empresaId` convertía el botón en un adorno: el campo
    // no venía en la respuesta de `me`, la condición era falsa y el manejador se
    // iba sin pedir nada ni avisar. Si algo faltara ahora, la petición sale, el
    // backend responde y el fallo se ve.
    if (user?.suplantacionId) {
      setIsStopping(true);
      try {
        // El servidor restaura la cookie del superadministrador, o la borra si no había (spec 035).
        const { restaurada } = await stopImpersonation(user.empresaId, user.suplantacionId);
        if (!restaurada) borrarSesionLocal();
        window.location.href = restaurada ? '/' : '/login';
      } catch (e: any) {
        // Un fallo aquí deja al superadministrador atrapado dentro de la agencia,
        // así que tiene que verse. Antes solo iba a la consola: desde la pantalla,
        // salir y que fallara eran indistinguibles.
        error(e.response?.data?.error?.message || 'No se pudo salir de la suplantación');
        setIsStopping(false);
      }
    }
  };

  return (
    <RightPanelContext.Provider value={rightPanel}>
    <div className="min-h-screen bg-slate-50 dark:bg-[#090b11] text-slate-800 dark:text-slate-200 transition-colors duration-300 relative overflow-hidden font-body">

      {/* Fondo del cajón móvil */}
      {isMobileOpen && (
        <div
          className="fixed inset-0 bg-black/40 backdrop-blur-sm z-40 md:hidden transition-opacity"
          onClick={() => setIsMobileOpen(false)}
        />
      )}

      <Sidebar
        isDesktop={isDesktop}
        isMobileOpen={isMobileOpen}
        isCollapsed={isRail}
        onClose={() => setIsMobileOpen(false)}
        onToggleCollapsed={toggleCollapsed}
      />

      {/* Panel derecho: el espejo del sidebar, de 480 px. Desde 1280 px empuja el contenido (el `xl:pr-[30rem]`
          de abajo); por debajo se superpone: a 1024 px, con el sidebar abierto, a la página le quedaban ~290 px. */}
      <aside
        ref={setRightPanelEl}
        aria-hidden={!rightPanelOpen}
        className={`fixed inset-y-0 right-0 z-30 w-full overflow-y-auto border-l border-slate-200 bg-[#ffffff] transition-transform duration-300 ease-out motion-reduce:transition-none sm:w-[30rem] dark:border-slate-800/60 dark:bg-[#0d0f17] ${
          rightPanelOpen ? 'translate-x-0' : 'invisible translate-x-full'
        }`}
      />

      {/* El contenido deja libre el ancho del sidebar, expandido o en riel, y el del panel derecho si está abierto. */}
      <div
        className={`relative z-10 transition-[padding] duration-300 ease-out motion-reduce:transition-none ${
          isRail ? 'md:pl-[4.75rem]' : 'md:pl-64'
        } ${rightPanelOpen ? 'xl:pr-[30rem]' : ''}`}
      >
        {user?.suplantacionId && (
          <div className="bg-red-600 text-white px-4 py-2 text-center text-sm font-medium flex justify-center items-center gap-4">
            <span>Estás operando en nombre de <strong>{marca?.nombre || user.empresaSlug}</strong></span>
            <button
              onClick={handleStopImpersonation}
              disabled={isStopping}
              className="bg-red-800 hover:bg-red-900 px-3 py-1 rounded text-xs transition-colors"
            >
              {isStopping ? 'Saliendo...' : 'Salir de la suplantación'}
            </button>
          </div>
        )}
        {/* Móvil: menú, título y campana. Escritorio: solo la campana (spec 058, propuesta C). */}
        <Header onMenuToggle={() => setIsMobileOpen(true)} />
        <main className="p-4 md:p-6 min-h-[calc(100vh-90px)]">
          <Outlet />
        </main>
      </div>
    </div>
    </RightPanelContext.Provider>
  );
}
