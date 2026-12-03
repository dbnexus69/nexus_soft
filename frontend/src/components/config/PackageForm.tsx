import type { ReactNode } from 'react';
import { Bus, FileText, Plane, Plus, Trash2, TriangleAlert, Wrench } from 'lucide-react';
import type { AppData } from '../../types';
import { FormField, Input, Select, Combobox, CurrencyInput, Textarea } from '../ui/Form';
import { SupplierDocumentPicker } from './SupplierDocumentPicker';
import { calcularIva, clientPrice, TASA_IVA } from '../../utils/iva';
import { formatCurrency, formatHotelType, HOTEL_TYPE_LABELS } from '../../utils/formatters';

/**
 * El formulario de un paquete del catálogo (Configuración › Paquetes), para crear y editar.
 *
 * Orden: primero el tipo (Propio / Por proveedor), porque cambia el formulario entero; después lo que
 * el paquete es (alojamiento, transporte, qué incluye) o su documento; al final el precio, cuyo total
 * al cliente se ve fijo en el pie del modal (`PackageClientPrice`).
 *
 * Un paquete es una plantilla: el asiento de cada tramo se elige en la venta y la «ruta resumen» sale de
 * los tramos, así que el formulario ya no los pide. Los valores que ya tenían los paquetes guardados se
 * conservan, porque cada tramo y el vuelo se copian enteros al editarlos.
 *
 * Las reglas viven en el servidor (`schemas/config.schema.js` › `packages`, y los aeropuertos y nombres en
 * `config.service.js`): su 422 trae el campo con su ruta (`accommodation.hotel`, `flight.legs.0.origin`)
 * y aquí cada campo lee su error por esa misma ruta.
 */

interface PackageFormProps {
  formData: any;
  setFormData: (v: any) => void;
  errors: Record<string, string>;
  data: Pick<AppData, 'config'>;
}

const toInt = (value: string) => (value === '' ? undefined : parseInt(value, 10));
// Lo mismo que hace la venta al copiar el número del paquete (`PlanForm.tsx`): letras, dígitos, guion y espacio, hasta 8.
const toFlightNumber = (value: string) => value.replace(/[^a-zA-Z0-9- ]/g, '').toUpperCase().slice(0, 8);

function Section({ title, hint, aside, children }: { title: string; hint?: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="py-5 first:pt-1 last:pb-1">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">{title}</h3>
          {hint && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** Dos o tres opciones excluyentes, como botones con `aria-pressed`. */
function Segmented<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: { value: T; label: string; icon: ReactNode }[]; onChange: (v: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex gap-0.5 rounded-lg border border-gray-border bg-white p-0.5">
      {options.map(o => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(o.value)}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight ${
              active
                ? 'bg-highlight-soft font-semibold text-highlight-ink'
                : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
            }`}
          >
            {o.icon} {o.label}
          </button>
        );
      })}
    </div>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <p className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
      <TriangleAlert size={16} aria-hidden="true" className="mt-0.5 shrink-0" /> {children}
    </p>
  );
}

/** El precio al cliente, en vivo, para el pie del modal: el mismo que muestra el detalle del paquete. */
export function PackageClientPrice({ rates }: { rates: any }) {
  const total = clientPrice(rates?.supplierCost, rates?.ta, rates?.incluyeIva !== false);
  return (
    <div className="mr-auto self-center" aria-live="polite">
      <p className="text-xs text-slate-500 dark:text-slate-400">Precio al cliente</p>
      <p className="text-base font-semibold tabular-nums text-highlight-ink">{formatCurrency(total)}</p>
    </div>
  );
}

const EMPTY_LEG = { origin: '', destination: '', flightNumber: '' };

export function PackageForm({ formData, setFormData, errors, data }: PackageFormProps) {
  const isSupplier = formData.origin === 'supplier';
  const flight = formData.flight || {};
  const isGround = flight.transportType === 'Terrestre';
  const legs: any[] = flight.legs?.length ? flight.legs : [EMPTY_LEG];
  const airports = data.config.airports.map((a: any) => ({ value: a.abbreviation, label: `${a.abbreviation} - ${a.name}` }));
  const withIva = formData.rates?.incluyeIva !== false;
  const ta = Number(formData.rates?.ta) || 0;
  const hotelType = formData.accommodation?.hotelType || '';
  // Un paquete ya guardado que cambia de tipo pierde al guardar lo del otro tipo: se avisa antes.
  const saved = formData.id != null;
  const hasOwnDetail = !!(formData.accommodation?.hotel || formData.flight?.airline || formData.flight?.legs?.some((l: any) => l?.origin || l?.destination)
    || formData.includedServices || formData.notIncluded || formData.medicalAssistance?.amountUsd);

  const set = (patch: any) => setFormData({ ...formData, ...patch });
  // Todo cambio del transporte deja el modo en ida y regreso, como siempre (el formulario no ofrece otro).
  const setFlight = (patch: any) => set({ flight: { ...flight, ...patch, flightMode: 'round_trip' } });
  const setLeg = (idx: number, patch: any) => setFlight({ legs: legs.map((l, i) => (i === idx ? { ...l, ...patch } : l)) });
  const setAccommodation = (patch: any) => set({ accommodation: { ...formData.accommodation, ...patch } });
  const setRates = (patch: any) => set({ rates: { ...formData.rates, ...patch } });

  // `path`: la ruta del tramo en el 422 del servidor (`flight.legs.0`, `flight.returnLeg`).
  // Aéreo: aeropuertos del catálogo (el servidor rechaza un código desconocido). Terrestre: ciudades, texto libre.
  const legFields = (leg: any, path: string, onChange: (patch: any) => void) => (
    <>
      {(['origin', 'destination'] as const).map(key => (
        <FormField key={key} label={key === 'origin' ? 'Origen' : 'Destino'} error={errors[`${path}.${key}`]} className="mb-0">
          {isGround ? (
            <Input value={leg[key] || ''} onChange={e => onChange({ [key]: e.target.value })} placeholder={key === 'origin' ? 'Bogotá' : 'Melgar'} error={errors[`${path}.${key}`]} />
          ) : (
            <Combobox value={leg[key] || ''} onChange={val => onChange({ [key]: val })} options={airports} placeholder={key === 'origin' ? 'BOG' : 'CTG'} error={errors[`${path}.${key}`]} />
          )}
        </FormField>
      ))}
      <FormField label={isGround ? 'Placa / vehículo' : 'N.º de vuelo'} error={errors[`${path}.flightNumber`]} className="mb-0">
        <Input value={leg.flightNumber || ''} onChange={e => onChange({ flightNumber: toFlightNumber(e.target.value) })} maxLength={8} placeholder={isGround ? 'ABC123' : 'AV9540'} error={errors[`${path}.flightNumber`]} />
      </FormField>
    </>
  );
  const legRow = 'grid grid-cols-2 sm:grid-cols-[4.5rem_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_2.25rem] items-end gap-x-3 gap-y-2';
  const legLabel = 'col-span-2 sm:col-span-1 sm:pb-2.5 text-sm text-slate-500 dark:text-slate-400';

  return (
    <div className="divide-y divide-gray-border">
      <Section title="Tipo de paquete" hint="Propio: lo armas aquí. Por proveedor: el detalle está en el documento del proveedor.">
        <Segmented
          label="Tipo de paquete"
          value={isSupplier ? 'supplier' : 'own'}
          onChange={origin => set({ origin })}
          options={[
            { value: 'own', label: 'Propio', icon: <Wrench size={14} aria-hidden="true" /> },
            { value: 'supplier', label: 'Por proveedor', icon: <FileText size={14} aria-hidden="true" /> },
          ]}
        />
        {saved && isSupplier && hasOwnDetail && (
          <Notice>Al guardar se borrarán el alojamiento, el transporte, lo que incluye y la asistencia médica de este paquete.</Notice>
        )}
        {saved && !isSupplier && formData.documentId && (
          <Notice>Al guardar, el paquete dejará de usar el documento del proveedor. El documento se conserva para otros paquetes.</Notice>
        )}
        <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-x-4">
          <FormField label="Nombre del paquete" error={errors.name} required>
            <Input value={formData.name || ''} onChange={e => set({ name: e.target.value })} placeholder="Cancún en familia" error={errors.name} />
          </FormField>
          <FormField label="Destino" error={errors.destination} required>
            <Input value={formData.destination || ''} onChange={e => set({ destination: e.target.value })} placeholder="Cancún, México" error={errors.destination} />
          </FormField>
        </div>
      </Section>

      {isSupplier ? (
        <Section title="Documento del proveedor" hint="Opcional al crear el paquete; puedes subirlo después.">
          <SupplierDocumentPicker
            suppliers={data.config.suppliers}
            supplierName={formData.document?.supplierName || ''}
            documentId={formData.documentId ? String(formData.documentId) : ''}
            onChange={({ supplierName, documentId }) =>
              set({ documentId: documentId || undefined, document: { ...formData.document, supplierName } })
            }
          />
        </Section>
      ) : (
        <>
          <Section title="Alojamiento" hint="El hotel y su proveedor se copian a la venta al elegir el paquete.">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4">
              <FormField label="Hotel" error={errors['accommodation.hotel']}>
                <Input value={formData.accommodation?.hotel || ''} onChange={e => setAccommodation({ hotel: e.target.value })} placeholder="Decameron Cartagena" error={errors['accommodation.hotel']} />
              </FormField>
              <FormField label="Proveedor" error={errors['accommodation.supplier']}>
                <Combobox
                  value={formData.accommodation?.supplier || ''}
                  onChange={val => setAccommodation({ supplier: val })}
                  options={data.config.suppliers.map((s: any) => ({ value: s.name, label: s.name }))}
                  placeholder="Seleccionar proveedor..."
                  preventNumbers
                  error={errors['accommodation.supplier']}
                />
              </FormField>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-x-4">
              <FormField label="Tipo" error={errors['accommodation.hotelType']} className="col-span-2">
                <Select
                  value={hotelType}
                  onChange={e => setAccommodation({ hotelType: e.target.value })}
                  options={[
                    { value: '', label: 'Seleccionar tipo...' },
                    ...Object.entries(HOTEL_TYPE_LABELS).map(([value, label]) => ({ value, label })),
                    // Un tipo antiguo que el formulario ya no ofrece (`hotel_turistico`): se muestra para no quedar en blanco.
                    ...(hotelType && !HOTEL_TYPE_LABELS[hotelType] ? [{ value: hotelType, label: formatHotelType(hotelType) }] : []),
                  ]}
                />
              </FormField>
              <FormField label="Régimen" error={errors['accommodation.mealPlan']}>
                <Select
                  value={formData.accommodation?.mealPlan || ''}
                  onChange={e => setAccommodation({ mealPlan: e.target.value })}
                  options={[
                    { value: '', label: 'Seleccionar...' },
                    { value: 'solo_desayuno', label: 'Solo desayuno' },
                    { value: 'media_pension', label: 'Media pensión' },
                    { value: 'full', label: 'Pensión completa' },
                    { value: 'todo_incluido', label: 'Todo incluido' },
                    { value: 'sin_alimentacion', label: 'Solo alojamiento' },
                  ]}
                />
              </FormField>
              {/* Las noches se guardan con el hotel (`paquete_hotel.noches`): por eso viven en esta sección. */}
              <FormField label="Noches" error={errors.nights}>
                <Input type="number" min={0} value={formData.nights ?? ''} onChange={e => set({ nights: toInt(e.target.value) })} placeholder="4" error={errors.nights} />
              </FormField>
            </div>
          </Section>

          <Section
            title="Transporte"
            hint="Opcional. Deja los tramos vacíos si el paquete no lo incluye."
            aside={
              <Segmented
                label="Tipo de transporte"
                value={isGround ? 'Terrestre' : 'Aereo'}
                // Aerolínea y empresa de transporte comparten `airline`: al cambiar de tipo se limpia, para que
                // la empresa no quede como aerolínea oculta (ni al revés). El equipaje es de un vuelo: en
                // terrestre se limpia (antes quedaba oculto y se guardaba).
                onChange={transportType => setFlight({ transportType, airline: '', airlineId: null, ...(transportType === 'Terrestre' ? { baggagePlanId: null } : {}) })}
                options={[
                  { value: 'Aereo', label: 'Aéreo', icon: <Plane size={14} aria-hidden="true" /> },
                  { value: 'Terrestre', label: 'Terrestre', icon: <Bus size={14} aria-hidden="true" /> },
                ]}
              />
            }
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4">
              <FormField label={isGround ? 'Empresa de transporte' : 'Aerolínea'} error={isGround ? errors['flight.airline'] : errors['flight.airlineId']}>
                {isGround ? (
                  // Texto libre: una empresa de buses no está en el catálogo de aerolíneas (se guarda aparte).
                  <Input value={flight.airline || ''} onChange={e => setFlight({ airline: e.target.value })} placeholder="Expreso Bolivariano" error={errors['flight.airline']} />
                ) : (
                  // Va por id: el nombre no es único. Lo escrito sin elegir de la lista no cuenta como aerolínea.
                  <Combobox
                    value={flight.airlineId ? String(flight.airlineId) : ''}
                    onChange={val => {
                      const airline = data.config.airlines.find((a: any) => String(a.id) === val);
                      // El plan elegido se quita solo si es de otra aerolínea que la nueva.
                      const plan = data.config.baggage.find((b: any) => b.id === flight.baggagePlanId);
                      const keepPlan = plan && (!airline || plan.airlineId == null || plan.airlineId === airline.id);
                      setFlight({ airlineId: airline ? airline.id : null, airline: airline?.name ?? '', ...(keepPlan ? {} : { baggagePlanId: null }) });
                    }}
                    options={data.config.airlines.map((a: any) => ({ value: String(a.id), label: a.name }))}
                    searchLabelOnly
                    placeholder="Seleccionar aerolínea..."
                    error={errors['flight.airlineId']}
                  />
                )}
              </FormField>
              {!isGround && (
                <FormField label="Plan de equipaje" error={errors['flight.baggagePlanId']}>
                  <Select
                    value={flight.baggagePlanId ? String(flight.baggagePlanId) : ''}
                    onChange={e => setFlight({ baggagePlanId: e.target.value ? Number(e.target.value) : null })}
                    options={[
                      { value: '', label: 'Sin plan' },
                      // Solo los planes de la aerolínea elegida (los de una caché sin `airlineId` no se esconden).
                      ...data.config.baggage
                        .filter((b: any) => !flight.airlineId || b.airlineId == null || b.airlineId === flight.airlineId)
                        .map((b: any) => ({ value: String(b.id), label: `${b.airlineName} - ${b.fareType}` })),
                    ]}
                  />
                </FormField>
              )}
            </div>

            <div className="space-y-3">
              {legs.map((leg, idx) => (
                <div key={idx} className={legRow}>
                  <span className={legLabel}>{legs.length > 1 ? `Ida ${idx + 1}` : 'Ida'}</span>
                  {legFields(leg, `flight.legs.${idx}`, patch => setLeg(idx, patch))}
                  {legs.length > 1 ? (
                    <button
                      type="button"
                      onClick={() => setFlight({ legs: legs.filter((_, i) => i !== idx) })}
                      aria-label={`Quitar el tramo de ida ${idx + 1}`}
                      className="col-span-2 sm:col-span-1 justify-self-end rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight"
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                  ) : <span className="hidden sm:block" />}
                </div>
              ))}
              <div className={legRow}>
                <span className={legLabel}>Regreso</span>
                {legFields(flight.returnLeg || {}, 'flight.returnLeg', patch => setFlight({ returnLeg: { ...flight.returnLeg, ...patch } }))}
                <span className="hidden sm:block" />
              </div>
              <button
                type="button"
                onClick={() => setFlight({ legs: [...legs, { ...EMPTY_LEG }] })}
                className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-semibold text-highlight hover:bg-highlight-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-highlight"
              >
                <Plus size={15} aria-hidden="true" /> Agregar tramo de ida
              </button>
            </div>
          </Section>

          <Section title="Qué incluye" hint="Un servicio por línea. Así se muestran en el detalle y pasan a las observaciones de la venta.">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4">
              <FormField label="Incluye" error={errors.includedServices}>
                <Textarea rows={4} className="resize-y text-sm" value={formData.includedServices || ''} onChange={e => set({ includedServices: e.target.value })} placeholder={'Tiquete aéreo ida y regreso\nTraslados aeropuerto - hotel'} />
              </FormField>
              <FormField label="No incluye" error={errors.notIncluded}>
                <Textarea rows={4} className="resize-y text-sm" value={formData.notIncluded || ''} onChange={e => set({ notIncluded: e.target.value })} placeholder={'Gastos personales\nPropinas'} />
              </FormField>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
              <FormField label="Asistencia médica (USD, opcional)" error={errors['medicalAssistance.amountUsd']} className="mb-0">
                <Input type="number" min={0} value={formData.medicalAssistance?.amountUsd ?? ''} onChange={e => set({ medicalAssistance: { ...formData.medicalAssistance, amountUsd: toInt(e.target.value) } })} placeholder="30000" />
              </FormField>
              <FormField label="Días de cobertura" error={errors['medicalAssistance.coverageDays']} className="mb-0">
                <Input type="number" min={0} value={formData.medicalAssistance?.coverageDays ?? ''} onChange={e => set({ medicalAssistance: { ...formData.medicalAssistance, coverageDays: toInt(e.target.value) } })} placeholder="5" />
              </FormField>
            </div>
          </Section>
        </>
      )}

      {/* Spec 060 (ajuste 2026-11-28): el mismo bloque financiero de una línea de venta para cualquier
          origen —igual que `PlanForm.tsx`— para que elegir el paquete en Cotizaciones o Ventas autocomplete
          costo, ganancia e IVA sin chocar con lo que pide el formulario. */}
      <Section title="Precio" hint="El de una línea de venta: costo, ganancia y el IVA sobre la ganancia.">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
          <FormField label="Costo proveedor" error={errors['rates.supplierCost']}>
            <CurrencyInput value={formData.rates?.supplierCost || ''} onChange={val => setRates({ supplierCost: val === '' ? 0 : Number(val) })} />
          </FormField>
          <FormField label="Ganancia (TA)" error={errors['rates.ta']}>
            <CurrencyInput value={formData.rates?.ta || ''} onChange={val => setRates({ ta: val === '' ? 0 : Number(val) })} />
          </FormField>
        </div>
        <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300">
          <input
            type="checkbox"
            checked={withIva}
            onChange={e => setRates({ incluyeIva: e.target.checked })}
            className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
          />
          Lleva IVA ({TASA_IVA * 100} % de la ganancia{withIva && ta > 0 ? `: ${formatCurrency(calcularIva(ta))}` : ''})
        </label>
      </Section>
    </div>
  );
}
