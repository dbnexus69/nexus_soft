/**
 * Reparto de abonos entre proveedor y agencia (spec 069).
 *
 * Un abono del cliente se reparte entre uno o varios servicios de su venta y, en cada uno, en la parte del
 * proveedor (hasta su `costo_proveedor`) y la de la agencia (hasta su `ta + iva`). La regla vive en
 * `checkAllocations`, una función pura que prueba `tests/payment-allocations.js` sin base; el resto lee y escribe.
 */
const { AppError, BadRequestError } = require('../errors/AppError');
const { aCentimos } = require('./saleTotals');
const { labelOf } = require('../catalog/products');

/** Origen → destino de un servicio, si los tiene: distingue dos tiquetes o dos traslados de la misma venta. */
const routeOf = (l) => [l.origen, l.destino].filter(Boolean).join(' → ') || null;

const pesos = (n) => `$${aCentimos(n).toLocaleString('es-CO')}`;

/** Lo que vale un servicio para cada parte. */
function lineCaps(line) {
  return {
    supplierCap: aCentimos(line.costo_proveedor || 0),
    agencyCap: aCentimos((line.ta || 0) + (line.iva || 0)),
  };
}

/**
 * Comprueba un reparto contra el monto del INGRESO (spec 071: lo que el cliente transfirió, no
 * necesariamente lo que se aplica ya) y lo que cabe en cada servicio.
 *
 * `lines` es un `Map` de id de línea → `{ name, supplierCap, agencyCap, paidSupplier, paidAgency }`, con lo ya
 * abonado por los otros abonos. Un reparto vacío o ausente es válido siempre — antes (spec 069) solo se admitía
 * sin repartir del todo para una venta antigua sin hueco (`allowUnallocated && noGapLeft`); ahora dejar algo (o
 * todo) sin aplicar es la regla general, así que `allowUnallocated` ya no cambia el resultado — se mantiene
 * como parámetro por los llamadores que ya lo pasan. Devuelve el reparto limpio (céntimos, sin filas en cero) o
 * lanza: 422 si la forma no cuadra o el reparto suma más que el ingreso, 400 si una línea no es de la venta o
 * se pasa de su tope.
 */
function checkAllocations({ amount, allocations, lines, allowUnallocated = false }) {
  if (!Array.isArray(allocations) || allocations.length === 0) return [];

  const vistas = new Set();
  const limpio = [];
  for (const a of allocations) {
    const lineId = a.lineId;
    const supplier = aCentimos(a.supplierAmount || 0);
    const agency = aCentimos(a.agencyAmount || 0);
    if (supplier < 0 || agency < 0) {
      throw new AppError('Las partes del reparto no pueden ser negativas', 422, 'VALIDATION_ERROR',
        [{ field: 'allocations', message: 'Parte negativa' }]);
    }
    if (supplier + agency === 0) continue;
    const linea = lines.get(lineId);
    if (!linea) throw new BadRequestError('Un servicio del reparto no es de esta venta');
    if (vistas.has(lineId)) throw new BadRequestError(`El servicio «${linea.name}» aparece dos veces en el reparto`);
    vistas.add(lineId);

    const libreProveedor = aCentimos(linea.supplierCap - linea.paidSupplier);
    const libreAgencia = aCentimos(linea.agencyCap - linea.paidAgency);
    if (supplier > libreProveedor) {
      throw new BadRequestError(
        `«${linea.name}»: al proveedor se le pueden abonar ${pesos(Math.max(libreProveedor, 0))} y el reparto pone ${pesos(supplier)}`);
    }
    if (agency > libreAgencia) {
      throw new BadRequestError(
        `«${linea.name}»: a la agencia se le pueden abonar ${pesos(Math.max(libreAgencia, 0))} y el reparto pone ${pesos(agency)}`);
    }
    limpio.push({ lineId, supplierAmount: supplier, agencyAmount: agency });
  }

  // Spec 071: el reparto puede sumar MENOS que el ingreso (lo que falte pasa a sin aplicar) pero
  // nunca más — eso sería repartir plata que no entró.
  const repartido = aCentimos(limpio.reduce((s, a) => s + a.supplierAmount + a.agencyAmount, 0));
  if (repartido > aCentimos(amount)) {
    throw new AppError(
      `El reparto suma ${pesos(repartido)} y el ingreso es de ${pesos(amount)}`, 422, 'VALIDATION_ERROR',
      [{ field: 'allocations', message: 'El reparto no puede sumar más que el ingreso' }]);
  }
  return limpio;
}

/**
 * Los servicios de una venta con sus topes y lo ya abonado a cada parte. Dentro de la transacción del cobro, después
 * de `bloquearVenta`: así dos cobros simultáneos no ven el mismo hueco.
 */
async function loadLineBalances(tx, ventaId) {
  const [lineas, abonado] = await Promise.all([
    tx.detalle_venta.findMany({
      where: { venta_id: Number(ventaId) },
      select: {
        id: true, categoria: true, nombre_servicio: true, costo_proveedor: true, ta: true, iva: true,
        parentDetalleId: true, creado_at: true, origen: true, destino: true, proveedor_id: true,
        proveedores: { select: { nombre: true } },
      },
      orderBy: [{ creado_at: 'asc' }, { categoria: 'asc' }, { id: 'asc' }],
    }),
    tx.sale_payment_allocations.groupBy({
      by: ['detalle_venta_id'],
      // Spec 071: el reparto de un pago `revertido` (de un préstamo revertido) no cuenta como
      // abonado — la fila no se borra, pero deja de ocupar el tope del servicio.
      where: { detalle_venta: { venta_id: Number(ventaId) }, pagos_venta: { estado: 'vigente' } },
      _sum: { supplier_amount: true, agency_amount: true },
    }),
  ]);
  const pagado = new Map(abonado.map(r => [r.detalle_venta_id, r._sum]));
  const mapa = new Map();
  for (const l of lineas) {
    const suma = pagado.get(l.id) || {};
    mapa.set(l.id, {
      name: l.nombre_servicio || labelOf(l.categoria),
      category: l.categoria,
      categoryLabel: labelOf(l.categoria),
      // Spec 072: el id agrupa y filtra por proveedor en la pantalla de cobro; el nombre solo se muestra.
      supplierId: l.proveedor_id ?? null,
      supplierName: l.proveedores?.nombre || null,
      // Para distinguir dos servicios de la misma categoría (dos tiquetes, dos hoteles).
      route: routeOf(l),
      parentId: l.parentDetalleId || null,
      ...lineCaps(l),
      paidSupplier: aCentimos(suma.supplier_amount || 0),
      paidAgency: aCentimos(suma.agency_amount || 0),
    });
  }
  return mapa;
}

/**
 * Si a ningún servicio le falta nada: lo pendiente de la venta es lo no desglosado de una venta antigua (su total
 * pasa de la suma de sus servicios), que no cabe en ningún servicio. Réplica de `onlyUnclassifiedLeft` del
 * frontend (`utils/paymentAllocation.ts`).
 */
function noGapLeft(lines) {
  return [...lines.values()].every(l => aCentimos(l.supplierCap - l.paidSupplier) <= 0 && aCentimos(l.agencyCap - l.paidAgency) <= 0);
}

/** Escribe el reparto ya comprobado de un abono. */
async function writeAllocations(tx, paymentId, allocations) {
  if (!allocations.length) return;
  await tx.sale_payment_allocations.createMany({
    data: allocations.map(a => ({
      payment_id: paymentId,
      detalle_venta_id: a.lineId,
      supplier_amount: a.supplierAmount,
      agency_amount: a.agencyAmount,
    })),
  });
}

/** Comprueba y escribe el reparto de un abono, sumándolo a lo abonado para el siguiente del mismo alta. */
async function allocatePayment(tx, { paymentId, amount, allocations, lines, allowUnallocated = false }) {
  const limpio = checkAllocations({ amount, allocations, lines, allowUnallocated });
  await writeAllocations(tx, paymentId, limpio);
  for (const a of limpio) {
    const l = lines.get(a.lineId);
    l.paidSupplier = aCentimos(l.paidSupplier + a.supplierAmount);
    l.paidAgency = aCentimos(l.paidAgency + a.agencyAmount);
  }
  return limpio;
}

/** Los servicios para la pantalla de cobro (`GET /sales/:id/payment-lines`). */
function linesResponse(lines) {
  return [...lines.entries()].map(([id, l]) => ({
    id,
    name: l.name,
    category: l.category,
    categoryLabel: l.categoryLabel,
    supplierId: l.supplierId,
    supplierName: l.supplierName,
    route: l.route,
    parentId: l.parentId,
    supplierTotal: l.supplierCap,
    agencyTotal: l.agencyCap,
    paidSupplier: l.paidSupplier,
    paidAgency: l.paidAgency,
  }));
}

/** Lo que se pide a Prisma para devolver el reparto de cada pago. */
const ALLOCATIONS_SELECT = {
  select: {
    detalle_venta_id: true, supplier_amount: true, agency_amount: true,
    detalle_venta: {
      select: {
        categoria: true, nombre_servicio: true, origen: true, destino: true, proveedor_id: true,
        proveedores: { select: { nombre: true } },
      },
    },
  },
  orderBy: { id: 'asc' },
};

/**
 * El reparto de un pago en la respuesta; vacío = abono anterior a la spec 069, sin repartir. Spec 072: cada parte
 * dice a qué proveedor fue (el del servicio; `null` si el servicio no tiene) para el detalle de la venta.
 */
function allocationsResponse(filas = []) {
  return filas.map(a => ({
    lineId: a.detalle_venta_id,
    lineName: a.detalle_venta?.nombre_servicio || labelOf(a.detalle_venta?.categoria),
    categoryLabel: labelOf(a.detalle_venta?.categoria),
    route: a.detalle_venta ? routeOf(a.detalle_venta) : null,
    supplierId: a.detalle_venta?.proveedor_id ?? null,
    supplierName: a.detalle_venta?.proveedores?.nombre || null,
    supplierAmount: a.supplier_amount,
    agencyAmount: a.agency_amount,
  }));
}

module.exports = {
  lineCaps, checkAllocations, noGapLeft, loadLineBalances, writeAllocations, allocatePayment, linesResponse,
  ALLOCATIONS_SELECT, allocationsResponse,
};
