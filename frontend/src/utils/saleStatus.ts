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
