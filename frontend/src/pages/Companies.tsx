import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Building2, ChevronRight } from 'lucide-react';
import * as api from '../api';
import type { Empresa } from '../api';
import { PageHeader } from '../components/ui/PageHeader';
import { Card } from '../components/ui/Card';
import { ListToolbar } from '../components/ui/ListToolbar';
import { CreateButton } from '../components/ui/CreateButton';
import { Pagination } from '../components/ui/Pagination';
import { SKELETON } from '../components/ui/Skeleton';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { RightPanel } from '../components/layout/RightPanel';
import { getLinkIcon } from '../components/layout/navigation';
import { useAuth } from '../context/AuthContext';
import { CompanyMark, CompanyStatus, DEFAULT_COLORS } from '../components/companies/companyBrand';
import { CompanyPanel } from '../components/companies/CompanyPanel';
import { CreateCompanyModal } from '../components/companies/CreateCompanyModal';
import { EditCompanyModal } from '../components/companies/EditCompanyModal';
import { ImpersonateModal } from '../components/companies/ImpersonateModal';

/**
 * Las agencias que usan el sistema. Solo la ve el superadministrador.
 *
 * Una lista de MARCAS: cada fila lleva su franja y su logo, que la distinguen antes
 * de leer el nombre. Al pulsar una, su ficha (uso, plan, remitente y acciones) se
 * abre en el panel derecho, que empuja la lista en vez de taparla.
 */

const PER_PAGE = 20;
const STATUS_FILTERS = [
  { id: '', label: 'Todas' },
  { id: 'activa', label: 'Activas' },
  { id: 'suspendida', label: 'Suspendidas' },
] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number]['id'];

export default function Companies() {
  const { user } = useAuth();
  const [companies, setCompanies] = useState<Empresa[]>([]);
  const [meta, setMeta] = useState({ page: 1, total: 0, totalPages: 0 });
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<StatusFilter>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const request = useRef(0);

  const [selected, setSelected] = useState<Empresa | null>(null);
  const [panelKey, setPanelKey] = useState(0);
  const rowButtons = useRef(new Map<number, HTMLButtonElement>());
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Empresa | null>(null);
  const [impersonating, setImpersonating] = useState<Empresa | null>(null);
  const [suspending, setSuspending] = useState<Empresa | null>(null);
  const [changingStatus, setChangingStatus] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  // Cuántas hay y cuántas activas, de todo el sistema (no de la página): dos conteos al servidor.
  const [totals, setTotals] = useState<{ all: number; active: number } | null>(null);

  // Lista paginada y filtrada en el servidor; la búsqueda espera a que se deje de escribir.
  useEffect(() => {
    const current = ++request.current;
    setLoading(true);
    setError(null);
    const t = setTimeout(() => {
      api.listCompanies({ page, perPage: PER_PAGE, search: search.trim() || undefined, estado: status || undefined })
        .then(r => {
          if (current !== request.current) return;
          if (r.meta.totalPages > 0 && page > r.meta.totalPages) { setPage(r.meta.totalPages); return; }
          setCompanies(r.data);
          setMeta(r.meta);
        })
        .catch((e: any) => {
          if (current !== request.current) return;
          setCompanies([]);
          setError(e.response?.data?.error?.message || 'No se pudieron cargar las agencias.');
        })
        .finally(() => { if (current === request.current) setLoading(false); });
    }, search ? 300 : 0);
    return () => clearTimeout(t);
  }, [page, search, status, reload]);

  useEffect(() => {
    Promise.all([api.listCompanies({ perPage: 1 }), api.listCompanies({ perPage: 1, estado: 'activa' })])
      .then(([all, active]) => setTotals({ all: all.meta.total, active: active.meta.total }))
      .catch(() => setTotals(null));
  }, [reload]);

  const refresh = () => { setReload(n => n + 1); setPanelKey(n => n + 1); };

  // Al cerrar el panel, el foco vuelve a la fila que lo abrió.
  const closePanel = () => {
    const id = selected?.id;
    setSelected(null);
    if (id != null) requestAnimationFrame(() => rowButtons.current.get(id)?.focus());
  };

  // Un fallo se dice (antes quedaba como una promesa rechazada sin aviso) y el diálogo
  // queda ocupado mientras tanto, para no enviarlo dos veces.
  const setStatusOf = async (company: Empresa, estado: Empresa['estado']) => {
    setChangingStatus(true);
    setStatusError(null);
    try {
      await api.updateCompany(company.id, { estado });
      setSuspending(null);
      refresh();
    } catch (e: any) {
      setSuspending(null);
      setStatusError(e.response?.data?.error?.message || `No se pudo ${estado === 'activa' ? 'reactivar' : 'suspender'} la agencia.`);
    } finally {
      setChangingStatus(false);
    }
  };

  const filtering = search.trim() !== '' || status !== '';

  return (
    <div className="space-y-6">
      <PageHeader
        id="companies-header"
        title="Agencias"
        description={totals ? `${totals.all} ${totals.all === 1 ? 'agencia' : 'agencias'} en el sistema, ${totals.active} ${totals.active === 1 ? 'activa' : 'activas'}.` : 'Las agencias que usan el sistema: su plan, su uso y la entrada como la agencia.'}
        icon={getLinkIcon('/companies')}
      />

      <Card className="animate-fade-in">
        <ListToolbar
          title="Agencias"
          search={{ value: search, onChange: value => { setSearch(value); setPage(1); }, placeholder: 'Buscar por nombre o dirección web' }}
          actions={<CreateButton label="Nueva agencia" onClick={() => setCreating(true)} />}
          filters={
            <div role="group" aria-label="Estado" className="flex gap-4">
              {STATUS_FILTERS.map(f => (
                <button
                  key={f.id || 'todas'}
                  type="button"
                  aria-pressed={status === f.id}
                  onClick={() => { setStatus(f.id); setPage(1); }}
                  className={`border-b-2 px-1 py-1 text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight ${status === f.id ? 'border-highlight font-semibold text-primary dark:text-white' : 'border-transparent text-gray-500 hover:text-primary dark:text-slate-400 dark:hover:text-white'}`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          }
        />

        <div className="p-4 sm:p-6">
          {statusError && (
            <div role="alert" className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              <span className="flex items-center gap-2"><AlertCircle size={16} aria-hidden="true" /> {statusError}</span>
              <button onClick={() => setStatusError(null)} className="font-bold underline underline-offset-2 hover:opacity-80">Cerrar</button>
            </div>
          )}
          {error ? (
            <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
              <span className="flex items-center gap-2"><AlertCircle size={16} aria-hidden="true" /> {error}</span>
              <button onClick={() => setReload(n => n + 1)} className="font-bold underline underline-offset-2 hover:opacity-80">Reintentar</button>
            </div>
          ) : loading && companies.length === 0 ? (
            <div className="space-y-2" aria-busy="true" aria-label="Cargando agencias">
              {[0, 1, 2].map(i => <div key={i} className={`${SKELETON} h-16 rounded-xl`} />)}
            </div>
          ) : companies.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-10 text-center dark:border-slate-700">
              <Building2 size={28} aria-hidden="true" className="mx-auto text-gray-400 dark:text-slate-500" />
              <p className="mt-3 text-sm text-gray-500 dark:text-slate-400">{filtering ? 'Ninguna agencia coincide con la búsqueda o el filtro.' : 'No hay ninguna agencia creada.'}</p>
            </div>
          ) : (
            <ul className={`space-y-2 ${loading ? 'opacity-60' : ''}`} aria-busy={loading}>
              {companies.map(company => {
                const isSelected = selected?.id === company.id;
                return (
                  <li key={company.id}>
                    <button
                      type="button"
                      ref={el => { if (el) rowButtons.current.set(company.id, el); else rowButtons.current.delete(company.id); }}
                      onClick={() => setSelected(company)}
                      aria-pressed={isSelected}
                      className={`flex w-full items-center gap-3 overflow-hidden rounded-xl border pr-4 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight ${isSelected ? 'border-highlight/50 bg-highlight-soft/40 dark:bg-slate-800/60' : 'border-slate-200 bg-[#ffffff] hover:border-slate-300 dark:border-slate-800 dark:bg-[#131524] dark:hover:border-slate-700'}`}
                    >
                      {/* La franja es la marca de la agencia: distingue una fila de otra antes de leer nada. */}
                      <span aria-hidden style={{ backgroundColor: company.colorPrimario || DEFAULT_COLORS.primario }} className="h-16 w-1.5 shrink-0" />
                      <CompanyMark company={company} />
                      <span className="min-w-0 flex-1 py-2">
                        <span className="block truncate font-heading font-semibold text-primary dark:text-white">{company.nombre}</span>
                        <span className="block truncate text-xs text-gray-500 dark:text-slate-400">
                          /{company.slug}{company.nombrePlan ? ` · ${company.nombrePlan}` : ''}
                        </span>
                      </span>
                      <CompanyStatus status={company.estado} />
                      <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-gray-400 dark:text-slate-500" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {!error && (
            <Pagination currentPage={meta.page} totalPages={meta.totalPages} total={meta.total} perPage={PER_PAGE} loading={loading} onPageChange={setPage} alwaysShowRange className="pt-4" />
          )}
        </div>
      </Card>

      <RightPanel open={selected !== null} label="Ficha de la agencia">
        {selected && (
          <CompanyPanel
            key={selected.id}
            company={selected}
            refreshKey={panelKey}
            isOwn={selected.id === user?.empresaId}
            onClose={closePanel}
            onEdit={setEditing}
            onImpersonate={setImpersonating}
            onSuspend={setSuspending}
            onReactivate={company => setStatusOf(company, 'activa')}
          />
        )}
      </RightPanel>

      {creating && <CreateCompanyModal onClose={() => setCreating(false)} onCreated={() => { setCreating(false); refresh(); }} />}
      {editing && (
        <EditCompanyModal
          company={editing}
          onClose={changed => { setEditing(null); if (changed) refresh(); }}
          onSaved={() => { setEditing(null); refresh(); }}
        />
      )}
      <ImpersonateModal company={impersonating} onClose={() => setImpersonating(null)} />

      <ConfirmDialog
        isOpen={!!suspending}
        title={`¿Suspender ${suspending?.nombre}?`}
        confirmLabel="Suspender la agencia"
        variant="danger"
        busy={changingStatus}
        onCancel={() => setSuspending(null)}
        onConfirm={() => suspending && setStatusOf(suspending, 'suspendida')}
      >
        Sus usuarios dejarán de poder entrar y se cerrarán las sesiones que tengan abiertas ahora mismo. Sus datos se conservan y
        puedes reactivarla cuando quieras.
      </ConfirmDialog>
    </div>
  );
}
