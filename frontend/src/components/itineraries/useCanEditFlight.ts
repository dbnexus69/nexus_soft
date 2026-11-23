import { usePermissions } from '../../context/PermissionsContext';
import { useAuth } from '../../context/AuthContext';
import type { Flight } from '../../types';

/**
 * Si quien mira puede hacer el check-in de un vuelo: con alcance de editar `all`
 * cualquiera, con `own` solo los de sus ventas (spec 020). Es la misma regla que
 * aplica el servidor; la usan la lista de check-in y el detalle del calendario.
 */
export function useCanEditFlight() {
  const { scopeOf } = usePermissions();
  const { user } = useAuth();
  const scope = scopeOf('itineraries', 'edit');
  return (flight: Flight) => scope === 'all' || (scope === 'own' && flight.asesorId === user?.id);
}
