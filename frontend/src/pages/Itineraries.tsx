import { PageHeader } from '../components/ui/PageHeader';
import { useState, useCallback, useEffect } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { X, Calendar as CalendarIcon, UserCheck, AlertCircle, CheckCircle2 } from 'lucide-react';
import { useData } from '../context/DataContext';
import { usePermissions } from '../context/PermissionsContext';
import type { CheckinCounts } from '../types';
import { EMPTY_COUNTS } from '../components/itineraries/checkinUi';
import { FlightCalendar } from '../components/itineraries/FlightCalendar';
import { CheckinList } from '../components/itineraries/CheckinList';
import { getLinkIcon } from '../components/layout/navigation';

export default function Itineraries() {
  const { flightsRefreshToken } = useData();
  const { canView } = usePermissions();
  // Se incrementa tras un check-in para releer el calendario y la lista.
  const [refreshToken, setRefreshToken] = useState(0);
  const [activeTab, setActiveTab] = useState<'calendar' | 'checkin'>('calendar');
  const [showSuccess, setShowSuccess] = useState(false);
  const [showError, setShowError] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [counts, setCounts] = useState<CheckinCounts>(EMPTY_COUNTS);
  // `?tab=checkin&status=critico` llega desde la campana de avisos (spec 058).
  // `location.key` cambia en cada clic, aunque la URL sea la misma: volver a pulsar un aviso vuelve a esta pestaña.
  const [searchParams] = useSearchParams();
  const { key: locationKey } = useLocation();
  const requestedTab = searchParams.get('tab');
  useEffect(() => {
    if (requestedTab === 'checkin' || requestedTab === 'calendar') setActiveTab(requestedTab);
  }, [requestedTab, locationKey]);

  const notify = useCallback((ok: boolean, message: string, ms = ok ? 3000 : 5000) => {
    if (ok) {
      setSuccessMessage(message);
      setShowSuccess(true);
      setTimeout(() => setShowSuccess(false), ms);
    } else {
      setErrorMessage(message);
      setShowError(true);
      setTimeout(() => setShowError(false), ms);
    }
  }, []);
  const reload = useCallback(() => setRefreshToken(t => t + 1), []);

  if (!canView('itineraries')) {
    return (
      <div className="flex flex-col items-center justify-center h-[60vh] text-gray-500">
        <AlertCircle size={48} className="mb-4 opacity-20" />
        <p className="text-lg font-medium">Acceso Restringido</p>
        <p className="text-sm">No tiene permisos para ver itinerarios.</p>
      </div>
    );
  }

  // Los dos contadores solo crecen: su suma cambia cuando cambia cualquiera de ellos.
  const refreshKey = refreshToken + flightsRefreshToken;

  return (
    <div className="space-y-6 relative">
      {showSuccess && (
        <div className="fixed top-20 right-6 z-[200] bg-green-50 border border-green-200 text-green-700 px-6 py-4 rounded-xl shadow-xl flex items-center gap-3 animate-slide-in-right">
          <div className="bg-green-500 text-white rounded-full p-1">
            <CheckCircle2 size={18} />
          </div>
          <div>
            <p className="font-bold text-sm">Operación Exitosa</p>
            <p className="text-xs opacity-90">{successMessage}</p>
          </div>
        </div>
      )}

      {showError && (
        <div className="fixed top-20 right-6 z-[200] bg-red-50 border border-red-200 text-red-700 px-6 py-4 rounded-xl shadow-xl flex items-center gap-3 animate-slide-in-right">
          <div className="bg-red-500 text-white rounded-full p-1">
            <X size={18} />
          </div>
          <div>
            <p className="font-bold text-sm">Error</p>
            <p className="text-xs opacity-90">{errorMessage}</p>
          </div>
        </div>
      )}

      <PageHeader
        id="flights-header"
        title="Vuelos"
        description="Consulta salidas, regresos y el check-in de tus vuelos."
        icon={getLinkIcon('/flights')}
        activeTab={activeTab}
        tabs={[
          { id: 'calendar', label: 'Calendario', icon: CalendarIcon, onSelect: () => setActiveTab('calendar') },
          {
            id: 'checkin',
            label: <>
              Check-in
              {counts.pendiente > 0 && (
                <span aria-label={`${counts.pendiente} pendientes`} className="inline-flex min-w-5 items-center justify-center rounded-full bg-highlight-soft px-1.5 py-0.5 text-xs font-semibold text-highlight-ink">
                  {counts.pendiente}
                </span>
              )}
            </>,
            icon: UserCheck,
            onSelect: () => setActiveTab('checkin'),
          },
        ]}
      />

      <section id="flights-header-panel" role="tabpanel" aria-labelledby={`flights-header-tab-${activeTab}`} tabIndex={0} className="rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-highlight">
      {/* Las dos pestañas se quedan montadas (solo se ocultan): cambiar de una a otra no pierde el mes
          elegido ni la página de la lista, igual que cuando todo vivía en este componente. */}
      <div className={activeTab === 'calendar' ? '' : 'hidden'}>
        <FlightCalendar refreshKey={refreshKey} active={activeTab === 'calendar'} />
      </div>
      <div className={activeTab === 'checkin' ? '' : 'hidden'}>
        <CheckinList refreshKey={refreshKey} onCheckinChange={reload} onCountsChange={setCounts} notify={notify} requestedStatus={searchParams.get('status')} requestedSearch={searchParams.get('search')} requestKey={locationKey} />
      </div>
      </section>
    </div>
  );
}
