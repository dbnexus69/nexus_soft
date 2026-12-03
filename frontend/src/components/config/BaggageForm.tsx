import type { ReactNode } from 'react';
import { FormField, Input, Combobox, Textarea } from '../ui/Form';
import { SegmentedControl } from '../ui/SegmentedControl';
import type { AppData, BaggageAllowance } from '../../types';

/**
 * El formulario de una política de equipaje (spec 067). Es un catálogo común a todas las agencias: cada
 * plan se elige como «Aerolínea - Tarifa» al vender un tiquete o armar un paquete. Por eso el formulario
 * enseña cómo se verá y avisa de un repetido antes de guardar.
 *
 * Lo que decide una tarifa es si cada pieza va incluida, con costo o no incluida: antes se escribía a mano
 * dentro del texto, cada uno a su manera. Ahora es una opción por pieza y el texto queda para el peso y las
 * medidas. Al crear las tres son obligatorias; una política anterior a la spec se abre sin ninguna marcada.
 */

export const BAGGAGE_ALLOWANCES: readonly { value: BaggageAllowance; label: string }[] = [
  { value: 'included', label: 'Incluido' },
  { value: 'extra_cost', label: 'Con costo' },
  { value: 'not_included', label: 'No incluido' },
];

const allowanceLabel = (status?: BaggageAllowance | null) => BAGGAGE_ALLOWANCES.find(a => a.value === status)?.label;

/** «Incluido · 10 kg», solo el estado o solo el detalle; vacío si no hay ninguno. Lo usan la tabla y la ficha. */
export function describeAllowance(status?: BaggageAllowance | null, detail?: string | null): string {
  return [allowanceLabel(status), detail?.trim()].filter(Boolean).join(' · ');
}

/** El nombre con que el plan aparece en los selectores de tiquetes y paquetes. */
export const baggagePlanName = (airlineName?: string | null, fareType?: string | null) =>
  [airlineName, fareType?.trim()].filter(Boolean).join(' - ');

/**
 * Otro plan de la misma aerolínea con la misma tarifa (sin distinguir mayúsculas, como el índice único de la
 * base), o null. `editingId` excluye el que se edita. La usa también la página para no enviar un repetido.
 */
export function findDuplicateBaggagePlan(
  plan: { airlineId?: number | string | null; fareType?: string | null },
  existing: { id: number; airlineId: number; fareType: string }[] = [],
  editingId?: number | null,
): string | null {
  const fare = (plan.fareType || '').trim().toLowerCase();
  if (!plan.airlineId || !fare) return null;
  return existing.find(b => b.id !== editingId && String(b.airlineId) === String(plan.airlineId)
    && (b.fareType || '').trim().toLowerCase() === fare)?.fareType ?? null;
}

const PIECES = [
  { key: 'personalItem', status: 'personalItemStatus', label: 'Artículo personal', example: '45 x 35 x 20 cm, debajo del asiento' },
  { key: 'carryOn', status: 'carryOnStatus', label: 'Equipaje de mano', example: '10 kg, 55 x 35 x 25 cm' },
  { key: 'checkedBag', status: 'checkedBagStatus', label: 'Equipaje en bodega', example: '23 kg, 158 cm lineales' },
] as const;

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="py-5 first:pt-1 last:pb-1">
      <div className="mb-3">
        <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">{title}</h3>
        {hint && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

interface Props {
  formData: Record<string, any>;
  setFormData: (value: any) => void;
  errors: Record<string, string>;
  setErrors: (value: Record<string, string>) => void;
  data: Pick<AppData, 'config'>;
}

export function BaggageForm({ formData, setFormData, errors, setErrors, data }: Props) {
  const airlines = data.config.airlines || [];
  const set = (changes: Record<string, unknown>) => {
    setFormData({ ...formData, ...changes });
    const cleared = Object.keys(changes).filter(k => errors[k]);
    if (cleared.length) setErrors({ ...errors, ...Object.fromEntries(cleared.map(k => [k, ''])) });
  };
  const duplicate = findDuplicateBaggagePlan(formData, data.config.baggage, formData.id ?? null);
  const preview = baggagePlanName(formData.airlineName, formData.fareType);
  const fareError = errors.fareType || (duplicate ? 'Esa aerolínea ya tiene un plan con esta tarifa' : undefined);

  return (
    <div className="divide-y divide-gray-border">
      <Section title="Plan" hint="Común a todas las agencias. Se elige al vender un tiquete o armar un paquete.">
        <div className="grid grid-cols-1 gap-x-4 sm:grid-cols-2">
          {/* Va por id: lo escrito sin elegir de la lista no cuenta como aerolínea. */}
          <FormField label="Aerolínea" error={errors.airlineId} required className="mb-0">
            <Combobox
              value={formData.airlineId ? String(formData.airlineId) : ''}
              onChange={val => {
                const airline = airlines.find((a: any) => String(a.id) === val);
                set({ airlineId: airline ? airline.id : '', airlineName: airline?.name ?? '' });
              }}
              options={airlines.map((a: any) => ({ value: String(a.id), label: a.name }))}
              searchLabelOnly
              placeholder="Busca la aerolínea"
              error={errors.airlineId}
            />
          </FormField>
          <FormField label="Tarifa" error={fareError} required className="mt-4 mb-0 sm:mt-0">
            <Input
              value={formData.fareType || ''}
              onChange={e => set({ fareType: e.target.value })}
              placeholder="Classic"
              maxLength={120}
              error={fareError}
            />
          </FormField>
        </div>
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400" aria-live="polite">
          {preview
            ? <>Se verá como <span className="font-semibold text-slate-700 dark:text-slate-200">{preview}</span></>
            : 'Se verá como «Aerolínea - Tarifa».'}
        </p>
      </Section>

      <Section title="Qué incluye la tarifa" hint="El peso y las medidas son opcionales; lo que no va incluido no los lleva.">
        <div className="space-y-4">
          {PIECES.map(piece => {
            const status = (formData[piece.status] ?? '') as BaggageAllowance | '';
            const notIncluded = status === 'not_included';
            const statusError = errors[piece.status];
            const detailError = errors[piece.key];
            const statusErrorId = `baggage-${piece.key}-status-error`;
            const detailErrorId = `baggage-${piece.key}-detail-error`;
            return (
              <div key={piece.key} role="group" aria-labelledby={`baggage-${piece.key}-label`}>
                <p id={`baggage-${piece.key}-label`} className="mb-1.5 text-sm font-medium text-gray-700 dark:text-slate-200">
                  {piece.label}
                  {/* Obligatorio al crear (spec 067); una política anterior se puede guardar sin él. */}
                  {formData.id == null && <span className="ml-0.5 text-red-600 dark:text-red-400" aria-hidden="true">*</span>}
                </p>
                <div className="space-y-2">
                  <SegmentedControl<BaggageAllowance | ''>
                    label={`${piece.label}: ¿va incluido?`}
                    options={BAGGAGE_ALLOWANCES}
                    value={status}
                    required={formData.id == null}
                    error={!!statusError}
                    describedBy={statusError ? statusErrorId : undefined}
                    // Lo que no va incluido no tiene peso ni medidas: se vacía para no guardar un texto que ya no se ve.
                    onChange={next => set(next === 'not_included' ? { [piece.status]: next, [piece.key]: '' } : { [piece.status]: next })}
                  />
                  {statusError && <p id={statusErrorId} role="alert" className="text-sm text-red-600 dark:text-red-400">{statusError}</p>}
                  <Input
                    aria-label={`${piece.label}: peso y medidas`}
                    value={notIncluded ? '' : formData[piece.key] || ''}
                    onChange={e => set({ [piece.key]: e.target.value })}
                    placeholder={notIncluded ? 'No va incluido' : piece.example}
                    disabled={notIncluded}
                    maxLength={120}
                    error={detailError}
                    aria-invalid={detailError ? true : undefined}
                    aria-describedby={detailError ? detailErrorId : undefined}
                    className="disabled:cursor-not-allowed disabled:bg-slate-50 dark:disabled:bg-slate-800/60"
                  />
                </div>
                {detailError && <p id={detailErrorId} role="alert" className="mt-1 text-sm text-red-600 dark:text-red-400">{detailError}</p>}
              </div>
            );
          })}
        </div>
      </Section>

      <section className="pt-5 pb-1">
        <FormField label="Notas" error={errors.notes} className="mb-0">
          <Textarea
            value={formData.notes || ''}
            onChange={e => set({ notes: e.target.value })}
            placeholder="Sujeto a cambios de la aerolínea"
            rows={3}
            maxLength={1000}
          />
        </FormField>
        <p className="mt-1 flex justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
          <span>Restricciones, cambios o excepciones de la tarifa.</span>
          <span className="tabular-nums">{(formData.notes || '').length}/1000</span>
        </p>
      </section>
    </div>
  );
}
