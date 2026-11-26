import type { AppData } from "../../types";
import { Boxes, PlaneTakeoff, Building2, Coins, Database, MapPin, Luggage, ShieldCheck, Info, Briefcase, ArrowRight, ArrowLeftRight, ArrowLeft, PlusCircle, Trash2, Plane, Bus } from 'lucide-react';
import * as LuIcons from "react-icons/lu";
import { FormField, Input, Select, Combobox, CurrencyInput } from '../ui/Form';
import { Button } from '../ui/Button';
import { PaymentMethodForm } from './PaymentMethodForm';
import { PaymentSourceForm } from './PaymentSourceForm';
import { PACKAGE_ORIGINS } from './catalogs';
import type { PackageOrigin } from '../../types';
import { SupplierDocumentPicker } from './SupplierDocumentPicker';
import { calcularIva } from '../../utils/iva';

/**
 * Propio o Por proveedor (spec 060), como grupo de opciones. Un paquete ya vendido no cambia de origen: sus
 * ventas se armaron con el formulario de ese origen (el servidor también lo rechaza, 409).
 */
function PackageOriginPicker({ value, locked, onChange }: { value: PackageOrigin; locked: boolean; onChange: (v: PackageOrigin) => void }) {
  return (
    <fieldset>
      <legend className="mb-2 block text-sm font-medium text-gray-700 dark:text-slate-200">Origen del paquete</legend>
      <div role="radiogroup" className="inline-flex rounded-xl bg-slate-500/10 p-1">
        {PACKAGE_ORIGINS.map(o => {
          const selected = value === o.value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={locked && !selected}
              onClick={() => onChange(o.value as PackageOrigin)}
              className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${selected
                ? 'bg-white text-primary shadow-sm dark:bg-slate-800 dark:text-accent'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'}`}
            >
              {o.label}
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
        {locked
          ? 'Este paquete ya se vendió: su origen no se puede cambiar.'
          : value === 'supplier'
            ? 'Se arma desde el documento que mandó el proveedor, con su costo, ganancia e IVA.'
            : 'Se arma a mano: hotel, transporte, incluidos y tarifas.'}
      </p>
    </fieldset>
  );
}

export default function ConfigForms({ section, formData, setFormData, errors, setErrors, data }: { section: string; formData: any; setFormData: React.Dispatch<React.SetStateAction<any>>; errors: Record<string, string>; setErrors: React.Dispatch<React.SetStateAction<Record<string, string>>>; data: Pick<AppData, 'config'> }) {
  switch (section) {
    case 'cards':
      return <PaymentSourceForm formData={formData} setFormData={setFormData} errors={errors} setErrors={setErrors} />;
    case 'paymentMethods':
      return (
        <PaymentMethodForm formData={formData} setFormData={setFormData} errors={errors} setErrors={setErrors}
          existing={data?.config?.paymentMethods || []} editingId={formData.id ?? null} />
      );
    case 'documentTypes':
      return (
        <FormField label="Nombre" error={errors.name}>
          <Input value={formData.name || ''} onChange={e => setFormData({ ...formData, name: e.target.value })} error={errors.name} />
        </FormField>
      );
    case 'airlines':
      return (
        <>
          <FormField label="Nombre" error={errors.name}>
            <Input 
              value={formData.name || ''} 
              onChange={e => {
                setFormData({ ...formData, name: e.target.value });
                if (errors.name) setErrors({ ...errors, name: '' });
              }} 
              placeholder="Ej. Avianca"
              error={errors.name}
            />
          </FormField>
          <FormField label="Código IATA" error={errors.code}>
            <Input 
              value={formData.code || ''} 
              onChange={e => {
                setFormData({ ...formData, code: e.target.value.toUpperCase().slice(0, 3) });
                if (errors.code) setErrors({ ...errors, code: '' });
              }} 
              placeholder="Ej. AV"
              maxLength={3}
              error={errors.code}
            />
          </FormField>
          <FormField label="Cobertura" error={errors.type}>
            <Select
              value={formData.type || ''}
              onChange={e => {
                setFormData({ ...formData, type: e.target.value });
                if (errors.type) setErrors({ ...errors, type: '' });
              }}
              options={[
                { value: '', label: 'Seleccione una cobertura' },
                { value: 'Nacional', label: 'Nacional' },
                { value: 'Internacional', label: 'Internacional' }
              ]}
              error={errors.type}
            />
          </FormField>
          <FormField label="Enlace del Sitio Web (Link)" error={errors.website}>
            <Input 
              value={formData.website || ''} 
              onChange={e => {
                setFormData({ ...formData, website: e.target.value });
                if (errors.website) setErrors({ ...errors, website: '' });
              }} 
              placeholder="Ej. https://www.avianca.com"
              error={errors.website}
            />
          </FormField>
        </>
      );
    case 'suppliers':
      return (
        <>
          <FormField label="Nombre" error={errors.name}>
            <Input 
              value={formData.name || ''} 
              onChange={e => {
                const val = e.target.value.replace(/[0-9]/g, "");
                setFormData({ ...formData, name: val });
                if (errors.name) setErrors({ ...errors, name: '' });
              }} 
              placeholder="Ej. Hotel Dann Carlton"
              error={errors.name} 
            />
          </FormField>
          <FormField label="Tipo" error={errors.type}>
            <Select
              value={formData.type || ''}
              onChange={e => {
                setFormData({ ...formData, type: e.target.value });
                if (errors.type) setErrors({ ...errors, type: '' });
              }}
              options={[
                { value: '', label: 'Seleccione un tipo' },
                { value: 'Hotel', label: 'Hotel' }, 
                { value: 'Operador', label: 'Operador' }, 
                { value: 'Operador Internacional', label: 'Operador Internacional' },
                { value: 'Aerolinea', label: 'Aerolínea' },
                { value: 'Consolidadores', label: 'Consolidadores' },
                { value: 'Asistencia de viajes', label: 'Asistencia de Viajes' }
              ]}
              error={errors.type}
            />
          </FormField>
          {/* Spec 037, fase 0: el documento (normalmente NIT) con que se relaciona en el software contable,
              para el ingreso para terceros de la factura. Las reglas las aplica el servidor (422 por campo).
              «Sin documento» envía null en los dos: al editar, quita el documento guardado. */}
          <FormField label="Tipo de documento (Opcional)" error={errors.docTypeId}>
            <Select
              value={formData.docTypeId != null ? String(formData.docTypeId) : ''}
              onChange={e => {
                const valor = e.target.value;
                setFormData(valor
                  ? { ...formData, docTypeId: valor }
                  : { ...formData, docTypeId: null, docNumber: null });
                if (errors.docTypeId || errors.docNumber) setErrors({ ...errors, docTypeId: '', docNumber: '' });
              }}
              options={[
                { value: '', label: 'Sin documento' },
                ...(data?.config?.documentTypes || []).map((dt: any) => ({
                  value: String(dt.id),
                  label: dt.abbreviation ? `${dt.abbreviation} - ${dt.name}` : dt.name,
                })),
              ]}
              error={errors.docTypeId}
            />
          </FormField>
          <FormField label="Número de documento" error={errors.docNumber}>
            <Input
              value={formData.docNumber || ''}
              disabled={formData.docTypeId == null || formData.docTypeId === ''}
              onChange={e => {
                setFormData({ ...formData, docNumber: e.target.value });
                if (errors.docNumber) setErrors({ ...errors, docNumber: '' });
              }}
              placeholder="Ej. 890100577-6"
              error={errors.docNumber}
            />
          </FormField>
          <FormField label="Email de Contacto (Opcional)" error={errors.email}>
            <Input 
              value={formData.email || ''} 
              onChange={e => {
                setFormData({ ...formData, email: e.target.value.replace(/\s/g, '').toLowerCase() });
                if (errors.email) setErrors({ ...errors, email: '' });
              }} 
              placeholder="Ej. reservas@danncarlton.com"
              error={errors.email} 
            />
          </FormField>
          <FormField label="Teléfono de Contacto (Opcional)" error={errors.phone}>
            <Input 
              value={formData.phone || ''} 
              onChange={e => {
                setFormData({ ...formData, phone: e.target.value });
                if (errors.phone) setErrors({ ...errors, phone: '' });
              }} 
              placeholder="Ej. 601-744-4444"
              error={errors.phone} 
            />
          </FormField>
          <FormField label="Enlace del Sitio Web (Link)" error={errors.website}>
            <Input 
              value={formData.website || ''} 
              onChange={e => {
                setFormData({ ...formData, website: e.target.value });
                if (errors.website) setErrors({ ...errors, website: '' });
              }} 
              placeholder="Ej. https://www.danncarlton.com"
              error={errors.website} 
            />
          </FormField>
          <FormField label="Observaciones (Opcional)">
            <textarea
              value={formData.observations || ''}
              onChange={e => setFormData({ ...formData, observations: e.target.value })}
              placeholder="Ej. Proveedor preferido para vuelos nacionales, exige pago anticipado..."
              rows={3}
              className="w-full px-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary resize-none text-gray-700 placeholder-gray-400"
            />
          </FormField>
        </>
      );
    case 'airports':
      return (
        <>
          <FormField label="Nombre del Aeropuerto" error={errors.name}>
            <Input 
              value={formData.name || ''} 
              onChange={e => {
                setFormData({ ...formData, name: e.target.value });
                if (errors.name) setErrors({ ...errors, name: '' });
              }} 
              placeholder="Ej. Aeropuerto Internacional El Dorado"
              error={errors.name}
            />
          </FormField>
          <FormField label="Ciudad" error={errors.city}>
            <Input 
              value={formData.city || ''} 
              onChange={e => {
                setFormData({ ...formData, city: e.target.value });
                if (errors.city) setErrors({ ...errors, city: '' });
              }} 
              placeholder="Ej. Bogotá"
              error={errors.city}
            />
          </FormField>
          <FormField label="País" error={errors.country}>
            <Input 
              value={formData.country || ''} 
              onChange={e => {
                setFormData({ ...formData, country: e.target.value });
                if (errors.country) setErrors({ ...errors, country: '' });
              }} 
              placeholder="Ej. Colombia"
              error={errors.country}
            />
          </FormField>
          <FormField label="Abreviación IATA" error={errors.abbreviation}>
            <Input 
              value={formData.abbreviation || ''} 
              onChange={e => {
                setFormData({ ...formData, abbreviation: e.target.value.toUpperCase().slice(0, 3) });
                if (errors.abbreviation) setErrors({ ...errors, abbreviation: '' });
              }} 
              placeholder="Ej. BOG"
              maxLength={3}
              error={errors.abbreviation}
            />
          </FormField>
          <FormField label="Cobertura / Tipo" error={errors.type}>
            <Select
              value={formData.type || ''}
              onChange={e => {
                setFormData({ ...formData, type: e.target.value });
                if (errors.type) setErrors({ ...errors, type: '' });
              }}
              options={[
                { value: '', label: 'Seleccione tipo de cobertura' },
                { value: 'Nacional', label: 'Nacional' },
                { value: 'Internacional', label: 'Internacional' },
                { value: 'Ambos', label: 'Ambos (Nacional e Internacional)' }
              ]}
              error={errors.type}
            />
          </FormField>
          <FormField label="Estado" error={errors.status}>
            <Select
              value={formData.status || ''}
              onChange={e => {
                setFormData({ ...formData, status: e.target.value });
                if (errors.status) setErrors({ ...errors, status: '' });
              }}
              options={[
                { value: '', label: 'Seleccione estado' },
                { value: 'Activo', label: 'Activo' },
                { value: 'Inactivo', label: 'Inactivo' }
              ]}
              error={errors.status}
            />
          </FormField>
        </>
      );
    case 'baggage':
      return (
        <>
          <FormField label="Aerolínea" error={errors.airlineName}>
            <Combobox
              value={formData.airlineName || ''}
              onChange={val => {
                setFormData({ ...formData, airlineName: val });
                if (errors.airlineName) setErrors({ ...errors, airlineName: '' });
              }}
              options={data.config.airlines.map((a: any) => ({ value: a.name, label: a.name }))}
              placeholder="Seleccione o escriba aerolínea"
            />
          </FormField>
          <FormField label="Tipo de Tarifa / Cabina" error={errors.fareType}>
            <Input 
              value={formData.fareType || ''} 
              onChange={e => {
                setFormData({ ...formData, fareType: e.target.value });
                if (errors.fareType) setErrors({ ...errors, fareType: '' });
              }} 
              placeholder="Ej. Classic (M) o Light (S)"
              error={errors.fareType} 
            />
          </FormField>
          <FormField label="Artículo Personal (Morral/Bolso)" error={errors.personalItem}>
            <Input 
              value={formData.personalItem || ''} 
              onChange={e => {
                setFormData({ ...formData, personalItem: e.target.value });
                if (errors.personalItem) setErrors({ ...errors, personalItem: '' });
              }} 
              placeholder="Ej. Incluido (45 x 35 x 20 cm)"
              error={errors.personalItem} 
            />
          </FormField>
          <FormField label="Equipaje de Mano (Cabina)" error={errors.carryOn}>
            <Input 
              value={formData.carryOn || ''} 
              onChange={e => {
                setFormData({ ...formData, carryOn: e.target.value });
                if (errors.carryOn) setErrors({ ...errors, carryOn: '' });
              }} 
              placeholder="Ej. 10 kg (55 x 35 x 25 cm) Incluido o No incluido"
              error={errors.carryOn} 
            />
          </FormField>
          <FormField label="Equipaje Documentado (Bodega)" error={errors.checkedBag}>
            <Input 
              value={formData.checkedBag || ''} 
              onChange={e => {
                setFormData({ ...formData, checkedBag: e.target.value });
                if (errors.checkedBag) setErrors({ ...errors, checkedBag: '' });
              }} 
              placeholder="Ej. 23 kg (158 cm lineales) Incluido o No incluido"
              error={errors.checkedBag} 
            />
          </FormField>
          <FormField label="Descripción / Notas Adicionales" error={errors.notes}>
            <Input 
              value={formData.notes || ''} 
              onChange={e => setFormData({ ...formData, notes: e.target.value })} 
              placeholder="Ej. Sujeto a cambios de la aerolínea"
              error={errors.notes} 
            />
          </FormField>
        </>
      );
    case 'packages': {
      // Spec 060: un paquete por proveedor solo lleva nombre, destino y proveedor; el vuelo, el hotel y el dinero se
      // ponen en la venta, y el voucher con la tarifa se adjunta en su línea (spec 063).
      const fromSupplier = formData.origin === 'supplier';
      return (
        <div className="space-y-6 max-h-[70vh] overflow-y-auto px-1 custom-scrollbar">
          <PackageOriginPicker
            value={fromSupplier ? 'supplier' : 'own'}
            locked={Boolean(formData.originLocked)}
            onChange={origin => setFormData({ ...formData, origin })}
          />
          {/* Información Básica */}
          <div className="bg-gray-50 p-4 rounded-xl border border-gray-100">
            <h4 className="text-xs font-bold text-primary uppercase tracking-widest mb-4 flex items-center gap-2">
              <Boxes size={14} className="text-accent" /> Información Básica del Paquete
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField label="Nombre del Paquete" error={errors.name}>
                <Input 
                  value={formData.name || ''} 
                  onChange={e => setFormData({ ...formData, name: e.target.value })} 
                  placeholder="Ej. Cancún Mágico"
                />
              </FormField>
              <FormField label="Destino" error={errors.destination}>
                <Input 
                  value={formData.destination || ''} 
                  onChange={e => setFormData({ ...formData, destination: e.target.value })} 
                  placeholder="Ej. Cancún, México"
                />
              </FormField>
              {!fromSupplier && (
              <FormField label="Noches" error={errors.nights}>
                <Input 
                  type="number"
                  value={formData.nights || ''} 
                  onChange={e => setFormData({ ...formData, nights: parseInt(e.target.value) })} 
                  placeholder="Ej. 5"
                />
              </FormField>
              )}
            </div>
          </div>

          {/* Por proveedor (spec 060): el detalle vive en el documento del proveedor, opcional y reutilizable. */}
          {fromSupplier && (
            <div className="bg-gray-50 p-4 rounded-xl border border-gray-100">
              <SupplierDocumentPicker
                suppliers={data.config.suppliers}
                supplierName={formData.document?.supplierName || ''}
                documentId={formData.documentId ? String(formData.documentId) : ''}
                onChange={({ supplierName, documentId }) =>
                  setFormData({ ...formData, documentId: documentId || undefined, document: { ...formData.document, supplierName } })
                }
              />
            </div>
          )}

          {/* Vuelo - Estilo TicketForm Completo */}
          {!fromSupplier && (
          <div className="bg-gray-50 p-4 rounded-xl border border-gray-100 space-y-6">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-4 gap-2">
              <h4 className="text-xs font-bold text-primary uppercase tracking-widest flex items-center gap-2">
                <PlaneTakeoff size={14} className="text-blue-600" /> Detalles del Transporte (Plantilla)
              </h4>
              <div className="flex items-center gap-2 bg-white dark:bg-slate-800 p-1 rounded-lg border border-gray-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setFormData({ ...formData, flight: { ...formData.flight, transportType: 'Aereo' } })}
                  className={`px-3 py-1 text-xs font-bold rounded-md transition-colors ${
                    (!formData.flight?.transportType || formData.flight.transportType !== 'Terrestre')
                      ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-300'
                      : 'text-gray-500 hover:bg-gray-100 dark:hover:bg-slate-700'
                  }`}
                >
                  <Plane size={14} aria-hidden="true" className="inline mr-1" /> Aéreo
                </button>
                <button
                  type="button"
                  onClick={() => setFormData({ ...formData, flight: { ...formData.flight, transportType: 'Terrestre' } })}
                  className={`px-3 py-1 text-xs font-bold rounded-md transition-colors ${
                    formData.flight?.transportType === 'Terrestre'
                      ? 'bg-green-100 text-green-700 dark:bg-green-900/50 dark:text-green-300'
                      : 'text-gray-500 hover:bg-gray-100 dark:hover:bg-slate-700'
                  }`}
                >
                  <Bus size={14} aria-hidden="true" className="inline mr-1" /> Terrestre
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField label={formData.flight?.transportType === 'Terrestre' ? 'Empresa de Transporte' : 'Aerolínea'}>
                <Combobox 
                  value={formData.flight?.airline || ''} 
                  onChange={val => setFormData({ ...formData, flight: { ...formData.flight, airline: val } })} 
                  options={data.config.airlines.map((a: any) => ({ value: a.name, label: a.name }))}
                  placeholder={formData.flight?.transportType === 'Terrestre' ? 'Seleccionar empresa...' : 'Seleccionar aerolínea...'}
                />
              </FormField>
              <FormField label="Ruta Resumen">
                <Input 
                  value={formData.flight?.route || ''} 
                  onChange={e => setFormData({ ...formData, flight: { ...formData.flight, route: e.target.value } })} 
                  placeholder="Ej. BOG-CUN-BOG"
                />
              </FormField>
            </div>

            {/* Tramos de Ida */}
            <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h5 className="text-xs font-bold text-gray-700 uppercase tracking-widest flex items-center gap-2">
                  <ArrowRight size={12} className="text-primary" /> Trayectos de Ida
                </h5>
                <Button 
                  variant="outline" 
                  size="sm" 
                  className="h-7 text-xs"
                  onClick={() => {
                    const legs = formData.flight?.legs || [];
                    setFormData({
                      ...formData,
                      flight: {
                        ...formData.flight,
                        flightMode: 'round_trip',
                        legs: [...legs, { origin: '', destination: '', flightNumber: '', seat: '' }]
                      }
                    });
                  }}
                >
                  <PlusCircle size={11} className="mr-1" /> Añadir Tramo
                </Button>
              </div>

              {(formData.flight?.legs || [{ origin: '', destination: '', flightNumber: '', seat: '' }]).map((leg: any, idx: number) => (
                <div key={idx} className="bg-gray-50 rounded-lg p-3 relative group border border-gray-100">
                  {idx > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const legs = formData.flight.legs.filter((_: any, i: number) => i !== idx);
                        setFormData({ ...formData, flight: { ...formData.flight, legs } });
                      }}
                      className="absolute -top-2 -right-2 bg-red-100 text-red-500 rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity z-10"
                    >
                      <Trash2 size={11} />
                    </button>
                  )}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    <FormField label="Origen">
                      <Combobox 
                        value={leg.origin} 
                        onChange={val => {
                          const nextLegs = [...(formData.flight?.legs || [{ origin: '', destination: '', flightNumber: '', seat: '' }])];
                          nextLegs[idx] = { ...nextLegs[idx], origin: val };
                          setFormData({ ...formData, flight: { ...formData.flight, legs: nextLegs, flightMode: 'round_trip' } });
                        }}
                        options={data.config.airports.map((a: any) => ({ value: a.abbreviation, label: `${a.abbreviation} - ${a.name}` }))}
                        placeholder="Ej. BOG"
                      />
                    </FormField>
                    <FormField label="Destino">
                      <Combobox 
                        value={leg.destination} 
                        onChange={val => {
                          const nextLegs = [...(formData.flight?.legs || [{ origin: '', destination: '', flightNumber: '', seat: '' }])];
                          nextLegs[idx] = { ...nextLegs[idx], destination: val };
                          setFormData({ ...formData, flight: { ...formData.flight, legs: nextLegs, flightMode: 'round_trip' } });
                        }}
                        options={data.config.airports.map((a: any) => ({ value: a.abbreviation, label: `${a.abbreviation} - ${a.name}` }))}
                        placeholder="Ej. CUN"
                      />
                    </FormField>
                    <FormField label={formData.flight?.transportType === 'Terrestre' ? 'Placa / Vehículo' : 'N° Vuelo'}>
                      <Input 
                        value={leg.flightNumber} 
                        onChange={e => {
                          const nextLegs = [...(formData.flight?.legs || [{ origin: '', destination: '', flightNumber: '', seat: '' }])];
                          nextLegs[idx] = { ...nextLegs[idx], flightNumber: e.target.value };
                          setFormData({ ...formData, flight: { ...formData.flight, legs: nextLegs, flightMode: 'round_trip' } });
                        }}
                        placeholder="Ej. AV93"
                      />
                    </FormField>
                    <FormField label={formData.flight?.transportType === 'Terrestre' ? 'Puesto' : 'Asiento'}>
                      <Input 
                        value={leg.seat} 
                        onChange={e => {
                          const nextLegs = [...(formData.flight?.legs || [{ origin: '', destination: '', flightNumber: '', seat: '' }])];
                          nextLegs[idx] = { ...nextLegs[idx], seat: e.target.value };
                          setFormData({ ...formData, flight: { ...formData.flight, legs: nextLegs, flightMode: 'round_trip' } });
                        }}
                        placeholder="Ej. 12A"
                      />
                    </FormField>
                  </div>
                </div>
              ))}
            </div>

            {/* Trayecto de Regreso - Siempre visible para paquetes */}
            <div className="bg-blue-50/30 rounded-xl border border-blue-100 p-4 space-y-3">
              <h5 className="text-xs font-bold text-blue-700 uppercase tracking-widest flex items-center gap-2">
                <ArrowLeft size={12} /> Trayecto de Regreso (Ida y Vuelta)
              </h5>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <FormField label="Origen">
                  <Combobox 
                    value={formData.flight?.returnLeg?.origin || ''} 
                    onChange={val => setFormData({ ...formData, flight: { ...formData.flight, returnLeg: { ...formData.flight?.returnLeg, origin: val }, flightMode: 'round_trip' } })}
                    options={data.config.airports.map((a: any) => ({ value: a.abbreviation, label: `${a.abbreviation} - ${a.name}` }))}
                    placeholder="Ej. CUN"
                  />
                </FormField>
                <FormField label="Destino">
                  <Combobox 
                    value={formData.flight?.returnLeg?.destination || ''} 
                    onChange={val => setFormData({ ...formData, flight: { ...formData.flight, returnLeg: { ...formData.flight?.returnLeg, destination: val }, flightMode: 'round_trip' } })}
                    options={data.config.airports.map((a: any) => ({ value: a.abbreviation, label: `${a.abbreviation} - ${a.name}` }))}
                    placeholder="Ej. BOG"
                  />
                </FormField>
                <FormField label={formData.flight?.transportType === 'Terrestre' ? 'Placa / Vehículo' : 'N° Vuelo'}>
                  <Input 
                    value={formData.flight?.returnLeg?.flightNumber || ''} 
                    onChange={e => setFormData({ ...formData, flight: { ...formData.flight, returnLeg: { ...formData.flight?.returnLeg, flightNumber: e.target.value }, flightMode: 'round_trip' } })}
                    placeholder="Ej. AV94"
                  />
                </FormField>
                <FormField label={formData.flight?.transportType === 'Terrestre' ? 'Puesto' : 'Asiento'}>
                  <Input 
                    value={formData.flight?.returnLeg?.seat || ''} 
                    onChange={e => setFormData({ ...formData, flight: { ...formData.flight, returnLeg: { ...formData.flight?.returnLeg, seat: e.target.value }, flightMode: 'round_trip' } })}
                    placeholder="Ej. 14C"
                  />
                </FormField>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <FormField label="Plan de Equipaje">
                <Select
                  value={formData.flight?.baggagePlan || ''}
                  onChange={(e) => {
                    const plan = data.config.baggage.find((b: any) => `${b.airlineName} - ${b.fareType}` === e.target.value);
                    setFormData({ 
                      ...formData, 
                      flight: { 
                        ...formData.flight, 
                        baggagePlan: e.target.value,
                        cabinBaggage: plan ? plan.carryOn : formData.flight?.cabinBaggage,
                        checkedBaggage: plan ? plan.checkedBag : formData.flight?.checkedBaggage
                      } 
                    });
                  }}
                  options={[
                    { value: '', label: 'Seleccionar plan...' },
                    ...data.config.baggage.map((b: any) => ({
                      value: `${b.airlineName} - ${b.fareType}`,
                      label: `${b.airlineName} - ${b.fareType}`,
                    })),
                  ]}
                />
              </FormField>

            </div>
          </div>
          )}

          {/* Alojamiento - Estilo HotelForm */}
          {!fromSupplier && (
          <div className="bg-gray-50 p-4 rounded-xl border border-gray-100">
            <h4 className="text-xs font-bold text-primary uppercase tracking-widest mb-4 flex items-center gap-2">
              <Building2 size={14} className="text-emerald-600" /> Alojamiento (Plantilla)
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <FormField label="Nombre del Hotel">
                <Input 
                  value={formData.accommodation?.hotel || ''} 
                  onChange={e => setFormData({ ...formData, accommodation: { ...formData.accommodation, hotel: e.target.value } })} 
                  placeholder="Ej. Grand Oasis"
                />
              </FormField>
              <FormField label="Proveedor">
                <Combobox
                  value={formData.accommodation?.supplier || ''}
                  onChange={(val) => setFormData({ ...formData, accommodation: { ...formData.accommodation, supplier: val } })}
                  options={data.config.suppliers.map((s: any) => ({ value: s.name, label: s.name }))}
                  placeholder="Seleccionar proveedor..."
                  preventNumbers={true}
                />
              </FormField>
              <FormField label="Tipo de Hotel">
                <Select
                  value={formData.accommodation?.hotelType || ""}
                  onChange={(e) => setFormData({ ...formData, accommodation: { ...formData.accommodation, hotelType: e.target.value } })}
                  options={[
                    { value: "", label: "Seleccionar tipo..." },
                    { value: "hotel", label: "Hotel Turístico" },
                    { value: "resort", label: "Resort / Todo Incluido" },
                    { value: "boutique", label: "Hotel Boutique" },
                    { value: "apartamento", label: "Apartamento / AirBnB" },
                    { value: "hostal", label: "Hostal / Albergue" },
                    { value: "fincas", label: "Finca / Casa Rural" },
                  ]}
                />
              </FormField>
              <FormField label="Régimen Alimenticio">
                <Select
                  value={formData.accommodation?.mealPlan || ''}
                  onChange={e => setFormData({ ...formData, accommodation: { ...formData.accommodation, mealPlan: e.target.value } })}
                  options={[
                    { value: '', label: 'Seleccionar régimen...' },
                    { value: 'solo_desayuno', label: 'Solo Desayuno' },
                    { value: 'media_pension', label: 'Media Pensión' },
                    { value: 'full', label: 'Pensión Completa' },
                    { value: 'todo_incluido', label: 'Todo Incluido' },
                    { value: 'sin_alimentacion', label: 'Solo Alojamiento' }
                  ]}
                />
              </FormField>
            </div>
          </div>
          )}

          {/* Servicios - Estilo Observaciones */}
          {!fromSupplier && (
          <div className="grid grid-cols-1 gap-6">
            <div className="bg-gray-50 p-4 rounded-xl border border-gray-100">
              <h4 className="text-xs font-bold text-primary uppercase tracking-widest mb-4 flex items-center gap-2">
                <LuIcons.LuFileText size={14} /> Servicios Incluidos
              </h4>
              <textarea 
                className="w-full h-24 p-3 text-sm border border-gray-200 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all resize-none"
                value={formData.includedServices || ''} 
                onChange={e => setFormData({ ...formData, includedServices: e.target.value })} 
                placeholder="Listado de servicios incluidos..."
              />
            </div>
            <div className="bg-gray-50 p-4 rounded-xl border border-gray-100">
              <h4 className="text-xs font-bold text-primary uppercase tracking-widest mb-4 flex items-center gap-2">
                <LuIcons.LuFileText size={14} className="text-red-400" /> No Incluye
              </h4>
              <textarea 
                className="w-full h-24 p-3 text-sm border border-gray-200 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all resize-none"
                value={formData.notIncluded || ''} 
                onChange={e => setFormData({ ...formData, notIncluded: e.target.value })} 
                placeholder="Listado de exclusiones..."
              />
            </div>
          </div>
          )}

          {/* Otros Detalles */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {!fromSupplier && (
            <div className="bg-amber-50/20 p-4 rounded-xl border border-amber-100">
              <h4 className="text-xs font-bold text-amber-700 uppercase tracking-widest mb-4 flex items-center gap-2">
                <ShieldCheck size={14} /> Asistencia Médica
              </h4>
              <div className="grid grid-cols-1 gap-4">
                <FormField label="Monto Cobertura (USD) (Opcional)">
                  <Input 
                    type="number"
                    value={formData.medicalAssistance?.amountUsd || ''} 
                    onChange={e => setFormData({ ...formData, medicalAssistance: { ...formData.medicalAssistance, amountUsd: parseInt(e.target.value) } })} 
                    placeholder="Ej. 50000"
                  />
                </FormField>
                <FormField label="Días de Cobertura (Opcional)">
                  <Input 
                    type="number"
                    value={formData.medicalAssistance?.coverageDays || ''} 
                    onChange={e => setFormData({ ...formData, medicalAssistance: { ...formData.medicalAssistance, coverageDays: parseInt(e.target.value) } })} 
                    placeholder="Ej. 6"
                  />
                </FormField>
              </div>
            </div>
            )}

            {fromSupplier ? (
              // Spec 060: el mismo bloque financiero de una venta real, no la tarifa por persona de un
              // paquete "Propio" — igual que `PlanForm.tsx`, sin inventar otro cálculo de IVA.
              <div className="bg-emerald-50/20 p-4 rounded-xl border border-emerald-100">
                <h4 className="text-xs font-bold text-emerald-700 uppercase tracking-widest mb-4 flex items-center gap-2">
                  <Briefcase size={14} /> Finanzas
                </h4>
                <div className="grid grid-cols-1 gap-4">
                  <FormField label="Costo Proveedor">
                    <CurrencyInput
                      value={formData.rates?.supplierCost || ''}
                      onChange={val => setFormData({ ...formData, rates: { ...formData.rates, supplierCost: val === '' ? 0 : Number(val) } })}
                    />
                  </FormField>
                  <FormField label="Ganancia">
                    <CurrencyInput
                      value={formData.rates?.ta || ''}
                      onChange={val => setFormData({ ...formData, rates: { ...formData.rates, ta: val === '' ? 0 : Number(val) } })}
                    />
                  </FormField>
                </div>
                <div className="flex items-center gap-3 mt-4">
                  <input
                    type="checkbox"
                    id="packageSupplierIva"
                    checked={formData.rates?.incluyeIva !== false}
                    onChange={e => setFormData({ ...formData, rates: { ...formData.rates, incluyeIva: e.target.checked } })}
                    className="w-4 h-4 rounded border-gray-300 text-primary focus:ring-primary"
                  />
                  <label htmlFor="packageSupplierIva" className="text-sm font-medium text-gray-700 dark:text-slate-300">
                    Este servicio lleva IVA (19% sobre la ganancia)
                    {formData.rates?.incluyeIva !== false && (formData.rates?.ta || 0) > 0 &&
                      ` — $${calcularIva(Number(formData.rates.ta) || 0).toLocaleString('es-CO', { minimumFractionDigits: 0 })}`}
                  </label>
                </div>
              </div>
            ) : (
              <div className="bg-emerald-50/20 p-4 rounded-xl border border-emerald-100">
                <h4 className="text-xs font-bold text-emerald-700 uppercase tracking-widest mb-4 flex items-center gap-2">
                  <Briefcase size={14} /> Tarifas Base del Catálogo
                </h4>
                <div className="grid grid-cols-1 gap-4">
                  <FormField label="Tarifa Adulto">
                    <Input
                      type="number"
                      value={formData.rates?.adult || ''}
                      onChange={e => setFormData({ ...formData, rates: { ...formData.rates, adult: parseInt(e.target.value) } })}
                      placeholder="Ej. 3500000"
                    />
                  </FormField>
                  <FormField label="Tarifa Menor">
                    <Input
                      type="number"
                      value={formData.rates?.child || ''}
                      onChange={e => setFormData({ ...formData, rates: { ...formData.rates, child: parseInt(e.target.value) } })}
                      placeholder="Ej. 2800000"
                    />
                  </FormField>
                </div>
              </div>
            )}
          </div>
        </div>
      );
    }
    default:
      return null;
  }
}
