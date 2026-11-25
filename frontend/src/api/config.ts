import api from './client';
import type { SupplierDocument } from '../types';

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

// ── Documentos de proveedor (spec 060) ──────────────────────────────────────
// No se editan ni se reemplazan: se suben, se eligen en un paquete y se borran si nada los usa.

export async function listSupplierDocuments(supplierId: number) {
  const res = await api.get('/config/supplier-documents', { params: { supplierId } });
  return res.data.data as SupplierDocument[];
}

export async function uploadSupplierDocument(supplierId: number, name: string, file: File, shareWithClient = false) {
  const body = new FormData();
  body.append('supplierId', String(supplierId));
  body.append('name', name);
  body.append('shareWithClient', String(shareWithClient));
  body.append('file', file, file.name);
  const res = await api.post('/config/supplier-documents', body, { headers: { 'Content-Type': 'multipart/form-data' } });
  return res.data.data as SupplierDocument;
}

/** Marca o desmarca si el documento se puede enviar al cliente; es lo único que cambia de un documento. */
export async function updateSupplierDocument(id: number, shareWithClient: boolean) {
  const res = await api.patch(`/config/supplier-documents/${id}`, { shareWithClient });
  return res.data.data as Pick<SupplierDocument, 'id' | 'shareWithClient' | 'sendable'>;
}

export async function deleteSupplierDocument(id: number) {
  await api.delete(`/config/supplier-documents/${id}`);
}

/** URL firmada (5 min) que el navegador baja con el nombre original del archivo. */
export async function getSupplierDocumentUrl(id: number) {
  const res = await api.get(`/config/supplier-documents/${id}/download`);
  return res.data.data as { url: string; expiraEn: number };
}
