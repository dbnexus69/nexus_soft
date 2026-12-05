import type { WizardFormData } from '../components/sales/wizardData';
import type { SaleDraft } from '../api/saleDrafts';

/**
 * La copia local del asistente de venta: solo persistencia en este navegador, sin red.
 *
 * Hay una por cada venta en curso (spec 068): la venta nueva tiene su clave y cada borrador del servidor la suya
 * (`_d<id>`), así que abrir un borrador no pisa la venta a medias de otro. La empresa entra en la clave, no solo el
 * usuario: al suplantar, el superadministrador conserva su userId, y un borrador de una agencia no debe
 * rehidratarse en otra.
 *
 * La copia viva está en memoria: el asistente se desmonta al cambiar de módulo, y `localStorage` no sirve de copia
 * única porque los vouchers viajan en base64 y pueden superar su cupo (~5 MB), en cuyo caso la escritura falla.
 */

const PREFIX = 'nexus_new_sale_draft_';

/**
 * Lo que se guarda por clave. `serverVersion` es la versión del borrador del servidor sobre la que se hizo esta
 * copia (`SaleDraft.version`); no la tiene la venta nueva.
 */
export interface LocalDraft {
  form: WizardFormData;
  serverVersion?: number;
}

const inMemory = new Map<string, LocalDraft>();

export function localDraftKey(empresaId: number | string | undefined, userId: number | string | undefined, serverDraftId?: number | null): string {
  return `${PREFIX}${empresaId || 'sin-empresa'}_${userId || 'unknown'}${serverDraftId ? `_d${serverDraftId}` : ''}`;
}

/** Antes de la spec 068 se guardaba el formulario a secas; se lee igual, como la copia de una venta nueva. */
function fromStored(value: unknown): LocalDraft | null {
  if (!value || typeof value !== 'object') return null;
  if ('form' in value) return value as LocalDraft;
  return { form: value as WizardFormData };
}

export function readLocalDraft(key: string): LocalDraft | null {
  const live = inMemory.get(key);
  if (live) return live;
  try {
    const saved = localStorage.getItem(key);
    return saved ? fromStored(JSON.parse(saved)) : null;
  } catch {
    return null;
  }
}

export function writeLocalDraft(key: string, draft: LocalDraft): void {
  inMemory.set(key, draft);
  try {
    localStorage.setItem(key, JSON.stringify(draft));
  } catch (error) {
    // Sin esto, al recargar se restauraría una versión vieja sin avisar.
    localStorage.removeItem(key);
    console.warn('[DRAFT_LOCAL_SAVE_FAILED]', error);
  }
}

export function removeLocalDraft(key: string): void {
  inMemory.delete(key);
  localStorage.removeItem(key);
}

/**
 * Qué formulario abrir para un borrador del servidor: la copia local si se hizo sobre la versión que el servidor
 * sigue teniendo (lleva cambios sin guardar); si no, la del servidor, porque alguien lo guardó después desde otro
 * equipo y la copia local está vieja.
 */
export function pickDraftToOpen(server: SaleDraft, local: LocalDraft | null): WizardFormData {
  return local && local.serverVersion === server.version ? local.form : server.data;
}

/**
 * El formulario sin archivos, para guardarlo en el servidor: los vouchers no van en un borrador (spec 068), se
 * adjuntan al completar la venta. Devuelve si quitó alguno, para avisarlo.
 */
export function withoutFiles(form: WizardFormData): { form: WizardFormData; removedFiles: boolean } {
  let removedFiles = false;
  const copy = { ...form } as Record<string, unknown>;
  for (const [key, value] of Object.entries(copy)) {
    if (!Array.isArray(value)) continue;
    copy[key] = value.map((item) => {
      if (!item || typeof item !== 'object') return item;
      const { voucher, vouchers, ...rest } = item as Record<string, unknown>;
      if (voucher || (Array.isArray(vouchers) && vouchers.length)) removedFiles = true;
      return 'voucher' in item || 'vouchers' in item ? rest : item;
    });
  }
  return { form: copy as unknown as WizardFormData, removedFiles };
}

/**
 * Olvida las copias de un usuario: llevan documentos y fechas de nacimiento de pasajeros, y en un equipo
 * compartido no deben quedar para el siguiente. Solo al cerrar sesión a mano: si la sesión caduca, una venta a
 * medias se conserva (spec 039, H14). Incluye las de sus borradores del servidor (`_d<id>`), que siguen guardados
 * allí.
 */
export function forgetUserDrafts(userId: number | string): void {
  const belongsToUser = (key: string) => {
    if (!key.startsWith(PREFIX)) return false;
    const [, user] = key.slice(PREFIX.length).split('_');
    return user === String(userId);
  };
  for (const key of [...inMemory.keys()]) {
    if (belongsToUser(key)) inMemory.delete(key);
  }
  try {
    for (const key of Object.keys(localStorage)) {
      if (belongsToUser(key)) localStorage.removeItem(key);
    }
  } catch (error) {
    console.warn('[DRAFT_CLEANUP_FAILED]', error);
  }
}
