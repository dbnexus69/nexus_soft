import { memo, useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, Building2, ChevronDown, ChevronRight, MapPin, Pencil, UserCheck, UserX, X } from 'lucide-react';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Pagination } from '../ui/Pagination';
import { SKELETON } from '../ui/Skeleton';
import AvatarPicker, { AVATARS } from '../ui/AvatarPicker';
import { RightPanel } from '../layout/RightPanel';
import { SaleDetailContent } from '../sales/SaleDetailContent';
import { documentTypeName, formatCurrency, formatDate, formatSaleId } from '../../utils/formatters';
import { saleStatusLabel } from '../../utils/saleStatus';
import { getClient } from '../../api/clients';
import { listSales } from '../../api/sales';
import { usePermissions } from '../../context/PermissionsContext';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../context/DataContext';
import { Client, Sale } from '../../types';
import { ClientFields, useClientForm } from './ClientForm';

interface ClientDetailPanelProps {
  isOpen: boolean;
  onClose: () => void;
  client: Client | null;
  /** Guarda la edición. Sin él (ni `onToggleStatus`) no hay botones: quien no puede editar a este cliente no los ve. */
  onSave?: (data: Partial<Client>) => Promise<void>;
  onToggleStatus?: (client: Client) => void;
  /** Si el panel muestra el formulario en vez de la ficha. Lo lleva la página (`useDetailPanel`): el lápiz abre aquí. */
  editing?: boolean;
  onEditingChange?: (editing: boolean) => void;
  /** Avisa si hay cambios sin guardar: `useDetailPanel` no cambia de cliente sin preguntar. */
  onDirtyChange?: (dirty: boolean) => void;
  /** Se pidió abrir a otro cliente con cambios sin guardar: el panel pregunta y responde con `onSwitchResolved`. */
  switchRequested?: boolean;
  onSwitchResolved?: (proceed: boolean) => void;
  /** Un guardado de una edición que ya se dejó falló: no hay formulario donde pintarlo. */
  onBackgroundSaveError?: (message: string) => void;
}

const PER_PAGE = 5;

const Empty = () => <span className="font-normal text-slate-500 dark:text-slate-500">Sin registrar</span>;

function Field({ label, children, wide = false }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={`min-w-0 ${wide ? 'col-span-2' : ''}`}>
      <dt className="text-xs text-accent">{label}</dt>
      <dd className="break-words text-sm font-semibold text-primary dark:text-white">{children}</dd>
    </div>
  );
}

/** Los años cumplidos a hoy, de un día `AAAA-MM-DD` (o un instante ISO; solo cuenta el día). */
function ageOf(birthDate: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(birthDate);
  if (!m) return null;
  const today = new Date();
  let age = today.getFullYear() - Number(m[1]);
  const month = today.getMonth() + 1;
  if (month < Number(m[2]) || (month === Number(m[2]) && today.getDate() < Number(m[3]))) age -= 1;
  return age >= 0 ? age : null;
}

/** Lo que falta por cobrar de una compra: solo las de crédito o abonadas deben algo. */
const pendingOf = (sale: Sale) =>
  sale.status === 'credito' || sale.status === 'abonado' ? Math.max((sale.total || 0) - (sale.creditPaidAmount || 0), 0) : 0;

/** Una compra del cliente en dos líneas: número y servicios, fecha y estado, total y lo que debe. Pulsarla abre su detalle. */
const ClientSaleItem = memo(function ClientSaleItem({ sale, onOpen }: { sale: Sale; onOpen: (sale: Sale, trigger: HTMLElement) => void }) {
  const voided = sale.status === 'anulado';
  const number = formatSaleId(sale.numero ?? sale.id);
  const pending = pendingOf(sale);
  // Las categorías de la compra, sin repetir («Paquete · Tiquete»); sin servicios, solo el número.
  const services = [...new Set((sale.servicesSummary || []).map(s => s.label))].join(' · ');
  return (
    <li>
      <button
        type="button"
        onClick={e => onOpen(sale, e.currentTarget)}
        aria-label={`Ver la compra #${number}`}
        className="flex w-full items-center gap-3 border-t border-slate-200 px-1 py-2.5 text-left transition-colors hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-highlight dark:border-slate-800 dark:hover:bg-slate-800/50"
      >
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">#{number}</span>
            {services && <span className="truncate text-sm font-medium text-primary dark:text-white">{services}</span>}
          </span>
          <span className="mt-0.5 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            {formatDate(sale.date)}
            <Badge variant={sale.status}>{saleStatusLabel(sale.status)}</Badge>
          </span>
        </span>
        <span className="shrink-0 text-right">
          <span className={`block text-sm font-semibold tabular-nums ${voided ? 'text-slate-400 line-through dark:text-slate-500' : 'text-primary dark:text-white'}`}>
            {formatCurrency(sale.total)}
          </span>
          {pending > 0 && (
            <span className="block text-xs tabular-nums text-amber-700 dark:text-amber-400">debe {formatCurrency(pending)}</span>
          )}
        </span>
        <ChevronRight size={14} aria-hidden="true" className="shrink-0 text-slate-400" />
      </button>
    </li>
  );
});

/**
 * El detalle de un cliente en el panel derecho (2026-11-29; antes un diálogo, `ClientDetailModal`), con el
 * desglose de dos niveles de Usuarios y Deudores: la ficha y, al pulsar una de sus compras, su detalle en el
 * mismo panel, con «Volver».
 *
 * - Lo comprado es el resumen del servidor (`GET /clients/:id?includeSales=true`: `salesTotal` y `salesCount`,
 *   sin las anuladas); la lista sí trae las anuladas, así que se dice aparte cuántas hay. Nunca se suma la página.
 *   El resumen cuenta las compras de toda la agencia: quien solo ve las suyas recibe en la lista solo esas, así que
 *   a esa persona se le dice que la cifra es de toda la agencia y no se le restan anuladas (darían mal).
 * - La agencia del cliente (para el superadministrador) sale del detalle: la fila de la lista no la trae.
 * - Las compras salen de `GET /sales?clientId=`, con el alcance de quien mira (con «las suyas», solo las suyas).
 * - «Editar» convierte la ficha en el formulario en el mismo panel, con la barra de guardar fija abajo; salir con
 *   cambios sin guardar pregunta antes. Crear un cliente sigue en `ClientModal`, con los mismos campos (`ClientForm`).
 * - Ya no lista vuelos: la página siempre le pasaba una lista vacía. Los de cada compra se ven al abrirla.
 */
export default function ClientDetailPanel({
  isOpen, onClose, client, onSave, onToggleStatus,
  editing = false, onEditingChange, onDirtyChange, switchRequested = false, onSwitchResolved, onBackgroundSaveError,
}: ClientDetailPanelProps) {
  const { scopeOf } = usePermissions();
  const { user: viewer } = useAuth();
  const { data } = useData();
  const documentTypes = data.config.documentTypes || [];
  const salesScope = scopeOf('sales', 'view');

  const [sales, setSales] = useState<Sale[]>([]);
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState<{ total: number; totalPages: number } | null>(null);
  const [summary, setSummary] = useState<{ salesCount?: number; salesTotal?: number; empresaNombre?: string | null }>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [openSale, setOpenSale] = useState<Sale | null>(null);
  const [avatarOpen, setAvatarOpen] = useState(false);
  const request = useRef(0);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const saleTrigger = useRef<HTMLElement | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  const isEditing = editing && Boolean(onSave);
  const form = useClientForm({
    client, documentTypes, onSave: onSave ?? (async () => {}), resetKey: isEditing,
    onStaleError: (message) => onBackgroundSaveError?.(`No se guardaron los cambios de ${client?.name ?? 'el cliente'}. ${message}`),
  });
  const [pendingExit, setPendingExit] = useState<null | 'cancel' | 'close' | 'switch'>(null);
  // Mientras guarda no cuenta como cambio pendiente (los campos están bloqueados): el guardado sigue su curso.
  const hasUnsavedChanges = isEditing && form.isDirty && !form.isSaving;
  useEffect(() => { onDirtyChange?.(hasUnsavedChanges); }, [hasUnsavedChanges]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (switchRequested) setPendingExit('switch'); }, [switchRequested]);
  useEffect(() => {
    setPendingExit(null);
    setAvatarOpen(false);
    if (!isEditing) return;
    const frame = requestAnimationFrame(() => bodyRef.current?.querySelector<HTMLElement>('input, select')?.focus());
    return () => cancelAnimationFrame(frame);
  }, [isEditing]);

  // Cada cliente monta su propio panel (`key` en la página): sus compras y su página no pasan al siguiente.
  useEffect(() => {
    if (isOpen) opener.current = (document.activeElement as HTMLElement) ?? null;
    else setOpenSale(null);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const frame = requestAnimationFrame(() => headingRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [isOpen, client?.id, openSale?.id]);

  useEffect(() => {
    if (!isOpen || !client) { setSales([]); return; }
    const current = ++request.current;
    setLoading(true);
    setError(null);
    Promise.all([
      salesScope === 'none'
        ? Promise.resolve(null)
        : listSales({ clientId: client.id, page, perPage: PER_PAGE, sortOrder: 'desc', sortBy: 'creadoAt' }),
      // El resumen es del cliente entero: con la primera página, o al reintentar o tras corregir una compra.
      page === 1 || retry > 0 ? getClient(client.id) : Promise.resolve(null),
    ])
      .then(([list, detail]: any[]) => {
        if (current !== request.current) return;
        if (list) {
          setSales(list.data || []);
          setMeta({ total: list.meta?.total || 0, totalPages: list.meta?.totalPages || 0 });
        }
        if (detail) setSummary({ salesCount: detail.salesCount, salesTotal: detail.salesTotal, empresaNombre: detail.empresaNombre });
      })
      .catch((err: any) => {
        if (current !== request.current) return;
        setSales([]);
        setError(err?.response?.data?.error?.message || 'No se pudieron cargar las compras de este cliente.');
      })
      .finally(() => { if (current === request.current) setLoading(false); });
  }, [isOpen, client?.id, page, retry, salesScope]);

  const close = () => {
    onClose();
    requestAnimationFrame(() => opener.current?.focus());
  };
  const finishEditing = () => {
    onEditingChange?.(false);
    requestAnimationFrame(() => headingRef.current?.focus());
  };
  // Una solicitud de abrir a otro cliente se responde siempre: si se sigue editando o se sale por otra vía, queda rechazada.
  const dropSwitchRequest = () => { if (switchRequested) onSwitchResolved?.(false); };
  const requestExit = (kind: 'cancel' | 'close') => {
    if (hasUnsavedChanges) { setPendingExit(kind); return; }
    setPendingExit(null);
    if (kind === 'close') { onEditingChange?.(false); close(); } else finishEditing();
  };
  const keepEditing = () => {
    dropSwitchRequest();
    setPendingExit(null);
  };
  const discard = () => {
    const kind = pendingExit;
    setPendingExit(null);
    if (kind === 'switch') { onSwitchResolved?.(true); return; }
    dropSwitchRequest();
    if (kind === 'close') { onEditingChange?.(false); close(); }
    else finishEditing();
  };
  const save = async () => {
    if (await form.submit()) finishEditing();
  };
  const showSale = (sale: Sale, trigger: HTMLElement) => { saleTrigger.current = trigger; setOpenSale(sale); };
  const backToClient = () => {
    const trigger = saleTrigger.current;
    setOpenSale(null);
    requestAnimationFrame(() => (trigger?.isConnected ? trigger : headingRef.current)?.focus());
  };

  if (!client) return null;

  const active = client.status === 'active';
  const activeCount = summary.salesCount;
  // El resumen no cuenta las anuladas; la lista sí. La diferencia son las anuladas, solo si la lista es de toda la
  // agencia, como el resumen: con «las suyas» la resta no dice nada.
  const voidedCount = salesScope === 'all' && activeCount !== undefined && meta ? Math.max(meta.total - activeCount, 0) : 0;
  const agencyName = summary.empresaNombre ?? client.empresaNombre;
  // Del más nuevo al más viejo: el primero es el reciente (spec 017).
  const destinations = [...(client.destinations || [])].reverse();
  const age = client.birthDate ? ageOf(client.birthDate) : null;
  const avatar = isEditing ? form.formData.avatar : client.avatar;

  return (
    <RightPanel open={isOpen} label={openSale ? `Compra de ${client.name}` : isEditing ? `Editar a ${client.name}` : `Detalle de ${client.name}`}>
      <div
        className="relative flex min-h-full flex-col"
        onKeyDown={e => {
          // Un diálogo abierto desde la compra va por portal fuera de este nodo, pero sus teclas suben hasta aquí.
          if (e.key !== 'Escape' || !e.currentTarget.contains(e.target as Node)) return;
          e.stopPropagation();
          if (openSale) backToClient(); else if (pendingExit) keepEditing(); else requestExit(isEditing ? 'cancel' : 'close');
        }}
      >
        <header className="sticky top-0 z-10 border-b border-slate-200/60 bg-[#ffffff] px-4 py-3 dark:border-slate-800/85 dark:bg-[#0d0f17]">
          <div className="flex items-center gap-2">
            {openSale ? (
              <button
                type="button"
                onClick={backToClient}
                aria-label={`Volver a ${client.name}`}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <ArrowLeft size={16} />
              </button>
            ) : (
              <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-accent/10 text-sm font-bold text-accent" aria-hidden="true">
                {avatar ? <img src={avatar} alt="" className="h-full w-full object-cover" /> : client.name.charAt(0)}
              </span>
            )}
            <div className="min-w-0 flex-1">
              {openSale && <p className="truncate text-xs text-gray-500 dark:text-slate-400">{client.name}</p>}
              <h3 ref={headingRef} tabIndex={-1} className="truncate font-heading text-base font-bold text-primary outline-none dark:text-white">
                {openSale ? `Compra #${formatSaleId(openSale.numero ?? openSale.id)}` : client.name}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => requestExit('close')}
              aria-label="Cerrar el detalle"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <X size={16} />
            </button>
          </div>
        </header>

        {openSale ? (
          <SaleDetailContent
            key={openSale.id}
            selectedSale={openSale}
            layout="panel"
            // Corregir puede cambiar el total: se releen la lista y el resumen de lo comprado.
            onSaleChanged={() => setRetry(n => n + 1)}
          />
        ) : (
          <div ref={bodyRef} className="flex-1 space-y-6 p-4">
            <div className="flex flex-wrap items-center gap-2">
              {/* La agencia, solo para el superadministrador: confirma dónde está mirando. */}
              {viewer?.role === 'superadmin' && agencyName ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 dark:bg-white/10 dark:text-slate-200">
                  <Building2 size={12} aria-hidden /> {agencyName}
                </span>
              ) : null}
              <Badge variant="accent">
                Cliente{client.numero ? ` · N.º ${String(client.numero).padStart(4, '0')}` : ''}
              </Badge>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                <span className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'}`} aria-hidden />
                {active ? 'Activo' : 'Inactivo'}
              </span>
            </div>

            {isEditing ? (
              // Mientras guarda, los campos se bloquean: lo escrito ahí no iría en el guardado.
              <fieldset disabled={form.isSaving} className="min-w-0 space-y-4">
                <ClientFields form={form} documentTypes={documentTypes} disabled={form.isSaving} />
                <div>
                  <button
                    type="button"
                    onClick={() => setAvatarOpen(o => !o)}
                    aria-expanded={avatarOpen}
                    className="inline-flex items-center gap-2 rounded-lg px-2 py-1 text-sm font-semibold text-highlight hover:bg-highlight-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight"
                  >
                    <img src={form.formData.avatar || AVATARS[0]} alt="" className="h-7 w-7 rounded-full" />
                    Cambiar avatar
                    <ChevronDown size={14} aria-hidden="true" className={`transition-transform ${avatarOpen ? 'rotate-180' : ''}`} />
                  </button>
                  {avatarOpen && (
                    <div className="mt-3">
                      <AvatarPicker
                        value={form.formData.avatar || AVATARS[0]}
                        onChange={(next) => form.setFormData(prev => ({ ...prev, avatar: next }))}
                      />
                    </div>
                  )}
                </div>
              </fieldset>
            ) : (<>
            <div>
              <p className="font-heading text-2xl font-semibold tabular-nums text-primary dark:text-white">
                {activeCount === undefined ? <span className={`${SKELETON} inline-block h-7 w-32`} /> : formatCurrency(summary.salesTotal ?? 0)}
              </p>
              {activeCount !== undefined && (
                <p className="mt-0.5 text-sm text-accent">
                  {activeCount === 0 ? 'Aún no ha comprado' : `comprado en ${activeCount} ${activeCount === 1 ? 'compra' : 'compras'}`}
                  {activeCount !== 0 && salesScope === 'own' && ' en toda la agencia'}
                  {voidedCount > 0 && ` · ${voidedCount} ${voidedCount === 1 ? 'anulada' : 'anuladas'} aparte`}
                </p>
              )}
            </div>

            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
              <Field label="Tipo de documento">{documentTypeName(documentTypes, client.docTypeId, client.docType) || <Empty />}</Field>
              <Field label="Número de documento">{client.docNumber ? <span className="tabular-nums">{client.docNumber}</span> : <Empty />}</Field>
              <Field label="Teléfono">
                {client.phone
                  ? <a href={`tel:${client.phone}`} className="tabular-nums text-highlight underline-offset-2 hover:underline">{client.phone}</a>
                  : <Empty />}
              </Field>
              <Field label="Nacimiento">
                {client.birthDate
                  ? <>{formatDate(client.birthDate)}{age !== null && <span className="font-normal text-accent"> · {age} años</span>}</>
                  : <Empty />}
              </Field>
              <Field label="Correo" wide>
                {client.email
                  ? <a href={`mailto:${client.email}`} className="break-all text-highlight underline-offset-2 hover:underline">{client.email}</a>
                  : <Empty />}
              </Field>
              <Field label="Dirección" wide>{client.address || <Empty />}</Field>
              <Field label="Cliente desde" wide>{client.registrationDate ? formatDate(client.registrationDate) : <Empty />}</Field>
            </dl>

            <section aria-labelledby="client-destinations-title">
              <h4 id="client-destinations-title" className="text-xs text-accent">Destinos de preferencia</h4>
              {destinations.length ? (
                <ul className="mt-1.5 flex flex-wrap gap-1.5">
                  {destinations.map((d, i) => (
                    <li
                      key={d}
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${
                        i === 0 ? 'border-highlight/40 bg-highlight-soft text-highlight-ink' : 'border-gray-border text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {i === 0 && <MapPin size={12} aria-hidden="true" />}
                      {d}{i === 0 && <span className="font-normal"> · reciente</span>}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-0.5 text-sm"><Empty /></p>
              )}
            </section>

            {(onSave || onToggleStatus) && (
              <div className="flex flex-wrap gap-2">
                {onSave && (
                  <button
                    type="button"
                    onClick={() => onEditingChange?.(true)}
                    className="flex h-9 items-center gap-1.5 rounded-lg border border-gray-border px-3 text-sm font-semibold text-gray-700 hover:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Pencil size={14} aria-hidden="true" /> Editar
                  </button>
                )}
                {onToggleStatus && (
                  <button
                    type="button"
                    onClick={() => onToggleStatus(client)}
                    className={`flex h-9 items-center gap-1.5 rounded-lg border border-gray-border px-3 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight dark:border-slate-700 ${
                      active
                        ? 'text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40'
                        : 'text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/40'
                    }`}
                  >
                    {active ? <UserX size={14} aria-hidden="true" /> : <UserCheck size={14} aria-hidden="true" />}
                    {active ? 'Desactivar' : 'Activar'}
                  </button>
                )}
              </div>
            )}

            {salesScope !== 'none' && (
              <section aria-labelledby="client-sales-title" aria-busy={loading}>
                <h4 id="client-sales-title" className="mb-1 text-sm font-semibold text-primary dark:text-white">Compras</h4>
                {salesScope === 'own' && <p className="mb-1 text-xs text-accent">Solo ves las compras que registraste tú.</p>}
                {error ? (
                  <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                    <span className="flex items-center gap-2"><AlertCircle size={16} aria-hidden="true" /> {error}</span>
                    <button type="button" onClick={() => setRetry(n => n + 1)} className="font-bold underline underline-offset-2 hover:opacity-80">Reintentar</button>
                  </div>
                ) : loading && sales.length === 0 ? (
                  <div className="space-y-2">
                    {[0, 1, 2].map(i => <div key={i} className={`${SKELETON} h-12`} />)}
                  </div>
                ) : sales.length === 0 ? (
                  <p className="text-sm text-accent">Este cliente todavía no tiene compras.</p>
                ) : (
                  <ul className={loading ? 'opacity-60' : ''}>
                    {sales.map(s => <ClientSaleItem key={s.id} sale={s} onOpen={showSale} />)}
                  </ul>
                )}
                {!error && sales.length > 0 && meta && (
                  <Pagination
                    currentPage={page}
                    totalPages={meta.totalPages}
                    total={meta.total}
                    perPage={PER_PAGE}
                    loading={loading}
                    onPageChange={setPage}
                    // Con pocas compras hay una sola página y el paginador se ocultaba entero, el total incluido.
                    alwaysShowRange
                  />
                )}
              </section>
            )}
            </>)}
          </div>
        )}
        {isEditing && !openSale && (
          // La barra queda fija abajo: el botón de guardar se ve sin bajar.
          <div className="sticky bottom-0 z-10 border-t border-slate-200 bg-[#ffffff] px-4 py-3 dark:border-slate-800 dark:bg-[#0d0f17]">
            {pendingExit ? (
              <div role="alert" className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  {pendingExit === 'switch' ? `Hay cambios sin guardar en ${client.name}.` : 'Hay cambios sin guardar.'}
                </p>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={keepEditing}>Seguir editando</Button>
                  <Button variant="danger" size="sm" onClick={discard}>Descartar cambios</Button>
                </div>
              </div>
            ) : (
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => requestExit('cancel')} disabled={form.isSaving}>Cancelar</Button>
                <Button onClick={save} disabled={form.isSaving}>{form.isSaving ? 'Guardando...' : 'Guardar cambios'}</Button>
              </div>
            )}
          </div>
        )}
      </div>
    </RightPanel>
  );
}
