import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useData } from '../context/DataContext';
import { useSalesContext } from '../context/SalesContext';

/**
 * Vuelve a pedir los datos de la pantalla actual (spec 052). Antes esta lógica
 * estaba copiada en `Sidebar.tsx` y `Header.tsx`.
 */
export function useRefreshCurrentPage() {
  const { pathname } = useLocation();
  const { refreshData, fetchClients, fetchResponsables, fetchFlights, fetchUsers, fetchConfig, fetchCommissionAgents } = useData();
  // El refresco de la tabla de ventas vive en SalesContext, que es quien
  // guarda la página y los filtros actuales.
  const { fetchSales } = useSalesContext();
  const [isRefreshing, setIsRefreshing] = useState(false);

  const refresh = async () => {
    setIsRefreshing(true);
    try {
      if (pathname === '/users') await fetchUsers();
      else if (pathname === '/responsables') await fetchResponsables();
      else if (pathname.startsWith('/config')) await fetchConfig();
      else if (pathname === '/commissions') await fetchCommissionAgents();
      else if (pathname === '/clients') await fetchClients();
      else if (pathname === '/flights') await fetchFlights();
      else if (pathname === '/sales') {
        await Promise.all([fetchSales(), fetchClients(), fetchResponsables(), fetchCommissionAgents()]);
      } else {
        refreshData();
      }
    } finally {
      // El giro dura al menos medio segundo para que se note que algo pasó.
      setTimeout(() => setIsRefreshing(false), 500);
    }
  };

  return { refresh, isRefreshing };
}
