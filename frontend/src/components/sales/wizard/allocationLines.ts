import { calcularIva } from "../../../utils/iva";
import { cents, type AllocationLine } from "../../../utils/paymentAllocation";
import type { WizardFormData } from "../wizardData";

/**
 * Los servicios del asistente como líneas a las que repartir un abono (spec 069). Al crear la venta aún no tienen id:
 * cada una se nombra por su lista del cuerpo de `POST /sales` y su posición (`ticketData:0`), que es lo que el
 * servidor traduce al id de la línea recién escrita.
 */
const LISTS: Array<[keyof WizardFormData, string, string]> = [
  ["tickets", "ticketData", "Tiquete"],
  ["hotels", "hotelData", "Hotel"],
  ["insurances", "insuranceData", "Seguro"],
  ["plans", "planData", "Paquete"],
  ["checkIns", "checkInData", "Check-in"],
  ["migrations", "migrationData", "Migración"],
  ["simCards", "simCardData", "Sim card"],
  ["carRentals", "carRentalData", "Auto"],
  ["fincas", "fincaData", "Finca"],
  ["tours", "tourData", "Tour"],
  ["cruises", "cruiseData", "Crucero"],
  ["conventions", "conventionData", "Evento"],
  ["restaurants", "restaurantData", "Restaurante"],
  ["visas", "visaData", "Visa"],
  ["passports", "passportData", "Pasaporte"],
  ["petServices", "petServiceData", "Mascota"],
];

/** `ticketData:0` → `{ field: 'ticketData', index: 0 }`, lo que espera `POST /sales`. */
export function lineRefOf(key: string): { field: string; index: number } {
  const [field, index] = key.split(":");
  return { field, index: Number(index) };
}

/**
 * Los servicios con lo que le falta a cada parte, descontando los abonos ya agregados en el asistente. `except` deja
 * fuera un abono (el que se valida), para comprobarlo contra lo que dejaron los demás.
 */
export function wizardAllocationLines(form: WizardFormData, except?: number): AllocationLine[] {
  const abonado = new Map<string, { supplier: number; agency: number }>();
  (form.payments || []).forEach((p, i) => {
    if (i === except) return;
    for (const a of p.allocations || []) {
      const prev = abonado.get(a.lineKey) || { supplier: 0, agency: 0 };
      abonado.set(a.lineKey, { supplier: prev.supplier + cents(a.supplierAmount), agency: prev.agency + cents(a.agencyAmount) });
    }
  });

  const lines: AllocationLine[] = [];
  for (const [formKey, field, label] of LISTS) {
    const items = (form[formKey] as any[] | undefined) || [];
    items.forEach((item, index) => {
      const key = `${field}:${index}`;
      const ta = Number(item?.ta) || 0;
      const ya = abonado.get(key) || { supplier: 0, agency: 0 };
      const supplierName = item?.supplier || item?.supplierName || null;
      lines.push({
        key,
        name: items.length > 1 ? `${label} ${index + 1}` : label,
        detail: supplierName,
        supplierPending: cents((Number(item?.supplierCost) || 0) - ya.supplier),
        agencyPending: cents(ta + calcularIva(ta, item?.incluyeIva !== false) - ya.agency),
      });
    });
  }
  return lines;
}

/**
 * Los abonos tras quitar un servicio de una lista (decisión 6a). Las claves son posiciones, así que al quitar el
 * `index` los de detrás corren un puesto: sin esto, el reparto de un servicio borrado pasaba en silencio al siguiente.
 * Los abonos repartidos al servicio quitado se vacían —`wizardAllocationProblem` pide rehacerlos— y en los demás se
 * renumeran las claves de esa lista para que sigan en su servicio. `cleared` son los números (desde 1) vaciados.
 */
export function paymentsWithoutLine(
  form: WizardFormData, formKey: keyof WizardFormData, index: number,
): { payments: WizardFormData["payments"]; cleared: number[] } {
  const payments = form.payments || [];
  const field = LISTS.find(([key]) => key === formKey)?.[1];
  if (!field) return { payments, cleared: [] };
  const removed = `${field}:${index}`;
  const cleared: number[] = [];
  const next = payments.map((p, i) => {
    const allocations = p.allocations || [];
    if (allocations.some((a) => a.lineKey === removed)) {
      cleared.push(i + 1);
      return { ...p, allocations: [] };
    }
    return {
      ...p,
      allocations: allocations.map((a) => {
        const ref = lineRefOf(a.lineKey);
        return ref.field === field && ref.index > index ? { ...a, lineKey: `${field}:${ref.index - 1}` } : a;
      }),
    };
  });
  return { payments: next, cleared };
}

/**
 * El primer abono del asistente cuyo reparto ya no vale, o `null`. Un abono deja de valer si no tiene reparto (un
 * borrador de antes de la spec 069), si su suma no es su monto o si después se cambió o quitó un servicio.
 */
export function wizardAllocationProblem(form: WizardFormData): string | null {
  const payments = form.payments || [];
  for (const [i, p] of payments.entries()) {
    const n = `El abono ${i + 1}`;
    const items = p.allocations || [];
    if (items.length === 0) return `${n} no está repartido entre los servicios: quítalo y vuelve a agregarlo`;
    const suma = cents(items.reduce((s, a) => s + cents(a.supplierAmount) + cents(a.agencyAmount), 0));
    if (suma !== cents(p.amount)) return `${n} no cuadra con su reparto: quítalo y vuelve a agregarlo`;
  }
  // Los topes, contra todos los abonos juntos.
  const lines = new Map(wizardAllocationLines(form).map((l) => [l.key, l]));
  for (const [i, p] of payments.entries()) {
    for (const a of p.allocations || []) {
      const l = lines.get(a.lineKey);
      if (!l) return `El abono ${i + 1} va a un servicio que ya no está: quítalo y vuelve a agregarlo`;
      if (l.supplierPending < 0 || l.agencyPending < 0) {
        return `Los abonos a «${l.name}» superan lo que vale ahora: quita uno y vuelve a repartirlo`;
      }
    }
  }
  return null;
}
