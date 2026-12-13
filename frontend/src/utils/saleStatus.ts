import type { Sale } from '../types';

/**
 * El estado de una venta en palabras, para mostrarlo: el valor guardado ("credito") no se enseña
 * tal cual. Un solo mapa para todas las pantallas que lo pintan.
 */
export const SALE_STATUS_LABELS: Record<Sale['status'], string> = {
  credito: 'En crédito',
  abonado: 'Abonado',
  pagado: 'Pagado',
  prestamo: 'Préstamo pendiente',
  anulado: 'Anulada',
};

export const saleStatusLabel = (status: string): string => SALE_STATUS_LABELS[status as Sale['status']] ?? status;

/**
 * El estado de cobro que tendrá la venta según lo pagado. Réplica de `estadoSegunPago`
 * (backend/src/services/saleTotals.js), que es quien lo decide al guardar: cambia las dos a la vez.
 * `anulado` no sale de aquí: es una decisión del operador, no una consecuencia de las cifras.
 *
 * `recibidoPendiente` (spec 071) se antepone a lo que digan `paid`/`total`: una venta no se cierra
 * con un préstamo de otra sin reponer, aunque sus propios servicios ya estén del todo repartidos.
 */
export const saleStatusFromPayments = (
  paid: number, total: number, recibidoPendiente = 0,
): Exclude<Sale['status'], 'anulado'> =>
  recibidoPendiente > 0 ? 'prestamo' : paid >= total ? 'pagado' : paid > 0 ? 'abonado' : 'credito';
