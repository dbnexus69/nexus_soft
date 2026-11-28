import { Loader2 } from 'lucide-react';
import { Button } from '../ui/Button';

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
      {/* El botón principal de la aplicación (spec 064, regla 7), no uno teal hecho a mano. */}
      <Button variant="outline" onClick={onDiscard} disabled={saving}>Descartar</Button>
      <Button onClick={onSave} disabled={saving} className="gap-2">
        {saving && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
        {saving ? 'Guardando…' : 'Guardar'}
      </Button>
    </div>
  );
}
