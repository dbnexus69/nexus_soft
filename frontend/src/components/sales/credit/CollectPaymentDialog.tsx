import { useState } from 'react';
import { Modal } from '../../ui/Modal';
import { Button } from '../../ui/Button';
import { FormField, Select, Input } from '../../ui/Form';
import { useData } from '../../../context/DataContext';
import * as api from '../../../api';
import { formatCurrency } from '../../../utils/formatters';
import { PaymentAllocationEditor } from '../payments/PaymentAllocationEditor';
import { usePaymentLines } from '../payments/usePaymentLines';
import { UnallocatedPaymentField } from '../payments/UnallocatedPaymentField';
import {
  type AllocationDraft, cents, draftProblem, draftToItems, draftTotal, formatPesos, onlyUnclassifiedLeft,
} from '../../../utils/paymentAllocation';

export interface CreditoACobrar {
  saleId: number;
  /** El número que ve la agencia, para el título. */
  numero?: number | null;
  pendingAmount: number;
}

interface CollectPaymentDialogProps {
  credito: CreditoACobrar | null;
  clientName: string;
  onClose: () => void;
  /** Se llama tras un cobro registrado, para refrescar la cartera. */
  onCobrado: () => void;
}

/**
 * Registrar un cobro sobre un crédito, desde la propia pantalla de cartera.
 *
 * Antes había que salir a la lista de ventas, buscar la venta y abrir el modal
 * de EDICIÓN para llegar aquí: la pantalla de cobros no cobraba. Este diálogo
 * usa `POST /sales/:id/payments`, que ya existe y ya deriva el estado y el
 * pendiente de la base, así que no hace falta ningún endpoint nuevo.
 */
export function CollectPaymentDialog({
  credito,
  clientName,
  onClose,
  onCobrado,
}: CollectPaymentDialogProps) {
  const { data } = useData();
  // Spec 069: el cobro se reparte por servicio entre proveedor y agencia; su monto es la suma del reparto.
  const [reparto, setReparto] = useState<AllocationDraft>({});
  // Venta antigua sin desglose (decisión 5a): el monto se escribe directo y va sin repartir.
  const [unallocatedAmount, setUnallocatedAmount] = useState('');
  const [metodo, setMetodo] = useState('');
  const [referencia, setReferencia] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const abierto = credito !== null;
  const pendiente = credito?.pendingAmount ?? 0;
  const { lines, error: errorLineas, loaded: linesLoaded } = usePaymentLines(credito?.saleId ?? null, abierto);
  const unallocated = linesLoaded && onlyUnclassifiedLeft(lines);
  const valor = unallocated ? cents(unallocatedAmount) : draftTotal(reparto);

  const cerrar = () => {
    setReparto({}); setUnallocatedAmount(''); setMetodo(''); setReferencia(''); setError(null);
    onClose();
  };

  const enviar = async () => {
    if (!credito) return;
    const problema = unallocated
      ? (valor > 0 ? null : 'Escribe el monto del cobro')
      : draftProblem(lines, reparto);
    if (problema) { setError(problema); return; }
    if (valor > cents(pendiente)) {
      setError(`El cobro supera lo pendiente, que son ${formatCurrency(pendiente)}.`);
      return;
    }
    setEnviando(true);
    setError(null);
    try {
      await api.registerPayment(credito.saleId, {
        amount: valor,
        allocations: unallocated ? [] : draftToItems(reparto).map(a => ({
          lineId: a.key, supplierAmount: a.supplierAmount, agencyAmount: a.agencyAmount,
        })),
        method: metodo || undefined,
        reference: referencia || undefined,
      });
      onCobrado();
      cerrar();
    } catch (err: any) {
      setError(err?.response?.data?.error?.message || 'No se pudo registrar el cobro.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Modal
      isOpen={abierto}
      onClose={cerrar}
      title={credito ? `Cobrar la venta #${credito.numero ?? '—'}` : ''}
      size="lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={cerrar} disabled={enviando}>
            Cancelar
          </Button>
          <Button size="sm" onClick={enviar} disabled={enviando || valor <= 0}>
            {enviando ? 'Registrando…' : `Registrar cobro de ${formatPesos(valor)}`}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 p-1">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {clientName} debe{' '}
          <span className="font-semibold tabular-nums text-slate-900 dark:text-white">
            {formatCurrency(pendiente)}
          </span>{' '}
          de esta venta.
        </p>

        <div className="space-y-2">
          {!unallocated && (
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">Cuánto va al proveedor y cuánto a la agencia</p>
          )}
          {errorLineas ? (
            <p role="alert" className="text-xs font-medium text-red-600">{errorLineas}</p>
          ) : unallocated ? (
            <UnallocatedPaymentField value={unallocatedAmount} onChange={setUnallocatedAmount} pending={pendiente} disabled={enviando} />
          ) : (
            <PaymentAllocationEditor lines={lines} value={reparto} onChange={setReparto} disabled={enviando} />
          )}
        </div>

        <FormField label="Forma de pago">
          <Select
            value={metodo}
            onChange={e => setMetodo(e.target.value)}
            options={[
              { value: '', label: 'Sin especificar' },
              // Por nombre, que es la convención que ya usa el modal de venta.
              ...(data.config.paymentMethods || []).map((p: any) => ({
                value: p.name,
                label: p.name,
              })),
            ]}
          />
        </FormField>

        <FormField label="Referencia (opcional)">
          <Input
            value={referencia}
            onChange={e => setReferencia(e.target.value)}
            placeholder="Número de transferencia, recibo…"
          />
        </FormField>

        {error && (
          <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
