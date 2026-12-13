import api from './client';
import type { Sale, PaymentRecord, PaymentLine, SaleBalances, SaleLoanSummary, ReceivedLoanSummary, LineCorrection, CorrectionResult, CorrectionEntry, ProductVoucher } from '../types';
import type { Pagina, Recurso } from './tipos';
import type { ClienteEnCartera, Credito } from '../components/sales/credit/ClientCreditRow';
import type { TotalesCartera } from '../components/sales/credit/aging';

export async function listSales(params: Record<string, unknown>) {
  const res = await api.get<Pagina<Sale>>('/sales', { params });
  return res.data;
}

export async function getSale(id: number) {
  const res = await api.get<Recurso<Sale>>(`/sales/${id}`);
  return res.data.data;
}

// Cartera de crédito agrupada por cliente. Los totales de meta.totals son de
// toda la cartera, no de la página.
export async function getCreditPortfolio(params: Record<string, unknown>) {
  const res = await api.get<Pagina<ClienteEnCartera, { totals?: Partial<TotalesCartera> }>>('/sales/credit', { params });
  return res.data;
}

/**
 * Los créditos de UN cliente, ya clasificados por tramo de antigüedad.
 *
 * Antes esto se hacía con `listSales({ clientId, perPage: 50 })` y se filtraba
 * en el navegador: se traía la venta entera con todos sus productos para leer
 * cuatro campos, y se cortaba en 50 sin mirar `meta.totalPages`.
 */
export async function getClientCredits(clientId: number, params: Record<string, unknown> = {}) {
  const res = await api.get<Pagina<Credito>>(`/sales/credit/${clientId}`, { params });
  return res.data;
}

// Todos los productos de la venta. Lo usa el voucher, que necesita la venta entera.
export async function getSaleProducts(id: number) {
  const res = await api.get(`/sales/${id}/products`);
  return res.data.data;
}

// Una sola categoría, al abrir esa sección del detalle.
export async function getSaleProductsByCategory(id: number, category: string) {
  const res = await api.get(`/sales/${id}/products/${category}`);
  return res.data.data;
}

/** Lo que devuelve `POST /sales`: la venta recién creada y la línea de cada producto, para subir sus vouchers. */
export interface VentaCreada {
  id: number;
  numero: number | null;
  clientId: number;
  total: number;
  status: Sale['status'];
  products: Array<{ category: string; index: number; detalleId: string | null }>;
}

export async function createSale(data: Record<string, unknown>) {
  const res = await api.post<Recurso<VentaCreada>>('/sales', data);
  return res.data.data;
}

export async function updateSale(id: number, data: Record<string, unknown>) {
  const res = await api.put(`/sales/${id}`, data);
  return res.data.data;
}

export async function voidSale(id: number, reason: string) {
  const res = await api.post(`/sales/${id}/cancellation`, { reason });
  return res.data.data;
}

export async function registerPayment(saleId: number, data: Record<string, unknown>) {
  const res = await api.post(`/sales/${saleId}/payments`, data);
  return res.data.data;
}

export async function getSalePayments(saleId: number) {
  const res = await api.get<Recurso<PaymentRecord[]>>(`/sales/${saleId}/payments`);
  return res.data.data;
}

/** Spec 069: los servicios de la venta con lo ya abonado al proveedor y a la agencia, para repartir un abono. */
export async function getSalePaymentLines(saleId: number) {
  const res = await api.get<Recurso<PaymentLine[]>>(`/sales/${saleId}/payment-lines`);
  return res.data.data;
}

/** Spec 071: lo recibido, aplicado, sin aplicar, prestado pendiente y pendiente de la venta. */
export async function getSaleBalances(saleId: number) {
  const res = await api.get<Recurso<SaleBalances>>(`/sales/${saleId}/saldos`);
  return res.data.data;
}

/** Spec 071: préstamos vigentes que esta venta prestó, con algo todavía pendiente de reponer. */
export async function getSaleLoans(saleId: number) {
  const res = await api.get<Recurso<SaleLoanSummary[]>>(`/sales/${saleId}/loans`);
  return res.data.data;
}

/** Spec 071: préstamos vigentes que esta venta recibió, con algo todavía pendiente de reponer. */
export async function getReceivedLoans(saleId: number) {
  const res = await api.get<Recurso<ReceivedLoanSummary[]>>(`/sales/${saleId}/loans-received`);
  return res.data.data;
}

// Los productos se crean con la venta, en `createSale`; no hay alta ni baja de
// productos sueltos. Los vouchers del proveedor de cada uno son archivos (spec 061,
// hasta 5 por línea, internos): se suben aparte, a la línea (`detalleId`) que
// devuelve `createSale`, y el detalle de la venta agrega, baja y quita después.
export async function uploadProductVoucher(saleId: number, detalleId: string, file: Blob, fileName: string) {
  const body = new FormData();
  body.append('file', file, fileName);
  const res = await api.post<Recurso<ProductVoucher>>(`/sales/${saleId}/products/${detalleId}/vouchers`, body, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return res.data.data;
}

export async function listProductVouchers(saleId: number) {
  const res = await api.get<Recurso<ProductVoucher[]>>(`/sales/${saleId}/product-vouchers`);
  return res.data.data;
}

/** URL firmada (5 min) que el navegador baja con el nombre original del archivo. */
export async function getProductVoucherUrl(saleId: number, voucherId: number) {
  const res = await api.get<Recurso<{ url: string; expiraEn: number }>>(`/sales/${saleId}/product-vouchers/${voucherId}/download`);
  return res.data.data;
}

export async function deleteProductVoucher(saleId: number, detalleId: string, voucherId: number) {
  await api.delete(`/sales/${saleId}/products/${detalleId}/vouchers/${voucherId}`);
}

/** Lo que va aparte del PDF de la venta: los vouchers de la reserva de cada línea (spec 062). */
export interface VoucherExtras {
  includeReservationVouchers?: boolean;
  /** Spec 062: solo los vouchers de la reserva de estas líneas (el envío al crear la venta); sin él, todos. */
  reservationVoucherLineIds?: string[];
}

type SignedFile = { name: string; fileName: string; url: string };

/**
 * URL firmada (5 min) del voucher en PDF; lo genera y lo guarda el servidor (spec 011). Con la casilla, también las
 * de los vouchers de la reserva que se pueden enviar.
 */
export async function getVoucherUrl(saleId: number, extras: VoucherExtras = {}) {
  const params = {
    ...(extras.includeReservationVouchers ? { includeReservationVouchers: 'true' } : {}),
  };
  const res = await api.get<Recurso<{ url: string; expiraEn: number; reservationVouchers?: SignedFile[] }>>(
    `/sales/${saleId}/voucher`, { params },
  );
  return res.data.data;
}

/** Solo lo marcado se adjunta: sin la casilla, el correo lleva el voucher solo (spec 062). */
export async function sendVoucher(saleId: number, extras: VoucherExtras = {}) {
  const body = {
    ...(extras.includeReservationVouchers ? { includeReservationVouchers: true } : {}),
    ...(extras.reservationVoucherLineIds ? { reservationVoucherLineIds: extras.reservationVoucherLineIds } : {}),
  };
  const res = await api.post<Recurso<{ enviadoA: string; enviadoAt: string }>>(
    `/sales/${saleId}/send-voucher`, Object.keys(body).length ? body : undefined,
  );
  return res.data.data;
}


export async function updateReviewStatus(id: number, isReviewed: boolean) {
  const res = await api.patch(`/sales/${id}/review-status`, { isReviewed });
  return res.data.data;
}

// ── Corregir un servicio (spec 045) ──────────────────────────────────────────
// Los errores se relanzan crudos: el formulario lee `response.data.error` (409, 422 por campo).

/** Un servicio de la venta en la forma de su formulario, con lo bloqueado y la versión de la venta. */
export async function getLineForCorrection(saleId: number, lineId: string) {
  const res = await api.get<Recurso<LineCorrection>>(`/sales/${saleId}/products/${lineId}/correction`);
  return res.data.data;
}

export async function correctLine(saleId: number, lineId: string, version: number, item: Record<string, unknown>) {
  const res = await api.put<Recurso<CorrectionResult>>(`/sales/${saleId}/products/${lineId}`, { version, item });
  return res.data.data;
}

export async function listCorrections(saleId: number) {
  const res = await api.get<Recurso<CorrectionEntry[]>>(`/sales/${saleId}/corrections`);
  return res.data.data;
}
