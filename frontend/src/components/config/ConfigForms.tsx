import type { AppData } from "../../types";
import { FormField, Input, Select, Combobox } from '../ui/Form';
import { SegmentedControl } from '../ui/SegmentedControl';
import { PaymentMethodForm } from './PaymentMethodForm';
import { PaymentSourceForm } from './PaymentSourceForm';
import { PACKAGE_ORIGINS } from './catalogs';
import type { PackageOrigin } from '../../types';
import { SupplierPackageForm } from './SupplierPackageForm';
import { OwnPackageForm } from './OwnPackageForm';

/**
 * Propio o Por proveedor (spec 060), como grupo de opciones. Un paquete ya vendido no cambia de origen: sus
 * ventas se armaron con el formulario de ese origen (el servidor también lo rechaza, 409).
 */
function PackageOriginPicker({ value, locked, onChange }: { value: PackageOrigin; locked: boolean; onChange: (v: PackageOrigin) => void }) {
  return (
    <fieldset>
      <legend className="mb-2 text-sm font-semibold text-[var(--color-text-main)]">Origen del paquete</legend>
      <SegmentedControl
        label="Origen del paquete"
        options={PACKAGE_ORIGINS}
        value={value}
        onChange={onChange}
        isDisabled={v => locked && v !== value}
      />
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
      // Cada origen tiene su formulario: «Por proveedor» (specs 060 y 065) y «Propio» (spec 066).
      // El cuerpo del `Modal` ya se desplaza: aquí no va otra barra, que dejaba el origen fuera de la vista.
      const fromSupplier = formData.origin === 'supplier';
      const originPicker = (
        <PackageOriginPicker
          value={fromSupplier ? 'supplier' : 'own'}
          locked={Boolean(formData.originLocked)}
          onChange={origin => setFormData({ ...formData, origin })}
        />
      );
      return (
        <div className="space-y-6">
          {originPicker}
          {fromSupplier
            ? <SupplierPackageForm formData={formData} setFormData={setFormData} errors={errors} suppliers={data.config.suppliers} />
            : <OwnPackageForm formData={formData} setFormData={setFormData} errors={errors} config={data.config} />}
        </div>
      );
    }
    default:
      return null;
  }
}
