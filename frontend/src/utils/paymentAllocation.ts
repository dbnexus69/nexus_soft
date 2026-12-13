/**
 * Reparto de un abono entre servicios (spec 069): cuánto va al proveedor y cuánto a la agencia (TA + IVA) en cada
 * uno. Vista previa: las mismas reglas las comprueba el servidor (`services/paymentAllocations.js`) con lo ya
 * abonado de verdad.
 */

/** Un servicio al que se le puede abonar, con lo que le falta a cada parte. */
export interface AllocationLine {
  key: string;
  name: string;
  detail?: string | null;
  supplierPending: number;
  agencyPending: number;
}

/** Lo que el usuario escribe por servicio, como texto de los campos de monto. */
export type AllocationDraft = Record<string, { supplier: string; agency: string }>;

/** Una fila del reparto ya lista para enviar. */
export interface AllocationItem {
  key: string;
  supplierAmount: number;
  agencyAmount: number;
}

export const cents = (n: unknown): number => Math.round((Number(n) || 0) * 100) / 100;

/** Lo repartido en total. Es el monto del abono: no se escribe aparte. */
export function draftTotal(draft: AllocationDraft): number {
  return cents(Object.values(draft).reduce((s, v) => s + cents(v.supplier) + cents(v.agency), 0));
}

/** «Saldar todo»: cada servicio con lo que le falta a cada parte. */
export function fillPending(lines: AllocationLine[]): AllocationDraft {
  return Object.fromEntries(lines.map((l) => [l.key, {
    supplier: l.supplierPending > 0 ? String(cents(l.supplierPending)) : '',
    agency: l.agencyPending > 0 ? String(cents(l.agencyPending)) : '',
  }]));
}

/**
 * El primer problema del reparto, o `null` si se puede enviar. Spec 071: el reparto puede sumar menos que `amount`
 * (lo transferido) — la diferencia queda sin aplicar en la venta, no es un error — pero nunca más.
 */
export function draftProblem(lines: AllocationLine[], draft: AllocationDraft, amount: number): string | null {
  for (const l of lines) {
    const v = draft[l.key];
    if (!v) continue;
    if (cents(v.supplier) > cents(l.supplierPending)) return `«${l.name}»: al proveedor le faltan solo ${formatPesos(l.supplierPending)}`;
    if (cents(v.agency) > cents(l.agencyPending)) return `«${l.name}»: a la agencia le faltan solo ${formatPesos(l.agencyPending)}`;
  }
  if (draftTotal(draft) > cents(amount)) return 'Lo repartido no puede superar el monto transferido';
  return null;
}

/** Lo transferido que todavía no se repartió a ningún servicio (spec 071): no es un error, queda sin aplicar. */
export function sinAplicar(amount: number, draft: AllocationDraft): number {
  return Math.max(0, cents(cents(amount) - draftTotal(draft)));
}

/**
 * Si a ningún servicio le falta nada, lo pendiente es lo no desglosado de una venta antigua (su total pasa de la suma
 * de sus servicios) y el abono se registra sin repartir. La misma regla aplica el servidor en `checkAllocations`.
 */
export function onlyUnclassifiedLeft(lines: AllocationLine[]): boolean {
  return lines.every((l) => l.supplierPending <= 0 && l.agencyPending <= 0);
}

/** Las filas con algo, para enviar. */
export function draftToItems(draft: AllocationDraft): AllocationItem[] {
  return Object.entries(draft)
    .map(([key, v]) => ({ key, supplierAmount: cents(v.supplier), agencyAmount: cents(v.agency) }))
    .filter((a) => a.supplierAmount + a.agencyAmount > 0);
}

export function formatPesos(n: number): string {
  return `$${cents(n).toLocaleString('es-CO')}`;
}
