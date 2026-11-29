import { useId, useMemo, useState } from 'react';
import { ChevronDown, RefreshCw, User } from 'lucide-react';
import { AVATARS, generateAvatarUrl } from './AvatarPicker';

/**
 * El avatar en una fila compacta (2026-11-29): la imagen elegida, para qué sirve y «Elegir/Cambiar avatar», que
 * despliega la rejilla debajo, en vez de la columna entera de `AvatarPicker`. Lo usan el alta y la edición de un
 * cliente (`ClientModal`, `ClientDetailPanel`) y el alta de un usuario (`UserModal`). Sin elegir, muestra la inicial.
 */
export function AvatarField({ value, onChange, initial, hint = 'Opcional.', disabled = false }: {
  value: string;
  onChange: (avatar: string) => void;
  /** La inicial del nombre, para cuando no hay avatar. */
  initial?: string;
  /** Para qué sirve, bajo «Avatar». */
  hint?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<string[]>(AVATARS);
  const gridId = useId();
  // Si el elegido no está entre los que se muestran (se generaron otros), va primero para que se siga viendo.
  const shown = useMemo(
    () => (value && !options.includes(value) ? [value, ...options.slice(0, options.length - 1)] : options),
    [options, value],
  );
  const regenerate = () => setOptions(Array.from({ length: 20 }, () => generateAvatarUrl(Math.random().toString(36).slice(2, 10))));

  return (
    <div>
      <div className="flex items-center gap-3">
        <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-accent/10 text-xl font-bold text-accent" aria-hidden="true">
          {value ? <img src={value} alt="" className="h-full w-full object-cover" /> : initial ? initial.charAt(0).toUpperCase() : <User size={22} />}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">Avatar</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">{hint}</p>
        </div>
        <button
          type="button"
          onClick={() => setOpen(o => !o)}
          disabled={disabled}
          aria-expanded={open}
          aria-controls={gridId}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-gray-border px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight dark:text-slate-200 dark:hover:bg-slate-800"
        >
          {value ? 'Cambiar avatar' : 'Elegir avatar'}
          <ChevronDown size={14} aria-hidden="true" className={`transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>
      {open && (
        <div id={gridId} className="mt-3">
          <div role="group" aria-label="Avatares" className="grid grid-cols-5 sm:grid-cols-10 gap-1.5 rounded-xl border border-gray-border p-2">
            {shown.map((avatar, i) => {
              const selected = avatar === value;
              return (
                <button
                  key={`${avatar}-${i}`}
                  type="button"
                  aria-pressed={selected}
                  aria-label={`Avatar ${i + 1}`}
                  disabled={disabled}
                  onClick={() => onChange(avatar)}
                  className={`aspect-square overflow-hidden rounded-full border-2 p-0.5 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight ${
                    selected ? 'border-highlight bg-highlight-soft' : 'border-transparent hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <img src={avatar} alt="" className="h-full w-full object-cover" />
                </button>
              );
            })}
          </div>
          <div className="mt-1.5 flex justify-end">
            <button
              type="button"
              onClick={regenerate}
              disabled={disabled}
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-highlight hover:bg-highlight-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight"
            >
              <RefreshCw size={13} aria-hidden="true" /> Ver otros
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
