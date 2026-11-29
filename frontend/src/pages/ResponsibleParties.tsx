import { ListToolbar } from "../components/ui/ListToolbar";
import { CreateButton } from "../components/ui/CreateButton";
import { DataTable } from '../components/ui/DataTable';
import { PageHeader } from '../components/ui/PageHeader';
import { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Eye, Info, Pencil, UserCheck, UserX, CheckCircle, TrendingUp, X } from 'lucide-react';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Badge } from '../components/ui/Badge';
import { Modal } from '../components/ui/Modal';
import { TableRow, TableCell } from '../components/ui/Table';
import DebtorDetailPanel from '../components/responsables/DebtorDetailPanel';
import { DebtorFields, useDebtorForm } from '../components/responsables/DebtorForm';
import { useDetailPanel } from '../components/layout/useDetailPanel';
import { useData } from '../context/DataContext';
import { useAuth } from '../context/AuthContext';
import { usePermissions } from '../context/PermissionsContext';
import { formatDate, formatId } from '../utils/formatters';
import { Responsable } from '../types';
import { getLinkIcon } from '../components/layout/navigation';

export default function ResponsibleParties() {
  const { data, addResponsable, updateResponsable, setResponsableStatus, fetchResponsables, refreshResponsable } = useData();
  const { user } = useAuth();
  const { permissions, canCreate, scopeOf } = usePermissions();
  // Editar según su alcance (spec 026): todos, o solo los que creó.
  const alcanceEditar = scopeOf('responsables', 'edit');
  const puedeEditar = (responsable: Responsable) =>
    alcanceEditar === 'all' || (alcanceEditar === 'own' && responsable.createdBy === user?.id);
  const [isLoading, setIsLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [showSuccess, setShowSuccess] = useState(false);
  const [showError, setShowError] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [confirmToggle, setConfirmToggle] = useState<{ id: number; name: string; newStatus: string } | null>(null);
  const [toggledResponsableId, setToggledResponsableId] = useState<number | null>(null);
  const [toggleAction, setToggleAction] = useState<'activated' | 'deactivated' | null>(null);
  const [isToggling, setIsToggling] = useState(false);
  const [sortConfig, setSortConfig] = useState<{ key: keyof Responsable; direction: 'asc' | 'desc' }>({ key: 'id', direction: 'desc' });
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  const triggerError = (msg: string) => {
    setErrorMessage(msg);
    setShowError(true);
    setTimeout(() => setShowError(false), 5000);
  };

  // Las ventas de cada responsable se piden en su modal de detalle, paginadas.
  // Esta página no usa data.sales: traerlas aquí era una petición desperdiciada.
  useEffect(() => {
    fetchResponsables().finally(() => setIsLoading(false));
  }, [fetchResponsables]);

  // Crear un deudor sigue en una modal; editarlo, en su panel (2026-11-28). Los mismos campos y reglas: `DebtorForm`.
  const createForm = useDebtorForm({
    responsable: null,
    documentTypes: data.config.documentTypes,
    existing: data.responsables,
    onSave: async (responsableData) => { await addResponsable(responsableData); },
    resetKey: isModalOpen,
  });
  const showSuccessMessage = (message: string) => {
    setSuccessMessage(message);
    setShowSuccess(true);
    setTimeout(() => setShowSuccess(false), 3000);
  };
  const handleCreate = async () => {
    if (!await createForm.submit()) return;
    setIsModalOpen(false);
    showSuccessMessage('Nuevo deudor registrado correctamente');
  };

  const handleToggleStatus = (responsable: Responsable) => {
    if (!puedeEditar(responsable)) return;
    if (responsable.status === 'active' && (responsable.deudaTotal || 0) > 0) return;
    setConfirmToggle({
      id: responsable.id,
      name: responsable.name,
      newStatus: responsable.status === 'active' ? 'inactive' : 'active'
    });
  };

  const handleConfirmToggle = async () => {
    if (!confirmToggle) return;
    setIsToggling(true);
    try {
      const { id, newStatus } = confirmToggle;
      // Solo el estado (spec 033): reenviar la ficha rehecha desde `name` partía mal los nombres
      // compuestos y los escribía en la persona, que comparten el cliente o el usuario con ese documento.
      await setResponsableStatus(id, newStatus as Responsable['status']);
      setSuccessMessage(`Deudor ${newStatus === 'active' ? 'activado' : 'desactivado'} exitosamente`);
      setShowSuccess(true);
      setToggledResponsableId(id);
      setToggleAction(newStatus === 'active' ? 'activated' : 'deactivated');
      setTimeout(() => { setShowSuccess(false); setToggledResponsableId(null); setToggleAction(null); }, 2500);
      setConfirmToggle(null);
    } catch (err: any) {
      const msg = err?.response?.data?.error?.message || 'Error al cambiar estado';
      setErrorMessage(msg);
      setShowError(true);
      setTimeout(() => setShowError(false), 5000);
      setConfirmToggle(null);
    } finally {
      setIsToggling(false);
    }
  };

  const handleCancelToggle = () => setConfirmToggle(null);

  // Qué deudor muestra el panel y si está editando: el ojo lo abre, el lápiz lo abre ya editando, y abrir a otro
  // con cambios sin guardar pregunta antes (`useDetailPanel`, el mismo de Usuarios). Quién puede editar lo decide
  // cada fila (`puedeEditar`), así que el lápiz solo pide editar cuando se puede.
  const debtorPanel = useDetailPanel(true);
  const handleViewDetail = (responsable: Responsable) => debtorPanel.open(responsable);
  const handleEdit = (responsable: Responsable) => debtorPanel.open(responsable, puedeEditar(responsable));
  // El panel lee al deudor de la lista viva: tras editarlo o cambiar su estado, muestra lo nuevo.
  const panelResponsable = debtorPanel.selectedId != null
    ? data.responsables.find(r => r.id === debtorPanel.selectedId) ?? null
    : null;

  const stats = useMemo(() => {
    const responsablesToCalc = data.responsables;

    const total = responsablesToCalc.length;
    const active = responsablesToCalc.filter(c => c.status === 'active').length;
    const inactive = total - active;
    const recent = responsablesToCalc.filter(c => {
      const regDate = new Date(c.creadoAt);
      const monthAgo = new Date();
      monthAgo.setMonth(monthAgo.getMonth() - 1);
      return regDate >= monthAgo;
    }).length;

    return { total, active, inactive, recent };
  }, [data.responsables]);

  const requestSort = (key: keyof Responsable) => {
    let direction: 'asc' | 'desc' = 'asc';
    if (sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };

  const filteredResponsables = useMemo(() => {
    const responsablesToFilter = data.responsables;

    const filtered = responsablesToFilter.filter(responsable => {
      const matchesSearch =
        responsable.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        responsable.docNumber.includes(searchTerm) ||
        responsable.email.toLowerCase().includes(searchTerm.toLowerCase());
      const matchesStatus = statusFilter === 'all' || responsable.status === statusFilter;
      return matchesSearch && matchesStatus;
    });

    return [...filtered].sort((a, b) => {
      const aValue = a[sortConfig.key] || '';
      const bValue = b[sortConfig.key] || '';
      if (aValue < bValue) return sortConfig.direction === 'asc' ? -1 : 1;
      if (aValue > bValue) return sortConfig.direction === 'asc' ? 1 : -1;
      return 0;
    });
  }, [data.responsables, searchTerm, statusFilter, sortConfig]);

  const totalPages = Math.ceil(filteredResponsables.length / itemsPerPage);
  const paginatedResponsables = filteredResponsables.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage
  );

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, statusFilter]);


  // Sin retorno temprano: la página se pinta y la tabla trae su esqueleto,
  // así el alto no salta ni desaparecen los filtros en cada carga.
  return (
    <div className="space-y-6 relative">
      {showSuccess && createPortal(
        <div className={`fixed top-20 right-6 z-[200] border px-6 py-4 rounded-xl shadow-xl flex items-center gap-3 animate-slide-in-right ${
          toggleAction === 'deactivated' ? 'bg-red-50 border-red-200 text-red-700' : 'bg-green-50 border-green-200 text-green-700'
        }`}>
          <div className={`rounded-full p-1 text-white ${toggleAction === 'activated' ? 'bg-green-500' : toggleAction === 'deactivated' ? 'bg-red-500' : 'bg-green-500'}`}>
            {toggleAction === 'activated' ? <UserCheck size={18} /> : toggleAction === 'deactivated' ? <UserX size={18} /> : <CheckCircle size={18} />}
          </div>
          <div>
            <p className="font-bold text-sm">{toggleAction === 'activated' ? 'Deudor activado' : toggleAction === 'deactivated' ? 'Deudor desactivado' : 'Operación Exitosa'}</p>
            <p className="text-xs opacity-90">{successMessage}</p>
          </div>
        </div>,
        document.body
      )}

      {showError && createPortal(
        <div className="fixed top-20 right-6 z-[200] bg-red-50 border border-red-200 text-red-700 px-6 py-4 rounded-xl shadow-xl flex items-center gap-3 animate-slide-in-right">
          <div className="bg-red-500 text-white rounded-full p-1">
            <X size={18} />
          </div>
          <div>
            <p className="font-bold text-sm">Error</p>
            <p className="text-xs opacity-90">{errorMessage}</p>
          </div>
        </div>,
        document.body
      )}

      {/* Confirmación de cambio de estado */}
      <Modal
        isOpen={!!confirmToggle}
        onClose={handleCancelToggle}
        title={confirmToggle?.newStatus === 'inactive' ? 'Desactivar deudor' : 'Activar deudor'}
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
              ¿Estás seguro de {confirmToggle?.newStatus === 'active' ? 'activar' : 'desactivar'} a este deudor?
            </h3>
            <p className="text-gray-500 mb-6">
              El deudor <strong>{confirmToggle?.name}</strong> cambiará su estado a {confirmToggle?.newStatus === 'active' ? 'Activo' : 'Inactivo'}.
            </p>
        </div>
      </Modal>

      <PageHeader
        id="responsible-parties-header"
        title="Deudores"
        description="Consulta los deudores y sus pagos pendientes."
        icon={getLinkIcon('/responsables')}
      />

      <Card className="animate-fade-in">
        <ListToolbar
          title="Lista de deudores"
          search={{ value: searchTerm, onChange: setSearchTerm, placeholder: 'Buscar por nombre, documento o correo' }}
          actions={canCreate('responsables') && <CreateButton label="Nuevo deudor" onClick={() => setIsModalOpen(true)} />}
          filters={<>
            <select
              aria-label="Filtrar por estado"
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
              className="text-sm border border-gray-border rounded-lg px-3 py-2 bg-white text-gray-600 focus:outline-none focus:ring-2 focus:ring-primary/20 w-full sm:w-auto"
            >
              <option value="all">Todos los estados</option>
              <option value="active">Solo Activos</option>
              <option value="inactive">Solo Inactivos</option>
            </select>
          </>}
        />
        <DataTable
          label="Deudores"
          loading={isLoading}
          emptyMessage="No se encontraron deudores. Prueba ajustando los filtros."
          sort={{ key: sortConfig.key, direction: sortConfig.direction, onChange: key => requestSort(key as keyof Responsable) }}
          pagination={{ currentPage, totalPages, total: filteredResponsables.length, perPage: itemsPerPage, onPageChange: setCurrentPage, alwaysShowRange: true }}
          columns={[
            { key: 'id', label: '#', sortKey: 'id' },
            { key: 'name', label: 'Deudor', sortKey: 'name' },
            { key: 'docType', label: 'Tipo de documento', sortKey: 'docType' },
            { key: 'docNumber', label: 'Documento', sortKey: 'docNumber' },
            { key: 'phone', label: 'Teléfono', sortKey: 'phone' },
            { key: 'status', label: 'Estado', sortKey: 'status' },
            { key: 'deudaTotal', label: 'Deuda total', sortKey: 'deudaTotal', align: 'right' },
            { key: 'creadoAt', label: 'Registro', sortKey: 'creadoAt' },
            { key: 'actions', label: 'Acciones', align: 'right' },
          ]}
        >
          {paginatedResponsables.map(responsable => (
            <TableRow key={responsable.id} className={toggledResponsableId === responsable.id ? (toggleAction === 'activated' ? 'animate-flash-green' : 'animate-flash-red') : ''}>
              <TableCell>{formatId(responsable.numero ?? responsable.id)}</TableCell>
              <TableCell>
                <div className="flex flex-col">
                  <span className="font-medium text-gray-900">{responsable.name}</span>
                  <span className="text-xs text-gray-500">{responsable.email}</span>
                </div>
              </TableCell>
              <TableCell>{responsable.docType || <span className="text-slate-500 italic">N/A</span>}</TableCell>
              <TableCell>{responsable.docNumber}</TableCell>
              <TableCell>{responsable.phone}</TableCell>
              <TableCell>
                <Badge variant={responsable.status}>{responsable.status === 'active' ? 'Activo' : 'Inactivo'}</Badge>
              </TableCell>
              <TableCell className="text-right font-semibold text-red-600">
                ${(responsable.deudaTotal || 0).toLocaleString()}
              </TableCell>
              <TableCell>{formatDate(responsable.creadoAt)}</TableCell>
              <TableCell>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={() => handleViewDetail(responsable)} title="Ver detalle">
                    <Eye size={14} />
                  </Button>
                  {puedeEditar(responsable) && (
                    <>
                      <Button variant="outline" size="sm" onClick={() => handleEdit(responsable)} title="Editar">
                        <Pencil size={14} />
                      </Button>
                      <Button 
                        variant="outline" 
                        size="sm" 
                        onClick={() => handleToggleStatus(responsable)}
                        // El servidor no desactiva a quien debe: se dice aquí en vez de fallar al confirmar.
                        disabled={responsable.status === 'active' && (responsable.deudaTotal || 0) > 0}
                        title={responsable.status === 'active'
                          ? ((responsable.deudaTotal || 0) > 0 ? 'No se puede desactivar: tiene deuda pendiente' : 'Desactivar')
                          : 'Activar'}
                        aria-label={`${responsable.status === 'active' ? 'Desactivar' : 'Activar'} a ${responsable.name}`}
                        className="hover:bg-red-50 hover:text-red-600 hover:border-red-200"
                      >
                        <UserX size={14} className="text-red-500" />
                      </Button>
                    </>
                  )}
                </div>
              </TableCell>
            </TableRow>
          ))}
        </DataTable>
      </Card>




      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Nuevo deudor"
        size="lg"
        contentClassName="overflow-visible"
        footer={
          <>
            <Button variant="outline" onClick={() => setIsModalOpen(false)} disabled={createForm.isSaving}>Cancelar</Button>
            <Button onClick={handleCreate} disabled={createForm.isSaving}>{createForm.isSaving ? 'Guardando...' : 'Guardar deudor'}</Button>
          </>
        }
      >
        {/* Sin selector de estado: un deudor nace activo (lo pone el backend) y se activa o desactiva desde su panel o la tabla. */}
        <form onSubmit={(e) => { e.preventDefault(); handleCreate(); }} className="space-y-4">
          <p className="flex items-start gap-2 text-sm text-slate-600 dark:text-slate-300">
            <Info size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-accent" />
            La persona que responde por el pago de una venta a crédito. Solo el nombre es obligatorio.
          </p>
          <fieldset disabled={createForm.isSaving} className="min-w-0">
            <DebtorFields form={createForm} documentTypes={data.config.documentTypes} />
          </fieldset>
          {/* Enter en un campo guarda, igual que el botón del pie. */}
          <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
        </form>
      </Modal>

      <DebtorDetailPanel
        // Cada deudor monta su propio panel: sus ventas, su página y su edición no pasan al siguiente.
        key={panelResponsable?.id ?? 'none'}
        isOpen={panelResponsable != null}
        onClose={debtorPanel.close}
        responsable={panelResponsable}
        onSave={panelResponsable && puedeEditar(panelResponsable)
          ? async (changes) => {
              await updateResponsable(panelResponsable.id, changes);
              showSuccessMessage('Deudor actualizado exitosamente');
            }
          : undefined}
        onToggleStatus={panelResponsable && puedeEditar(panelResponsable) ? handleToggleStatus : undefined}
        // Si falla, el panel sigue con la deuda de la lista: no es un error que bloquee nada.
        onRefresh={panelResponsable ? () => { refreshResponsable(panelResponsable.id).catch(() => {}); } : undefined}
        onBackgroundSaveError={triggerError}
        {...debtorPanel.panelProps}
      />

    </div>
  );
}


