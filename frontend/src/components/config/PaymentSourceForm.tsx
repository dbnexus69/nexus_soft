import { useEffect, useRef, useState } from 'react';
import { Banknote, CreditCard, Landmark, Wallet, type LucideIcon } from 'lucide-react';
import { FormField, Input, Textarea } from '../ui/Form';
import { PAYMENT_SOURCE_TYPES, type PaymentSourceType } from '../../utils/paymentSources';

/**
 * El formulario de un medio de pago de la agencia: de dónde sale el dinero para pagar a
 * proveedores y comisionistas (docs/designs/medios-de-pago-de-la-agencia.md).
 *
 * El tipo va primero, como opciones con icono, porque define el resto: el ejemplo del nombre
 * cambia con él y los últimos cuatro dígitos solo se piden en cuentas y tarjetas. El estado solo
 * se toca al editar: un medio nuevo empieza activo.
 */

const ICONS: Record<PaymentSourceType, LucideIcon> = {
  bank_account: Landmark,
  credit_card: CreditCard,
  debit_card: CreditCard,
  cash: Banknote,
  other: Wallet,
};

const NAME_EXAMPLES: Record<PaymentSourceType, string> = {
  bank_account: 'Ej. Bancolombia ahorros',
  credit_card: 'Ej. Visa empresarial',
  debit_card: 'Ej. Débito Davivienda',
  cash: 'Ej. Caja oficina',
  other: 'Ej. Saldo a favor con el mayorista',
};

/** Los tipos que tienen número de cuenta o de tarjeta. */
const HAS_DIGITS: PaymentSourceType[] = ['bank_account', 'credit_card', 'debit_card'];

type PaymentSourceFormData = {
  id?: number; name: string; type: PaymentSourceType | ''; lastFourDigits: string; description: string; status: string;
};

const initialData = (item: any): PaymentSourceFormData => ({
  id: item?.id,
  name: item?.name ?? '',
  type: item?.type ?? '',
  lastFourDigits: item?.lastFourDigits ?? '',
  description: item?.description ?? '',
  status: item?.status ?? 'Activo',
});

const sameData = (a: PaymentSourceFormData, b: PaymentSourceFormData) =>
  a.name === b.name && a.type === b.type && a.lastFourDigits === b.lastFourDigits
  && a.description === b.description && a.status === b.status;

/**
 * El estado y el guardado de la edición de un medio de pago en su panel (`PaymentSourceDetailPanel`). El alta sigue en
 * la modal de Configuración con los mismos campos (`PaymentSourceForm`).
 *
 * `resetKey` vuelve a empezar desde `item` (entrar o salir de editar). Cada vuelta es una edición nueva: un guardado
 * anterior que termina después no toca la actual (`submit` devuelve `false`) y, si falló, se avisa con `onStaleError`.
 * Los errores del servidor llegan por campo (`error.details`) y se pintan junto a su input.
 */
export function usePaymentSourceForm({ item, onSave, resetKey, onStaleError }: {
  item: any;
  onSave: (data: PaymentSourceFormData) => Promise<void>;
  resetKey?: unknown;
  onStaleError?: (message: string) => void;
}) {
  const [formData, setFormData] = useState(() => initialData(item));
  const initial = useRef(formData);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const session = useRef(0);

  useEffect(() => {
    session.current++;
    const data = initialData(item);
    initial.current = data;
    setFormData(data);
    setErrors({});
    setNotice(null);
    setIsSaving(false);
  }, [resetKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // La fila cambió (terminó un guardado de una edición ya dejada) y aquí no se ha tocado nada: se parte de ella. Si no,
  // la edición nueva enseñaría los datos viejos y al guardarla pisaría lo que se acaba de guardar.
  const rowKey = JSON.stringify(initialData(item));
  const untouched = sameData(formData, initial.current);
  useEffect(() => {
    if (!untouched) return;
    const data = initialData(item);
    if (sameData(data, initial.current)) return;
    initial.current = data;
    setFormData(data);
  }, [rowKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // Abrir otro medio monta otro panel (`key`): el guardado de este que termine después ya es de una edición dejada.
  useEffect(() => () => { session.current++; }, []);

  const submit = async (): Promise<boolean> => {
    const mine = session.current;
    setIsSaving(true);
    setErrors({});
    setNotice(null);
    try {
      await onSave(formData);
      return mine === session.current;
    } catch (err: any) {
      const payload = err?.response?.data?.error;
      const details: { field: string; message: string }[] = Array.isArray(payload?.details) ? payload.details : [];
      const message = details.length ? details.map(d => d.message).join('. ') : payload?.message || 'No se pudo guardar.';
      if (mine !== session.current) { onStaleError?.(message); return false; }
      if (details.length) setErrors(Object.fromEntries(details.map(d => [d.field, d.message])));
      else setNotice(message);
      return false;
    } finally {
      if (mine === session.current) setIsSaving(false);
    }
  };

  return { formData, setFormData, errors, setErrors, notice, isSaving, isDirty: !sameData(formData, initial.current), submit };
}

interface Props {
  /** Sin la explicación de arriba: en el panel el medio ya se está viendo y se sabe para qué sirve. */
  intro?: boolean;
  formData: { id?: number; name?: string; type?: PaymentSourceType | ''; lastFourDigits?: string | null; description?: string | null; status?: string };
  setFormData: (value: any) => void;
  errors: Record<string, string>;
  setErrors: (value: Record<string, string>) => void;
}

export function PaymentSourceForm({ formData, setFormData, errors, setErrors, intro = true }: Props) {
  const type = formData.type || '';
  const editing = formData.id != null;
  const showDigits = type !== '' && HAS_DIGITS.includes(type);
  const set = (changes: Record<string, unknown>) => {
    setFormData({ ...formData, ...changes });
    const cleared = Object.keys(changes).filter(k => errors[k]);
    if (cleared.length) setErrors({ ...errors, ...Object.fromEntries(cleared.map(k => [k, ''])) });
  };
  // En efectivo u otro no hay dígitos: se borran para no guardar unos que ya no se ven.
  const chooseType = (next: PaymentSourceType) =>
    set(HAS_DIGITS.includes(next) ? { type: next } : { type: next, lastFourDigits: '' });

  return (
    <div className="space-y-4">
      {intro && <p className="text-sm text-gray-600 dark:text-slate-300">
        De dónde sale el dinero de la agencia para pagar a proveedores y comisionistas. Aparece en «Pagado al proveedor con» y
        al liquidar comisiones; lo que pagan los clientes va en las formas de cobro.
      </p>}

      <fieldset aria-describedby={errors.type ? 'payment-source-type-error' : undefined}>
        <legend className="mb-2 text-sm font-medium text-gray-700 dark:text-slate-200">Tipo</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {PAYMENT_SOURCE_TYPES.map(option => {
            const Icon = ICONS[option.value];
            const selected = type === option.value;
            return (
              <label
                key={option.value}
                className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors focus-within:outline focus-within:outline-2 focus-within:outline-highlight ${
                  selected
                    ? 'border-highlight bg-highlight-soft text-highlight-ink'
                    : 'border-gray-border text-gray-700 hover:border-highlight/60 dark:border-slate-700 dark:text-slate-200'
                }`}
              >
                <input
                  type="radio"
                  name="payment-source-type"
                  value={option.value}
                  checked={selected}
                  onChange={() => chooseType(option.value)}
                  className="sr-only"
                />
                <Icon size={16} aria-hidden="true" className="shrink-0" />
                {option.label}
              </label>
            );
          })}
        </div>
        {errors.type && <p id="payment-source-type-error" role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400">{errors.type}</p>}
      </fieldset>

      <div className={`grid gap-4 ${showDigits ? 'sm:grid-cols-[minmax(0,1fr)_9rem]' : ''}`}>
        <FormField label="Nombre" error={errors.name} className="mb-0">
          <Input
            value={formData.name || ''}
            onChange={e => set({ name: e.target.value })}
            placeholder={type ? NAME_EXAMPLES[type] : 'Ej. Bancolombia ahorros, Visa empresarial, Caja oficina'}
            maxLength={160}
            error={errors.name}
          />
        </FormField>
        {showDigits && (
          <FormField label="Últimos 4 dígitos" error={errors.lastFourDigits} className="mb-0">
            <Input
              value={formData.lastFourDigits || ''}
              onChange={e => set({ lastFourDigits: e.target.value.replace(/\D/g, '').slice(0, 4) })}
              placeholder="Opcional"
              inputMode="numeric"
              maxLength={4}
              error={errors.lastFourDigits}
            />
          </FormField>
        )}
      </div>

      <FormField label="Descripción (opcional)" error={errors.description} className="mb-0">
        <Textarea
          value={formData.description || ''}
          onChange={e => set({ description: e.target.value })}
          placeholder="Ej. Cuenta para pagos a mayoristas"
          rows={2}
          maxLength={500}
        />
      </FormField>

      {editing && (
        <label className="flex cursor-pointer items-center gap-2 text-sm text-gray-700 dark:text-slate-200">
          <input
            type="checkbox"
            checked={formData.status !== 'Inactivo'}
            onChange={e => set({ status: e.target.checked ? 'Activo' : 'Inactivo' })}
            className="h-4 w-4 accent-[rgb(var(--highlight-rgb))]"
          />
          Activo
          <span className="text-xs text-gray-500 dark:text-slate-400">· los inactivos no se ofrecen al registrar pagos nuevos</span>
        </label>
      )}
    </div>
  );
}
