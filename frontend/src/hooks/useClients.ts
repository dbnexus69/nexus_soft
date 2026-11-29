import { useState, useCallback, useEffect } from 'react';
import { listClients, createClient, updateClient, toggleClientStatus } from '../api/clients';
import { Client } from '../types';

export function useClients() {
  const [clients, setClients] = useState<Client[]>([]);
  // Arranca en `true` porque el hook pide los datos al montarse: con `false`,
  // el primer render caía en el estado vacío —"no hay clientes"— antes de
  // que la petición empezara, y el esqueleto salía después. Se veía el mensaje
  // equivocado durante un fotograma.
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  // Destino de preferencia (spec 017): el reciente, o cualquiera con `destinationAll`.
  const [destination, setDestination] = useState('');
  const [destinationAll, setDestinationAll] = useState(false);

  const fetchClients = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await listClients({
        search: searchTerm, status: statusFilter,
        ...(destination ? { destination, destinationAll: destinationAll || undefined } : {}),
      });
      if (res.success && Array.isArray(res.data)) {
        setClients(res.data);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al cargar clientes';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [searchTerm, statusFilter, destination, destinationAll]);

  useEffect(() => {
    fetchClients();
  }, [fetchClients]);

  const handleCreateClient = async (data: Record<string, unknown>) => {
    setLoading(true);
    try {
      const newClient = await createClient(data);
      await fetchClients();
      return newClient;
    } catch (err: unknown) {
      // El error original: envolverlo en un `new Error(msg)` descartaba la respuesta y con ella `error.details`.
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateClient = async (id: number, data: Record<string, unknown>) => {
    setLoading(true);
    try {
      const updated = await updateClient(id, data);
      await fetchClients();
      return updated;
    } catch (err: unknown) {
      throw err;
    } finally {
      setLoading(false);
    }
  };

  const handleToggleStatus = async (id: number, status?: Client['status']) => {
    try {
      await toggleClientStatus(id, status);
      await fetchClients();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error al cambiar estado';
      throw new Error(msg);
    }
  };

  return {
    clients,
    loading,
    error,
    searchTerm,
    setSearchTerm,
    statusFilter,
    setStatusFilter,
    destination,
    setDestination,
    destinationAll,
    setDestinationAll,
    fetchClients,
    handleCreateClient,
    handleUpdateClient,
    handleToggleStatus
  };
}
