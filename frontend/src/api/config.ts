import api from './client';

import { CATALOGS } from '../components/config/catalogs';

/**
 * Traducción de la clave del frontend (camelCase) a la sección de la API
 * (kebab-case). Se deriva de la definición de los catálogos: era un mapa
 * literal aquí, una quinta lista de las mismas ocho secciones que había que
 * mantener a mano.
 */
const SECTION_MAP: Record<string, string> =
  Object.fromEntries(CATALOGS.map(c => [c.id, c.seccion]));

export async function getAllConfig() {
  const res = await api.get('/config/all');
  return res.data.data;
}

// Detalle completo de un elemento. El listado viene ligero: esto se pide
// cuando el usuario elige uno concreto.
export async function getConfigItem(section: string, id: number) {
  const urlSection = SECTION_MAP[section] || section;
  const res = await api.get(`/config/${urlSection}/${id}`);
  return res.data.data;
}

export async function getConfigSection(section: string, params: any = {}) {
  const urlSection = SECTION_MAP[section] || section;
  const res = await api.get(`/config/${urlSection}`, { params });
  return res.data;
}

export async function createConfigItem(section: string, data: Record<string, unknown>) {
  const urlSection = SECTION_MAP[section] || section;
  const res = await api.post(`/config/${urlSection}`, data);
  return res.data.data;
}

export async function updateConfigItem(section: string, id: number, data: Record<string, unknown>) {
  const urlSection = SECTION_MAP[section] || section;
  const res = await api.put(`/config/${urlSection}/${id}`, data);
  return res.data.data;
}

export async function deleteConfigItem(section: string, id: number) {
  const urlSection = SECTION_MAP[section] || section;
  await api.delete(`/config/${urlSection}/${id}`);
}

/** La inversa de `deleteConfigItem` en los catálogos que desactivan en vez de borrar (medios de pago): solo cambia el estado. */
export async function reactivateConfigItem(section: string, id: number) {
  const urlSection = SECTION_MAP[section] || section;
  const res = await api.post(`/config/${urlSection}/${id}/reactivate`);
  return res.data.data;
}

export interface SupplierDocument {
  id: number;
  name: string;
  originalName: string;
  url: string;
  mimeType: string;
  createdAt: string;
}

// Documentos de proveedor (spec 060): viven dentro del formulario de Paquetes, no en su propia sección.
export async function listSupplierDocuments(supplierName: string) {
  const res = await api.get<{ data: SupplierDocument[] }>('/config/packages/documents', { params: { supplierName } });
  return res.data.data;
}

export async function uploadSupplierDocument(supplierName: string, file: File) {
  const body = new FormData();
  body.append('file', file);
  body.append('supplierName', supplierName);
  const res = await api.post<{ data: SupplierDocument }>('/config/packages/documents', body, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
  return res.data.data;
}

export async function deleteSupplierDocument(id: number) {
  await api.delete(`/config/packages/documents/${id}`);
}

/** URL firmada (5 min) para ver el documento desde Ventas (spec 060, decisión 12), de solo lectura. */
export async function getSupplierDocumentUrl(id: number) {
  const res = await api.get<{ data: { url: string; expiraEn: number } }>(`/config/packages/documents/${id}/url`);
  return res.data.data;
}
