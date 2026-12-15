import { useState } from 'react';
import { Modal } from '../../ui/Modal';
import { Button } from '../../ui/Button';
import { FormField, Select, Input, CurrencyInput } from '../../ui/Form';
import { AsyncCombobox, type AsyncOption } from '../../ui/AsyncCombobox';
import { useData } from '../../../context/DataContext';
import * as api from '../../../api';
import { formatCurrency, formatSaleId } from '../../../utils/formatters';
import { cents, formatPesos } from '../../../utils/paymentAllocation';
import type { RepaymentResult } from '../../../api/balances';

interface RepaymentDialogProps {
  open: boolean;
  prestamoId: number;
  /** De quién devuelve: su venta destino recibió el préstamo (spec 071: la devolución sale de SU saldo o de su plata). */
  clienteId: number;
  clienteName: string;
  /** Lo que queda pendiente de este préstamo, para no ofrecer devolver de más. */
  pendiente: number;
  onClose: () => void;
  onRepaid: (result: RepaymentResult) => void;
}

/**
 * Devolver (parte de) un préstamo entre ventas (spec 071): en efectivo/transferencia (ingreso nuevo
 * del cliente que devuelve) o con el saldo sin aplicar de OTRA venta suya (traslado, sin plata
 * nueva). El dinero entra siempre al sin aplicar de la venta de origen del préstamo, nunca como
 * abono de la venta de quien devuelve. En un préstamo de la T.A vuelve a la agencia (spec 071, 2026-12-15).
 */
export function RepaymentDialog({ open, prestamoId, clienteId, clienteName, pendiente, onClose, onRepaid }: RepaymentDialogProps) {
  const { data } = useData();
  const [monto, setMonto] = useState('');
  const [fuente, setFuente] = useState<'efectivo' | 'saldo'>('efectivo');
  const [metodo, setMetodo] = useState('');
  const [referencia, setReferencia] = useState('');
  const [ventaFuenteId, setVentaFuenteId] = useState('');
  const [ventaFuenteLabel, setVentaFuenteLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const valor = cents(monto);

  const cerrar = () => {
    setMonto(''); setFuente('efectivo'); setMetodo(''); setReferencia('');
    setVentaFuenteId(''); setVentaFuenteLabel(''); setError(null);
    onClose();
  };

  const buscarVentasDelCliente = async (q: string): Promise<AsyncOption[]> => {
    const res = await api.listSales({ clientId: clienteId, search: q || undefined, perPage: 10, sortBy: 'creadoAt', sortOrder: 'desc' });
    return (res.data || []).map((s: any) => ({
      value: String(s.id),
      label: `#${formatSaleId(s.numero ?? s.id)} · ${formatCurrency(s.total)}`,
      data: s,
    }));
  };

  const enviar = async () => {
    if (valor <= 0) { setError('Escribe el monto a devolver'); return; }
    if (valor > cents(pendiente)) { setError(`No puede superar lo pendiente, que es ${formatPesos(pendiente)}.`); return; }
    if (fuente === 'saldo' && !ventaFuenteId) { setError('Elige de qué venta del cliente sale el saldo'); return; }
    setEnviando(true);
    setError(null);
    try {
      const result = await api.repayLoan(prestamoId, {
        monto: valor,
        fuente,
        metodoPagoId: fuente === 'efectivo' && metodo ? Number(metodo) : undefined,
        referencia: fuente === 'efectivo' && referencia ? referencia : undefined,
        ventaFuenteId: fuente === 'saldo' ? Number(ventaFuenteId) : undefined,
      });
      onRepaid(result);
      cerrar();
    } catch (err: any) {
      setError(err?.response?.data?.error?.message || 'No se pudo registrar la devolución.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Modal
      isOpen={open}
      onClose={cerrar}
      title={`Devolver el préstamo de ${clienteName}`}
      size="lg"
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={cerrar} disabled={enviando}>Cancelar</Button>
          <Button size="sm" onClick={enviar} disabled={enviando || valor <= 0}>
            {enviando ? 'Registrando…' : 'Registrar devolución'}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 p-1">
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Pendiente de este préstamo:{' '}
          <span className="font-semibold tabular-nums text-slate-900 dark:text-white">{formatCurrency(pendiente)}</span>
        </p>

        <FormField label="Monto a devolver" className="sm:max-w-xs">
          <CurrencyInput value={monto} onChange={setMonto} placeholder="0" disabled={enviando} />
        </FormField>

        <FormField label="Fuente de la devolución">
          <div className="flex gap-4 text-sm">
            <label className="flex items-center gap-1.5">
              <input type="radio" name="fuente" checked={fuente === 'efectivo'} onChange={() => setFuente('efectivo')} disabled={enviando} />
              Efectivo o transferencia
            </label>
            <label className="flex items-center gap-1.5">
              <input type="radio" name="fuente" checked={fuente === 'saldo'} onChange={() => setFuente('saldo')} disabled={enviando} />
              Saldo de otra venta de {clienteName}
            </label>
          </div>
        </FormField>

        {fuente === 'efectivo' ? (
          <>
            <FormField label="Forma de pago">
              <Select
                value={metodo}
                onChange={e => setMetodo(e.target.value)}
                options={[
                  { value: '', label: 'Sin especificar' },
                  ...(data.config.paymentMethods || []).map((p: any) => ({ value: String(p.id), label: p.name })),
                ]}
              />
            </FormField>
            <FormField label="Referencia (opcional)">
              <Input value={referencia} onChange={e => setReferencia(e.target.value)} placeholder="Número de transferencia, recibo…" />
            </FormField>
          </>
        ) : (
          <FormField label={`Venta de ${clienteName} de la que sale el saldo`}>
            <AsyncCombobox
              value={ventaFuenteLabel}
              onChange={(val, opt) => { setVentaFuenteId(opt ? val : ''); setVentaFuenteLabel(opt ? opt.label : val); }}
              fetchOptions={buscarVentasDelCliente}
              placeholder="Buscar por número…"
              disabled={enviando}
              emptyText="Sin ventas con ese criterio"
            />
          </FormField>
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
