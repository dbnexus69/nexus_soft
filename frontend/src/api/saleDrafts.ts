import api from './client';
import type { Recurso } from './tipos';
import type { WizardFormData } from '../components/sales/wizardData';

/**
 * Borradores de venta en el servidor (spec 068): solo el transporte. Un borrador guarda el formulario del
 * asistente tal cual, sin archivos; la venta nace al completarlo, con `createSale` y su `draftId`.
 */

/** Una fila de la pestaña «Borradores». El día y la hora van en Bogotá, por separado (spec 048). */
export interface SaleDraftSummary {
  id: number;
  clientName: string | null;
  total: number;
  servicesCount: number;
  /** Si ya cumple todo lo que exige una venta, según el asistente al guardarlo. Solo una indicación. */
  isReady: boolean;
  createdDate: string;
  createdTime: string;
  updatedDate: string;
  updatedTime: string;
}

/** `version` es opaca: la copia local de un borrador recuerda sobre cuál se hizo (`utils/saleDraftStorage.ts`). */
export interface SaleDraft {
  id: number;
  version: number;
  data: WizardFormData;
  updatedDate: string;
  updatedTime: string;
}

export interface SavedSaleDraft {
  id: number;
  version: number;
  updatedDate: string;
  updatedTime: string;
}

export async function listSaleDrafts() {
  const res = await api.get<Recurso<SaleDraftSummary[]>>('/sales/drafts');
  return res.data.data;
}

export async function getSaleDraft(id: number) {
  const res = await api.get<Recurso<SaleDraft>>(`/sales/drafts/${id}`);
  return res.data.data;
}

export async function createSaleDraft(data: WizardFormData, isReady: boolean) {
  const res = await api.post<Recurso<SavedSaleDraft>>('/sales/drafts', { data, isReady });
  return res.data.data;
}

export async function updateSaleDraft(id: number, data: WizardFormData, isReady: boolean) {
  const res = await api.put<Recurso<SavedSaleDraft>>(`/sales/drafts/${id}`, { data, isReady });
  return res.data.data;
}

export async function deleteSaleDraft(id: number) {
  await api.delete(`/sales/drafts/${id}`);
}
