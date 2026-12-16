import { Fragment, useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { formatCurrency, formatDayTime } from "../../../utils/formatters";
import { cents } from "../../../utils/paymentAllocation";
import type { PaymentAllocation, PaymentRecord } from "../../../types";

interface Props {
  payments: PaymentRecord[];
  /** Lo que se muestra sin pagos; sin texto, no se pinta nada. */
  emptyText?: string;
  /**
   * Spec 074: corregir un abono ya aplicado. Solo lo ofrece `SalePaymentsModal.tsx` — el detalle de
   * la venta lista los pagos sin esta acción. No se ofrece sobre un pago que financia un préstamo
   * (`source === "prestamo"/"prestamo_ta"`): ese se revierte como préstamo, desde `SaleBalancePanel`.
   */
  onRevert?: (payment: PaymentRecord) => void;
  /**
   * Anular el ingreso de un abono ya revertido (el monto o el método en sí estaban mal). Solo lo ofrece
   * `SalePaymentsModal.tsx`; el servidor exige que el ingreso no tenga ningún otro abono aplicado.
   */
  onVoidReceipt?: (payment: PaymentRecord) => void;
}

/** Lo que recibió cada proveedor en un pago, en el orden de sus servicios; la agencia va aparte. */
function porProveedor(allocations: PaymentAllocation[]) {
  const mapa = new Map<string, { name: string; amount: number }>();
  for (const a of allocations) {
    if (!(a.supplierAmount > 0)) continue;
    const key = a.supplierId != null ? String(a.supplierId) : "none";
    const actual = mapa.get(key) || { name: a.supplierName || "Sin proveedor", amount: 0 };
    actual.amount = cents(actual.amount + a.supplierAmount);
    mapa.set(key, actual);
  }
  return [...mapa.values()];
}

/** Los pagos en orden de llegada: el detalle de la venta los recibe sin ordenar. */
const enOrden = (lista: PaymentRecord[]) =>
  [...lista].sort((a, b) => `${a.date} ${a.time || ""}`.localeCompare(`${b.date} ${b.time || ""}`));

/**
 * Los pagos aplicados de una venta (spec 072), la misma lista en el detalle de la venta y en «Abonos». Cada fila dice
 * cuándo, cómo, con qué referencia, de dónde salió el dinero y a quién fue (proveedores y agencia); al desplegarla, el
 * reparto por servicio. El proveedor de cada parte es el del servicio: no se guarda aparte.
 */
export function PaymentList({ payments, emptyText, onRevert, onVoidReceipt }: Props) {
  const base = useId();
  const [abiertos, setAbiertos] = useState<Set<string>>(() => new Set());

  if (payments.length === 0) {
    return emptyText ? <p className="text-sm text-accent dark:text-slate-400">{emptyText}</p> : null;
  }

  const alternar = (id: string) => setAbiertos((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  return (
    <ul className="divide-y divide-gray-border dark:divide-slate-800">
      {enOrden(payments).map((p, i) => {
        const id = p.id || String(i);
        const repartos = p.allocations || [];
        const sinRepartir = repartos.length === 0;
        const abierto = abiertos.has(id);
        const panelId = `${base}-${i}`;
        const proveedores = porProveedor(repartos);
        const agencia = cents(repartos.reduce((s, a) => s + (Number(a.agencyAmount) || 0), 0));
        // Spec 074: lo que financia un préstamo se revierte como préstamo (`SaleBalancePanel`), no desde aquí.
        const puedeRevertir = Boolean(onRevert) && !p.reverted && p.source !== "prestamo" && p.source !== "prestamo_ta";
        // Revertido, con su ingreso todavía vigente: el dinero sigue sin aplicar y se puede anular.
        const puedeAnular = Boolean(onVoidReceipt) && p.reverted && Boolean(p.receipt) && !p.receipt!.voided;

        // A quién fue el dinero de este pago: cada proveedor y la agencia, uno por línea, con el monto alineado bajo
        // el total del pago. El reparto por servicio queda para el desplegable.
        const destinatarios = [
          ...proveedores.map((o, k) => ({ key: `p${k}`, name: o.name, amount: o.amount, agencia: false })),
          ...(agencia > 0 ? [{ key: "agencia", name: "Agencia", amount: agencia, agencia: true }] : []),
        ];

        const resumen = (
          <span className={`flex w-full flex-col gap-1.5 ${p.reverted ? "line-through decoration-accent/60 opacity-60" : ""}`}>
            <span className="flex items-start justify-between gap-4">
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-sm text-primary dark:text-white">
                  <span className="font-medium">{p.method || "Sin método"}</span>
                  <span className="mx-1.5 text-accent" aria-hidden>·</span>
                  <span className="text-accent dark:text-slate-400 tabular-nums">{formatDayTime(p.date, p.time)}</span>
                </span>
                {p.reference || p.source === "prestamo" || sinRepartir ? (
                  <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-accent dark:text-slate-400">
                    {p.reference ? <span className="break-all">Ref. {p.reference}</span> : null}
                    {p.source === "prestamo" ? (
                      <span className="font-medium text-purple-800 dark:text-purple-400">
                        {p.loanFromSale != null ? `Préstamo de la venta #${p.loanFromSale}` : "Préstamo de otra venta"}
                      </span>
                    ) : null}
                    {sinRepartir ? <span className="font-medium text-warning">Sin repartir</span> : null}
                  </span>
                ) : null}
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <span className="text-sm font-semibold text-primary dark:text-white tabular-nums">{formatCurrency(p.amount)}</span>
                {!sinRepartir ? (
                  <ChevronDown
                    size={16}
                    aria-hidden
                    className={`text-accent transition-transform duration-200 motion-reduce:transition-none ${abierto ? "rotate-180" : ""}`}
                  />
                ) : null}
              </span>
            </span>

            {destinatarios.length > 0 ? (
              // `pr-6`: el ancho del chevron y su separación, para que cada monto quede bajo el total del pago.
              // Sangrados bajo el encabezado del pago, sin línea propia: la única divisoria es la que separa un pago de otro.
              <span className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-0.5 pl-3 pr-6 text-xs tabular-nums">
                {destinatarios.map((d) => (
                  <Fragment key={d.key}>
                    <span className={`truncate ${d.agencia ? "text-accent dark:text-slate-400" : "text-primary dark:text-slate-200"}`}>
                      {d.name}
                    </span>
                    <span className="text-right text-primary dark:text-slate-200">{formatCurrency(d.amount)}</span>
                  </Fragment>
                ))}
              </span>
            ) : null}
          </span>
        );

        const motivoRevertido = p.reverted ? (
          // Fuera del `line-through` de arriba: por qué se revirtió sí debe leerse normal.
          <p className="pl-3 pr-6 text-xs text-warning">
            Revertido{p.revertedAt ? ` el ${formatDayTime(p.revertedAt)}` : ""}{p.revertReason ? ` — ${p.revertReason}` : ""}
            {p.receipt?.voided ? " · ingreso anulado" : ""}
          </p>
        ) : null;

        return (
          <li key={id}>
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                {sinRepartir ? (
                  // Un abono anterior a la spec 069 no tiene reparto que desplegar.
                  <div className="py-3.5">{resumen}</div>
                ) : (
                  <button
                    type="button"
                    onClick={() => alternar(id)}
                    aria-expanded={abierto}
                    aria-controls={panelId}
                    aria-label={`${abierto ? "Ocultar" : "Ver"} el reparto del pago de ${formatCurrency(p.amount)} del ${formatDayTime(p.date, p.time)}`}
                    className="-mx-2 block w-[calc(100%+1rem)] rounded-lg px-2 py-3.5 text-left transition-colors hover:bg-slate-900/[0.06] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-highlight/50 dark:hover:bg-white/[0.06]"
                  >
                    {resumen}
                  </button>
                )}
                {motivoRevertido}
              </div>
              {puedeRevertir ? (
                <button
                  type="button"
                  onClick={() => onRevert!(p)}
                  className="mt-3.5 shrink-0 rounded-md px-2 py-1 text-xs font-medium text-highlight transition-colors hover:bg-highlight/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-highlight/50"
                >
                  Revertir
                </button>
              ) : null}
              {puedeAnular ? (
                <button
                  type="button"
                  onClick={() => onVoidReceipt!(p)}
                  className="mt-3.5 shrink-0 rounded-md px-2 py-1 text-xs font-medium text-danger transition-colors hover:bg-danger/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger/50"
                >
                  Anular ingreso
                </button>
              ) : null}
            </div>

            {abierto && !sinRepartir ? (
              <div id={panelId} className="mb-3 overflow-x-auto rounded-lg border border-gray-border dark:border-slate-700">
                <table className="w-full min-w-[30rem] border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-gray-border dark:border-slate-700">
                      <th scope="col" className="px-3 py-2 font-medium text-accent dark:text-slate-400">Servicio</th>
                      <th scope="col" className="px-3 py-2 font-medium text-accent dark:text-slate-400">Proveedor</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium text-accent dark:text-slate-400">Al proveedor</th>
                      <th scope="col" className="px-3 py-2 text-right font-medium text-accent dark:text-slate-400">A la agencia</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-border dark:divide-slate-800">
                    {repartos.map((a) => (
                      <tr key={a.lineId}>
                        <th scope="row" className="px-3 py-2 align-top font-normal">
                          <span className="block font-medium text-primary dark:text-slate-200">{a.lineName || a.categoryLabel || "Servicio"}</span>
                          {a.route ? <span className="block text-accent dark:text-slate-400">{a.route}</span> : null}
                        </th>
                        <td className={`px-3 py-2 align-top ${a.supplierName ? "text-primary dark:text-slate-200" : "text-accent dark:text-slate-400"}`}>
                          {a.supplierName || "Sin proveedor"}
                        </td>
                        <td className="px-3 py-2 text-right align-top tabular-nums text-primary dark:text-slate-200">{formatCurrency(a.supplierAmount)}</td>
                        <td className="px-3 py-2 text-right align-top tabular-nums text-primary dark:text-slate-200">{formatCurrency(a.agencyAmount)}</td>
                      </tr>
                    ))}
                  </tbody>
                  {repartos.length > 1 ? (
                    <tfoot>
                      <tr className="border-t border-gray-border font-semibold text-primary dark:border-slate-700 dark:text-white">
                        <th scope="row" colSpan={2} className="px-3 py-2 font-semibold">Total</th>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {formatCurrency(cents(repartos.reduce((s, a) => s + (Number(a.supplierAmount) || 0), 0)))}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatCurrency(agencia)}</td>
                      </tr>
                    </tfoot>
                  ) : null}
                </table>
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
