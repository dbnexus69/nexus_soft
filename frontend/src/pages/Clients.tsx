import { ListToolbar } from "../components/ui/ListToolbar";
import { CreateButton } from "../components/ui/CreateButton";
import { PageHeader } from '../components/ui/PageHeader';
import { useState, useMemo, useEffect, useCallback } from 'react';
import { UserX, UserCheck } from 'lucide-react';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { AsyncCombobox } from '../components/ui/AsyncCombobox';
import { suggestDestinations } from '../api/clients';
import { ClientTable } from '../components/clients/ClientTable';
import ClientDetailPanel from '../components/clients/ClientDetailPanel';
import { useDetailPanel } from '../components/layout/useDetailPanel';
import { ClientModal } from '../components/clients/ClientModal';
import { Modal } from '../components/ui/Modal';
import { useData } from '../context/DataContext';
import { useClientsContext } from '../context/ClientsContext';
import { usePermissions } from '../context/PermissionsContext';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { Client } from '../types';
import { getLinkIcon } from '../components/layout/navigation';

export default function Clients() {
  const { data } = useData();
  const { 
    clients, 
    loading: clientsLoading, 
    handleCreateClient: addClient, 
    handleUpdateClient: updateClient, 
    handleToggleStatus: toggleClientStatus,
    setDestination,
    destinationAll,
    setDestinationAll,
  } = useClientsContext();
  // El filtro de destino va al servidor (spec 017), con espera de 350 ms como la búsqueda de ventas.
  const [destinoEscrito, setDestinoEscrito] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDestination(destinoEscrito.trim().slice(0, 60)), 350);
    return () => clearTimeout(t);
  }, [destinoEscrito, setDestination]);
  const buscarDestinos = useCallback(
    async (q: string) => (await suggestDestinations(q.trim().slice(0, 60))).map(d => ({ value: d, label: d })),
    [],
  );
  const { canCreate, scopeOf } = usePermissions();
  const { user } = useAuth();
  // Editar según su alcance (spec 020): todos, o solo los que creó.
  const alcanceEditar = scopeOf('clients', 'edit');
  const puedeEditar = (client: Client) =>
    alcanceEditar === 'all' || (alcanceEditar === 'own' && client.createdBy === user?.id);
  const { success, error } = useToast();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [confirmToggle, setConfirmToggle] = useState<{ id: number; name: string; newStatus: 'active' | 'inactive' } | null>(null);
  const [isToggling, setIsToggling] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [sortConfig, setSortConfig] = useState<{ key: keyof Client; direction: 'asc' | 'desc' }>({ key: 'id', direction: 'desc' });

  const filteredClients = useMemo(() => {
    let filtered = [...clients];

    if (statusFilter !== 'all') {
      filtered = filtered.filter(client => client.status === statusFilter);
    }

    if (searchTerm) {
      const lowerSearch = searchTerm.toLowerCase();
      filtered = filtered.filter(client => 
        (client.name && client.name.toLowerCase().includes(lowerSearch)) ||
        (client.docNumber && client.docNumber.toLowerCase().includes(lowerSearch)) ||
        (client.email && client.email.toLowerCase().includes(lowerSearch)) ||
        (client.phone && client.phone.toLowerCase().includes(lowerSearch))
      );
    }

    filtered.sort((a, b) => {
      let aVal = a[sortConfig.key];
      let bVal = b[sortConfig.key];
      
      if (typeof aVal === 'string') aVal = aVal.toLowerCase();
      if (typeof bVal === 'string') bVal = bVal.toLowerCase();

      if (aVal === undefined || aVal === null) aVal = '';
      if (bVal === undefined || bVal === null) bVal = '';

      if (aVal < bVal) return sortConfig.direction === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortConfig.direction === 'asc' ? 1 : -1;
      return 0;
    });

    return filtered;
  }, [clients, searchTerm, statusFilter, sortConfig]);

  // Qué cliente muestra el panel y si está editando (2026-11-29): el ojo lo abre, el lápiz lo abre ya editando, y
  // abrir a otro con cambios sin guardar pregunta antes (`useDetailPanel`, el de Usuarios y Deudores). Quién puede
  // editar lo decide cada fila (`puedeEditar`). Crear sigue en la modal.
  const clientPanel = useDetailPanel(true);
  const handleViewDetail = (client: Client) => clientPanel.open(client);
  const handleEdit = (client: Client) => clientPanel.open(client, puedeEditar(client));
  // El panel lee al cliente de la lista viva: tras editarlo o cambiar su estado, muestra lo nuevo.
  const panelClient = clientPanel.selectedId != null ? clients.find(c => c.id === clientPanel.selectedId) ?? null : null;

  const handleToggleStatus = (client: Client) => {
    setConfirmToggle({
      id: client.id,
      name: client.name,
      newStatus: client.status === 'active' ? 'inactive' : 'active'
    });
  };

  const handleConfirmToggle = async () => {
    if (!confirmToggle) return;
    setIsToggling(true);
    try {
      // El estado que se confirmó, no «lo contrario de lo que haya»: si otra persona ya lo cambió, no se invierte.
      await toggleClientStatus(confirmToggle.id, confirmToggle.newStatus);
      success(`Cliente ${confirmToggle.newStatus === 'active' ? 'activado' : 'desactivado'} exitosamente`);
      setConfirmToggle(null);
    } catch (err: any) {
      error(err?.response?.data?.error?.message || `Error al cambiar estado del cliente`);
    } finally {
      setIsToggling(false);
    }
  };

  const handleCancelToggle = () => setConfirmToggle(null);

  // Sin envolver los errores: el formulario lee `response.data.error.details` para pintar cada uno junto a su campo.
  const handleCreateClient = async (clientData: Partial<Client>) => {
    await addClient(clientData);
    success('Cliente creado exitosamente');
  };

  const handleSort = (key: string) => {
    setSortConfig(prev => ({
      key: key as keyof Client,
      direction: prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc'
    }));
  };

  return (
    <div className="space-y-6 relative animate-fade-in">
      <PageHeader
        id="clients-header"
        title="Gestión de clientes"
        description="Administra tus viajeros y consulta su historial de compras."
        icon={getLinkIcon('/clients')}
      />

      <Card className="animate-fade-in">
        <ListToolbar
          title="Lista de clientes"
          search={{ value: searchTerm, onChange: setSearchTerm, placeholder: 'Buscar por nombre o documento' }}
          actions={canCreate('clients') && <CreateButton label="Nuevo cliente" onClick={() => setIsModalOpen(true)} />}
          filters={<>
            <select
              aria-label="Filtrar por estado"
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
              className="text-sm border border-gray-border rounded-lg px-3 py-2 bg-white text-gray-600 focus:outline-none focus:ring-2 focus:ring-primary/20"
            >
              <option value="all">Todos los estados</option>
              <option value="active">Solo Activos</option>
              <option value="inactive">Solo Inactivos</option>
            </select>
            <AsyncCombobox
              className="w-56"
              value={destinoEscrito}
              onChange={(v) => setDestinoEscrito(v)}
              fetchOptions={buscarDestinos}
              placeholder="Destino de preferencia"
              emptyText="Sin sugerencias"
              ariaLabel="Filtrar por destino de preferencia"
            />
            <label className="flex items-center gap-2 text-sm text-gray-600 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={destinationAll}
                onChange={e => setDestinationAll(e.target.checked)}
                className="w-4 h-4 accent-primary"
              />
              Incluir destinos anteriores
            </label>
          </>}
        />
        
        <div className="overflow-x-auto">
          <ClientTable
            loading={clientsLoading}
            clients={filteredClients}
            sortBy={sortConfig.key}
            sortOrder={sortConfig.direction}
            onSort={handleSort}
            onViewDetail={handleViewDetail}
            onEdit={handleEdit}
            onToggleStatus={handleToggleStatus}
            canEdit={puedeEditar}
          />
        </div>
      </Card>

      <ClientModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        documentTypes={data.config.documentTypes || []}
        onSave={handleCreateClient}
      />

      <ClientDetailPanel
        // Cada cliente monta su propio panel: sus compras, su página y su edición no pasan al siguiente.
        key={panelClient?.id ?? 'none'}
        isOpen={panelClient != null}
        onClose={clientPanel.close}
        client={panelClient}
        onSave={panelClient && puedeEditar(panelClient)
          ? async (changes) => {
              await updateClient(panelClient.id, changes);
              success('Cliente actualizado exitosamente');
            }
          : undefined}
        onToggleStatus={panelClient && puedeEditar(panelClient) ? handleToggleStatus : undefined}
        onBackgroundSaveError={message => error(message)}
        {...clientPanel.panelProps}
      />

      {/* Confirmación de cambio de estado */}
      <Modal
        isOpen={!!confirmToggle}
        onClose={handleCancelToggle}
        title={confirmToggle?.newStatus === 'inactive' ? 'Desactivar Cliente' : 'Activar Cliente'}
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={handleCancelToggle} disabled={isToggling}>Cancelar</Button>
            <Button 
              variant={confirmToggle?.newStatus === 'inactive' ? 'danger' : 'success'} 
              onClick={handleConfirmToggle}
              disabled={isToggling}
            >
              {isToggling ? 'Procesando...' : `Sí, ${confirmToggle?.newStatus === 'inactive' ? 'desactivar' : 'activar'}`}
            </Button>
          </>
        }
      >
        <div className="flex flex-col items-center text-center py-4">
          <div className={`w-16 h-16 rounded-full flex items-center justify-center mb-4 ${
            confirmToggle?.newStatus === 'inactive' ? 'bg-red-100 text-red-600' : 'bg-green-100 text-green-600'
          }`}>
            {confirmToggle?.newStatus === 'inactive' ? <UserX size={32} /> : <UserCheck size={32} />}
          </div>
          <h3 className="text-lg font-bold text-gray-900 mb-2">
            ¿Estás seguro de {confirmToggle?.newStatus === 'active' ? 'activar' : 'desactivar'} a este cliente?
          </h3>
          <p className="text-gray-500 mb-6">
            El cliente <strong>{confirmToggle?.name}</strong> cambiará su estado a {confirmToggle?.newStatus === 'active' ? 'Activo' : 'Inactivo'}.
          </p>
        </div>
      </Modal>
    </div>
  );
}