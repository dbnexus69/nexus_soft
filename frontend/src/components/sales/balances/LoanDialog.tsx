import { useState } from 'react';
import { Modal } from '../../ui/Modal';
import { Button } from '../../ui/Button';
import { FormField, CurrencyInput } from '../../ui/Form';
import { AsyncCombobox, type AsyncOption } from '../../ui/AsyncCombobox';
import * as api from '../../../api';
import type { Sale } from '../../../types';
import type { LoanResult } from '../../../api/balances';
import { formatCurrency, formatSaleId } from '../../../utils/formatters';
import { PaymentAllocationEditor } from '../payments/PaymentAllocationEditor';
import { usePaymentLines } from '../payments/usePaymentLines';
import { type AllocationDraft, cents, draftProblem, draftToItems, draftTotal, formatPesos } from '../../../utils/paymentAllocation';

interface LoanDialogProps {
  open: boolean;
  ventaOrigenId: number;
  /** El sin aplicar disponible de la venta de origen: el préstamo no puede superarlo. */
  sinAplicarMax: number;
  onClose: () => void;
  onLent: (result: LoanResult, destino: { clienteId: number; clienteName: string }) => void;
}

/**
 * Prestar saldo sin aplicar de una venta a otra, de cualquier cliente de la empresa (spec 071). El
 * préstamo no es un ingreso nuevo: sale del sin aplicar de origen y se reparte COMPLETO en los
 * servicios de la venta destino — a diferencia de un abono, aquí no puede quedar nada sin repartir
 * (el servidor también lo exige, `balanceLoans.js::prestarSaldo`).
 */
export function LoanDialog({ open, ventaOrigenId, sinAplicarMax, onClose, onLent }: LoanDialogProps) {
  const [destino, setDestino] = useState<Sale | null>(null);
  const [destinoLabel, setDestinoLabel] = useState('');
  const [monto, setMonto] = useState('');
  const [reparto, setReparto] = useState<AllocationDraft>({});
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const valor = cents(monto);
  const { lines, error: errorLineas, loaded } = usePaymentLines(destino?.id ?? null, open && !!destino);

  const buscarVentas = async (q: string): Promise<AsyncOption[]> => {
    if (!q.trim()) return [];
    const res = await api.listSales({ search: q, perPage: 10, sortBy: 'creadoAt', sortOrder: 'desc' });
    return (res.data || [])
      .filter((s: any) => s.id !== ventaOrigenId && s.status !== 'anulado')
      .map((s: any) => ({
        value: String(s.id),
        label: `#${formatSaleId(s.numero ?? s.id)} · ${s.clientName} · ${formatCurrency(s.total)}`,
        data: s,
      }));
  };

  const elegirDestino = (_val: string, opt?: AsyncOption) => {
    if (!opt) { setDestinoLabel(_val); return; }
    setDestino(opt.data as Sale);
    setDestinoLabel(opt.label);
    setReparto({});
    setError(null);
  };

  const cerrar = () => {
    setDestino(null); setDestinoLabel(''); setMonto(''); setReparto({}); setError(null);
    onClose();
  };

  const enviar = async () => {
    if (!destino) { setError('Elige la venta destino'); return; }
    if (valor <= 0) { setError('Escribe el monto del préstamo'); return; }
    if (valor > cents(sinAplicarMax)) { setError(`No puede superar el sin aplicar de esta venta, que es ${formatPesos(sinAplicarMax)}.`); return; }
    const problema = draftProblem(lines, reparto, valor);
    if (problema) { setError(problema); return; }
    if (draftTotal(reparto) !== valor) {
      setError('El préstamo debe repartirse completo en la venta destino: no puede quedar parte sin repartir.');
      return;
    }
    setEnviando(true);
    setError(null);
    try {
      const result = await api.createLoan({
        ventaOrigenId,
        ventaDestinoId: destino.id,
        monto: valor,
        allocations: draftToItems(reparto).map(a => ({ lineId: a.key, supplierAmount: a.supplierAmount, agencyAmount: a.agencyAmount })),
      });
      onLent(result, { clienteId: destino.clientId, clienteName: destino.clientName });
      cerrar();
    } catch (err: any) {
      setError(err?.response?.data?.error?.message || 'No se pudo registrar el préstamo.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Modal
      isOpen={open}
      onClose={cerrar}
      title="Prestar saldo a otra venta"
      size="lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={cerrar} disabled={enviando}>Cancelar</Button>
          <Button size="sm" onClick={enviar} disabled={enviando || !destino || valor <= 0}>
            {enviando ? 'Prestando…' : `Prestar ${formatPesos(valor)}`}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 p-1">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Sin aplicar disponible en esta venta:{' '}
          <span className="font-semibold tabular-nums text-slate-900 dark:text-white">{formatCurrency(sinAplicarMax)}</span>
        </p>

        <FormField label="Venta destino">
          <AsyncCombobox
            value={destinoLabel}
            onChange={elegirDestino}
            fetchOptions={buscarVentas}
            placeholder="Buscar por número o cliente…"
            disabled={enviando}
            emptyText="Escribe para buscar una venta"
          />
        </FormField>

        {destino ? (
          <FormField label="Monto a prestar" className="sm:max-w-xs">
            <CurrencyInput value={monto} onChange={setMonto} placeholder="0" disabled={enviando} />
          </FormField>
        ) : null}

        {destino && (
          errorLineas ? (
            <p role="alert" className="text-xs font-medium text-red-600">{errorLineas}</p>
          ) : !loaded ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">Cargando los servicios de la venta destino…</p>
          ) : (
            <>
              <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Cómo se reparte en los servicios de {destino.clientName} — tiene que quedar todo repartido
              </p>
              <PaymentAllocationEditor lines={lines} value={reparto} onChange={setReparto} amount={valor} disabled={enviando} />
            </>
          )
        )}

        {error && (
          <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
