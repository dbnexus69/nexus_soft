import { memo, useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, Check, ChevronRight, Copy, Pencil, X } from 'lucide-react';
import { Button } from '../ui/Button';
import { Pagination } from '../ui/Pagination';
import { SKELETON } from '../ui/Skeleton';
import { RightPanel } from '../layout/RightPanel';
import { SaleDetailContent } from '../sales/SaleDetailContent';
import { documentTypeName, formatCurrency, formatDate, formatSaleId } from '../../utils/formatters';
import * as api from '../../api';
import { useData } from '../../context/DataContext';
import { usePermissions } from '../../context/PermissionsContext';
import type { CommissionAgent, CommissionSettlement, Sale } from '../../types';
import { MinimumProgress } from './AgentCard';
import { AgentFields, useAgentForm } from './AgentForm';
import { apiMessage, canWithdraw, paymentMinimum } from './commissionRules';

interface AgentDetailPanelProps {
  isOpen: boolean;
  onClose: () => void;
  agent: CommissionAgent | null;
  /** Guarda la edición del comisionista. Sin él no hay botón «Editar»: quien no puede editar no lo ve. */
  onSave?: (changes: Record<string, unknown>) => Promise<void>;
  /** Si el panel muestra el formulario en vez de la ficha. Lo lleva la página (`useDetailPanel`): «Editar» de la tarjeta abre aquí. */
  editing?: boolean;
  onEditingChange?: (editing: boolean) => void;
  /** Avisa si hay cambios sin guardar: `useDetailPanel` no cambia de comisionista sin preguntar. */
  onDirtyChange?: (dirty: boolean) => void;
  /** Se pidió abrir a otro comisionista con cambios sin guardar: el panel pregunta y responde con `onSwitchResolved`. */
  switchRequested?: boolean;
  onSwitchResolved?: (proceed: boolean) => void;
  /** Un guardado de una edición que ya se dejó falló: no hay formulario donde pintarlo. */
  onBackgroundSaveError?: (message: string) => void;
  /** Los comisionistas cargados, para avisar de un documento repetido antes de enviar. */
  knownAgents?: CommissionAgent[];
  /**
   * Abre la liquidación (la `SettleModal` de la página). Solo se ofrece cuando ya llegó a su mínimo; sin él no hay
   * «Liquidar»: liquidar es `commissions.create`.
   */
  onSettle?: (agent: CommissionAgent) => void;
  /** Sube cuando se le liquida (sus ventas cambian de estado y aparece un pago) o cuando su acumulado cambió al liquidar. */
  refreshKey?: number;
}

const PER_PAGE = 5;

type Page<T> = { data?: T[]; meta?: { total: number; totalPages: number } };

/**
 * Una lista paginada del comisionista (sus ventas, sus pagos): página, carga, error con reintento y descarte de las
 * respuestas de una página anterior. El panel se monta por comisionista (`key` en la página), así que `load` no cambia.
 */
function usePagedList<T>(enabled: boolean, load: (page: number) => Promise<Page<T>>, fallbackError: string, reloadKey: number) {
  const [page, setPage] = useState(1);
  const [items, setItems] = useState<T[]>([]);
  const [meta, setMeta] = useState({ total: 0, totalPages: 0 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const request = useRef(0);

  useEffect(() => {
    if (!enabled) return;
    const current = ++request.current;
    setLoading(true);
    setError(null);
    load(page)
      .then(res => {
        if (current !== request.current) return;
        setItems(res?.data || []);
        if (res?.meta) setMeta({ total: res.meta.total, totalPages: res.meta.totalPages });
      })
      .catch(err => {
        if (current !== request.current) return;
        setItems([]);
        setError(apiMessage(err, fallbackError));
      })
      .finally(() => { if (current === request.current) setLoading(false); });
  }, [enabled, page, retry, reloadKey]); // eslint-disable-line react-hooks/exhaustive-deps

  return { items, meta, page, setPage, loading, error, retry: () => setRetry(n => n + 1) };
}

/** Un hueco vacío dice "no hay dato" mejor que la palabra "N/A". */
const Empty = () => <span className="text-slate-500 dark:text-slate-600">—</span>;

function Field({ label, children, wide = false }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={`min-w-0 ${wide ? 'col-span-2' : ''}`}>
      <dt className="text-xs text-accent">{label}</dt>
      <dd className={`${wide ? 'break-all' : 'truncate'} text-sm font-semibold text-primary dark:text-white`}>{children}</dd>
    </div>
  );
}

/**
 * El estado de la comisión en esa venta. Liquidada va primero: anular una venta ya liquidada no revierte su comisión
 * (`sales.service.js::voidSale`), se pagó y su liquidación sigue cuadrando. Solo una anulada sin pagar no se le debe.
 */
function commissionState(sale: Sale): { label: string; className: string } {
  if (sale.isSettled) return { label: 'Liquidada', className: 'bg-green-50 text-green-700 dark:bg-green-950/40 dark:text-green-300' };
  if (sale.status === 'anulado') return { label: 'Anulada', className: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400' };
  return { label: 'Pendiente', className: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300' };
}

/** Una venta con comisión del comisionista, en dos líneas, con su comisión neta. Pulsarla abre su detalle. */
const SaleItem = memo(function SaleItem({ sale, onOpen }: { sale: Sale; onOpen: (sale: Sale, trigger: HTMLElement) => void }) {
  const voidedSale = sale.status === 'anulado';
  // Tachada solo la comisión que ya no se pagará; una anulada después de liquidarse se pagó.
  const voided = voidedSale && !sale.isSettled;
  const number = formatSaleId(sale.numero ?? sale.id);
  const state = commissionState(sale);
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
            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${state.className}`}>{state.label}</span>
            {voidedSale && sale.isSettled && <span>venta anulada</span>}
          </span>
        </span>
        <span className={`shrink-0 text-sm font-semibold tabular-nums ${voided ? 'text-slate-400 line-through dark:text-slate-500' : 'text-primary dark:text-white'}`}>
          {formatCurrency(sale.commissionAgentNetPayment || 0)}
        </span>
        <ChevronRight size={14} aria-hidden="true" className="shrink-0 text-slate-400" />
      </button>
    </li>
  );
});

/** Un pago hecho al comisionista: cuándo, de qué medio de la agencia salió y cuántas ventas cubrió. */
const SettlementItem = memo(function SettlementItem({ settlement }: { settlement: CommissionSettlement }) {
  const count = settlement.salesIds?.length || 0;
  const details = [
    settlement.paymentSource,
    count ? `${count} ${count === 1 ? 'venta' : 'ventas'}` : null,
    settlement.reference ? `Ref. ${settlement.reference}` : null,
  ].filter(Boolean).join(' · ');
  return (
    <li className="flex items-center gap-3 border-t border-slate-200 px-1 py-2.5 dark:border-slate-800">
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-primary dark:text-white">{formatDate(settlement.date)}</span>
        {details && <span className="mt-0.5 block truncate text-xs text-slate-500 dark:text-slate-400">{details}</span>}
      </span>
      <span className="shrink-0 text-sm font-semibold tabular-nums text-primary dark:text-white">{formatCurrency(settlement.amount)}</span>
    </li>
  );
});

function ListError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
      <span className="flex items-center gap-2"><AlertCircle size={16} aria-hidden="true" /> {message}</span>
      <button type="button" onClick={onRetry} className="font-bold underline underline-offset-2 hover:opacity-80">Reintentar</button>
    </div>
  );
}

/**
 * El detalle de un comisionista en el panel derecho (2026-11-29; reemplaza a `AgentDetailsModal`), con el mismo
 * desglose de dos niveles que el de un usuario: la ficha (cuánto se le debe, quién es, dónde se le paga, sus ventas y
 * sus pagos) y, al pulsar una venta, su detalle en el mismo panel con «Volver».
 *
 * - La cifra principal es el acumulado por liquidar, con la barra hacia su mínimo de la tarjeta y «Liquidar» al lado
 *   cuando ya llegó.
 * - Las ventas salen de `GET /sales?commissionAgentId=`. Con alcance de ventas «propias» el servidor solo devuelve las
 *   que registró quien mira, y el panel lo dice; sin ver ventas no hay lista.
 * - Los pagos salen de `GET /commissions/settlements?agentId=`.
 * - Escape vuelve de la venta a la ficha, y de la ficha cierra; el foco vuelve a quien abrió.
 * - «Editar» convierte la ficha en el formulario en el mismo panel (2026-11-29, como un usuario o un deudor), con la
 *   barra de guardar fija abajo. Salir con cambios sin guardar (Cancelar, Escape, cerrar o abrir a otro comisionista)
 *   pregunta antes de descartarlos. Registrar uno nuevo sigue en `AgentFormModal`, con los mismos campos (`AgentForm`).
 */
export default function AgentDetailPanel({
  isOpen, onClose, agent, onSettle, refreshKey = 0,
  onSave, editing = false, onEditingChange, onDirtyChange, switchRequested = false, onSwitchResolved, onBackgroundSaveError,
  knownAgents = [],
}: AgentDetailPanelProps) {
  const { data } = useData();
  const { scopeOf } = usePermissions();
  const salesScope = scopeOf('sales', 'view');
  const canListSales = salesScope !== 'none';

  const sales = usePagedList<Sale>(
    isOpen && Boolean(agent) && canListSales,
    page => api.listSales({ commissionAgentId: agent!.id, page, perPage: PER_PAGE, sortOrder: 'desc' }),
    'No se pudieron cargar las ventas de este comisionista.',
    refreshKey,
  );
  const settlements = usePagedList<CommissionSettlement>(
    isOpen && Boolean(agent),
    page => api.listSettlements({ agentId: agent!.id, page, perPage: PER_PAGE }),
    'No se pudieron cargar los pagos de este comisionista.',
    refreshKey,
  );

  const [openSale, setOpenSale] = useState<Sale | null>(null);
  const [copied, setCopied] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  // Editar es un modo del mismo panel, no un diálogo encima. El formulario se rehace al entrar.
  const isEditing = editing && Boolean(onSave);
  const form = useAgentForm({
    agent, documentTypes: data.config.documentTypes || [], knownAgents, onSave: onSave ?? (async () => {}), resetKey: isEditing,
    onStaleError: (message) => onBackgroundSaveError?.(`No se guardaron los cambios de ${agent?.name ?? 'el comisionista'}. ${message}`),
  });
  // Salir con cambios sin guardar pregunta antes: `cancel` vuelve a la ficha, `close` cierra el panel y `switch` abre a
  // otro comisionista (lo pide `useDetailPanel`).
  const [pendingExit, setPendingExit] = useState<null | 'cancel' | 'close' | 'switch'>(null);
  // Mientras guarda no cuenta como cambio pendiente (los campos están bloqueados): el guardado sigue su curso.
  const hasUnsavedChanges = isEditing && form.isDirty && !form.isSaving;
  useEffect(() => { onDirtyChange?.(hasUnsavedChanges); }, [hasUnsavedChanges]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (switchRequested) setPendingExit('switch'); }, [switchRequested]);
  useEffect(() => {
    setPendingExit(null);
    if (!isEditing) return;
    const frame = requestAnimationFrame(() => bodyRef.current?.querySelector<HTMLElement>('input, select')?.focus());
    return () => cancelAnimationFrame(frame);
  }, [isEditing]);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const headingRef = useRef<HTMLHeadingElement>(null);
  // Quién abrió el panel y qué venta se abrió, para devolverles el foco.
  const opener = useRef<HTMLElement | null>(null);
  const saleTrigger = useRef<HTMLElement | null>(null);

  useEffect(() => () => clearTimeout(copiedTimer.current), []);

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
  }, [isOpen, agent?.id, openSale?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => {
    onClose();
    requestAnimationFrame(() => opener.current?.focus());
  };
  const startEditing = () => onEditingChange?.(true);
  const finishEditing = () => {
    onEditingChange?.(false);
    requestAnimationFrame(() => headingRef.current?.focus());
  };
  // Una solicitud de abrir a otro comisionista se responde siempre: si se sigue editando o se sale por otra vía, queda
  // rechazada. Si no, `useDetailPanel` la guardaba y la siguiente vez no volvía a preguntar.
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
  const backToAgent = () => {
    const trigger = saleTrigger.current;
    setOpenSale(null);
    requestAnimationFrame(() => (trigger?.isConnected ? trigger : headingRef.current)?.focus());
  };
  // El número se transfiere a mano desde el banco: copiarlo evita errores de un dígito.
  const copyAccount = async () => {
    if (!agent?.numeroCuenta) return;
    try {
      await navigator.clipboard.writeText(agent.numeroCuenta);
      setCopied(true);
      clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Could not copy the account number:', err);
    }
  };

  if (!agent) return null;

  const active = agent.status === 'Activo';
  const ready = canWithdraw(agent);
  const hasAccount = Boolean(agent.banco || agent.tipoCuenta || agent.numeroCuenta);
  const docTypeLabel = documentTypeName(data.config.documentTypes, agent.docTypeId, agent.docType);

  return (
    <RightPanel open={isOpen} label={openSale ? `Venta de ${agent.name}` : isEditing ? `Editar a ${agent.name}` : `Detalle de ${agent.name}`}>
      <div
        className="relative flex min-h-full flex-col"
        onKeyDown={e => {
          // Un diálogo abierto desde el panel (corregir un servicio) va por portal fuera de este nodo, pero sus teclas
          // suben por el árbol de React hasta aquí: su Escape no debe cerrar la venta ni el panel.
          if (e.key !== 'Escape' || !e.currentTarget.contains(e.target as Node)) return;
          e.stopPropagation();
          if (openSale) backToAgent(); else if (pendingExit) keepEditing(); else requestExit(isEditing ? 'cancel' : 'close');
        }}
      >
        <header className="sticky top-0 z-10 border-b border-slate-200/60 bg-[#ffffff] px-4 py-3 dark:border-slate-800/85 dark:bg-[#0d0f17]">
          <div className="flex items-center gap-2">
            {openSale && (
              <button
                type="button"
                onClick={backToAgent}
                aria-label={`Volver a ${agent.name}`}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <ArrowLeft size={16} />
              </button>
            )}
            <div className="min-w-0 flex-1">
              {openSale && <p className="truncate text-xs text-gray-500 dark:text-slate-400">{agent.name}</p>}
              <h3 ref={headingRef} tabIndex={-1} className="truncate font-heading text-base font-bold text-primary outline-none dark:text-white">
                {openSale ? `Venta #${formatSaleId(openSale.numero ?? openSale.id)}` : agent.name}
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
          // `key`: con cada venta el detalle empieza de cero. Sin `onSaleChanged`: corregir un servicio no toca la
          // comisión, el cliente ni el estado (spec 045), que es todo lo que la ficha muestra de una venta.
          <SaleDetailContent key={openSale.id} selectedSale={openSale} layout="panel" />
        ) : (
          <div ref={bodyRef} className="flex-1 space-y-6 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:bg-white/10 dark:text-slate-200">
                {agent.type || 'Comisionista'}
              </span>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                <span className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'}`} aria-hidden />
                {active ? 'Activo' : 'Inactivo'}
              </span>
            </div>

            {isEditing ? (
              // Mientras guarda, los campos se bloquean: lo escrito ahí no iría en el guardado.
              <fieldset disabled={form.isSaving} className="min-w-0">
                <AgentFields form={form} documentTypes={data.config.documentTypes || []} />
              </fieldset>
            ) : (<>

            <div>
              <p className="font-heading text-2xl font-semibold tabular-nums text-primary dark:text-white">{formatCurrency(Number(agent.accumulated || 0))}</p>
              <p className="mt-0.5 text-sm text-accent">acumulado por liquidar</p>
              <MinimumProgress
                agent={agent}
                action={ready && onSettle && (
                  <button
                    type="button"
                    onClick={() => onSettle(agent)}
                    className="flex h-9 shrink-0 items-center rounded-lg bg-highlight px-3 text-sm font-semibold text-white transition-colors hover:bg-highlight/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-highlight dark:text-slate-950"
                  >
                    Liquidar
                  </button>
                )}
              />
            </div>

            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
              {/* Tipo y número por separado, como en el panel de un usuario: juntos el número se pierde en el tipo. */}
              <Field label="Tipo de documento">{docTypeLabel || <Empty />}</Field>
              <Field label="Número de documento">
                {agent.docNumber ? <span className="tabular-nums">{agent.docNumber}</span> : <Empty />}
              </Field>
              <Field label="Teléfono">
                {agent.phone ? <span className="tabular-nums">{agent.phone}</span> : <Empty />}
              </Field>
              <Field label="Mínimo para retirar">
                <span className="tabular-nums">{formatCurrency(paymentMinimum(agent))}</span>
              </Field>
              <Field label="Correo" wide>{agent.email || <Empty />}</Field>
            </dl>

            {/* Dónde se le paga: grupo propio, porque es lo que se mira al liquidar. */}
            <section aria-labelledby="agent-account-title" className="border-t border-slate-200 pt-4 dark:border-slate-800">
              <h4 id="agent-account-title" className="mb-2 text-sm font-semibold text-primary dark:text-white">Cuenta para pagarle</h4>
              {hasAccount ? (
                <dl className="grid grid-cols-2 gap-x-6 gap-y-3">
                  <Field label="Banco">{agent.banco || <Empty />}</Field>
                  <Field label="Tipo de cuenta">{agent.tipoCuenta || <Empty />}</Field>
                  <div className="col-span-2 min-w-0">
                    <dt className="text-xs text-accent">Número de cuenta</dt>
                    <dd className="flex items-center gap-2 text-sm font-semibold tabular-nums text-primary dark:text-white">
                      {agent.numeroCuenta ? (
                        <>
                          <span className="break-all">{agent.numeroCuenta}</span>
                          <button
                            type="button"
                            onClick={copyAccount}
                            aria-label={copied ? 'Número de cuenta copiado' : 'Copiar el número de cuenta'}
                            className="flex h-7 shrink-0 items-center gap-1 rounded-md px-1.5 text-xs font-semibold text-slate-500 hover:bg-slate-100 hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                          >
                            {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                            {copied ? 'Copiado' : 'Copiar'}
                          </button>
                        </>
                      ) : <Empty />}
                    </dd>
                  </div>
                </dl>
              ) : (
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  No tiene una cuenta registrada.
                  {onSave && (
                    <> <button type="button" onClick={startEditing} className="font-semibold text-highlight underline underline-offset-2 hover:opacity-80">Agregar cuenta</button></>
                  )}
                </p>
              )}
            </section>

            {onSave && (
              <button
                type="button"
                onClick={startEditing}
                className="flex h-9 items-center gap-1.5 rounded-lg border border-gray-border px-3 text-sm font-semibold text-gray-700 hover:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Pencil size={14} aria-hidden="true" /> Editar
              </button>
            )}

            {canListSales && (
              <section aria-labelledby="agent-sales-title">
                <h4 id="agent-sales-title" className="mb-1 text-sm font-semibold text-primary dark:text-white">Comisiones por venta</h4>
                {salesScope === 'own' && (
                  <p className="mb-1 text-xs text-accent">Solo las ventas que registraste tú.</p>
                )}

                {sales.error ? (
                  <ListError message={sales.error} onRetry={sales.retry} />
                ) : sales.loading && sales.items.length === 0 ? (
                  <div className="space-y-2">
                    {[0, 1, 2].map(i => <div key={i} className={`${SKELETON} h-12`} />)}
                  </div>
                ) : sales.items.length === 0 ? (
                  <p className="text-sm text-accent">Todavía no tiene ventas con comisión.</p>
                ) : (
                  <ul className={sales.loading ? 'opacity-60' : ''}>
                    {sales.items.map(s => <SaleItem key={s.id} sale={s} onOpen={showSale} />)}
                  </ul>
                )}

                {!sales.error && sales.items.length > 0 && (
                  <Pagination
                    currentPage={sales.page}
                    totalPages={sales.meta.totalPages}
                    total={sales.meta.total}
                    perPage={PER_PAGE}
                    loading={sales.loading}
                    onPageChange={sales.setPage}
                    alwaysShowRange
                  />
                )}
              </section>
            )}

            <section aria-labelledby="agent-settlements-title">
              <h4 id="agent-settlements-title" className="mb-1 text-sm font-semibold text-primary dark:text-white">Pagos recibidos</h4>

              {settlements.error ? (
                <ListError message={settlements.error} onRetry={settlements.retry} />
              ) : settlements.loading && settlements.items.length === 0 ? (
                <div className="space-y-2">
                  {[0, 1].map(i => <div key={i} className={`${SKELETON} h-12`} />)}
                </div>
              ) : settlements.items.length === 0 ? (
                <p className="text-sm text-accent">Aún no se le ha pagado.</p>
              ) : (
                <ul className={settlements.loading ? 'opacity-60' : ''}>
                  {settlements.items.map(s => <SettlementItem key={s.id} settlement={s} />)}
                </ul>
              )}

              {!settlements.error && settlements.meta.totalPages > 1 && (
                <Pagination
                  currentPage={settlements.page}
                  totalPages={settlements.meta.totalPages}
                  total={settlements.meta.total}
                  perPage={PER_PAGE}
                  loading={settlements.loading}
                  onPageChange={settlements.setPage}
                />
              )}
            </section>
            </>)}
          </div>
        )}

        {isEditing && !openSale && (
          // La barra queda fija abajo: el botón de guardar se ve sin bajar, aunque el formulario sea largo.
          <div className="sticky bottom-0 z-10 border-t border-slate-200 bg-[#ffffff] px-4 py-3 dark:border-slate-800 dark:bg-[#0d0f17]">
            {pendingExit ? (
              <div role="alert" className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  {pendingExit === 'switch' ? `Hay cambios sin guardar en ${agent.name}.` : 'Hay cambios sin guardar.'}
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
