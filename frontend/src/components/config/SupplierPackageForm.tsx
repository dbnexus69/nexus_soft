import { useId } from 'react';
import { FormField, Input, CurrencyInput } from '../ui/Form';
import { SectionHeading } from '../ui/SectionHeading';
import { SupplierDocumentPicker } from './SupplierDocumentPicker';
import { calcularIva } from '../../utils/iva';
import { formatCurrency } from '../../utils/formatters';

interface Supplier { id: number; name: string }

/**
 * Paquete «Por proveedor» del catálogo (specs 060 y 065): nombre, destino, proveedor con su documento opcional y el
 * bloque financiero de una venta. Un solo panel con tres secciones y el precio que resulta a la vista, sumado como lo
 * suma el servidor (`saleTotals.js::precioProducto`: costo + ganancia + IVA). Es solo una vista previa: el IVA que se
 * guarda lo recalcula siempre el servidor.
 */
export function SupplierPackageForm({ formData, setFormData, errors, suppliers }: {
  formData: any;
  setFormData: React.Dispatch<React.SetStateAction<any>>;
  errors: Record<string, string>;
  suppliers: Supplier[];
}) {
  const ivaId = useId();
  const rates = formData.rates || {};
  const supplierCost = Number(rates.supplierCost) || 0;
  const profit = Number(rates.ta) || 0;
  const withIva = rates.incluyeIva !== false;
  const iva = calcularIva(profit, withIva);
  const setRate = (changes: Record<string, unknown>) => setFormData({ ...formData, rates: { ...rates, ...changes } });

  return (
    <div className="rounded-xl border border-gray-border bg-white divide-y divide-gray-border">
      <section className="p-4">
        <SectionHeading as="h4">Paquete</SectionHeading>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <FormField label="Nombre" error={errors.name} required className="mb-0">
            <Input
              value={formData.name || ''}
              onChange={e => setFormData({ ...formData, name: e.target.value })}
              placeholder="Cancún mágico"
            />
          </FormField>
          <FormField label="Destino" error={errors.destination} required className="mb-0">
            <Input
              value={formData.destination || ''}
              onChange={e => setFormData({ ...formData, destination: e.target.value })}
              placeholder="Cancún, México"
            />
          </FormField>
        </div>
      </section>

      <section className="p-4">
        <SectionHeading as="h4" description="El documento es opcional: queda como respaldo del paquete.">Proveedor</SectionHeading>
        <SupplierDocumentPicker
          suppliers={suppliers}
          supplierId={formData.document?.supplierId ? String(formData.document.supplierId) : ''}
          documentId={formData.documentId ? String(formData.documentId) : ''}
          onChange={({ supplierId, documentId }) =>
            setFormData({ ...formData, documentId: documentId || undefined, document: { ...formData.document, supplierId: supplierId ? Number(supplierId) : undefined } })
          }
        />
      </section>

      <section className="p-4">
        <SectionHeading as="h4">Precio</SectionHeading>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <FormField label="Costo del proveedor" className="mb-0">
            <CurrencyInput
              value={rates.supplierCost || ''}
              onChange={val => setRate({ supplierCost: val === '' ? 0 : Number(val) })}
            />
          </FormField>
          <FormField label="Ganancia" className="mb-0">
            <CurrencyInput
              value={rates.ta || ''}
              onChange={val => setRate({ ta: val === '' ? 0 : Number(val) })}
            />
          </FormField>
        </div>
        <div className="mt-4 flex items-center gap-3">
          <input
            type="checkbox"
            id={ivaId}
            checked={withIva}
            onChange={e => setRate({ incluyeIva: e.target.checked })}
            className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
          />
          <label htmlFor={ivaId} className="text-sm font-medium text-gray-700 dark:text-slate-300">
            Este servicio lleva IVA (19% sobre la ganancia)
          </label>
        </div>

        <dl className="mt-4 space-y-1 border-t border-gray-border pt-3 text-sm tabular-nums">
          <div className="flex justify-between text-slate-600 dark:text-slate-300">
            <dt>Costo del proveedor</dt><dd>{formatCurrency(supplierCost)}</dd>
          </div>
          <div className="flex justify-between text-slate-600 dark:text-slate-300">
            <dt>Ganancia</dt><dd>{formatCurrency(profit)}</dd>
          </div>
          <div className="flex justify-between text-slate-600 dark:text-slate-300">
            <dt>IVA</dt><dd>{withIva ? formatCurrency(iva) : 'No lleva'}</dd>
          </div>
          <div className="flex items-baseline justify-between pt-2 text-[var(--color-text-main)]">
            <dt className="font-semibold">Precio de venta</dt>
            <dd className="text-lg font-bold" aria-live="polite">{formatCurrency(supplierCost + profit + iva)}</dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
