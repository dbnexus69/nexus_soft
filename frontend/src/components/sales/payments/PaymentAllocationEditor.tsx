import { useId, useState } from "react";
import { CurrencyInput, Select } from "../../ui/Form";
import {
  type AllocationDraft, type AllocationLine,
  cents, draftTotal, fillPending, formatPesos, linesOfSupplier, onlySupplier, sinAplicar, suppliersOf,
} from "../../../utils/paymentAllocation";

interface Props {
  lines: AllocationLine[];
  value: AllocationDraft;
  onChange: (next: AllocationDraft) => void;
  /** Lo transferido (spec 071): el reparto puede sumar menos, nunca más. */
  amount: number;
  /** El problema que impide enviar (`draftProblem`), si ya se mostró. */
  error?: string | null;
  disabled?: boolean;
  /**
   * Spec 072: ofrece «Pagar a» para repartir solo entre los servicios de un proveedor. Solo aparece si la venta tiene
   * servicios de más de un proveedor; sin esta prop el editor es el de siempre (asistente, cobro desde cartera).
   */
  bySupplier?: boolean;
  /**
   * Spec 071 (2026-12-15): solo la parte al proveedor, sin columna de la agencia. Lo usa el préstamo de la T.A: la
   * agencia adelanta su margen para pagarle al proveedor, no para pagarse a sí misma.
   */
  supplierOnly?: boolean;
}

/**
 * El reparto de un abono entre los servicios de la venta (spec 069): por servicio, cuánto va al proveedor y cuánto a
 * la agencia (TA + IVA). Spec 071: lo repartido ya no tiene que ser el monto completo transferido — lo que sobra
 * queda «sin aplicar» en la venta, para repartirlo después o prestarlo a otra. Lo usan el asistente, la ventana de
 * abonos y el cobro desde la cartera.
 */
export function PaymentAllocationEditor({
  lines: todas, value, onChange, amount, error, disabled, bySupplier = false, supplierOnly = false,
}: Props) {
  const idPagarA = useId();
  const lines = supplierOnly ? todas.map((l) => ({ ...l, agencyPending: 0 })) : todas;
  const proveedores = bySupplier ? suppliersOf(lines) : [];
  const conSelector = proveedores.length > 1;
  // `null`: todos los servicios. Si el proveedor elegido ya no está entre las líneas (se recargaron), vuelve a todos.
  const [elegido, setElegido] = useState<string | null>(null);
  const proveedor = conSelector && elegido !== null && proveedores.some((o) => o.key === elegido) ? elegido : null;
  const [avisoFiltro, setAvisoFiltro] = useState<string | null>(null);
  const visibles = linesOfSupplier(lines, proveedor);

  const total = draftTotal(value);
  const pendiente = cents(visibles.reduce((s, l) => s + l.supplierPending + l.agencyPending, 0));
  const sinRepartir = sinAplicar(amount, value);

  const elegirProveedor = (key: string) => {
    const siguiente = key === "" ? null : key;
    setElegido(siguiente);
    const { draft, dropped } = onlySupplier(value, lines, siguiente);
    setAvisoFiltro(dropped ? "Se quitaron los montos escritos en servicios de otros proveedores." : null);
    if (dropped) onChange(draft);
  };

  const set = (key: string, part: "supplier" | "agency", val: string) => {
    const actual = value[key] || { supplier: "", agency: "" };
    onChange({ ...value, [key]: { ...actual, [part]: val } });
  };

  if (lines.length === 0) {
    return <p className="text-xs text-slate-500 dark:text-slate-400">La venta no tiene servicios a los que abonar.</p>;
  }

  return (
    <div className="space-y-3">
      {conSelector && (
        <div className="flex flex-wrap items-end gap-x-4 gap-y-1">
          <div className="w-full sm:w-80">
            <label htmlFor={idPagarA} className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Pagar a
            </label>
            <Select
              id={idPagarA}
              value={proveedor ?? ""}
              onChange={(e) => elegirProveedor(e.target.value)}
              disabled={disabled}
              className="text-sm"
              options={[
                { value: "", label: "Todos los servicios" },
                ...proveedores.map((o) => ({
                  value: o.key,
                  label: o.pending > 0 ? `${o.name} · le faltan ${formatPesos(o.pending)}` : `${o.name} · pagado`,
                })),
              ]}
            />
          </div>
          {proveedor !== null && (
            <p className="pb-2 text-xs text-slate-500 dark:text-slate-400">
              {visibles.length === 1 ? "1 servicio" : `${visibles.length} servicios`} de este proveedor
            </p>
          )}
        </div>
      )}
      {avisoFiltro && (
        <p role="status" className="text-xs font-medium text-amber-700 dark:text-amber-400">{avisoFiltro}</p>
      )}

      <div className="overflow-x-auto rounded-lg border border-gray-border">
        <table className="w-full min-w-[32rem] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-gray-border font-semibold text-slate-500 dark:text-slate-400">
              <th scope="col" className="px-3 py-2">Servicio</th>
              <th scope="col" className="w-44 px-3 py-2">Al proveedor</th>
              {!supplierOnly && <th scope="col" className="w-44 px-3 py-2">A la agencia</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {visibles.map((l) => {
              const v = value[l.key] || { supplier: "", agency: "" };
              const pasaProveedor = cents(v.supplier) > cents(l.supplierPending);
              const pasaAgencia = cents(v.agency) > cents(l.agencyPending);
              return (
                <tr key={l.key}>
                  <th scope="row" className="px-3 py-2 align-top font-normal">
                    <span className="block font-semibold text-slate-700 dark:text-slate-200">{l.name}</span>
                    {l.detail && <span className="block text-slate-500 dark:text-slate-400">{l.detail}</span>}
                  </th>
                  <td className="px-3 py-2 align-top">
                    <CurrencyInput
                      value={v.supplier}
                      onChange={(val: string) => set(l.key, "supplier", val)}
                      placeholder="0"
                      disabled={disabled || l.supplierPending <= 0}
                      aria-label={`${l.name}: al proveedor`}
                      error={pasaProveedor ? "Supera lo que falta" : undefined}
                    />
                    <span className={`mt-1 block tabular-nums ${pasaProveedor ? "font-semibold text-red-600" : "text-slate-500 dark:text-slate-400"}`}>
                      Falta {formatPesos(l.supplierPending)}
                    </span>
                  </td>
                  {!supplierOnly && <td className="px-3 py-2 align-top">
                    <CurrencyInput
                      value={v.agency}
                      onChange={(val: string) => set(l.key, "agency", val)}
                      placeholder="0"
                      disabled={disabled || l.agencyPending <= 0}
                      aria-label={`${l.name}: a la agencia`}
                      error={pasaAgencia ? "Supera lo que falta" : undefined}
                    />
                    <span className={`mt-1 block tabular-nums ${pasaAgencia ? "font-semibold text-red-600" : "text-slate-500 dark:text-slate-400"}`}>
                      Falta {formatPesos(l.agencyPending)}
                    </span>
                  </td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Saldar del todo es el caso frecuente: se ofrece hecho, con los céntimos exactos de cada parte.
            Solo si lo transferido alcanza — si no, el reparto resultante superaría `amount`. */}
        <button
          type="button"
          onClick={() => onChange(proveedor === null ? fillPending(lines) : { ...onlySupplier(value, lines, proveedor).draft, ...fillPending(visibles) })}
          disabled={disabled || pendiente <= 0 || pendiente > cents(amount)}
          className="text-xs font-semibold text-primary underline-offset-2 hover:underline disabled:opacity-50 dark:text-accent"
        >
          {proveedor === null ? "Saldar todo lo pendiente" : "Saldar lo de este proveedor"} ({formatPesos(pendiente)})
        </button>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Repartido{" "}
          <span className="font-bold tabular-nums text-slate-900 dark:text-white">{formatPesos(total)}</span>
          {" "}de {formatPesos(amount)} transferidos
        </p>
      </div>

      {sinRepartir > 0 && !error && (
        <p className="text-xs font-medium text-amber-700 dark:text-amber-400">
          Sin aplicar: {formatPesos(sinRepartir)}. Queda disponible en esta venta para repartir después o prestar a otra.
        </p>
      )}

      {error && (
        <p role="alert" className="text-xs font-semibold text-red-600">{error}</p>
      )}
    </div>
  );
}
