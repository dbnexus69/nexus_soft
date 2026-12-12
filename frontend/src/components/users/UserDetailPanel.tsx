import { memo, useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, Building2, ChevronRight, Pencil, X } from 'lucide-react';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Pagination } from '../ui/Pagination';
import { SKELETON } from '../ui/Skeleton';
import { RightPanel } from '../layout/RightPanel';
import { SaleDetailContent } from '../sales/SaleDetailContent';
import { documentTypeName, formatCurrency, formatDate, formatSaleId } from '../../utils/formatters';
import { saleStatusLabel } from '../../utils/saleStatus';
import * as api from '../../api';
import { useAuth } from '../../context/AuthContext';
import { usePermissions } from '../../context/PermissionsContext';
import { User, Sale } from '../../types';
import { useUserForm, UserFields, type DocumentType } from './UserForm';

interface UserDetailPanelProps {
  isOpen: boolean;
  onClose: () => void;
  user: User | null;
  /** Guarda la edición del usuario. Sin él no hay botón «Editar»: quien no puede editar no lo ve. */
  onSave?: (updates: Partial<User>) => Promise<void>;
  /** Si el panel muestra el formulario en vez de la ficha. Lo lleva `Users.tsx`: el lápiz de la tabla abre aquí. */
  editing?: boolean;
  onEditingChange?: (editing: boolean) => void;
  /** Avisa si hay cambios sin guardar: `useUserPanel` no cambia de usuario sin preguntar. */
  onDirtyChange?: (dirty: boolean) => void;
  /** Se pidió abrir a otro usuario con cambios sin guardar: el panel pregunta y responde con `onSwitchResolved`. */
  switchRequested?: boolean;
  onSwitchResolved?: (proceed: boolean) => void;
  /** Un guardado de una edición que ya se dejó falló: no hay formulario donde pintarlo. */
  onBackgroundSaveError?: (message: string) => void;
  documentTypes?: DocumentType[];
  existingUsers?: User[];
}

const PER_PAGE = 5;

const ROLE_LABELS: Record<string, string> = {
  superadmin: 'Superadministrador',
  admin: 'Administrador',
  asesor: 'Asesor',
  freelancer: 'Freelancer',
};

/** Un hueco vacío dice "no hay dato" mejor que la palabra "N/A". */
const Empty = () => <span className="text-slate-500 dark:text-slate-600">—</span>;

const Field = memo(function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-accent">{label}</dt>
      <dd className="truncate text-sm font-semibold text-primary dark:text-white">{children}</dd>
    </div>
  );
});

/** Una venta del usuario, en dos líneas para que quepa en el panel. Pulsarla abre su detalle. */
const SaleItem = memo(function SaleItem({ sale, onOpen }: { sale: Sale; onOpen: (sale: Sale, trigger: HTMLElement) => void }) {
  const voided = sale.status === 'anulado';
  const number = formatSaleId(sale.numero ?? sale.id);
  return (
    <li>
      <button
        type="button"
        onClick={e => onOpen(sale, e.currentTarget)}
        aria-label={`Ver la venta #${number} de ${sale.clientName || 'cliente sin nombre'}`}
        className="flex w-full items-center gap-3 border-t border-slate-200 px-1 py-2.5 text-left transition-colors hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-highlight dark:border-slate-800 dark:hover:bg-slate-800/50"
      >
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">#{number}</span>
            <span className="truncate text-sm font-medium text-primary dark:text-white">{sale.clientName || 'Cliente sin nombre'}</span>
          </span>
          <span className="mt-0.5 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            {formatDate(sale.date)}
            <Badge variant={sale.status}>{saleStatusLabel(sale.status)}</Badge>
          </span>
        </span>
        <span className={`shrink-0 text-sm font-semibold tabular-nums ${voided ? 'text-slate-400 line-through dark:text-slate-500' : 'text-primary dark:text-white'}`}>
          {formatCurrency(sale.total)}
        </span>
        <ChevronRight size={14} aria-hidden="true" className="shrink-0 text-slate-400" />
      </button>
    </li>
  );
});

/**
 * El detalle de un usuario interno en el panel derecho, con un desglose de dos niveles: la ficha
 * del usuario (quién es y qué ha vendido) y, al pulsar una de sus ventas, el detalle de esa venta
 * en el mismo panel, con «Volver». Antes era un diálogo que abría otro encima.
 *
 * - El resumen (`GET /users/:id`) no cuenta las anuladas y la lista sí las trae: el resumen dice
 *   aparte cuántas hay, para que las dos cifras cuadren.
 * - Las ventas salen solo con alcance de ver todas: con «las suyas», `GET /sales` filtra por quien
 *   mira y no por este usuario.
 * - Escape vuelve de la venta al usuario, y del usuario cierra; el foco vuelve a quien abrió.
 * - «Editar» convierte la ficha en el formulario en el mismo panel (2026-11-27), con la barra de guardar fija abajo.
 *   Salir con cambios sin guardar (Cancelar, Escape, cerrar o abrir a otro usuario) pregunta antes de descartarlos.
 */
export default function UserDetailPanel({
  isOpen, onClose, user, onSave, editing = false, onEditingChange, onDirtyChange, switchRequested = false, onSwitchResolved,
  onBackgroundSaveError,
  documentTypes = [], existingUsers = [],
}: UserDetailPanelProps) {
  const { user: viewer } = useAuth();
  const { scopeOf } = usePermissions();
  const isSuperadmin = viewer?.role === 'superadmin';
  const canListSales = scopeOf('sales', 'view') === 'all';

  const [sales, setSales] = useState<Sale[]>([]);
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState({ total: 0, totalPages: 0 });
  const [summary, setSummary] = useState<{ salesCount?: number; salesTotal?: number }>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [openSale, setOpenSale] = useState<Sale | null>(null);
  const request = useRef(0);
  const headingRef = useRef<HTMLHeadingElement>(null);
  // Quién abrió el panel (el botón de la lista de usuarios) y qué venta se abrió, para devolverles el foco.
  const opener = useRef<HTMLElement | null>(null);
  const saleTrigger = useRef<HTMLElement | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  // Editar es un modo del mismo panel (2026-11-27), no un diálogo encima. El formulario se rehace al entrar.
  const isEditing = editing && Boolean(onSave);
  const form = useUserForm({
    user, documentTypes, existingUsers, onSave: onSave ?? (async () => {}), resetKey: isEditing,
    // Un guardado de una edición que ya se dejó (se salió o se abrió a otro usuario) y falló: no hay formulario donde
    // pintarlo, así que se avisa aparte.
    onStaleError: (message) => onBackgroundSaveError?.(`No se guardaron los cambios de ${user?.name ?? 'el usuario'}. ${message}`),
  });
  // Salir con cambios sin guardar pregunta antes: `cancel` vuelve a la ficha, `close` cierra el panel y `switch` abre
  // a otro usuario (lo pide `useUserPanel`).
  const [pendingExit, setPendingExit] = useState<null | 'cancel' | 'close' | 'switch'>(null);
  // Mientras guarda no cuenta como cambio pendiente (los campos están bloqueados): salir o abrir a otro usuario no
  // pregunta y el guardado sigue su curso. Si termina cuando ya se dejó esta edición, `submit` devuelve `false` y no
  // toca el modo de edición, que es compartido: cerraría la edición siguiente.
  const hasUnsavedChanges = isEditing && form.isDirty && !form.isSaving;
  useEffect(() => { onDirtyChange?.(hasUnsavedChanges); }, [hasUnsavedChanges]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (switchRequested) setPendingExit('switch'); }, [switchRequested]);
  useEffect(() => {
    setPendingExit(null);
    if (!isEditing) return;
    const frame = requestAnimationFrame(() => bodyRef.current?.querySelector<HTMLElement>('input, select')?.focus());
    return () => cancelAnimationFrame(frame);
  }, [isEditing]);

  // Cada usuario monta su propio panel (`key` en `Users.tsx`): sus ventas, página y resumen nunca pasan al
  // siguiente, ni durante el fotograma que tarda en cargar. Aquí solo se recuerda quién lo abrió.
  useEffect(() => {
    if (isOpen) opener.current = (document.activeElement as HTMLElement) ?? null;
    else setOpenSale(null);
  }, [isOpen]);

  // El foco va al título del nivel que se muestra (un fotograma después: el panel se hace visible en el mismo render).
  // Si abre ya editando (el lápiz de la tabla), el foco es del primer campo, que pone el efecto de editar.
  useEffect(() => {
    if (!isOpen || (isEditing && !openSale)) return;
    const frame = requestAnimationFrame(() => headingRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [isOpen, user?.id, openSale?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!isOpen || !user || !canListSales) { setSales([]); return; }
    const current = ++request.current;
    setLoading(true);
    setError(null);
    Promise.all([
      api.listSales({ asesorId: user.id, page, perPage: PER_PAGE, sortOrder: 'desc' }),
      // El resumen es del usuario entero: se pide con la primera página, o al reintentar o tras corregir una venta.
      page === 1 || retry > 0 ? api.getUser(user.id) : Promise.resolve(null),
    ])
      .then(([list, detail]: any[]) => {
        if (current !== request.current) return;
        setSales(list?.data || []);
        if (list?.meta) setMeta({ total: list.meta.total, totalPages: list.meta.totalPages });
        if (detail) setSummary({ salesCount: detail.salesCount, salesTotal: detail.salesTotal });
      })
      .catch((err: any) => {
        if (current !== request.current) return;
        setSales([]);
        setError(err?.response?.data?.error?.message || 'No se pudieron cargar las ventas de este usuario.');
      })
      .finally(() => { if (current === request.current) setLoading(false); });
  }, [isOpen, user?.id, page, retry, canListSales]);

  const close = () => {
    onClose();
    requestAnimationFrame(() => opener.current?.focus());
  };
  const finishEditing = () => {
    onEditingChange?.(false);
    requestAnimationFrame(() => headingRef.current?.focus());
  };
  // Una solicitud de abrir a otro usuario se responde siempre: si se sigue editando o se descarta por otra salida (la X
  // mientras se preguntaba), queda rechazada. Si no, `useUserPanel` la guardaba y la siguiente vez no volvía a preguntar.
  const dropSwitchRequest = () => { if (switchRequested) onSwitchResolved?.(false); };
  const requestExit = (kind: 'cancel' | 'close') => {
    if (hasUnsavedChanges) { setPendingExit(kind); return; }
    setPendingExit(null);
    if (kind === 'close') close(); else finishEditing();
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
  const backToUser = () => {
    const trigger = saleTrigger.current;
    setOpenSale(null);
    requestAnimationFrame(() => (trigger?.isConnected ? trigger : headingRef.current)?.focus());
  };

  if (!user) return null;

  // El resumen no cuenta las anuladas; la lista sí. La diferencia son las anuladas.
  const activeCount = summary.salesCount;
  const voidedCount = activeCount !== undefined ? Math.max(meta.total - activeCount, 0) : 0;
  const active = user.status === 'active';

  return (
    <RightPanel open={isOpen} label={openSale ? `Venta de ${user.name}` : isEditing ? `Editar a ${user.name}` : `Detalle de ${user.name}`}>
      <div
        className="relative flex min-h-full flex-col"
        onKeyDown={e => {
          // Un diálogo abierto desde el panel (corregir un servicio) va por portal fuera de este nodo, pero
          // sus teclas suben por el árbol de React hasta aquí: su Escape no debe cerrar la venta ni el borrador.
          if (e.key !== 'Escape' || !e.currentTarget.contains(e.target as Node)) return;
          e.stopPropagation();
          if (openSale) backToUser(); else if (pendingExit) keepEditing(); else requestExit(isEditing ? 'cancel' : 'close');
        }}
      >
        <header className="sticky top-0 z-10 border-b border-slate-200/60 bg-[#ffffff] px-4 py-3 dark:border-slate-800/85 dark:bg-[#0d0f17]">
          <div className="flex items-center gap-2">
            {openSale && (
              <button
                type="button"
                onClick={backToUser}
                aria-label={`Volver a ${user.name}`}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <ArrowLeft size={16} />
              </button>
            )}
            <div className="min-w-0 flex-1">
              {openSale && <p className="truncate text-xs text-gray-500 dark:text-slate-400">{user.name}</p>}
              <h3 ref={headingRef} tabIndex={-1} className="truncate font-heading text-base font-bold text-primary outline-none dark:text-white">
                {openSale ? `Venta #${formatSaleId(openSale.numero ?? openSale.id)}` : user.name}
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
          // `key`: con cada venta el detalle empieza de cero.
          <SaleDetailContent
            key={openSale.id}
            selectedSale={openSale}
            layout="panel"
            // Corregir puede cambiar el total: se releen la lista y el resumen de lo vendido.
            onSaleChanged={() => setRetry(n => n + 1)}
          />
        ) : (
          <div ref={bodyRef} className="flex-1 space-y-6 p-4">
            <div className="flex flex-wrap items-center gap-2">
              {/* La agencia del usuario, solo para el superadministrador: confirma dónde está mirando. */}
              {isSuperadmin && user.empresaNombre ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 dark:bg-white/10 dark:text-slate-200">
                  <Building2 size={12} aria-hidden />
                  {user.empresaNombre}
                </span>
              ) : null}
              <Badge variant="accent">{ROLE_LABELS[user.role] || user.role}</Badge>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                <span className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'}`} aria-hidden />
                {active ? 'Activo' : 'Inactivo'}
              </span>
            </div>

            {isEditing ? (
              <UserFields form={form} user={user} documentTypes={documentTypes} />
            ) : (<>
            {canListSales && (
              <div>
                <p className="font-heading text-2xl font-semibold tabular-nums text-primary dark:text-white">
                  {activeCount === undefined ? <span className={`${SKELETON} inline-block h-7 w-32`} /> : formatCurrency(summary.salesTotal ?? 0)}
                </p>
                {activeCount !== undefined && (
                  <p className="mt-0.5 text-sm text-accent">
                    vendido en {activeCount} {activeCount === 1 ? 'venta' : 'ventas'}
                    {voidedCount > 0 && ` · ${voidedCount} ${voidedCount === 1 ? 'anulada' : 'anuladas'} aparte`}
                  </p>
                )}
              </div>
            )}

            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
              {/* Tipo y número por separado, como en el panel de un deudor: juntos el número se pierde en el nombre del tipo. */}
              <Field label="Tipo de documento">{documentTypeName(documentTypes, user.docTypeId, user.docType) || <Empty />}</Field>
              <Field label="Número de documento">
                {user.docNumber ? <span className="tabular-nums">{user.docNumber}</span> : <Empty />}
              </Field>
              <Field label="Teléfono">
                {user.phone ? <span className="tabular-nums">{user.phone}</span> : <Empty />}
              </Field>
              <Field label="Nacimiento">
                {user.birthDate ? formatDate(user.birthDate) : <Empty />}
              </Field>
              <div className="col-span-2 min-w-0">
                <dt className="text-xs text-accent">Correo</dt>
                <dd className="break-all text-sm font-semibold text-primary dark:text-white">{user.email || <Empty />}</dd>
              </div>
            </dl>

            {onSave && (
              <button
                type="button"
                onClick={() => onEditingChange?.(true)}
                className="flex h-9 items-center gap-1.5 rounded-lg border border-gray-border px-3 text-sm font-semibold text-gray-700 hover:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Pencil size={14} aria-hidden="true" /> Editar
              </button>
            )}

            {canListSales && (
              <section aria-labelledby="user-sales-title">
                <h4 id="user-sales-title" className="mb-1 text-sm font-semibold text-primary dark:text-white">Ventas</h4>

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
                  <p className="text-sm text-accent">Este usuario todavía no ha registrado ninguna venta.</p>
                ) : (
                  <ul className={loading ? 'opacity-60' : ''}>
                    {sales.map(s => <SaleItem key={s.id} sale={s} onOpen={showSale} />)}
                  </ul>
                )}

                {!error && (
                  <Pagination
                    currentPage={page}
                    totalPages={meta.totalPages}
                    total={meta.total}
                    perPage={PER_PAGE}
                    loading={loading}
                    onPageChange={setPage}
                    // Con pocas ventas hay una sola página y el paginador se ocultaba entero, el total incluido.
                    alwaysShowRange
                  />
                )}
              </section>
            )}
            </>)}
          </div>
        )}

        {isEditing && !openSale && (
          // La barra queda fija abajo: el botón de guardar se ve sin bajar, aunque el formulario sea largo.
          <div className="sticky bottom-0 z-10 border-t border-slate-200 bg-[#ffffff] px-4 py-3 dark:border-slate-800 dark:bg-[#0d0f17]">
            {pendingExit ? (
              <div role="alert" className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  {pendingExit === 'switch' ? `Hay cambios sin guardar en ${user.name}.` : 'Hay cambios sin guardar.'}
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
