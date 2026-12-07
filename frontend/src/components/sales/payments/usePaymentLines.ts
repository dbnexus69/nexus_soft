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
    supplierPending: Math.max(0, cents(l.supplierTotal - l.paidSupplier)),
    agencyPending: Math.max(0, cents(l.agencyTotal - l.paidAgency)),
  };
}

/**
 * Los servicios de una venta para repartir un abono (spec 069), releídos del servidor al abrir y tras cada cambio.
 * Descarta la respuesta de una venta anterior si se abren dos seguidas.
 */
export function usePaymentLines(saleId: number | null, open: boolean) {
  const [lines, setLines] = useState<AllocationLine[]>([]);
  const [error, setError] = useState<string | null>(null);
  const peticion = useRef(0);

  const reload = useCallback(() => {
    if (!open || !saleId) return;
    const mia = ++peticion.current;
    setError(null);
    api.getSalePaymentLines(saleId)
      .then((data: PaymentLine[]) => {
        if (mia === peticion.current) setLines((data || []).map(toAllocationLine));
      })
      .catch(() => {
        if (mia === peticion.current) setError("No se pudieron cargar los servicios de la venta.");
      });
  }, [saleId, open]);

  useEffect(() => { reload(); }, [reload]);

  return { lines, error, reload };
}
