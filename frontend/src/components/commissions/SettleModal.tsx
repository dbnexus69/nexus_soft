import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, CheckCircle2, CreditCard, FileText, Wallet } from 'lucide-react';
import type { CommissionAgent } from '../../types';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { FormField, Input, Select } from '../ui/Form';
import { DatePicker } from '../sales/forms/TicketForm';
import { useData } from '../../context/DataContext';
import { useCommissionsContext } from '../../context/CommissionsContext';
import { formatCurrency, todayStr } from '../../utils/formatters';
import { apiMessage } from './commissionRules';
import { paymentSourceName, paymentSourceOptions } from '../../utils/paymentSources';

interface Props {
  /** A quién se liquida; null cierra el diálogo. */
  agent: CommissionAgent | null;
  onClose: () => void;
  /** Tras liquidar: el aviso y a qué pestaña ir. */
  onSettled: (message: string) => void;
  /** El acumulado cambió en el servidor (409, o ya no queda nada): las listas abiertas deben releerse. */
  onStale?: () => void;
}

/**
 * Liquidar el acumulado de un comisionista. Los rechazos se enseñan dentro del
 * diálogo, junto al botón: un aviso flotante se perdía detrás del diálogo abierto.
 */
export function SettleModal({ agent: initialAgent, onClose, onSettled, onStale }: Props) {
  const { data } = useData();
  const { handleCreateSettlement, reloadAgents } = useCommissionsContext();
  // Los medios de pago de la agencia: de dónde sale el dinero (docs/designs/medios-de-pago-de-la-agencia.md).
  const sources = data.config.cards || [];
  // Copia local: si el acumulado cambió en el servidor (409), el diálogo pasa a enseñar la cifra nueva.
  const [agent, setAgent] = useState<CommissionAgent | null>(initialAgent);
  const [form, setForm] = useState({ date: todayStr(), paymentSourceId: '', reference: '', notes: '', amount: 0 });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [methodError, setMethodError] = useState<string | undefined>();

  useEffect(() => {
    setAgent(initialAgent);
    setError(null);
    setMethodError(undefined);
    if (!initialAgent) return;
    // Con un solo medio activo no hay nada que elegir; con varios, que lo elija quien paga.
    const activos = sources.filter(m => m.status !== 'Inactivo');
    setForm({ date: todayStr(), paymentSourceId: activos.length === 1 ? String(activos[0].id) : '', reference: '', notes: '', amount: initialAgent.accumulated });
  }, [initialAgent]);

  const settle = async () => {
    if (!agent) return;
    setSaving(true);
    setError(null);
    setMethodError(undefined);
    try {
      await handleCreateSettlement({ agentId: agent.id, ...form, agentName: agent.name });
      onSettled(`Liquidación de ${formatCurrency(agent.accumulated)} procesada`);
    } catch (err: any) {
      const apiError = err?.response?.data?.error;
      const current = apiError?.details?.find((d: any) => d.field === 'amount')?.value;
      setError(apiMessage(err, 'No se pudo registrar la liquidación. Revisa la conexión e inténtalo de nuevo.'));
      if (apiError?.code === 'PAYMENT_SOURCE_NOT_FOUND') setMethodError('Este medio de pago ya no existe. Elige otro.');
      else if (apiError?.details?.some((d: any) => d.field === 'paymentSourceId')) setMethodError('Elige el medio de pago.');
      // El acumulado cambió (409) o ya no queda nada (400): se enseña la cifra de la base y la
      // lista se refresca por detrás, para que confirmar otra vez pague lo que se ve. Solo con esos
      // dos códigos: el rechazo por no llegar al mínimo también trae `amount`, pero su valor es el
      // mínimo, no el acumulado.
      if (typeof current === 'number' && ['SETTLEMENT_AMOUNT_CHANGED', 'NO_PENDING_COMMISSIONS'].includes(apiError?.code)) {
        setAgent(a => (a ? { ...a, accumulated: current } : a));
        setForm(f => ({ ...f, amount: current }));
        reloadAgents();
        onStale?.();
      }
    } finally {
      setSaving(false);
    }
  };

  const chosen = sources.find(m => String(m.id) === form.paymentSourceId);
  // El medio es obligatorio: hay que saber siempre de dónde salió el dinero.
  const hasActiveSource = sources.some(m => m.status !== 'Inactivo');
  const methodName = chosen ? paymentSourceName(chosen) : undefined;

  return (
    <Modal isOpen={!!initialAgent} onClose={onClose} title="Liquidar comisiones" size="md">
      <div className="space-y-4">
        <div className="relative overflow-hidden rounded-xl border border-gray-200 bg-gray-50 p-4 dark:border-slate-700 dark:bg-slate-800/80">
          <div className="absolute left-0 top-0 h-full w-1 bg-highlight" />
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-highlight-soft text-base font-bold text-highlight-ink">
              {(agent?.name || 'C').charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs text-gray-500 dark:text-slate-400">Orden de pago para</p>
              <h3 className="truncate font-bold text-gray-900 dark:text-white">{agent?.name}</h3>
            </div>
          </div>
          <div className="mt-3 flex items-baseline justify-between border-t border-gray-200 pt-3 dark:border-slate-700">
            <span className="text-xs text-gray-500 dark:text-slate-400">Monto a liquidar</span>
            <span className="text-2xl font-black tabular-nums text-primary dark:text-white">{formatCurrency(agent?.accumulated || 0)}</span>
          </div>
        </div>

        <div className="space-y-4 rounded-xl border border-gray-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
          <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-gray-500 dark:text-slate-400">
            <Wallet size={13} aria-hidden="true" /> Detalles del pago
          </h4>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField label="Fecha de ejecución" className="mb-0">
              <DatePicker value={form.date} fieldName="ejecución" onChange={val => { setForm(f => ({ ...f, date: val })); setError(null); }} />
            </FormField>
            <FormField label="Pagado con *" error={methodError} className="mb-0">
              <div className="relative">
                <CreditCard className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" size={15} aria-hidden="true" />
                <Select
                  className="pl-9"
                  value={form.paymentSourceId}
                  onChange={e => { setForm(f => ({ ...f, paymentSourceId: e.target.value })); setError(null); setMethodError(undefined); }}
                  options={[{ value: '', label: 'Seleccione un medio de pago' }, ...paymentSourceOptions(sources, form.paymentSourceId)]}
                />
              </div>
            </FormField>
          </div>
          {!hasActiveSource && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-300">
              La agencia no tiene medios de pago activos. Créalo en{' '}
              <Link to="/config/cards" className="font-semibold underline">Configuración › Medios de pago de la agencia</Link>{' '}
              para registrar de dónde sale el dinero.
            </p>
          )}
          <FormField label="Referencia de transacción (opcional)" className="mb-0">
            <div className="relative">
              <FileText className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" size={15} aria-hidden="true" />
              <Input className="pl-9" placeholder="Ej. N° de comprobante o PIN" value={form.reference} onChange={e => setForm(f => ({ ...f, reference: e.target.value }))} />
            </div>
          </FormField>
          <FormField label="Notas del proceso" className="mb-0">
            <textarea
              className="min-h-[80px] w-full rounded-lg border border-gray-border bg-white p-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 dark:border-slate-700 dark:bg-slate-900"
              placeholder="Añade detalles adicionales..."
              value={form.notes}
              onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
            />
          </FormField>
        </div>

        {/* Recapitula la operación antes de confirmar: es dinero saliendo de la agencia. */}
        {agent && agent.accumulated > 0 && form.paymentSourceId && (
          <div className="flex items-start gap-2.5 rounded-xl border border-blue-100 bg-blue-50/70 px-3.5 py-3 text-xs text-blue-800 dark:border-blue-900/40 dark:bg-blue-950/30 dark:text-blue-300">
            <CheckCircle2 size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <p>Vas a liquidar <strong>{formatCurrency(agent.accumulated)}</strong> a <strong>{agent.name}</strong> con <strong>{methodName || 'el medio elegido'}</strong>.</p>
          </div>
        )}

        {error && (
          <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200">
            <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <p>{error}</p>
          </div>
        )}

        <div className="flex gap-3 pt-1">
          <Button variant="outline" onClick={onClose} className="flex-1" disabled={saving}>Cancelar</Button>
          <Button variant="success" onClick={settle} className="flex-1" disabled={saving || !((agent?.accumulated ?? 0) > 0) || !form.paymentSourceId}>
            {saving ? 'Procesando...' : 'Confirmar liquidación'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
