import { useEffect, useRef, useState } from 'react';
import { Pencil, X } from 'lucide-react';
import { SKELETON } from '../ui/Skeleton';
import { Button } from '../ui/Button';
import { RightPanel } from '../layout/RightPanel';
import { getConfigItem } from '../../api/config';
import { paymentSourceTypeLabel } from '../../utils/paymentSources';
import { PaymentSourceForm, usePaymentSourceForm } from './PaymentSourceForm';

interface Usage {
  etiqueta: string;
  count: number;
}

interface PaymentSourceDetailPanelProps {
  isOpen: boolean;
  onClose: () => void;
  /** La fila de la lista (con lo último guardado). */
  item: any | null;
  /** Guarda la edición. Sin él no hay «Editar»: el catálogo es de solo lectura para quien mira. */
  onSave?: (data: any) => Promise<void>;
  /** Lo lleva `useDetailPanel` en `Config.tsx`: el lápiz de la tabla abre el panel ya editando. */
  editing?: boolean;
  onEditingChange?: (editing: boolean) => void;
  onDirtyChange?: (dirty: boolean) => void;
  switchRequested?: boolean;
  onSwitchResolved?: (proceed: boolean) => void;
  /** Un guardado de una edición que ya se dejó falló: no hay formulario donde pintarlo. */
  onBackgroundSaveError?: (message: string) => void;
}

/** El servidor da los usos en plural («servicios de venta»); con uno solo se dice en singular. */
const SINGULAR: Record<string, string> = {
  'servicios de venta': 'servicio de venta',
  'liquidaciones de comisión': 'liquidación de comisión',
};

const usageSentence = (usage: Usage[]) => {
  const parts = usage.map(u => `${u.count} ${u.count === 1 ? SINGULAR[u.etiqueta] ?? u.etiqueta : u.etiqueta}`);
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} y ${parts[parts.length - 1]}` : parts[0];
};

/**
 * El detalle de un medio de pago de la agencia en el panel derecho, como el de un usuario.
 *
 * La ficha se lee como se diría en voz alta —«Tarjeta de crédito terminada en 1234»— en vez de una rejilla de rótulos
 * y valores para tres datos. El estado dice lo que implica (si se ofrece o no al registrar un pago), la descripción va
 * como texto, y el uso se resume en una frase: es lo que hay que saber antes de desactivarlo o borrarlo.
 *
 * - Los campos se leen de la fila de la lista, que `Config.tsx` actualiza al guardar; el item completo
 *   (`GET /config/cards/:id`) aporta los usos, y se vuelve a pedir tras guardar.
 * - «Editar» convierte la ficha en el formulario en el mismo panel, con la barra de guardar fija abajo. Salir con
 *   cambios sin guardar (Cancelar, Escape, cerrar o abrir otro medio) pregunta antes de descartarlos.
 * - Escape sale de editar o cierra; el foco va al título al abrir y vuelve a quien abrió al cerrar.
 */
export function PaymentSourceDetailPanel({
  isOpen, onClose, item, onSave, editing = false, onEditingChange, onDirtyChange, switchRequested = false,
  onSwitchResolved, onBackgroundSaveError,
}: PaymentSourceDetailPanelProps) {
  const [usage, setUsage] = useState<Usage[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const request = useRef(0);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);

  const isEditing = editing && Boolean(onSave);
  const form = usePaymentSourceForm({
    item,
    onSave: async data => { await onSave?.(data); setReload(n => n + 1); },
    resetKey: isEditing,
    onStaleError: message => onBackgroundSaveError?.(`No se guardaron los cambios de ${item?.name ?? 'el medio de pago'}. ${message}`),
  });
  const [pendingExit, setPendingExit] = useState<null | 'cancel' | 'close' | 'switch'>(null);
  const hasUnsavedChanges = isEditing && form.isDirty && !form.isSaving;
  useEffect(() => { onDirtyChange?.(hasUnsavedChanges); }, [hasUnsavedChanges]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (switchRequested) setPendingExit('switch'); }, [switchRequested]);
  useEffect(() => {
    setPendingExit(null);
    if (!isEditing) return;
    const frame = requestAnimationFrame(() =>
      bodyRef.current?.querySelector<HTMLElement>('input:not([type="radio"]):not([type="checkbox"])')?.focus());
    return () => cancelAnimationFrame(frame);
  }, [isEditing]);

  useEffect(() => {
    if (isOpen) opener.current = (document.activeElement as HTMLElement) ?? null;
  }, [isOpen]);

  // Si abre ya editando (el lápiz de la tabla), el foco es del primer campo, no del título.
  useEffect(() => {
    if (!isOpen || isEditing) return;
    const frame = requestAnimationFrame(() => headingRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [isOpen, item?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!isOpen || !item?.id) return;
    const current = ++request.current;
    setFailed(false);
    getConfigItem('cards', item.id)
      .then((res: any) => { if (current === request.current) setUsage(res?.usage || []); })
      .catch(() => { if (current === request.current) setFailed(true); });
  }, [isOpen, item?.id, reload]);

  const close = () => {
    onClose();
    requestAnimationFrame(() => (opener.current?.isConnected ? opener.current : null)?.focus());
  };
  const finishEditing = () => {
    onEditingChange?.(false);
    requestAnimationFrame(() => headingRef.current?.focus());
  };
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

  if (!item) return null;

  const active = item.status !== 'Inactivo';
  const typeLabel = paymentSourceTypeLabel(item.type) || 'Medio de pago';
  // «terminada»: los tres tipos con dígitos (cuenta bancaria, tarjeta de crédito y débito) son femeninos.
  const identity = item.lastFourDigits ? `${typeLabel} terminada en ${item.lastFourDigits}` : typeLabel;

  return (
    <RightPanel open={isOpen} label={isEditing ? `Editar ${item.name}` : `Detalle de ${item.name}`}>
      <div
        className="relative flex min-h-full flex-col"
        onKeyDown={e => {
          if (e.key !== 'Escape' || !e.currentTarget.contains(e.target as Node)) return;
          e.stopPropagation();
          if (pendingExit) keepEditing(); else requestExit(isEditing ? 'cancel' : 'close');
        }}
      >
        <header className="sticky top-0 z-10 border-b border-slate-200/60 bg-[#ffffff] px-4 py-3 dark:border-slate-800/85 dark:bg-[#0d0f17]">
          <div className="flex items-center gap-2">
            <h3 ref={headingRef} tabIndex={-1} className="min-w-0 flex-1 truncate font-heading text-base font-bold text-primary outline-none dark:text-white">
              {item.name}
              <span className="ml-2 text-sm font-normal tabular-nums text-slate-500 dark:text-slate-400">#{item.numero ?? item.id}</span>
            </h3>
            {onSave && !isEditing && (
              <button
                type="button"
                onClick={() => onEditingChange?.(true)}
                className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-100 hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <Pencil size={14} aria-hidden="true" /> Editar
              </button>
            )}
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

        <div ref={bodyRef} className="flex-1 p-4">
          {isEditing ? (
            <fieldset disabled={form.isSaving} className="min-w-0 space-y-4">
              {form.notice && (
                <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                  {form.notice}
                </p>
              )}
              <PaymentSourceForm
                intro={false}
                formData={form.formData}
                setFormData={form.setFormData}
                errors={form.errors}
                setErrors={form.setErrors}
              />
            </fieldset>
          ) : (
            <div className="space-y-6">
              <div className="space-y-1.5">
                <p className="text-[0.9375rem] font-medium text-primary dark:text-white">{identity}</p>
                <p className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
                  <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${active ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-600'}`} aria-hidden />
                  {active
                    ? 'Activo: se ofrece al registrar pagos a proveedores y comisionistas.'
                    : 'Inactivo: no se ofrece al registrar pagos nuevos. Lo ya pagado con él se conserva.'}
                </p>
              </div>

              {item.description ? (
                <p className="whitespace-pre-line break-words text-sm leading-relaxed text-slate-700 dark:text-slate-200">{item.description}</p>
              ) : (
                <p className="text-sm text-slate-500 dark:text-slate-400">Sin descripción.</p>
              )}

              <section aria-labelledby="payment-source-usage-title" className="border-t border-slate-200 pt-4 dark:border-slate-800">
                <h4 id="payment-source-usage-title" className="text-sm font-semibold text-primary dark:text-white">Uso</h4>
                {failed ? (
                  <p role="alert" className="mt-1 text-sm text-red-700 dark:text-red-300">
                    No se pudo comprobar dónde se usa.{' '}
                    <button type="button" onClick={() => setReload(n => n + 1)} className="font-semibold underline underline-offset-2 hover:opacity-80">Reintentar</button>
                  </p>
                ) : usage === null ? (
                  <div className={`${SKELETON} mt-2 h-4 w-3/4`} />
                ) : usage.length === 0 ? (
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                    Todavía no se ha pagado nada con él: eliminarlo no afecta a ninguna venta ni liquidación.
                  </p>
                ) : (
                  <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                    Con él se han pagado <span className="font-semibold tabular-nums text-primary dark:text-white">{usageSentence(usage)}</span>.
                    {' '}No se puede eliminar; si ya no se usa, desactívalo.
                  </p>
                )}
              </section>
            </div>
          )}
        </div>

        {isEditing && (
          <div className="sticky bottom-0 z-10 border-t border-slate-200 bg-[#ffffff] px-4 py-3 dark:border-slate-800 dark:bg-[#0d0f17]">
            {pendingExit ? (
              <div role="alert" className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  {pendingExit === 'switch' ? `Hay cambios sin guardar en ${item.name}.` : 'Hay cambios sin guardar.'}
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
