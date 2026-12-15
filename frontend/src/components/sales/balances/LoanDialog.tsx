import { useEffect, useState } from 'react';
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

type LoanDialogProps = {
  open: boolean;
  onClose: () => void;
  onLent: (result: LoanResult) => void;
} & (
  /** Último recurso: el sin aplicar de esta venta (`ventaOrigenId`) a otra que se busca. */
  | { origen: 'venta'; ventaOrigenId: number; sinAplicarMax: number }
  /**
   * El préstamo principal (2026-12-15): la agencia adelanta, con cargo a la T.A de `ventaDestinoId`, lo que esa venta
   * necesita para pagarle al proveedor. `maximo` es lo menor entre su T.A disponible y su pendiente.
   */
  | { origen: 'ta'; ventaDestinoId: number; clienteName: string; maximo: number }
);

/**
 * Un préstamo (spec 071): de la T.A de la propia venta (el principal) o del sin aplicar de otra venta, de cualquier
 * cliente de la empresa (último recurso, que el servidor rechaza mientras la venta destino tenga T.A disponible). No
 * es un ingreso nuevo, y se reparte COMPLETO en los servicios de la venta destino — a diferencia de un abono, aquí no
 * puede quedar nada sin repartir (el servidor también lo exige, `balanceLoans.js::prestarSaldo`). El de la T.A solo
 * reparte la parte al proveedor.
 */
export function LoanDialog(props: LoanDialogProps) {
  const { open, onClose, onLent } = props;
  const deLaTa = props.origen === 'ta';
  const ventaOrigenId = props.origen === 'venta' ? props.ventaOrigenId : null;
  const maximo = props.origen === 'venta' ? props.sinAplicarMax : props.maximo;
  const [destino, setDestino] = useState<Sale | null>(null);
  /** La T.A que todavía puede prestar la venta destino elegida (solo con origen `venta`): si hay, se bloquea. */
  const [taDestino, setTaDestino] = useState<number | null>(null);
  const [destinoLabel, setDestinoLabel] = useState('');
  const [monto, setMonto] = useState('');
  const [reparto, setReparto] = useState<AllocationDraft>({});
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const valor = cents(monto);
  const destinoId = props.origen === 'ta' ? props.ventaDestinoId : destino?.id ?? null;
  const destinoNombre = props.origen === 'ta' ? props.clienteName : destino?.clientName ?? '';
  const { lines, error: errorLineas, loaded } = usePaymentLines(destinoId, open && destinoId != null);

  useEffect(() => {
    if (deLaTa || !destino) { setTaDestino(null); return; }
    let vivo = true;
    setTaDestino(null);
    api.getSaleBalances(destino.id)
      .then((b) => { if (vivo) setTaDestino(b.taDisponible); })
      .catch(() => { if (vivo) setTaDestino(0); }); // el servidor vuelve a comprobarlo al prestar
    return () => { vivo = false; };
  }, [deLaTa, destino]);
  const bloqueadoPorTa = !deLaTa && (taDestino ?? 0) > 0;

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
    setDestino(null); setDestinoLabel(''); setTaDestino(null); setMonto(''); setReparto({}); setError(null);
    onClose();
  };

  const enviar = async () => {
    if (destinoId == null) { setError('Elige la venta destino'); return; }
    if (bloqueadoPorTa) return;
    if (valor <= 0) { setError('Escribe el monto del préstamo'); return; }
    if (valor > cents(maximo)) {
      setError(deLaTa
        ? `No puede superar lo que la T.A puede prestarle a esta venta, que es ${formatPesos(maximo)}.`
        : `No puede superar el sin aplicar de esta venta, que es ${formatPesos(maximo)}.`);
      return;
    }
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
        origen: props.origen,
        ...(ventaOrigenId != null ? { ventaOrigenId } : {}),
        ventaDestinoId: destinoId,
        monto: valor,
        allocations: draftToItems(reparto).map(a => ({ lineId: a.key, supplierAmount: a.supplierAmount, agencyAmount: a.agencyAmount })),
      });
      onLent(result);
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
      title={deLaTa ? 'Prestar de la T.A de la agencia' : 'Prestar saldo a otra venta'}
      size="lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={cerrar} disabled={enviando}>Cancelar</Button>
          <Button size="sm" onClick={enviar} disabled={enviando || destinoId == null || bloqueadoPorTa || valor <= 0}>
            {enviando ? 'Prestando…' : `Prestar ${formatPesos(valor)}`}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 p-1">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {deLaTa ? 'La T.A puede prestarle a esta venta hasta' : 'Sin aplicar disponible en esta venta:'}{' '}
          <span className="font-semibold tabular-nums text-slate-900 dark:text-white">{formatCurrency(maximo)}</span>
        </p>
        {deLaTa && (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            La agencia adelanta su margen para pagarle al proveedor. El cliente lo devuelve después, desde «Devolver».
          </p>
        )}

        {!deLaTa && (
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
        )}

        {bloqueadoPorTa && (
          <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
            Esa venta todavía tiene {formatPesos(taDestino ?? 0)} de T.A para prestar. Prestar desde otra venta es el último
            recurso: préstale primero de su T.A, desde el saldo de esa venta.
          </p>
        )}

        {destinoId != null && !bloqueadoPorTa ? (
          <FormField label="Monto a prestar" className="sm:max-w-xs">
            <CurrencyInput value={monto} onChange={setMonto} placeholder="0" disabled={enviando} />
          </FormField>
        ) : null}

        {destinoId != null && !bloqueadoPorTa && (
          errorLineas ? (
            <p role="alert" className="text-xs font-medium text-red-600">{errorLineas}</p>
          ) : !loaded ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">Cargando los servicios de la venta destino…</p>
          ) : (
            <>
              <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                {deLaTa
                  ? 'Qué proveedores se pagan con este préstamo — tiene que quedar todo repartido'
                  : `Cómo se reparte en los servicios de ${destinoNombre} — tiene que quedar todo repartido`}
              </p>
              <PaymentAllocationEditor
                lines={lines} value={reparto} onChange={setReparto} amount={valor} disabled={enviando}
                bySupplier={deLaTa} supplierOnly={deLaTa}
              />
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
