import { memo, useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, ChevronRight, Pencil, UserCheck, UserX, X } from 'lucide-react';
import { Badge } from '../ui/Badge';
import { Pagination } from '../ui/Pagination';
import { SKELETON } from '../ui/Skeleton';
import { RightPanel } from '../layout/RightPanel';
import { SaleDetailContent } from '../sales/SaleDetailContent';
import { documentTypeName, formatCurrency, formatDate, formatSaleId } from '../../utils/formatters';
import { saleStatusLabel } from '../../utils/saleStatus';
import { listSales } from '../../api/sales';
import { usePermissions } from '../../context/PermissionsContext';
import { useData } from '../../context/DataContext';
import { Responsable, Sale } from '../../types';

interface DebtorDetailPanelProps {
  isOpen: boolean;
  onClose: () => void;
  responsable: Responsable | null;
  /** Sin ellos no hay botones: quien no puede editar a este deudor no los ve (`puedeEditar` de la página). */
  onEdit?: (responsable: Responsable) => void;
  onToggleStatus?: (responsable: Responsable) => void;
  /** Relee al deudor (su deuda) desde el servidor: al abrir el panel y cuando una corrección cambia una de sus ventas. */
  onRefresh?: () => void;
}

const PER_PAGE = 5;

/** Un hueco vacío dice "no hay dato" mejor que una palabra. */
const Empty = () => <span className="font-normal text-slate-500 dark:text-slate-500">Sin registrar</span>;

function Field({ label, children, wide = false }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={`min-w-0 ${wide ? 'col-span-2' : ''}`}>
      <dt className="text-xs text-accent">{label}</dt>
      <dd className="break-words text-sm font-semibold text-primary dark:text-white">{children}</dd>
    </div>
  );
}

/** Lo que falta por cobrar de una venta: solo las de crédito o abonadas deben algo. */
const pendingOf = (sale: Sale) =>
  sale.status === 'credito' || sale.status === 'abonado' ? Math.max((sale.total || 0) - (sale.creditPaidAmount || 0), 0) : 0;

/** Una venta a cargo del deudor, en dos líneas, con lo que aún debe en ella. Pulsarla abre su detalle. */
const DebtorSaleItem = memo(function DebtorSaleItem({ sale, onOpen }: { sale: Sale; onOpen: (sale: Sale, trigger: HTMLElement) => void }) {
  const voided = sale.status === 'anulado';
  const number = formatSaleId(sale.numero ?? sale.id);
  const pending = pendingOf(sale);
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
 * El detalle de un deudor en el panel derecho (antes un diálogo, `DebtorDetailModal`), con el mismo
 * desglose de dos niveles que el de un usuario: la ficha del deudor y, al pulsar una de sus ventas, el
 * detalle de esa venta en el mismo panel, con «Volver».
 *
 * - La deuda es la del servidor (`deudaTotal`), nunca la suma de la página de ventas cargada. Se relee al abrir
 *   (`onRefresh`): la de la lista es la de cuando se entró a la página. Corregir una venta desde aquí puede cambiar
 *   su total, así que también relee la deuda y la lista de ventas.
 * - Con deuda no se puede desactivar (el servidor lo rechaza): el botón lo dice en vez de fallar al confirmar.
 * - Las ventas salen de `GET /sales?responsableId=`, con el alcance de quien mira: con «las suyas» solo
 *   ve las que registró, y se dice.
 * - Escape vuelve de la venta al deudor, y del deudor cierra; el foco vuelve a quien abrió.
 * - Ya no lista vuelos: se buscaban por el nombre del deudor (`listFlights({ search })`), que traía vuelos
 *   de cualquiera con un nombre parecido y no los de sus ventas. Los de cada venta se ven al abrirla.
 */
export default function DebtorDetailPanel({ isOpen, onClose, responsable, onEdit, onToggleStatus, onRefresh }: DebtorDetailPanelProps) {
  const { scopeOf } = usePermissions();
  const { data } = useData();
  const salesScope = scopeOf('sales', 'view');

  const [sales, setSales] = useState<Sale[]>([]);
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState<{ total: number; totalPages: number } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [openSale, setOpenSale] = useState<Sale | null>(null);
  const request = useRef(0);
  const headingRef = useRef<HTMLHeadingElement>(null);
  // Quién abrió el panel (el botón de la tabla) y qué venta se abrió, para devolverles el foco.
  const opener = useRef<HTMLElement | null>(null);
  const saleTrigger = useRef<HTMLElement | null>(null);

  // Cada deudor monta su propio panel (`key` en la página): sus ventas y su página no pasan al siguiente.
  useEffect(() => {
    if (isOpen) opener.current = (document.activeElement as HTMLElement) ?? null;
    else setOpenSale(null);
  }, [isOpen]);

  // La deuda de la lista es la de cuando se entró a la página: al abrir el panel se relee.
  useEffect(() => {
    if (isOpen && responsable?.id) onRefresh?.();
  }, [isOpen, responsable?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // El foco va al título del nivel que se muestra (un fotograma después: el panel se hace visible en el mismo render).
  useEffect(() => {
    if (!isOpen) return;
    const frame = requestAnimationFrame(() => headingRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [isOpen, responsable?.id, openSale?.id]);

  useEffect(() => {
    if (!isOpen || !responsable || salesScope === 'none') { setSales([]); return; }
    const current = ++request.current;
    setLoading(true);
    setError(null);
    listSales({ responsableId: responsable.id, page, perPage: PER_PAGE, sortOrder: 'desc', sortBy: 'creadoAt' })
      .then((res: any) => {
        if (current !== request.current) return;
        setSales(res?.data || []);
        setMeta({ total: res?.meta?.total || 0, totalPages: res?.meta?.totalPages || 0 });
      })
      .catch((err: any) => {
        if (current !== request.current) return;
        setSales([]);
        setError(err?.response?.data?.error?.message || 'No se pudieron cargar las ventas de este deudor.');
      })
      .finally(() => { if (current === request.current) setLoading(false); });
  }, [isOpen, responsable?.id, page, retry, salesScope]);

  const close = () => {
    onClose();
    requestAnimationFrame(() => opener.current?.focus());
  };
  const showSale = (sale: Sale, trigger: HTMLElement) => { saleTrigger.current = trigger; setOpenSale(sale); };
  const backToDebtor = () => {
    const trigger = saleTrigger.current;
    setOpenSale(null);
    requestAnimationFrame(() => (trigger?.isConnected ? trigger : headingRef.current)?.focus());
  };

  if (!responsable) return null;

  const active = responsable.status === 'active';
  const debt = responsable.deudaTotal || 0;
  // El servidor no desactiva a quien debe (`comprobarSinDeuda`): se avisa antes de que falle.
  const blockedByDebt = active && debt > 0;

  return (
    <RightPanel open={isOpen} label={openSale ? `Venta a cargo de ${responsable.name}` : `Detalle de ${responsable.name}`}>
      <div
        className="relative flex min-h-full flex-col"
        onKeyDown={e => {
          // Un diálogo abierto desde la venta va por portal fuera de este nodo, pero sus teclas suben por el árbol
          // de React hasta aquí: su Escape no debe cerrar la venta ni el panel.
          if (e.key !== 'Escape' || !e.currentTarget.contains(e.target as Node)) return;
          e.stopPropagation();
          if (openSale) backToDebtor(); else close();
        }}
      >
        <header className="sticky top-0 z-10 border-b border-slate-200/60 bg-[#ffffff] px-4 py-3 dark:border-slate-800/85 dark:bg-[#0d0f17]">
          <div className="flex items-center gap-2">
            {openSale && (
              <button
                type="button"
                onClick={backToDebtor}
                aria-label={`Volver a ${responsable.name}`}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <ArrowLeft size={16} />
              </button>
            )}
            <div className="min-w-0 flex-1">
              {openSale && <p className="truncate text-xs text-gray-500 dark:text-slate-400">{responsable.name}</p>}
              <h3 ref={headingRef} tabIndex={-1} className="truncate font-heading text-base font-bold text-primary outline-none dark:text-white">
                {openSale ? `Venta #${formatSaleId(openSale.numero ?? openSale.id)}` : responsable.name}
              </h3>
            </div>
            <button
              type="button"
              onClick={close}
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
            onSaleChanged={() => { onRefresh?.(); setRetry(n => n + 1); }}
          />
        ) : (
          <div className="flex-1 space-y-6 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="accent">
                Deudor{responsable.numero ? ` · N.º ${String(responsable.numero).padStart(4, '0')}` : ''}
              </Badge>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                <span className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'}`} aria-hidden />
                {active ? 'Activo' : 'Inactivo'}
              </span>
            </div>

            <div>
              <p className={`font-heading text-2xl font-semibold tabular-nums ${debt > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-primary dark:text-white'}`}>
                {formatCurrency(debt)}
              </p>
              <p className="mt-0.5 text-sm text-accent">
                {/* Sin el número de ventas: la lista de abajo cuenta también las anuladas y la deuda no. */}
                {debt > 0 ? 'pendiente en ventas a crédito o abonadas' : 'Al día'}
              </p>
            </div>

            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
              {/* Tipo y número por separado: juntos («Cédula de Ciudadanía 1046131») el número se pierde en el nombre del tipo. */}
              <Field label="Tipo de documento">{documentTypeName(data.config.documentTypes, responsable.docTypeId, responsable.docType) || <Empty />}</Field>
              <Field label="Número de documento">{responsable.docNumber ? <span className="tabular-nums">{responsable.docNumber}</span> : <Empty />}</Field>
              <Field label="Teléfono">
                {responsable.phone
                  ? <a href={`tel:${responsable.phone}`} className="tabular-nums text-highlight underline-offset-2 hover:underline">{responsable.phone}</a>
                  : <Empty />}
              </Field>
              <Field label="Registrado el">{responsable.creadoAt ? formatDate(responsable.creadoAt) : <Empty />}</Field>
              <Field label="Correo" wide>
                {responsable.email
                  ? <a href={`mailto:${responsable.email}`} className="break-all text-highlight underline-offset-2 hover:underline">{responsable.email}</a>
                  : <Empty />}
              </Field>
            </dl>

            {(onEdit || onToggleStatus) && (
              <div className="flex flex-wrap gap-2">
                {onEdit && (
                  <button
                    type="button"
                    onClick={() => onEdit(responsable)}
                    className="flex h-9 items-center gap-1.5 rounded-lg border border-gray-border px-3 text-sm font-semibold text-gray-700 hover:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <Pencil size={14} aria-hidden="true" /> Editar
                  </button>
                )}
                {onToggleStatus && (
                  <button
                    type="button"
                    onClick={() => onToggleStatus(responsable)}
                    disabled={blockedByDebt}
                    aria-describedby={blockedByDebt ? 'debtor-toggle-reason' : undefined}
                    className={`flex h-9 items-center gap-1.5 rounded-lg border border-gray-border px-3 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-700 ${
                      active
                        ? 'text-red-600 enabled:hover:bg-red-50 dark:text-red-400 dark:enabled:hover:bg-red-950/40'
                        : 'text-emerald-700 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/40'
                    }`}
                  >
                    {active ? <UserX size={14} aria-hidden="true" /> : <UserCheck size={14} aria-hidden="true" />}
                    {active ? 'Desactivar' : 'Activar'}
                  </button>
                )}
                {onToggleStatus && blockedByDebt && (
                  <p id="debtor-toggle-reason" className="basis-full text-xs text-accent">No se puede desactivar mientras tenga deuda pendiente.</p>
                )}
              </div>
            )}

            {salesScope !== 'none' && (
              <section aria-labelledby="debtor-sales-title" aria-busy={loading}>
                <h4 id="debtor-sales-title" className="mb-1 text-sm font-semibold text-primary dark:text-white">Ventas a su cargo</h4>
                {salesScope === 'own' && (
                  <p className="mb-1 text-xs text-accent">Solo ves las ventas que registraste tú.</p>
                )}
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
                  <p className="text-sm text-accent">Aún no tiene ventas a su cargo. Aparecerán aquí cuando se le asigne como deudor en una venta.</p>
                ) : (
                  <ul className={loading ? 'opacity-60' : ''}>
                    {sales.map(s => <DebtorSaleItem key={s.id} sale={s} onOpen={showSale} />)}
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
                    // Con pocas ventas hay una sola página y el paginador se ocultaba entero, el total incluido.
                    alwaysShowRange
                  />
                )}
              </section>
            )}
          </div>
        )}
      </div>
    </RightPanel>
  );
}
