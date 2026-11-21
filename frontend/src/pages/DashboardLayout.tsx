import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import Datepicker from 'react-tailwindcss-datepicker';
import { BarChart3, LayoutDashboard } from 'lucide-react';
import { PageHeader } from '../components/ui/PageHeader';
import { getLinkIcon } from '../components/layout/navigation';
import { useDashboardRangeState } from '../hooks/useDashboardRange';
import { presetShortcuts } from '../utils/dashboardRange';

const DESCRIPTIONS = {
  summary: 'Ingresos del periodo, cartera por cobrar y lo que requiere atención hoy.',
  stats: 'Ventas, equipo, clientes y formas de pago del periodo, frente al periodo anterior.',
};

/**
 * Resumen y Estadísticas como pestañas de una misma página (spec 052). Cada
 * pestaña es su propia ruta (`/` y `/stats`), así que la flecha atrás y los
 * enlaces directos siguen funcionando. Antes Estadísticas solo se alcanzaba
 * desde el encabezado móvil.
 *
 * El rango de fechas vive aquí y filtra las dos pestañas (spec 053): cambiar de
 * pestaña conserva el periodo. Cada pestaña lo lee con `useDashboardRange()`.
 */
export default function DashboardLayout() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const activeTab = pathname === '/stats' ? 'stats' : 'summary';
  const { context, chooseFromPicker, onShortcutClickCapture } = useDashboardRangeState();

  return (
    <>
      <PageHeader
        id="dashboard"
        title="Dashboard"
        description={DESCRIPTIONS[activeTab]}
        icon={getLinkIcon('/')}
        actions={
          <div className="w-full sm:w-72" onClickCapture={(event) => onShortcutClickCapture(event.target)}>
            <Datepicker
              value={context.dateRange ?? { startDate: null, endDate: null }}
              onChange={chooseFromPicker}
              showShortcuts
              configs={{ shortcuts: presetShortcuts() }}
              primaryColor="teal"
              displayFormat="DD/MM/YYYY"
              inputClassName="w-full text-sm rounded-lg border border-gray-border dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-primary dark:text-white focus:outline-none focus:ring-2 focus:ring-highlight/40"
            />
          </div>
        }
        activeTab={activeTab}
        tabs={[
          { id: 'summary', label: 'Resumen', icon: LayoutDashboard, onSelect: () => navigate('/') },
          { id: 'stats', label: 'Estadísticas', icon: BarChart3, onSelect: () => navigate('/stats') },
        ]}
      />
      <section
        id="dashboard-panel"
        role="tabpanel"
        aria-labelledby={`dashboard-tab-${activeTab}`}
        tabIndex={0}
        className="rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-highlight"
      >
        <Outlet context={context} />
      </section>
    </>
  );
}
