import { useState, useEffect } from 'react';
import { Modal } from '../../ui/Modal';
import { Button } from '../../ui/Button';
import { FormField, Select, Input, CurrencyInput } from '../../ui/Form';
import { useData } from '../../../context/DataContext';
import * as api from '../../../api';
import { formatCurrency } from '../../../utils/formatters';
import { SaleBalances } from '../../../types';
import { PaymentAllocationEditor } from '../payments/PaymentAllocationEditor';
import { usePaymentLines } from '../payments/usePaymentLines';
import { UnallocatedPaymentField } from '../payments/UnallocatedPaymentField';
import {
  type AllocationDraft, cents, draftProblem, draftToItems, formatPesos, onlyUnclassifiedLeft,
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
  // Spec 069: el cobro se reparte por servicio entre proveedor y agencia. Spec 071: el monto transferido se escribe
  // aparte — el reparto puede sumar menos, y lo que sobra queda sin aplicar en la venta.
  const [reparto, setReparto] = useState<AllocationDraft>({});
  const [montoTransferido, setMontoTransferido] = useState('');
  // Venta antigua sin desglose (decisión 5a): el monto se escribe directo y va sin repartir.
  const [unallocatedAmount, setUnallocatedAmount] = useState('');
  const [metodo, setMetodo] = useState('');
  const [referencia, setReferencia] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const abierto = credito !== null;
  const pendiente = credito?.pendingAmount ?? 0;
  const { lines, error: errorLineas, loaded: linesLoaded } = usePaymentLines(credito?.saleId ?? null, abierto);
  const unallocated = linesLoaded && onlyUnclassifiedLeft(lines);
  const valor = unallocated ? cents(unallocatedAmount) : cents(montoTransferido);

  // Spec 073: si la venta recibió un préstamo sin reponer, lo que exceda `pendiente` no queda sin
  // aplicar — el servidor lo usa para reponerlo, y el tope de este cobro pasa a ser los dos juntos.
  const [saldos, setSaldos] = useState<SaleBalances | null>(null);
  useEffect(() => {
    if (!abierto || !credito) { setSaldos(null); return; }
    api.getSaleBalances(credito.saleId).then(setSaldos).catch(() => { /* se queda sin este dato puntual */ });
  }, [abierto, credito]);
  const recibidoPrestamoPendiente = saldos?.recibidoPrestamoPendiente ?? 0;
  // Lo mismo que topa el servidor (`registerPayment`): lo que aún cabe como ingreso propio —el pendiente menos lo
  // que ya está sin aplicar o prestado— más el préstamo por reponer.
  const topeCobro = saldos
    ? cents(Math.max(0, saldos.pendiente - saldos.sinAplicar - saldos.prestadoPendiente) + recibidoPrestamoPendiente)
    : 0;

  const cerrar = () => {
    setReparto({}); setMontoTransferido(''); setUnallocatedAmount(''); setMetodo(''); setReferencia(''); setError(null); setAviso(null);
    onClose();
  };

  // Sin tope contra `pendiente` (spec 071): lo transferido puede ser más de lo que esta venta
  // necesita — el servidor recorta el reparto al pendiente real y lo que sobra queda sin aplicar
  // en la venta, no se rechaza.
  const enviar = async () => {
    if (!credito) return;
    const problema = unallocated
      ? (valor > 0 ? null : 'Escribe el monto del cobro')
      : (valor > 0 ? draftProblem(lines, reparto, valor) : 'Escribe el monto transferido');
    if (problema) { setError(problema); return; }
    setEnviando(true);
    setError(null);
    setAviso(null);
    try {
      const result = await api.registerPayment(credito.saleId, {
        amount: valor,
        allocations: unallocated ? [] : draftToItems(reparto).map(a => ({
          lineId: a.key, supplierAmount: a.supplierAmount, agencyAmount: a.agencyAmount,
        })),
        method: metodo || undefined,
        reference: referencia || undefined,
      });
      onCobrado();
      // `result.payment` viene null si todo quedó sin aplicar (nada repartido todavía).
      const aplicado = result.payment?.amount ?? 0;
      // Spec 073: si parte de lo transferido repuso un préstamo recibido, se avisa aparte del sin aplicar.
      const repuesto = result.loanRepayment?.amount ?? 0;
      const sinAplicarAhora = cents(valor - aplicado - repuesto);
      const avisos = [
        repuesto > 0 ? `Se usaron ${formatCurrency(repuesto)} para reponer el préstamo recibido.` : null,
        sinAplicarAhora > 0 ? `Quedaron ${formatCurrency(sinAplicarAhora)} sin aplicar en esta venta.` : null,
      ].filter(Boolean);
      if (avisos.length > 0) {
        // Se queda abierto para que el aviso se vea: cerrar de una ya se encargó `onCobrado` de
        // refrescar la cartera, pero el sin aplicar solo se ve en el panel de saldos de la venta.
        setAviso(`Se registró la transferencia de ${formatCurrency(valor)}. ${avisos.join(' ')}`);
        setReparto({}); setMontoTransferido(''); setUnallocatedAmount('');
      } else {
        cerrar();
      }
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

        {recibidoPrestamoPendiente > 0 && (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Esta venta recibió un préstamo de {formatCurrency(recibidoPrestamoPendiente)} sin reponer: puedes
            transferir hasta {formatCurrency(topeCobro)} en total —lo que exceda lo que
            falta por sus propios servicios repone ese préstamo solo, sin que tengas que registrarlo aparte.
          </p>
        )}

        <div className="space-y-3">
          {errorLineas ? (
            <p role="alert" className="text-xs font-medium text-red-600">{errorLineas}</p>
          ) : unallocated ? (
            <UnallocatedPaymentField value={unallocatedAmount} onChange={setUnallocatedAmount} pending={pendiente} disabled={enviando} />
          ) : (
            <>
              <FormField label="Monto transferido" className="mb-0 sm:max-w-xs">
                <CurrencyInput value={montoTransferido} onChange={setMontoTransferido} placeholder="0" disabled={enviando} />
              </FormField>
              <p className="text-xs font-medium text-slate-600 dark:text-slate-300">Cuánto va al proveedor y cuánto a la agencia</p>
              <PaymentAllocationEditor lines={lines} value={reparto} onChange={setReparto} amount={valor} disabled={enviando} />
            </>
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

        {aviso && (
          <p role="status" className="text-sm font-medium text-amber-700 dark:text-amber-400">{aviso}</p>
        )}
        {error && (
          <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
