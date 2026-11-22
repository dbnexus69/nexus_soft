import api from './client';
import type { Flight, CheckinCounts, CruiseCalendarEvent } from '../types';
import type { Pagina, Recurso } from './tipos';

export async function listFlights(params: Record<string, unknown>) {
  const res = await api.get<Pagina<Flight>>('/flights', { params });
  return res.data;
}

/** Cruceros del mismo calendario, solo para verlos (spec 042) — sin paginar, sin check-in. */
export async function listCruisesCalendar(params: Record<string, unknown>) {
  const res = await api.get<Recurso<CruiseCalendarEvent[]>>('/flights/cruises-calendar', { params });
  return res.data.data;
}

/**
 * Check-ins de vuelo, paginados y con los contadores por estado en
 * `meta.counts`. Sustituye a las tres llamadas que la pantalla hacía contra
 * `listFlights` con filtros distintos.
 */
export async function listCheckins(params: Record<string, unknown>) {
  const res = await api.get<Pagina<Flight, { counts?: CheckinCounts; criticalHours?: number }>>('/flights/checkins', { params });
  return res.data;
}

export async function updateCheckin(id: string, data: Record<string, unknown> | FormData) {
  const isFormData = data instanceof FormData;
  const res = await api.put<Recurso<{ emailStatus?: string }>>(`/flights/${id}/checkin`, data, {
    headers: isFormData ? { 'Content-Type': 'multipart/form-data' } : undefined,
  });
  return res.data.data;
}

/**
 * Cancela el check-in de un tramo. El motivo es obligatorio (5-255 caracteres)
 * y lo valida el servidor, que responde 422 con el detalle por campo.
 */
export async function cancelCheckin(id: string, reasonCanceled: string) {
  const res = await api.post(`/flights/${id}/checkin/cancellation`, { reasonCanceled });
  return res.data.data;
}
