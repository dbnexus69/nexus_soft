import api from './client';
import type { DashboardStats, AttentionSummary } from '../types';
import type { Recurso } from './tipos';
import { automaticHeaders } from './automatic';

/** Cifras de un periodo del informe de Estadísticas (spec 053). `billed` es lo facturado; `ta`, la TA. */
export interface PeriodFigures { sales: number; billed: number; ta: number; avgTicket: number }
/** Días `AAAA-MM-DD` de Bogotá, ambos incluidos; `null` si el rango no los tiene. */
export interface ReportRange { dateFrom: string | null; dateTo: string | null }

export interface PeriodReport {
  range: ReportRange;
  /** El periodo con el que se compara («los mismos días»); `null` sin rango o con un rango que no ha empezado. */
  previousRange: ReportRange | null;
  summary: PeriodFigures;
  previous: PeriodFigures | null;
  advisors: { name: string; ta: number; sales: number }[];
  clients: { name: string; total: number; purchases: number }[];
  paymentMethods: { name: string; sales: number }[];
}

/** `automatic`: el refresco cada 5 minutos, que no renueva la sesión (spec 058). */
export async function getDashboard(params: Record<string, unknown> = {}, { automatic = false }: { automatic?: boolean } = {}) {
  const res = await api.get<Recurso<DashboardStats>>('/stats/dashboard', { params, headers: automaticHeaders(automatic) });
  return res.data.data;
}


/** El informe de la pestaña Estadísticas: cifras del periodo, las del periodo anterior y los rankings. */
export async function getPeriodReport(params: { dateFrom?: string; dateTo?: string } = {}) {
  const res = await api.get<Recurso<PeriodReport>>('/stats/report', { params });
  return res.data.data;
}

/**
 * De lo que deben los clientes, cuánto va a los proveedores y cuánto es margen
 * de la agencia. Se pide al abrir la modal, no con el dashboard: es el detalle
 * de una cifra, no parte de la portada.
 */
export async function getCreditBreakdown(params: Record<string, unknown> = {}) {
  const res = await api.get('/stats/credit-breakdown', { params });
  return res.data.data;
}

export interface VentaIva {
  id: number;
  numero: number | null;
  fecha: string;
  cliente: string;
  total: number;
  iva: number;
  estado: string;
}

export interface RespuestaIva {
  data: VentaIva[];
  meta: {
    page: number; perPage: number; total: number; totalPages: number; hasNext: boolean; hasPrev: boolean;
    /** Totales de TODO el rango, no de la página. */
    totals: { iva: number; ventas: number; total: number };
  };
}

/** Lista paginada: se devuelve el sobre entero, porque los totales van en `meta`. */
export async function getIva(params: Record<string, unknown> = {}) {
  const res = await api.get<RespuestaIva>('/stats/iva', { params });
  return res.data;
}

/**
 * Lo que requiere acción hoy: créditos vencidos, check-ins inminentes y ventas
 * sin revisar. Un solo endpoint y un solo viaje: tres peticiones separadas
 * costarían tres veces la latencia.
 */
export async function getAttention() {
  const res = await api.get<Recurso<AttentionSummary>>('/stats/attention');
  return res.data.data;
}
