/**
 * El resumen de un borrador para el listado: cliente, total y cuántos servicios lleva (spec 068).
 *
 * Es lo único del backend que conoce la forma del formulario del asistente (`frontend/src/components/sales/
 * wizardData.ts::WizardFormData`): el resto guarda y devuelve el JSON sin mirarlo. Se calcula al guardar y va a
 * sus propias columnas, para no leer el JSON entero de cada borrador solo para enseñar tres datos.
 *
 * Todo es opcional en un borrador, así que nada de esto puede fallar: lo que no está o no tiene sentido es
 * `null` o 0.
 */

/** Las listas del formulario que no son servicios: las categorías elegidas y los abonos. */
const NON_SERVICE_LISTS = new Set(['selectedProducts', 'payments']);

function summarizeDraft(data) {
  const form = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  const name = form.clientData?.name;
  const total = Number(form.total);
  const servicesCount = Object.entries(form)
    .filter(([key, value]) => Array.isArray(value) && !NON_SERVICE_LISTS.has(key))
    .reduce((count, [, list]) => count + list.length, 0);
  return {
    clientName: typeof name === 'string' && name.trim() ? name.trim() : null,
    total: Number.isFinite(total) && total > 0 ? total : 0,
    servicesCount,
  };
}

module.exports = { summarizeDraft };
