import api from './client';
import type { Recurso } from './tipos';

/** Un préstamo recién creado, con el reparto que se le aplicó a la venta destino (spec 071). */
export interface LoanResult {
  id: number;
  origen: 'venta' | 'ta';
  ventaOrigenId: number | null;
  ventaDestinoId: number;
  monto: number;
  allocations: Array<{ lineId: string; supplierAmount: number; agencyAmount: number }>;
}

/** Una devolución de préstamo recién registrada. */
export interface RepaymentResult {
  id: string;
  prestamoId: number;
  tipo: 'devolucion_prestamo' | 'traslado_saldo';
  monto: number;
}

/** El resultado de anular un ingreso o revertir un préstamo/una devolución: solo cambia de estado. */
export interface EstadoResult {
  id: string | number;
  estado: string;
}

/**
 * Presta `monto` a `ventaDestinoId`, repartido entre sus servicios: del sin aplicar de `ventaOrigenId` (`origen:
 * 'venta'`, el último recurso) o de la T.A de la propia venta destino (`origen: 'ta'`, sin venta de origen).
 */
export async function createLoan(data: {
  origen: 'venta' | 'ta'; ventaOrigenId?: number; ventaDestinoId: number; monto: number;
  allocations: Array<{ lineId: string; supplierAmount: number; agencyAmount: number }>;
}) {
  const res = await api.post<Recurso<LoanResult>>('/balance-loans', data);
  return res.data.data;
}

/** Revierte un préstamo vigente (sin devoluciones vigentes). */
export async function revertLoan(id: number, motivo: string) {
  const res = await api.post<Recurso<EstadoResult>>(`/balance-loans/${id}/revert`, { motivo });
  return res.data.data;
}

/** Devuelve (parte de) un préstamo: en efectivo o con el saldo sin aplicar de otra venta de quien devuelve. */
export async function repayLoan(id: number, data: {
  monto: number; fuente: 'efectivo' | 'saldo'; metodoPagoId?: number; referencia?: string; ventaFuenteId?: number;
}) {
  const res = await api.post<Recurso<RepaymentResult>>(`/balance-loans/${id}/repayments`, data);
  return res.data.data;
}

/** Anula un ingreso que todavía no se aplicó ni se prestó. */
export async function voidReceipt(id: string, motivo: string) {
  const res = await api.post<Recurso<EstadoResult>>(`/cash-receipts/${id}/anular`, { motivo });
  return res.data.data;
}

/** Revierte una devolución, solo si es la más reciente de su préstamo. */
export async function revertReceipt(id: string, motivo: string) {
  const res = await api.post<Recurso<EstadoResult>>(`/cash-receipts/${id}/revert`, { motivo });
  return res.data.data;
}

/**
 * Spec 074: corrige un abono ya aplicado — revierte la aplicación (no el ingreso, que queda sin
 * aplicar para volver a registrarse o aplicarse bien). No sirve para la que financia un préstamo:
 * esa se revierte con `revertLoan` (deshace el préstamo entero).
 */
export async function revertPayment(id: string, motivo: string) {
  const res = await api.post<Recurso<EstadoResult>>(`/payments/${id}/revert`, { motivo });
  return res.data.data;
}
