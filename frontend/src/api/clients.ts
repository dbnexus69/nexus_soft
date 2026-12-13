import api from './client';
import type { Client, ClientBalances } from '../types';
import type { Pagina, Recurso } from './tipos';

export async function listClients(params: Record<string, unknown>) {
  const res = await api.get<Pagina<Client>>('/clients', { params });
  return res.data;
}

export async function getClient(id: number) {
  const res = await api.get<Recurso<Client>>(`/clients/${id}`, { params: { includeSales: true } });
  return res.data.data;
}

export async function createClient(data: Record<string, unknown>) {
  // Responde el id, el número y lo que se mandó (spec 034).
  const res = await api.post<Recurso<Partial<Client> & { id: number; numero: number | null }>>('/clients', data);
  return res.data.data;
}

export async function updateClient(id: number, data: Record<string, unknown>) {
  const res = await api.put<Recurso<Client>>(`/clients/${id}`, data);
  return res.data.data;
}

/** Activa o desactiva: con `status`, el estado pedido (no lo contrario de lo que haya en la base). */
export async function toggleClientStatus(id: number, status?: Client['status']) {
  const res = await api.patch<Recurso<Client>>(`/clients/${id}/toggle-status`, status ? { status } : {});
  return res.data.data;
}

/** Sugerencias de destino de preferencia: de toda la agencia, hasta 10 (spec 017). */
export async function suggestDestinations(search: string) {
  const res = await api.get<Recurso<string[]>>('/clients/destinations', { params: { search } });
  return res.data.data;
}

/** Spec 071: el disponible y el pendiente de recuperar del cliente, sumado entre todas sus ventas. */
export async function getClientBalances(id: number) {
  const res = await api.get<Recurso<ClientBalances>>(`/clients/${id}/saldos`);
  return res.data.data;
}
