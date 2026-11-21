import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { BarChart3, LayoutDashboard } from 'lucide-react';
import { PageHeader } from '../components/ui/PageHeader';
import { getLinkIcon } from '../components/layout/navigation';

const DESCRIPTIONS = {
  summary: 'Ingresos del periodo, cartera por cobrar y lo que requiere atención hoy.',
  stats: 'Métricas detalladas sobre la efectividad del equipo y las preferencias de los clientes.',
};

/**
 * Resumen y Estadísticas como pestañas de una misma página (spec 052). Cada
 * pestaña es su propia ruta (`/` y `/stats`), así que la flecha atrás y los
 * enlaces directos siguen funcionando. Antes Estadísticas solo se alcanzaba
 * desde el encabezado móvil.
 */
export default function DashboardLayout() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const activeTab = pathname === '/stats' ? 'stats' : 'summary';

  return (
    <>
      <PageHeader
        id="dashboard"
        title="Dashboard"
        description={DESCRIPTIONS[activeTab]}
        icon={getLinkIcon('/')}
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
        <Outlet />
      </section>
    </>
  );
}
