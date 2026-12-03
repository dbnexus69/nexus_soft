interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

/**
 * Elegir una opción entre pocas, como un grupo de radios (spec 066): borde `gray-border` y la elegida en
 * `highlight-soft`, sin tinte por opción. Es el aspecto de `PlanTypePicker`, revisado en la fase 2 de la 064, que
 * también usan el origen del paquete y Aéreo/Terrestre del catálogo.
 */
export function SegmentedControl<T extends string>({ options, value, onChange, label, isDisabled, required, error, describedBy }: {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Nombre del grupo para el lector de pantalla. */
  label: string;
  isDisabled?: (value: T) => boolean;
  required?: boolean;
  /** Con error, el borde en rojo y el grupo marcado como inválido; `describedBy` apunta al mensaje. */
  error?: boolean;
  describedBy?: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      aria-required={required || undefined}
      aria-invalid={error || undefined}
      aria-describedby={describedBy}
      className={`inline-flex gap-1 rounded-lg border p-1 ${error ? 'border-red-500' : 'border-gray-border'}`}
    >
      {options.map(o => {
        const selected = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={isDisabled?.(o.value)}
            onClick={() => onChange(o.value)}
            className={`rounded-md px-4 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${selected
              ? 'bg-highlight-soft text-highlight-ink'
              : 'text-slate-600 hover:bg-gray-100 dark:text-slate-300 dark:hover:bg-slate-700'}`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
