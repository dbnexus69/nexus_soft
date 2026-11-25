import { FormField, Input } from '../ui/Form';

/**
 * El formulario de una forma de cobro (cómo te pagan tus clientes). Solo tiene nombre, así que lo
 * que añade es contexto: para qué sirve, sugerencias de un clic y el aviso de repetido mientras se
 * escribe (antes solo se sabía al guardar). Las que la agencia ya tiene salen tachadas.
 */

/** Formas de cobro habituales en Colombia, para no tener que escribirlas. */
const SUGGESTIONS = ['Efectivo', 'Transferencia', 'Tarjeta de crédito', 'Tarjeta débito', 'PSE', 'Consignación', 'Datáfono', 'Nequi', 'Daviplata', 'Link de pago'];

/**
 * Para comparar nombres: sin mayúsculas, tildes ni espacios de más, también los de en medio
 * («Débito» = «debito», «Tarjeta  de crédito» = «Tarjeta de crédito»).
 */
const normalize = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * El nombre de una forma de cobro que ya existe y coincide con `name`, o null. `editingId` excluye la
 * que se está editando. La usa también la página para no dejar guardar un repetido.
 */
export function findDuplicatePaymentMethod(name: string, existing: { id: number; name: string }[] = [], editingId?: number | null): string | null {
  const wanted = normalize(name || '');
  if (!wanted) return null;
  return existing.find(m => m.id !== editingId && normalize(m.name) === wanted)?.name ?? null;
}

interface Props {
  formData: { name?: string };
  setFormData: (value: any) => void;
  errors: Record<string, string>;
  setErrors: (value: Record<string, string>) => void;
  existing: { id: number; name: string }[];
  /** El id de la que se edita (`formData.id`), para no compararla consigo misma. */
  editingId?: number | null;
}

export function PaymentMethodForm({ formData, setFormData, errors, setErrors, existing, editingId }: Props) {
  const duplicate = findDuplicatePaymentMethod(formData.name || '', existing, editingId);
  const taken = new Set(existing.filter(m => m.id !== editingId).map(m => normalize(m.name)));
  const setName = (name: string) => {
    setFormData({ ...formData, name });
    if (errors.name) setErrors({ ...errors, name: '' });
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-gray-600 dark:text-slate-300">
        Cómo te pagan tus clientes. Aparece al registrar un abono y como método de pago de la venta; para pagar a proveedores o
        comisionistas se usan los medios de pago de la agencia.
      </p>

      <FormField label="Nombre" error={errors.name || (duplicate ? `Ya existe «${duplicate}». Usa otro nombre o edita la que ya tienes.` : undefined)} className="mb-0">
        <Input
          value={formData.name || ''}
          onChange={e => setName(e.target.value)}
          placeholder="Ej. Datáfono, Nequi, PSE"
          maxLength={160}
          autoFocus
          error={errors.name || duplicate || undefined}
        />
      </FormField>

      {!editingId && (
        <div>
          <p id="payment-method-suggestions" className="mb-2 text-xs text-gray-500 dark:text-slate-400">Sugerencias (las tachadas ya existen):</p>
          <div role="group" aria-labelledby="payment-method-suggestions" className="flex flex-wrap gap-1.5">
            {SUGGESTIONS.map(s => {
              const exists = taken.has(normalize(s));
              return (
                <button
                  key={s}
                  type="button"
                  disabled={exists}
                  onClick={() => setName(s)}
                  className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight ${
                    exists
                      ? 'cursor-not-allowed border-gray-border text-gray-400 line-through dark:border-slate-700 dark:text-slate-500'
                      : normalize(formData.name || '') === normalize(s)
                        ? 'border-highlight bg-highlight-soft text-highlight-ink'
                        : 'border-gray-border text-gray-700 hover:border-highlight hover:text-highlight dark:border-slate-700 dark:text-slate-200'
                  }`}
                >
                  {s}
                  {exists && <span className="sr-only"> (ya existe)</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
