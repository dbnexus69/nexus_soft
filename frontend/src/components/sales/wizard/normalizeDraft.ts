import { splitLegacyItem, type WizardFormData } from "../wizardData";

/**
 * Un borrador guardado antes de la spec 012 traía la reserva arriba del tiquete: se le pasa al titular si no tiene.
 * El asiento suelto de cada pasajero (`asiento`) se ignora: ahora va uno por tramo (`asientos`).
 */
export function normalizeDraft(form: WizardFormData): WizardFormData {
  // Spec 048: los momentos de un borrador anterior van en día + hora por separado.
  const splitFields = Object.fromEntries(
    (Object.keys(form) as (keyof WizardFormData)[])
      .filter((k) => Array.isArray(form[k]) && k !== 'selectedProducts' && k !== 'payments')
      .map((k) => [k, (form[k] as unknown[]).map(splitLegacyItem)]),
  ) as Partial<WizardFormData>;
  form = { ...form, ...splitFields };
  return {
    ...form,
    tickets: (form.tickets || []).map((t) => {
      if (!t.reservationNumber) return t;
      const iTitular = Math.max(0, (t.passengers || []).findIndex((p) => p.esTitular));
      return {
        ...t,
        passengers: (t.passengers || []).map((p, i) => (i === iTitular && !p.nroReserva ? { ...p, nroReserva: t.reservationNumber } : p)),
      };
    }),
  };
}
