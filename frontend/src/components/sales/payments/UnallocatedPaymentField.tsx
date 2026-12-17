import { CurrencyInput, FormField } from "../../ui/Form";
import { formatCurrency } from "../../../utils/formatters";

interface Props {
  value: string;
  onChange: (value: string) => void;
  /** Lo que queda por cobrar de la venta. */
  pending: number;
  disabled?: boolean;
}

/**
 * El abono de una venta antigua sin desglose (spec 069, decisión 5a): a sus servicios ya no les falta nada y lo
 * pendiente no es de ninguno, así que se escribe el monto y va sin repartir. Lo usan la ventana de abonos y el
 * cobro desde la cartera, en lugar de `PaymentAllocationEditor`.
 */
export function UnallocatedPaymentField({ value, onChange, pending, disabled }: Props) {
  return (
    <div className="space-y-3">
      {/* Sin nada pendiente, lo único que se cobra es la reposición de un préstamo recibido (spec 073): ese aviso ya
          lo da quien usa este campo, y hablar de una venta antigua sería falso. */}
      {pending > 0 && (
        <p className="text-xs text-accent dark:text-slate-400">
          A los servicios de esta venta ya no les falta nada: los {formatCurrency(pending)} pendientes son de una venta
          antigua guardada sin separar coste y margen. El abono se registra sin repartir.
        </p>
      )}
      <FormField label="Monto del abono" className="mb-0 sm:max-w-xs">
        <CurrencyInput value={value} onChange={onChange} placeholder="0" disabled={disabled} />
      </FormField>
    </div>
  );
}
