import { Loader2 } from 'lucide-react';

/**
 * La barra de guardar de «Mi empresa»: aparece abajo, fija, solo cuando hay cambios
 * sin guardar, con cuántos son. Antes el botón vivía al final de una columna larga.
 */
export function SaveBar({ changes, saving, onSave, onDiscard }: { changes: number; saving: boolean; onSave: () => void; onDiscard: () => void }) {
  if (changes === 0) return null;
  return (
    <div role="region" aria-label="Cambios sin guardar" className="sticky bottom-4 z-20 flex flex-wrap items-center justify-end gap-3 rounded-xl border border-gray-border bg-[#ffffff] px-4 py-3 shadow-lg dark:border-slate-700 dark:bg-[#131524]">
      <p className="mr-auto text-sm text-gray-600 dark:text-slate-300" aria-live="polite">
        {changes === 1 ? '1 cambio sin guardar' : `${changes} cambios sin guardar`}
      </p>
      <button
        type="button"
        onClick={onDiscard}
        disabled={saving}
        className="h-9 rounded-lg border border-gray-border px-3 text-sm font-semibold text-gray-700 hover:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
      >
        Descartar
      </button>
      <button
        type="button"
        onClick={onSave}
        disabled={saving}
        className="flex h-9 items-center gap-2 rounded-lg bg-highlight px-4 text-sm font-semibold text-white hover:bg-highlight/90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-highlight disabled:opacity-50 dark:text-slate-950"
      >
        {saving && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
        {saving ? 'Guardando…' : 'Guardar'}
      </button>
    </div>
  );
}
