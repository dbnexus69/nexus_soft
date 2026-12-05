import { useCallback, useRef, useState } from 'react';
import * as api from '../api/saleDrafts';
import type { SaleDraftSummary } from '../api/saleDrafts';
import { pickDraftToOpen, readLocalDraft, removeLocalDraft } from '../utils/saleDraftStorage';
import type { WizardFormData } from '../components/sales/wizardData';
import { normalizeDraft } from '../components/sales/wizard/normalizeDraft';

/** Un borrador listo para el asistente: id, versión del servidor y el formulario que se abre. */
export interface OpenedSaleDraft {
  id: number;
  version: number;
  form: WizardFormData;
}

/**
 * El estado de la pestaña «Borradores» (spec 068): los borradores propios, abrir uno y descartarlo.
 *
 * Como `useQuotes`, una respuesta tardía no pisa a la última: ni en el listado ni al abrir. Las acciones relanzan
 * el error original para que la pantalla lea el mensaje de la API. `localKey(id)` da la clave de la copia local de
 * cada borrador: la decide la pantalla, que conoce al usuario y su agencia.
 */
export function useSaleDrafts(localKey: (draftId: number) => string) {
  const [drafts, setDrafts] = useState<SaleDraftSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const lastRequest = useRef(0);

  const reload = useCallback(async () => {
    const request = ++lastRequest.current;
    setLoading(true);
    try {
      const list = await api.listSaleDrafts();
      if (request === lastRequest.current) setDrafts(list);
    } catch (err) {
      if (request === lastRequest.current) console.error('[SALE_DRAFTS_LOAD_FAILED]', err);
    } finally {
      if (request === lastRequest.current) setLoading(false);
    }
  }, []);

  /** El formulario a abrir: la copia local si sigue sobre la versión del servidor, si no la del servidor; al día (spec 012, 048). */
  const lastOpen = useRef(0);
  const openDraft = useCallback(async (id: number): Promise<OpenedSaleDraft | null> => {
    const request = ++lastOpen.current;
    try {
      const server = await api.getSaleDraft(id);
      if (request !== lastOpen.current) return null;
      return { id: server.id, version: server.version, form: normalizeDraft(pickDraftToOpen(server, readLocalDraft(localKey(id)))) };
    } catch (err) {
      if (request !== lastOpen.current) return null;
      throw err;
    }
  }, [localKey]);

  /** Descartar es borrarlo de verdad, en el servidor y su copia local. */
  const discardDraft = useCallback(async (id: number) => {
    await api.deleteSaleDraft(id);
    removeLocalDraft(localKey(id));
    await reload();
  }, [localKey, reload]);

  return { drafts, loading, reload, openDraft, discardDraft };
}
