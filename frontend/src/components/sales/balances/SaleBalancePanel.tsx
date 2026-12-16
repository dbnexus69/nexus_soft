import { useEffect, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import * as api from '../../../api';
import { formatCurrency, formatSaleId } from '../../../utils/formatters';
import type { SaleBalances, SaleLoanSummary, ReceivedLoanSummary } from '../../../types';
import { SKELETON } from '../../ui/Skeleton';
import { LoanDialog } from './LoanDialog';
import { RepaymentDialog } from './RepaymentDialog';
import { ReversalDialog } from './ReversalDialog';

interface SaleBalancePanelProps {
  saleId: number;
  /** El cliente de ESTA venta: lo necesita `RepaymentDialog` para buscar "otra venta suya" al devolver con saldo. */
  clienteId: number;
  clienteName: string;
  /**
   * Avisa a quien lo contiene que prestar, devolver o revertir cambió los saldos de esta venta — por
   * ejemplo `SalePaymentsModal`, que guarda su propia copia de `getSaleBalances` para «Aplicar el saldo
   * sin aplicar» y el estado del encabezado; sin este aviso quedaban desactualizados tras una acción de
   * este panel (el panel se refresca solo, pero nadie más se entera de que cambió).
   */
  onChange?: () => void;
}

/**
 * Lo sin aplicar y lo prestado pendiente de una venta (spec 071), con la acción de prestar ese sin
 * aplicar a otra venta y, si la venta no tiene plata, la de prestarle de su T.A (el préstamo principal). Solo se pinta algo cuando hay sin aplicar, prestado pendiente o recibido
 * pendiente — la mayoría de las ventas no tiene ninguno de los tres.
 *
 * «Devolver»/«Revertir» se ofrecen sobre los préstamos que esta venta RECIBIÓ (`GET
 * /sales/:id/loans-received`), no sobre los que prestó: es ahí donde vive el estado `prestamo`, la
 * deuda que hay que resolver. Los que esta venta prestó (`GET /sales/:id/loans`) solo se listan a
 * modo informativo, sin acciones — esas se manejan desde la venta que los recibió. Las dos listas
 * salen de la base, no de la memoria de la visita: siguen disponibles aunque el préstamo se haya
 * creado en una visita anterior, no solo en la actual.
 */
export function SaleBalancePanel({ saleId, clienteId, clienteName, onChange }: SaleBalancePanelProps) {
  const [balances, setBalances] = useState<SaleBalances | null>(null);
  const [prestamos, setPrestamos] = useState<SaleLoanSummary[]>([]);
  const [prestamosRecibidos, setPrestamosRecibidos] = useState<ReceivedLoanSummary[]>([]);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [prestando, setPrestando] = useState<'venta' | 'ta' | null>(null);
  const [accionPrestamo, setAccionPrestamo] = useState<{ prestamo: ReceivedLoanSummary; accion: 'devolver' | 'revertir' | 'revertirDevolucion' } | null>(null);

  useEffect(() => {
    let vivo = true;
    setError('');
    Promise.all([api.getSaleBalances(saleId), api.getSaleLoans(saleId), api.getReceivedLoans(saleId)])
      .then(([b, p, r]) => { if (vivo) { setBalances(b); setPrestamos(p); setPrestamosRecibidos(r); } })
      .catch(() => { if (vivo) setError('No se pudieron cargar los saldos de esta venta.'); });
    return () => { vivo = false; };
  }, [saleId, refreshKey]);

  if (error) {
    return (
      <p className="flex items-center gap-2 px-4 sm:px-6 text-xs text-warning">
        <AlertCircle size={14} /> {error}
      </p>
    );
  }

  if (!balances) return <div className={`${SKELETON} mx-4 sm:mx-6 h-16 rounded-lg`} />;

  // Spec 071 (2026-12-15): si la venta no tiene plata (nada sin aplicar) y todavía debe, la agencia puede prestarle
  // de su T.A. Es el préstamo principal; el de otra venta queda como último recurso.
  const prestamoTa = Math.min(balances.taDisponible, balances.pendiente);
  const puedePrestarTa = balances.sinAplicar <= 0 && prestamoTa > 0;
  const hayAlgo = puedePrestarTa || balances.sinAplicar > 0 || balances.prestadoPendiente > 0
    || balances.recibidoPrestamoPendiente > 0 || prestamos.length > 0 || prestamosRecibidos.length > 0;
  if (!hayAlgo) return null;

  return (
    <section className="px-4 sm:px-6 py-4">
      <h3 className="font-heading text-sm font-semibold text-primary dark:text-white mb-2.5">
        Saldo de esta venta
      </h3>
      {/* `T.A disponible` solo se muestra junto al botón: sola, en una venta sin pendiente, no dice nada útil. */}
      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3">
        {balances.sinAplicar > 0 && (
          <div>
            <dt className="text-xs text-accent dark:text-slate-400">Sin aplicar</dt>
            <dd className="text-sm font-semibold text-primary dark:text-white tabular-nums">{formatCurrency(balances.sinAplicar)}</dd>
          </div>
        )}
        {balances.prestadoPendiente > 0 && (
          <div>
            <dt className="text-xs text-accent dark:text-slate-400">Prestado pendiente</dt>
            <dd className="text-sm font-semibold text-highlight tabular-nums">{formatCurrency(balances.prestadoPendiente)}</dd>
          </div>
        )}
        {balances.recibidoPrestamoPendiente > 0 && (
          <div>
            {/* Por qué esta venta muestra «Préstamo pendiente» aunque sus propios servicios ya estén
                cubiertos: recibió esta plata de otra venta y su cliente todavía no la repone. */}
            <dt className="text-xs text-accent dark:text-slate-400">Recibido en préstamo, pendiente de reponer</dt>
            <dd className="text-sm font-semibold text-highlight tabular-nums">{formatCurrency(balances.recibidoPrestamoPendiente)}</dd>
          </div>
        )}
        {puedePrestarTa && (
          <div>
            <dt className="text-xs text-accent dark:text-slate-400">T.A disponible para prestar</dt>
            <dd className="text-sm font-semibold text-primary dark:text-white tabular-nums">{formatCurrency(balances.taDisponible)}</dd>
          </div>
        )}
      </dl>

      {puedePrestarTa && (
        <button
          type="button"
          onClick={() => setPrestando('ta')}
          className="mt-2.5 mr-4 text-xs font-semibold text-highlight underline-offset-2 hover:underline"
        >
          Prestar de la T.A para pagarle al proveedor
        </button>
      )}

      {balances.sinAplicar > 0 && (
        <button
          type="button"
          onClick={() => setPrestando('venta')}
          className="mt-2.5 text-xs font-semibold text-highlight underline-offset-2 hover:underline"
        >
          Prestar este saldo a otra venta
        </button>
      )}

      {prestamos.map((prestamo) => (
        <p key={prestamo.id} className="mt-2 text-xs text-accent dark:text-slate-400">
          Prestó {formatCurrency(prestamo.monto)} a {prestamo.clienteName} (venta #{formatSaleId(prestamo.ventaDestinoNumero)}): pendiente {formatCurrency(prestamo.pendiente)}.
        </p>
      ))}

      {prestamosRecibidos.map((prestamo) => (
        <div key={prestamo.id} className="mt-3 rounded-lg border border-highlight/30 bg-highlight-soft px-3 py-2.5 text-xs text-highlight-ink">
          <p className="font-medium">
            {(prestamo.origen === 'ta'
              ? `Recibió ${formatCurrency(prestamo.monto)} de la T.A de la agencia: `
              : `Recibió ${formatCurrency(prestamo.monto)} de ${prestamo.clienteOrigenName} (venta #${formatSaleId(prestamo.ventaOrigenNumero ?? 0)}): `)
              + (prestamo.pendiente > 0 ? `pendiente de reponer ${formatCurrency(prestamo.pendiente)}.` : 'ya repuesto del todo.')}
          </p>
          {/* Un préstamo con devoluciones vigentes no se revierte: primero se revierten ellas, de la más reciente a la
              más antigua (también las que hizo un cobro solo, spec 073). Por eso se ofrece una cosa o la otra. */}
          <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
            {prestamo.pendiente > 0 && (
              <button type="button" onClick={() => setAccionPrestamo({ prestamo, accion: 'devolver' })} className="font-semibold underline-offset-2 hover:underline">
                Devolver
              </button>
            )}
            {prestamo.lastRepayment ? (
              <button type="button" onClick={() => setAccionPrestamo({ prestamo, accion: 'revertirDevolucion' })} className="font-semibold underline-offset-2 hover:underline">
                Revertir la última devolución ({formatCurrency(prestamo.lastRepayment.monto)})
              </button>
            ) : (
              <button type="button" onClick={() => setAccionPrestamo({ prestamo, accion: 'revertir' })} className="font-semibold underline-offset-2 hover:underline">
                Revertir préstamo
              </button>
            )}
          </div>
        </div>
      ))}

      {prestando === 'venta' && (
        <LoanDialog
          open
          origen="venta"
          ventaOrigenId={saleId}
          sinAplicarMax={balances.sinAplicar}
          onClose={() => setPrestando(null)}
          onLent={() => { setRefreshKey(k => k + 1); onChange?.(); }}
        />
      )}
      {prestando === 'ta' && (
        <LoanDialog
          open
          origen="ta"
          ventaDestinoId={saleId}
          clienteName={clienteName}
          maximo={prestamoTa}
          onClose={() => setPrestando(null)}
          onLent={() => { setRefreshKey(k => k + 1); onChange?.(); }}
        />
      )}

      {accionPrestamo && (
        <>
          <RepaymentDialog
            open={accionPrestamo.accion === 'devolver'}
            prestamoId={accionPrestamo.prestamo.id}
            clienteId={clienteId}
            clienteName={clienteName}
            pendiente={accionPrestamo.prestamo.pendiente}
            onClose={() => setAccionPrestamo(null)}
            onRepaid={() => {
              setAccionPrestamo(null);
              setRefreshKey(k => k + 1);
              onChange?.();
            }}
          />
          <ReversalDialog
            open={accionPrestamo.accion === 'revertir'}
            title="Revertir este préstamo"
            description={accionPrestamo.prestamo.origen === 'ta'
              ? 'El préstamo vuelve a la T.A de la agencia y esta venta vuelve a deber lo que cubría.'
              : 'El préstamo vuelve al sin aplicar de la venta que lo prestó y esta venta vuelve a deber lo que cubría.'}
            confirmLabel="Revertir préstamo"
            onConfirm={async (motivo) => {
              await api.revertLoan(accionPrestamo.prestamo.id, motivo);
              setAccionPrestamo(null);
              setRefreshKey(k => k + 1);
              onChange?.();
            }}
            onClose={() => setAccionPrestamo(null)}
          />
          <ReversalDialog
            open={accionPrestamo.accion === 'revertirDevolucion'}
            title="Revertir la última devolución"
            description={`La devolución de ${formatCurrency(accionPrestamo.prestamo.lastRepayment?.monto ?? 0)} se anula como si nunca se hubiera recibido: esta venta vuelve a deber ese monto del préstamo${accionPrestamo.prestamo.origen === 'ta' ? '' : ', y la venta que lo prestó deja de tenerlo sin aplicar'}. Úsalo si se registró por error, también si la hizo un cobro solo al pasar de lo que esta venta debía.`}
            confirmLabel="Revertir devolución"
            onConfirm={async (motivo) => {
              await api.revertReceipt(accionPrestamo.prestamo.lastRepayment!.id, motivo);
              setAccionPrestamo(null);
              setRefreshKey(k => k + 1);
              onChange?.();
            }}
            onClose={() => setAccionPrestamo(null)}
          />
        </>
      )}
    </section>
  );
}
