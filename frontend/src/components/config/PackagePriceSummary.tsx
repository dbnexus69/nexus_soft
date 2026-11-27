import { calcularIva } from '../../utils/iva';
import { formatCurrency } from '../../utils/formatters';

/**
 * El precio de un paquete «Por proveedor» (spec 065): costo, ganancia, IVA y precio de venta. Suma como el servidor
 * (`saleTotals.js::precioProducto`: costo + ganancia + IVA, y el IVA va sobre la ganancia, nunca dentro: spec 005).
 * Lo usan el formulario, como vista previa mientras se escribe, y el detalle del paquete.
 */
export function PackagePriceSummary({ supplierCost, profit, withIva, live = false }: {
  supplierCost: number;
  profit: number;
  withIva: boolean;
  /** En el formulario el total cambia al escribir: se anuncia a los lectores de pantalla. */
  live?: boolean;
}) {
  const iva = calcularIva(profit, withIva);
  return (
    <dl className="divide-y divide-gray-border text-sm tabular-nums">
      <div className="flex justify-between gap-4 py-2 text-slate-600 dark:text-slate-300">
        <dt>Costo del proveedor</dt><dd>{formatCurrency(supplierCost)}</dd>
      </div>
      <div className="flex justify-between gap-4 py-2 text-slate-600 dark:text-slate-300">
        <dt>Ganancia</dt><dd>{formatCurrency(profit)}</dd>
      </div>
      <div className="flex justify-between gap-4 py-2 text-slate-600 dark:text-slate-300">
        <dt>IVA (19 % de la ganancia)</dt><dd>{withIva ? formatCurrency(iva) : 'No lleva'}</dd>
      </div>
      <div className="flex items-baseline justify-between gap-4 pt-3 pb-1 text-[var(--color-text-main)]">
        <dt className="font-semibold">Precio de venta</dt>
        <dd className="text-lg font-bold" aria-live={live ? 'polite' : undefined}>{formatCurrency(supplierCost + profit + iva)}</dd>
      </div>
    </dl>
  );
}
