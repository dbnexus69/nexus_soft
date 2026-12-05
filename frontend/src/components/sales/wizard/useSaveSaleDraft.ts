import { useState } from "react";
import { createSaleDraft, updateSaleDraft } from "../../../api/saleDrafts";
import { removeLocalDraft, withoutFiles } from "../../../utils/saleDraftStorage";
import type { WizardFormData } from "../wizardData";

/** El borrador del servidor que está editando el asistente: su id y la versión que tiene guardada. */
export interface ServerDraftRef {
  id: number;
  version: number;
}

/**
 * El caso de uso «Guardar borrador» del asistente (spec 068).
 *
 * La primera vez lo crea en el servidor y vacía la copia local de la venta nueva: desde ahí el asistente escribe
 * bajo la clave del borrador (`_d<id>`), y la próxima venta nueva empieza en blanco. Las siguientes, lo reemplaza.
 * Los vouchers no se guardan en el servidor (`withoutFiles`); quien llama avisa si había alguno. `isReady` dice si
 * ya cumple todo lo que exige una venta (`saleReadiness.ts`), para la pestaña «Borradores».
 *
 * Relanza el error original: el asistente lee el mensaje de la API.
 */
export function useSaveSaleDraft(current: ServerDraftRef | null, newSaleKey: string) {
  const [saving, setSaving] = useState(false);

  const save = async (form: WizardFormData, isReady: boolean): Promise<{ draft: ServerDraftRef; removedFiles: boolean }> => {
    setSaving(true);
    try {
      const { form: payload, removedFiles } = withoutFiles(form);
      const saved = current ? await updateSaleDraft(current.id, payload, isReady) : await createSaleDraft(payload, isReady);
      if (!current) removeLocalDraft(newSaleKey);
      return { draft: { id: saved.id, version: saved.version }, removedFiles };
    } finally {
      setSaving(false);
    }
  };

  return { save, saving };
}
