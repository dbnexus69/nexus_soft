import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "../../../api";
import type { PaymentLine } from "../../../types";
import { cents, type AllocationLine } from "../../../utils/paymentAllocation";

/** Un servicio de la venta como línea del editor de reparto: lo que le falta a cada parte. */
export function toAllocationLine(l: PaymentLine): AllocationLine {
  return {
    key: l.id,
    name: l.name,
    detail: [l.supplierName, l.route].filter(Boolean).join(" · ") || null,
    supplierId: l.supplierId ?? null,
    supplierName: l.supplierName,
    supplierPending: Math.max(0, cents(l.supplierTotal - l.paidSupplier)),
    agencyPending: Math.max(0, cents(l.agencyTotal - l.paidAgency)),
  };
}

/**
 * Los servicios de una venta para repartir un abono (spec 069), releídos del servidor al abrir y tras cada cambio.
 * Descarta la respuesta de una venta anterior si se abren dos seguidas.
 */
export function usePaymentLines(saleId: number | null, open: boolean) {
  // Lo cargado va con la venta a la que pertenece: al abrir otra, sus servicios (o su error) no se muestran ni un
  // render, y `loaded` no la daría por cargada. Sin esto, la lista de la venta anterior decidía si la nueva se
  // cobraba sin repartir. Recargar la misma venta conserva lo que hay hasta que llega lo nuevo.
  const [result, setResult] = useState<{ saleId: number; lines: AllocationLine[]; error: string | null } | null>(null);
  const peticion = useRef(0);

  const reload = useCallback(() => {
    if (!open || !saleId) return;
    const mia = ++peticion.current;
    api.getSalePaymentLines(saleId)
      .then((data: PaymentLine[]) => {
        if (mia === peticion.current) setResult({ saleId, lines: (data || []).map(toAllocationLine), error: null });
      })
      .catch(() => {
        if (mia === peticion.current) setResult({ saleId, lines: [], error: "No se pudieron cargar los servicios de la venta." });
      });
  }, [saleId, open]);

  useEffect(() => { reload(); }, [reload]);

  const current = open && saleId !== null && result?.saleId === saleId ? result : null;
  return {
    lines: current?.lines ?? [],
    error: current?.error ?? null,
    // Si ya llegaron los de ESTA venta: la lista vacía de mientras carga parecería una venta sin desglose.
    loaded: current !== null && current.error === null,
    reload,
  };
}
