import type { Sale } from '../types';

/**
 * El estado de una venta en palabras, para mostrarlo: el valor guardado ("credito") no se enseña
 * tal cual. Un solo mapa para todas las pantallas que lo pintan.
 */
export const SALE_STATUS_LABELS: Record<Sale['status'], string> = {
  credito: 'En crédito',
  abonado: 'Abonado',
  pagado: 'Pagado',
  anulado: 'Anulada',
};

export const saleStatusLabel = (status: string): string => SALE_STATUS_LABELS[status as Sale['status']] ?? status;

/**
 * El estado de cobro que tendrá la venta según lo pagado. Réplica de `estadoSegunPago`
 * (backend/src/services/saleTotals.js), que es quien lo decide al guardar: cambia las dos a la vez.
 * `anulado` no sale de aquí: es una decisión del operador, no una consecuencia de las cifras.
 */
export const saleStatusFromPayments = (paid: number, total: number): Exclude<Sale['status'], 'anulado'> =>
  paid >= total ? 'pagado' : paid > 0 ? 'abonado' : 'credito';
