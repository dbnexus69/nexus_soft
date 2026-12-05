import { validateStep } from "./validateStep";
import type { WizardFormData } from "../wizardData";

const SIN_AVISO = () => {};

/**
 * El primer paso del asistente que no pasa su validación, o `null` si el formulario ya cumple todo lo que exige una
 * venta (spec 068). Es la misma validación con la que el asistente deja finalizar, paso a paso y sin avisos: la usan
 * el asistente al guardar un borrador (para marcarlo «Listo para registrar») y la pestaña «Borradores» antes de
 * registrar uno, porque desde que se guardó pueden haber cambiado los catálogos o el día.
 *
 * `data` son los catálogos de `DataContext`; `canBackdate`, si puede registrar con fecha anterior (spec 047).
 */
export function firstIncompleteStep(form: WizardFormData, data: unknown, canBackdate: boolean): 1 | 2 | 3 | null {
  if (!form.clientData) return 1;
  for (const step of [1, 2, 3] as const) {
    if (Object.keys(validateStep(step, form, data, SIN_AVISO, canBackdate)).length) return step;
  }
  return null;
}
