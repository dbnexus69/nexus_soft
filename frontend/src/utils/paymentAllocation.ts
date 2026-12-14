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
  /** Spec 072: el proveedor del servicio, para filtrar el reparto por proveedor. `null`: el servicio no tiene. */
  supplierId?: number | null;
  supplierName?: string | null;
  supplierPending: number;
  agencyPending: number;
}

/** Un proveedor de la venta en el selector «Pagar a», con lo que todavía le falta por recibir. */
export interface SupplierOption {
  /** `NO_SUPPLIER` agrupa los servicios sin proveedor. */
  key: string;
  name: string;
  pending: number;
}

export const NO_SUPPLIER = 'none';

/** La clave del proveedor de un servicio en el selector. */
export const supplierKeyOf = (l: AllocationLine): string => (l.supplierId != null ? String(l.supplierId) : NO_SUPPLIER);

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

/**
 * Spec 072: los proveedores de la venta, en el orden en que aparecen sus servicios, con lo que les falta (la parte
 * del proveedor de sus servicios). Los servicios sin proveedor van juntos, al final.
 */
export function suppliersOf(lines: AllocationLine[]): SupplierOption[] {
  const map = new Map<string, SupplierOption>();
  for (const l of lines) {
    const key = supplierKeyOf(l);
    const actual = map.get(key) || { key, name: key === NO_SUPPLIER ? 'Sin proveedor' : (l.supplierName || 'Proveedor'), pending: 0 };
    actual.pending = cents(actual.pending + Math.max(0, l.supplierPending));
    map.set(key, actual);
  }
  const lista = [...map.values()];
  return [...lista.filter((o) => o.key !== NO_SUPPLIER), ...lista.filter((o) => o.key === NO_SUPPLIER)];
}

/** Los servicios de un proveedor (`null`: todos). */
export function linesOfSupplier(lines: AllocationLine[], supplierKey: string | null): AllocationLine[] {
  return supplierKey === null ? lines : lines.filter((l) => supplierKeyOf(l) === supplierKey);
}

/**
 * Spec 072: al elegir un proveedor, el reparto conserva solo sus servicios — lo escrito en los de otro proveedor
 * no se envía a escondidas. `dropped` dice si se borró algo, para avisarlo.
 */
export function onlySupplier(draft: AllocationDraft, lines: AllocationLine[], supplierKey: string | null): { draft: AllocationDraft; dropped: boolean } {
  if (supplierKey === null) return { draft, dropped: false };
  const visibles = new Set(linesOfSupplier(lines, supplierKey).map((l) => l.key));
  let dropped = false;
  const next: AllocationDraft = {};
  for (const [key, v] of Object.entries(draft)) {
    if (visibles.has(key)) next[key] = v;
    else if (cents(v.supplier) + cents(v.agency) > 0) dropped = true;
  }
  return { draft: next, dropped };
}

export function formatPesos(n: number): string {
  return `$${cents(n).toLocaleString('es-CO')}`;
}
