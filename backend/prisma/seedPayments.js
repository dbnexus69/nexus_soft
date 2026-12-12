/**
 * Abonos repartidos entre los servicios de una venta (spec 069), para las semillas locales y las pruebas. Desde esa
 * spec un abono sin reparto se rechaza («Reparte el abono entre los servicios de la venta»), así que las semillas
 * cobran por aquí, con el mismo `registerPayment` que la API.
 */

/**
 * Reparte `amount` (o todo lo pendiente) sobre `lines`, en su orden: primero lo que falta pagar al proveedor de cada
 * servicio y luego lo de la agencia. `lines` es la respuesta de `GET /sales/:id/payment-lines`.
 */
function splitPayment(lines, amount = Infinity) {
  let left = amount;
  const allocations = [];
  for (const l of lines) {
    const supplier = Math.min(left, Math.max(0, l.supplierTotal - l.paidSupplier));
    left = Math.round((left - supplier) * 100) / 100;
    const agency = Math.min(left, Math.max(0, l.agencyTotal - l.paidAgency));
    left = Math.round((left - agency) * 100) / 100;
    if (supplier + agency > 0) allocations.push({ lineId: l.id, supplierAmount: supplier, agencyAmount: agency });
  }
  return allocations;
}

/** Cobra `amount` de la venta, o lo que le quede si no se indica, repartido entre sus servicios. */
async function registerSplitPayment(salesService, saleId, scope, amount) {
  const allocations = splitPayment(await salesService.listPaymentLines(saleId, scope), amount);
  const payment = amount === undefined ? { amount: 1, isTotal: true } : { amount };
  return salesService.registerPayment(saleId, { ...payment, allocations }, scope);
}

module.exports = { splitPayment, registerSplitPayment };
