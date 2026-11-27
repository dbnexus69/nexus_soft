import { useRef } from 'react';
import { Trash2 } from 'lucide-react';
import type { ConfigData } from '../../types';
import { FormField, Input, Select, Combobox, CurrencyInput, Textarea } from '../ui/Form';
import { Button } from '../ui/Button';
import { SectionHeading } from '../ui/SectionHeading';
import { SegmentedControl } from '../ui/SegmentedControl';

interface Leg { origin: string; destination: string; flightNumber: string; seat: string }

const EMPTY_LEG: Leg = { origin: '', destination: '', flightNumber: '', seat: '' };

const TRANSPORT_TYPES = [
  { value: 'Aereo', label: 'Aéreo' },
  { value: 'Terrestre', label: 'Terrestre' },
] as const;

const HOTEL_TYPES = [
  { value: '', label: 'Seleccionar tipo…' },
  { value: 'hotel', label: 'Hotel turístico' },
  { value: 'resort', label: 'Resort / todo incluido' },
  { value: 'boutique', label: 'Hotel boutique' },
  { value: 'apartamento', label: 'Apartamento / Airbnb' },
  { value: 'hostal', label: 'Hostal / albergue' },
  { value: 'fincas', label: 'Finca / casa rural' },
];

const MEAL_PLANS = [
  { value: '', label: 'Seleccionar régimen…' },
  { value: 'solo_desayuno', label: 'Solo desayuno' },
  { value: 'media_pension', label: 'Media pensión' },
  { value: 'full', label: 'Pensión completa' },
  { value: 'todo_incluido', label: 'Todo incluido' },
  { value: 'sin_alimentacion', label: 'Solo alojamiento' },
];

/** Un entero no negativo a partir de lo escrito: solo cuentan los dígitos y vacío es `null`, nunca `NaN`. */
export function toWholeNumber(raw: string): number | null {
  const digits = raw.replace(/\D/g, '');
  return digits === '' ? null : Number(digits);
}

type BaggagePlan = ConfigData['baggage'][number];

/** El nombre con que un paquete guarda su plan de equipaje («Avianca - Classic»): solo el nombre, no el detalle. */
export const baggagePlanName = (b: Pick<BaggagePlan, 'airlineName' | 'fareType'>) => `${b.airlineName} - ${b.fareType}`;

/**
 * El equipaje de un paquete para su detalle: el nombre del plan y su cabina y bodega tal como están hoy en el
 * catálogo de Equipaje (spec 066). Si el plan ya no está en el catálogo, solo el nombre.
 */
export function describeBaggage(planName: string | undefined | null, baggage: BaggagePlan[]): string {
  if (!planName) return '-';
  const plan = baggage.find(b => baggagePlanName(b) === planName);
  return plan ? `${planName}: ${plan.carryOn || '-'} / ${plan.checkedBag || '-'}` : planName;
}

/**
 * Las props de un `Input` de entero: texto con teclado numérico que solo admite dígitos (no `type="number"`, que
 * acepta «e» y «-» y cambia con la rueda del ratón). Se esparcen en un `Input` y no en un componente propio para que
 * `FormField` siga conectando la etiqueta y el error con el campo.
 */
const wholeNumberProps = (value: unknown, onChange: (value: number | null) => void, maxLength: number) => ({
  inputMode: 'numeric' as const,
  maxLength,
  value: typeof value === 'number' && Number.isFinite(value) ? String(value) : '',
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange(toWholeNumber(e.target.value)),
});

/**
 * Paquete «Propio» del catálogo (spec 066): un solo panel con secciones separadas por línea, como
 * `SupplierPackageForm`. Las claves de `formData` son las de siempre: las lee el servidor
 * (`config.service.js::reverseTransform`) y la venta al elegir el paquete (`PlanForm.tsx`).
 */
export function OwnPackageForm({ formData, setFormData, errors, config }: {
  formData: any;
  setFormData: React.Dispatch<React.SetStateAction<any>>;
  errors: Record<string, string>;
  config: Pick<ConfigData, 'airlines' | 'airports' | 'baggage' | 'suppliers'>;
}) {
  const addLegRef = useRef<HTMLButtonElement>(null);
  const flight = formData.flight || {};
  const ground = flight.transportType === 'Terrestre';
  const legs: Leg[] = flight.legs?.length ? flight.legs : [EMPTY_LEG];
  const returnLeg: Partial<Leg> = flight.returnLeg || {};
  const accommodation = formData.accommodation || {};
  const medical = formData.medicalAssistance || {};
  const rates = formData.rates || {};

  const set = (changes: Record<string, unknown>) => setFormData({ ...formData, ...changes });
  const setFlight = (changes: Record<string, unknown>) => set({ flight: { ...flight, ...changes } });
  const setLegs = (next: Leg[]) => setFlight({ legs: next, flightMode: 'round_trip' });
  const setLeg = (idx: number, changes: Partial<Leg>) => setLegs(legs.map((l, i) => (i === idx ? { ...l, ...changes } : l)));
  const setReturnLeg = (changes: Partial<Leg>) => setFlight({ returnLeg: { ...returnLeg, ...changes }, flightMode: 'round_trip' });
  const setAccommodation = (changes: Record<string, unknown>) => set({ accommodation: { ...accommodation, ...changes } });
  const setMedical = (changes: Record<string, unknown>) => set({ medicalAssistance: { ...medical, ...changes } });
  const setRate = (key: 'adult' | 'child', val: string) => set({ rates: { ...rates, [key]: val === '' ? null : Number(val) } });

  const removeLeg = (idx: number) => {
    setLegs(legs.filter((_, i) => i !== idx));
    // El botón desaparece con el tramo: el foco va a «Agregar tramo» para no perderse.
    addLegRef.current?.focus();
  };

  const airportOptions = config.airports.map((a: any) => ({ value: a.abbreviation, label: `${a.abbreviation} - ${a.name}` }));
  const numberLabel = ground ? 'Placa / vehículo' : 'N° vuelo';
  const seatLabel = ground ? 'Puesto' : 'Asiento';

  const legFields = (leg: Partial<Leg>, onChange: (changes: Partial<Leg>) => void, examples: [string, string, string, string]) => (
    <div className="grid flex-1 grid-cols-2 gap-3 md:grid-cols-4">
      <FormField label="Origen" className="mb-0">
        <Combobox value={leg.origin || ''} onChange={origin => onChange({ origin })} options={airportOptions} placeholder={examples[0]} />
      </FormField>
      <FormField label="Destino" className="mb-0">
        <Combobox value={leg.destination || ''} onChange={destination => onChange({ destination })} options={airportOptions} placeholder={examples[1]} />
      </FormField>
      <FormField label={numberLabel} className="mb-0">
        <Input value={leg.flightNumber || ''} onChange={e => onChange({ flightNumber: e.target.value })} placeholder={examples[2]} />
      </FormField>
      <FormField label={seatLabel} className="mb-0">
        <Input value={leg.seat || ''} onChange={e => onChange({ seat: e.target.value })} placeholder={examples[3]} />
      </FormField>
    </div>
  );

  return (
    <div className="rounded-xl border border-gray-border bg-white divide-y divide-gray-border">
      <section className="p-4">
        <SectionHeading as="h4">Paquete</SectionHeading>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <FormField label="Nombre" error={errors.name} required className="mb-0">
            <Input value={formData.name || ''} onChange={e => set({ name: e.target.value })} placeholder="Cancún mágico" error={errors.name} />
          </FormField>
          <FormField label="Destino" error={errors.destination} required className="mb-0">
            <Input value={formData.destination || ''} onChange={e => set({ destination: e.target.value })} placeholder="Cancún, México" error={errors.destination} />
          </FormField>
        </div>
      </section>

      <section className="p-4">
        <SectionHeading
          as="h4"
          actions={(
            <SegmentedControl
              label="Tipo de transporte"
              options={TRANSPORT_TYPES}
              value={ground ? 'Terrestre' : 'Aereo'}
              onChange={transportType => setFlight({ transportType })}
            />
          )}
        >
          Transporte
        </SectionHeading>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <FormField label={ground ? 'Empresa de transporte' : 'Aerolínea'} error={errors['flight.airline']} className="mb-0">
            <Combobox
              value={flight.airline || ''}
              onChange={airline => setFlight({ airline })}
              options={config.airlines.map((a: any) => ({ value: a.name, label: a.name }))}
              placeholder={ground ? 'Seleccionar empresa…' : 'Seleccionar aerolínea…'}
              error={errors['flight.airline']}
            />
          </FormField>
          <FormField label="Ruta resumen" className="mb-0">
            <Input value={flight.route || ''} onChange={e => setFlight({ route: e.target.value })} placeholder="BOG-CUN-BOG" />
          </FormField>
          <FormField label="Plan de equipaje" className="mb-0">
            <Select
              value={flight.baggagePlan || ''}
              onChange={e => setFlight({ baggagePlan: e.target.value })}
              options={[
                { value: '', label: 'Seleccionar plan…' },
                ...config.baggage.map(b => ({ value: baggagePlanName(b), label: baggagePlanName(b) })),
              ]}
            />
          </FormField>
        </div>

        <div className="mt-6">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h5 className="text-sm font-medium text-[var(--color-text-main)]">Ida</h5>
            <Button ref={addLegRef} variant="outline" size="sm" onClick={() => setLegs([...legs, { ...EMPTY_LEG }])}>
              Agregar tramo
            </Button>
          </div>
          <div className="space-y-4">
            {legs.map((leg, idx) => (
              <div key={idx} role="group" aria-label={`Tramo ${idx + 1}`}>
                {legs.length > 1 && <p className="mb-1 text-xs text-slate-500 dark:text-slate-400">Tramo {idx + 1}</p>}
                <div className="flex items-end gap-2">
                  {legFields(leg, changes => setLeg(idx, changes), ['BOG', 'CUN', ground ? 'ABC123' : 'AV93', '12A'])}
                  {idx > 0 ? (
                    <button
                      type="button"
                      onClick={() => removeLeg(idx)}
                      aria-label={`Quitar tramo ${idx + 1}`}
                      title={`Quitar tramo ${idx + 1}`}
                      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-red-50 hover:text-red-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:text-slate-400 dark:hover:bg-red-950/40 dark:hover:text-red-400 dark:focus-visible:ring-highlight"
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                  ) : (
                    // Mismo ancho que el botón, para que las columnas de todos los tramos queden alineadas.
                    <span className="h-10 w-10 shrink-0" aria-hidden="true" />
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-6">
          <h5 className="mb-3 text-sm font-medium text-[var(--color-text-main)]">Regreso</h5>
          <div className="flex items-end gap-2">
            {legFields(returnLeg, setReturnLeg, ['CUN', 'BOG', ground ? 'ABC123' : 'AV94', '14C'])}
            <span className="h-10 w-10 shrink-0" aria-hidden="true" />
          </div>
        </div>
      </section>

      <section className="p-4">
        <SectionHeading as="h4" description="Las noches se guardan con el hotel: sin nombre de hotel no se guardan.">Alojamiento</SectionHeading>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <FormField label="Hotel" className="mb-0 md:col-span-2">
            <Input value={accommodation.hotel || ''} onChange={e => setAccommodation({ hotel: e.target.value })} placeholder="Grand Oasis" />
          </FormField>
          <FormField label="Noches" error={errors.nights} className="mb-0">
            <Input {...wholeNumberProps(formData.nights, nights => set({ nights }), 3)} placeholder="5" error={errors.nights} />
          </FormField>
          <FormField label="Proveedor" error={errors['accommodation.supplier']} className="mb-0">
            <Combobox
              value={accommodation.supplier || ''}
              onChange={supplier => setAccommodation({ supplier })}
              options={config.suppliers.map((s: any) => ({ value: s.name, label: s.name }))}
              placeholder="Seleccionar proveedor…"
              preventNumbers
              error={errors['accommodation.supplier']}
            />
          </FormField>
          <FormField label="Tipo de hotel" className="mb-0">
            <Select value={accommodation.hotelType || ''} onChange={e => setAccommodation({ hotelType: e.target.value })} options={HOTEL_TYPES} />
          </FormField>
          <FormField label="Régimen alimenticio" className="mb-0">
            <Select value={accommodation.mealPlan || ''} onChange={e => setAccommodation({ mealPlan: e.target.value })} options={MEAL_PLANS} />
          </FormField>
        </div>
      </section>

      <section className="p-4">
        <SectionHeading as="h4">Servicios</SectionHeading>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <FormField label="Incluye" className="mb-0">
            <Textarea rows={4} value={formData.includedServices || ''} onChange={e => set({ includedServices: e.target.value })} placeholder="Traslados, desayunos, city tour…" />
          </FormField>
          <FormField label="No incluye" className="mb-0">
            <Textarea rows={4} value={formData.notIncluded || ''} onChange={e => set({ notIncluded: e.target.value })} placeholder="Impuestos de salida, propinas…" />
          </FormField>
        </div>
      </section>

      <section className="p-4">
        <SectionHeading as="h4" description="Opcional. Los días se guardan junto con el monto de cobertura.">Asistencia médica</SectionHeading>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <FormField label="Cobertura (USD)" className="mb-0">
            <Input {...wholeNumberProps(medical.amountUsd, amountUsd => setMedical({ amountUsd }), 7)} placeholder="50000" />
          </FormField>
          <FormField label="Días de cobertura" className="mb-0">
            <Input {...wholeNumberProps(medical.coverageDays, coverageDays => setMedical({ coverageDays }), 3)} placeholder="6" />
          </FormField>
        </div>
      </section>

      <section className="p-4">
        <SectionHeading as="h4" description="Precio por persona.">Tarifas</SectionHeading>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <FormField label="Tarifa adulto" error={errors['rates.adult']} className="mb-0">
            <CurrencyInput value={rates.adult ?? ''} onChange={val => setRate('adult', val)} error={errors['rates.adult']} />
          </FormField>
          <FormField label="Tarifa menor" error={errors['rates.child']} className="mb-0">
            <CurrencyInput value={rates.child ?? ''} onChange={val => setRate('child', val)} error={errors['rates.child']} />
          </FormField>
        </div>
      </section>
    </div>
  );
}
