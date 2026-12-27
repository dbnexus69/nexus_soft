const prisma = require('../config/db');
const { AppError, NotFoundError, BadRequestError, ForbiddenError, ConflictError } = require('../errors/AppError');
const { enHoraColombia, fechaEnColombia, momentFields, storedDay } = require('../utils/fechas');
const { buildMeta } = require('../utils/paginationHelper');
const { recalcularVenta, aCentimos, comisionNeta, bloquearVenta, bloquearVentas } = require('./saleTotals');
const productValidation = require('./productValidation');

// Los includes, transforms y helpers de producto viven en el catálogo:
// una sola fuente de verdad para las 15 categorías.
const {
  CATALOG, SLUGS, CHILD_SLUGS,
  PRODUCT_INCLUDES, PRODUCT_TRANSFORMS,
  mapPassengers, mapLegs, labelOf
} = require('../catalog/products');

const { randomUUID: uuidv4 } = require('crypto');

const pesos = (n) => `$${aCentimos(n).toLocaleString('es-CO')}`;
const { soloLasSuyas, esDeOtro, ventaVisible } = require('./ventasAlcance');
const { alcanceDeEscritura, aAlcance } = require('../utils/alcancePermisos');
const { listSales } = require('./salesList');
const { getCreditPortfolio, getClientCredits } = require('./ventasCartera');
const { escribirProductos } = require('./saleProducts');
const { idPorNombre } = require('../utils/idPorNombre');
const { insensitiveEquals } = require('../utils/insensitiveEquals');
const { consumeSaleDraft } = require('./saleDrafts');
const {
  loadLineBalances, allocatePayment, checkAllocations, writeAllocations,
  linesResponse, ALLOCATIONS_SELECT, allocationsResponse, noGapLeft,
} = require('./paymentAllocations');
const { registrarIngreso, registrarDevolucion } = require('./cashReceipts');
const {
  saldosVenta, validarTope, prestamosOrigenVigentes, prestamosDestinoVigentes, disponibleDeIngreso, DINERO_DE_LA_VENTA,
} = require('./balances');

/**
 * Un pago aplicado de la venta, igual en `GET /sales/:id` y en `GET /sales/:id/payments` (spec 072: antes cada uno
 * tenía su propio mapeo y el del detalle perdía el método y la referencia de las aplicaciones de la spec 071).
 *
 * Una aplicación nueva no guarda método ni referencia propios: viven en el ingreso (`cash_receipts`) o en el
 * préstamo que la financió. El legado los sigue trayendo directo. `source` dice de dónde salió el dinero y, si fue
 * un préstamo, `loanFromSale` es el número visible de la venta que lo prestó (nunca su id global).
 */
const PAYMENT_SELECT = {
  id: true, fecha_pago: true, monto: true, referencia: true, metodos_pago: { select: { nombre: true } },
  allocations: ALLOCATIONS_SELECT,
  ingreso_id: true,
  prestamo_id: true,
  cash_receipts: { select: { id: true, estado: true, monto: true, referencia: true, metodos_pago: { select: { nombre: true } } } },
  prestamoQueFinancia: { select: { origen: true, ventaOrigen: { select: { numero: true } } } },
  // Spec 074: un pago revertido se sigue listando (tachado), no desaparece como una devolución anulada.
  estado: true,
  revertido_at: true,
  motivo_reversion: true,
};

function paymentResponse(p) {
  // Spec 071 (2026-12-15): `prestamo_ta` si la agencia lo adelantó con cargo a la T.A de la venta.
  const source = p.prestamo_id
    ? (p.prestamoQueFinancia?.origen === 'ta' ? 'prestamo_ta' : 'prestamo')
    : p.ingreso_id ? 'ingreso' : 'legado';
  return {
    id: p.id,
    ...momentFields('date', p.fecha_pago),
    amount: p.monto,
    method: p.metodos_pago?.nombre || p.cash_receipts?.metodos_pago?.nombre || (source === 'prestamo_ta' ? 'Préstamo de la T.A' : source === 'prestamo' ? 'Saldo de otra venta' : null),
    reference: p.referencia ?? p.cash_receipts?.referencia ?? null,
    source,
    loanFromSale: source === 'prestamo' ? (p.prestamoQueFinancia?.ventaOrigen?.numero ?? null) : null,
    // Spec 069: vacío en los abonos anteriores, sin repartir.
    allocations: allocationsResponse(p.allocations),
    // Spec 074: `vigente` en todo pago de antes de esta spec (migración, default de columna).
    reverted: p.estado === 'revertido',
    revertedAt: p.revertido_at ? momentFields('date', p.revertido_at).date : null,
    revertReason: p.motivo_reversion ?? null,
    // El ingreso del que salió (corregir un abono: revertirlo y luego anular ESE ingreso, no el más antiguo de la
    // venta). `null` en lo financiado por un préstamo y en el legado que nunca se revirtió.
    receipt: p.cash_receipts
      ? { id: p.cash_receipts.id, amount: Number(p.cash_receipts.monto), voided: p.cash_receipts.estado === 'anulado' }
      : null,
  };
}

/**
 * La fecha anterior de una venta nueva y la de sus abonos (spec 047), o `null` si la venta es de hoy.
 *
 * `saleDate` (día `AAAA-MM-DD`, ya validado por el schema) anterior a hoy en Bogotá exige `sales.backdate`
 * (`accessScope.canBackdate`, lo pone el controller): sin él, 403. Un día futuro es 422. Cada abono va el día
 * que traiga, entre la fecha de la venta y hoy, o el de la venta; en una venta de hoy un abono no lleva fecha.
 * Las horas quedan a las 12:00 de Bogotá: la del día real no se conoce y así no cruza a otro día.
 */
function resolveBackdate(saleDate, payments = [], accessScope = {}) {
  const today = fechaEnColombia(new Date());
  const invalid = (field, message) => new AppError(`${field}: ${message}`, 422, 'VALIDATION_ERROR', [{ field, message }]);
  if (saleDate && saleDate > today) throw invalid('saleDate', 'La fecha de la venta no puede ser futura');
  if (!saleDate || saleDate === today) {
    const datedPaymentIndex = payments.findIndex(p => p?.date);
    if (datedPaymentIndex >= 0) throw invalid(`payments.${datedPaymentIndex}.date`, 'Solo una venta con fecha anterior lleva fecha en sus abonos');
    return null;
  }
  if (!accessScope.canBackdate) throw new ForbiddenError('No tiene permiso para registrar ventas con fecha anterior');
  const paymentDates = payments.map((p, i) => {
    const day = p?.date || saleDate;
    if (day < saleDate) throw invalid(`payments.${i}.date`, 'El abono no puede ser anterior a la fecha de la venta');
    if (day > today) throw invalid(`payments.${i}.date`, 'El abono no puede ser una fecha futura');
    return enHoraColombia(day, '12:00');
  });
  return {
    createdAt: enHoraColombia(saleDate, '12:00'),
    // Durante una suplantación el id es de otra agencia (.claude/rules/security.md).
    backdatedById: accessScope.suplantando ? null : accessScope.user.id,
    paymentDates,
  };
}

/**
 * Lo que se puede editar de la CABECERA de una venta, y lo que no.
 *
 * `PUT /sales/:id` devolvía 200 con "Sale updated" sin escribir nada. Al
 * implementarlo, la pregunta de verdad no es cómo guardar, es QUÉ se acepta:
 * el schema que lo custodiaba declaraba `total`, `status`, `payments` y los
 * quince arrays de producto, así que un cliente podía mandar el total de la
 * venta y el estado de cobro.
 *
 * Esos campos son DERIVADOS desde 8006dfa: `recalcularVenta` calcula
 * `monto_total`, `ta_total`, `costo_proveedor_total` y `monto_pagado_credito`
 * sumando las líneas y los pagos, y `estadoSegunPago` decide el estado. Si el
 * cliente pudiera escribirlos volveríamos a lo de antes: totales que no cuadran
 * con sus líneas y ventas con saldo marcadas como pagadas.
 *
 * Llegar con un campo derivado es un 400 que lo nombra y dice por dónde se
 * cambia. Recortarlo en silencio —lo que hacía el `.partial()` de Zod— es peor
 * que rechazarlo: quien lo manda cree que se guardó.
 */
const CAMPOS_EDITABLES = {
  clientId: {
    columna: 'cliente_id', tipo: 'idRel', obligatorio: true,
    modelo: 'clientes', vigente: true, etiqueta: 'El cliente',
  },
  responsableId: {
    columna: 'responsable_id', tipo: 'idRel',
    modelo: 'responsables', vigente: true, etiqueta: 'El responsable',
  },
  paymentMethod: {
    columna: 'metodo_pago_principal_id', tipo: 'idRel',
    modelo: 'metodos_pago', etiqueta: 'El método de pago',
  },
  commissionAgentId: {
    columna: 'comisionista_id', tipo: 'idRel',
    modelo: 'comisionistas', etiqueta: 'El comisionista',
  },
  commissionAgentAmount: { columna: 'monto_comision_bruto', tipo: 'dinero' },
  commissionAgentRetentionPercentage: { columna: 'porcentaje_retencion_comision', tipo: 'porcentaje' },
  commissionAgentNetPayment: { columna: 'monto_comision_neto', tipo: 'dinero' },
  isCredit: { columna: 'es_credito', tipo: 'bool' },
  creditDueDate: { columna: 'fecha_vence_credito', tipo: 'fecha' },
  observations: { columna: 'observaciones', tipo: 'texto' },
};

/** Por qué se rechaza cada campo que el cliente podría creer editable. */
const NO_EDITABLES = {
  // Las quince claves de producto salen del catálogo, así que añadir una
  // categoría no obliga a acordarse de este archivo.
  ...Object.fromEntries(SLUGS.map(slug => [
    CATALOG[slug].responseKey,
    'los productos de una venta no se pueden editar',
  ])),
  total: 'el total lo suman los productos',
  ta: 'la ganancia la suman los productos',
  iva: 'el IVA lo calcula el servidor a partir de la ganancia',
  supplierCost: 'el costo de proveedor lo suman los productos',
  status: 'el estado lo deciden los pagos',
  paidAmount: 'lo suman los pagos',
  products: 'los productos de una venta no se pueden editar',
  payments: 'los abonos se registran en POST /sales/:id/payments',
  asesorId: 'la venta no cambia de asesor por aquí',
  isReviewed: 'se marca en PATCH /sales/:id/review-status',
};

/**
 * Las referencias que trae una venta nueva, y de quién tienen que ser.
 *
 * `createSale` cogía `clientId`, `asesorId`, `responsableId` y
 * `commissionAgentId` del cuerpo y los escribía tal cual. Zod valida la forma
 * —que sea un entero—, no la pertenencia, y el controlador ni siquiera le
 * pasaba el usuario al servicio. Con la RLS puesta eso NO es una fuga de
 * lectura, pero sí algo peor de encontrar: las comprobaciones de clave ajena
 * de Postgres se saltan las políticas, así que la fila se escribía apuntando a
 * un cliente de otra agencia, y el listado —que hace JOIN con `clientes`, ya
 * filtrado— no la enseñaba nunca. Una venta guardada e invisible.
 *
 * Desde la migración `integridad_entre_empresas` la base lo rechaza, pero lo
 * haría con un 23503 y un 500. Comprobarlo aquí lo convierte en un 400 que
 * dice cuál de los cuatro ids no vale.
 *
 * "No existe" y no "no puede": leídos con la RLS puesta, un id de otra agencia
 * es indistinguible de uno inventado, y así debe contestarse.
 */
const REFERENCIAS_NUEVA_VENTA = {
  clientId:          { modelo: 'clientes',      vigente: true, etiqueta: 'El cliente' },
  asesorId:          { modelo: 'usuarios',                     etiqueta: 'El asesor' },
  responsableId:     { modelo: 'responsables',  vigente: true, etiqueta: 'El responsable' },
  commissionAgentId: { modelo: 'comisionistas',                etiqueta: 'El comisionista' },
};

/**
 * Comprueba que cada id exista DENTRO de la empresa activa.
 *
 * No hace falta filtrar por `empresa_id`: `prisma` va por la extensión que fija
 * el inquilino, así que la fila de otra agencia sencillamente no está.
 */
async function comprobarReferencias(definiciones, valores) {
  for (const [clave, def] of Object.entries(definiciones)) {
    const valor = valores[clave];
    if (!def.modelo || valor === null || valor === undefined) continue;
    const filtro = { id: Number(valor) };
    if (def.vigente) filtro.deleted_at = null;
    const existe = await prisma[def.modelo].findFirst({ where: filtro, select: { id: true } });
    if (!existe) throw new BadRequestError(`${def.etiqueta} no existe`);
  }
}

/**
 * Dentro de la transacción que escribe la venta: el cliente y el deudor tienen que estar activos y
 * el comisionista, sin dar de baja. `FOR SHARE` deja que entren varias ventas a la vez pero hace
 * esperar a quien los desactiva o da de baja (`FOR UPDATE` en `clients.service.js::toggleClientStatus`,
 * `responsables.service.js::lockAndCheckStatus` y `commissions.service.js::deleteAgent`), que así ve esta venta al sumar lo pendiente. El estado se
 * lee después del bloqueo, en su propia consulta, para ver lo que el otro ya confirmó.
 */
async function lockActiveParties(tx, { clientId, responsableId, agentId } = {}) {
  if (clientId) {
    await tx.$queryRaw`SELECT id FROM clientes WHERE id = ${Number(clientId)} FOR SHARE`;
    const [cliente] = await tx.$queryRaw`
      SELECT p.status FROM clientes c JOIN personas p ON p.id = c.persona_id
      WHERE c.id = ${Number(clientId)} AND c.deleted_at IS NULL`;
    if (!cliente) throw new BadRequestError('El cliente no existe');
    if (cliente.status !== 'active') {
      throw new BadRequestError('El cliente está inactivo: actívalo antes de registrarle una venta');
    }
  }
  if (responsableId) {
    await tx.$queryRaw`SELECT id FROM responsables WHERE id = ${Number(responsableId)} FOR SHARE`;
    const responsable = await tx.responsables.findFirst({
      where: { id: Number(responsableId), deleted_at: null }, select: { status: true },
    });
    if (!responsable) throw new BadRequestError('El responsable no existe');
    if (responsable.status !== 'active') {
      throw new BadRequestError('El responsable está inactivo: actívalo o elige otro');
    }
  }
  if (agentId) {
    await tx.$queryRaw`SELECT id FROM comisionistas WHERE id = ${Number(agentId)} FOR SHARE`;
    const agente = await tx.comisionistas.findFirst({ where: { id: Number(agentId) }, select: { deleted_at: true } });
    if (!agente) throw new BadRequestError('El comisionista no existe');
    if (agente.deleted_at) throw new BadRequestError('El comisionista fue eliminado: elige otro');
  }
}

/**
 * El responsable de una venta tiene que estar al alcance de quien la escribe (spec 026):
 * con ver responsables en 'own', uno que creó; en 'none', ninguno. El asistente ya solo
 * ofrece esos, y esto cierra el mismo hueco por la API. El alcance es el de ver
 * responsables, no el de la venta: lo pone el controlador en `alcance.responsablesView`.
 */
async function comprobarResponsablePropio(responsableId, { user, responsablesView } = {}) {
  if (!responsableId || !user) return;
  const alcance = aAlcance(responsablesView);
  if (alcance === 'all') return;
  if (alcance === 'none') throw new ForbiddenError('No puede asignar responsables a una venta');
  const r = await prisma.responsables.findFirst({ where: { id: Number(responsableId) }, select: { creado_por_id: true } });
  if (r && r.creado_por_id !== user.id) throw new ForbiddenError('No puede usar un responsable de otro usuario');
}

const CLAVES_COMISION = [
  'commissionAgentId',
  'commissionAgentAmount',
  'commissionAgentRetentionPercentage',
  'commissionAgentNetPayment',
];

/**
 * Los nombres de columna se comprueban contra el schema al arrancar.
 *
 * `updateSale` escribe con `data[def.columna]` y valida las relaciones con
 * `prisma[def.modelo]`: claves dinámicas, y `scripts/check-prisma-fields.js`
 * solo mira los objetos literales, así que este mapa es invisible para él. Un
 * `costo_proveedor` mal escrito no fallaría al programar sino al guardar una
 * venta. Es exactamente el fallo que dio el 500 de las aerolíneas
 * (`prod_tiqueteria.aerolinea_id`, que en realidad es `aerolineaId`).
 */
function comprobarCamposEditables() {
  const { Prisma } = require('@prisma/client');
  const modelos = new Map(
    Prisma.dmmf.datamodel.models.map(m => [m.name, new Set(m.fields.map(f => f.name))])
  );
  const ventas = modelos.get('ventas');
  const errores = [];
  for (const [clave, def] of Object.entries(CAMPOS_EDITABLES)) {
    if (!ventas.has(def.columna)) errores.push(`${clave}: ventas.${def.columna} no existe`);
    if (!def.modelo) continue;
    const campos = modelos.get(def.modelo);
    if (!campos) errores.push(`${clave}: el modelo ${def.modelo} no existe`);
    else if (def.vigente && !campos.has('deleted_at')) {
      errores.push(`${clave}: ${def.modelo} no tiene deleted_at y se filtra por él`);
    }
  }
  for (const clave of CLAVES_COMISION) {
    if (!(clave in CAMPOS_EDITABLES)) errores.push(`${clave} no está en CAMPOS_EDITABLES`);
  }
  if (errores.length) {
    throw new Error(`Campos editables mal declarados en sales.service:\n  ${errores.join('\n  ')}`);
  }
}
comprobarCamposEditables();

/** Convierte un valor del cliente al tipo de su columna, o lo rechaza. */
function leerCampo(clave, def, valor) {
  const vacio = valor === null || valor === undefined || valor === '';
  switch (def.tipo) {
    case 'idRel': {
      if (vacio) {
        if (def.obligatorio) throw new BadRequestError(`${def.etiqueta} no puede quedar vacío`);
        return null;
      }
      const n = Number(valor);
      if (!Number.isInteger(n) || n <= 0) throw new BadRequestError(`${def.etiqueta} no es válido`);
      return n;
    }
    case 'dinero': {
      if (vacio) return 0;
      const n = Number(valor);
      if (!Number.isFinite(n) || n < 0) throw new BadRequestError(`${clave} debe ser un importe positivo`);
      return aCentimos(n);
    }
    case 'porcentaje': {
      if (vacio) return 0;
      const n = Number(valor);
      if (!Number.isFinite(n) || n < 0 || n > 100) throw new BadRequestError(`${clave} debe estar entre 0 y 100`);
      return n;
    }
    case 'bool':
      return valor === true || valor === 'true' || valor === 1 || valor === '1';
    case 'fecha': {
      if (vacio) return null;
      const d = new Date(valor);
      if (Number.isNaN(d.getTime())) throw new BadRequestError(`${clave} no es una fecha válida`);
      return d;
    }
    case 'texto':
      return vacio ? null : String(valor).trim();
    default:
      throw new Error(`Tipo no soportado en CAMPOS_EDITABLES: ${def.tipo}`);
  }
}
// La validación de aeropuertos, planes de equipaje, documentos y personas de los
// productos vive en `productValidation.js` — la comparte con `quotes.service.js`
// (spec 007), que necesita exactamente la misma comprobación antes de guardar.
class SalesService {

  async createSale(body, alcance = {}) {
    const {
      clientId, asesorId, total, paymentMethod, payments = [],
      isCredit = false, creditDueDate,
      observations, products = [], responsableId,
      commissionAgentId, commissionAgentAmount, commissionAgentRetentionPercentage,
      ta = 0, supplierCost = 0,
      ticketData = [], quoteId, draftId, saleDate,
    } = body;

    // Fecha anterior (spec 047): el día de la venta y el de cada abono, ya validados.
    const backdate = resolveBackdate(saleDate, payments, alcance);

    // Quien solo puede ver sus propias ventas tampoco puede crear una a nombre
    // de otro asesor: sería la forma de escribir en un sitio que no puede leer.
    // Se rechaza en vez de reasignarla en silencio, que es la clase de arreglo
    // callado que hace que nadie entienda por qué la venta salió con otro
    // nombre.
    const asesorPedido = asesorId === undefined || asesorId === null ? null : Number(asesorId);
    if (soloLasSuyas(alcance) && asesorPedido !== null && asesorPedido !== alcance.user.id) {
      throw new ForbiddenError('No puede crear una venta a nombre de otro asesor');
    }
    // Sin asesor explícito, `usuario_id` cae más abajo en `alcance.user.id`
    // (quien crea la venta). Suplantando, ese id es el del superadministrador,
    // que no pertenece a esta agencia — `ventas.usuario_id` es una clave ajena
    // compuesta (id, empresa_id) y, a diferencia de `clientes.creado_por_id`,
    // no admite nulo. Se rechaza aquí, con un mensaje que dice qué pasó, en
    // vez de dejar que la base lo haga con un 400 de clave ajena sin sentido.
    if (asesorPedido === null && alcance.suplantando) {
      throw new BadRequestError('Elige un asesor: quien suplanta no puede quedar como el asesor de la venta');
    }

    // Los cuatro ids del cuerpo, comprobados contra la empresa activa.
    await comprobarReferencias(REFERENCIAS_NUEVA_VENTA, {
      clientId, asesorId, responsableId, commissionAgentId,
    });
    await comprobarResponsablePropio(responsableId, alcance);

    // Resolve payment method principal id
    let metodo_pago_principal_id = null;
    if (paymentMethod) {
      const mp = await prisma.metodos_pago.findFirst({ where: { nombre: insensitiveEquals(String(paymentMethod).trim()) } });
      if (mp) metodo_pago_principal_id = mp.id;
    }

    // Cada producto recibe en `_generatedId` el id de su línea (`detalle_venta`)
    // al crearse, dentro de la transacción: los hijos de un plan lo usan para
    // colgarse de él, y la respuesta lo devuelve para subir los vouchers.

    // Los métodos de pago de los abonos, también de la agencia.
    //
    // Antes, un id que no existiera —el de otra empresa, o uno que ya se borró—
    // se guardaba como NULL sin decir nada, y el abono se quedaba sin método
    // para siempre. Un abono cobrado del que no consta cómo entró el dinero es
    // justo lo que no puede perderse en silencio.
    const metodosDeAbono = new Map();
    for (const p of payments) {
      if (p.method === undefined || p.method === null || p.method === '') continue;
      const id = Number(p.method);
      if (!Number.isInteger(id)) throw new BadRequestError(`Método de pago inválido en un abono: ${p.method}`);
      if (metodosDeAbono.has(id)) continue;
      const mp = await prisma.metodos_pago.findFirst({ where: { id }, select: { id: true } });
      if (!mp) throw new BadRequestError('El método de pago de un abono no existe');
      metodosDeAbono.set(id, mp.id);
    }

    // Los catálogos se resuelven fuera: dentro de la transacción solo escrituras.
    const catalogos = await productValidation.precargarCatalogos(body);
    productValidation.validarTiquetes(ticketData, catalogos);
    productValidation.validarPersonas(body, catalogos);

    // La tarjeta con la que se le paga al proveedor de cada producto. Antes no
    // se leía: el asistente la pedía (en los paquetes, obligatoria) y se perdía.
    const tarjetaDe = (item) => productValidation.supplierCardId(item, catalogos);
    for (const slug of SLUGS) {
      for (const item of body[CATALOG[slug].responseKey] || []) tarjetaDe(item);
    }

    const created = await prisma.transaccion(async (tx) => {
      await lockActiveParties(tx, { clientId, responsableId, agentId: commissionAgentId });

      // 1. Create sale record
      //
      // El número que verá la agencia no se pide: lo pone un disparador de la
      // base (`app_asignar_numero`), igual que en las otras ocho tablas que
      // enseñan un número. Aquí vivía el cerrojo y el MAX+1, y era el único
      // sitio del sistema que los tenía; con ocho tablas más habría sido copiar
      // ese bloque ocho veces y confiar en que la novena se acordara.
      const venta = await tx.ventas.create({
        data: {
          cliente_id: Number(clientId),
          // Sin `asesorId` en el cuerpo, la venta queda a nombre de quien la crea.
          // `Number(asesorId)` a secas daba `NaN` (500 crudo de Prisma) en vez de
          // esto: el asistente real siempre lo manda, pero cualquier otro
          // llamador de la API no debería poder tumbar el alta por omitirlo.
          usuario_id: asesorPedido ?? alcance.user.id,
          monto_total: Number(total) || 0,
          costo_proveedor_total: Number(supplierCost) || 0,
          ta_total: Number(ta) || 0,
          iva_total: 0,
          comisionista_id: commissionAgentId ? Number(commissionAgentId) : null,
          // Con `aCentimos`, igual que `updateSale`: `Number(x) || 0` guardaba
          // decimales de coma flotante que luego no cuadran al sumar comisiones.
          monto_comision_bruto: aCentimos(commissionAgentAmount),
          porcentaje_retencion_comision: Number(commissionAgentRetentionPercentage) || 0,
          monto_comision_neto: comisionNeta(commissionAgentAmount, commissionAgentRetentionPercentage),
          comision_liquidada: false,
          metodo_pago_principal_id,
          // Provisional: `recalcularVenta` lo deriva de los pagos más abajo. El del cuerpo no se usa, porque
          // un `anulado` aquí lo conservaría el recálculo y saldría una venta anulada sin pasar por `voidSale`.
          status: 'credito',
          es_credito: Boolean(isCredit),
          fecha_vence_credito: creditDueDate ? new Date(creditDueDate) : null,
          monto_pagado_credito: aCentimos(payments.reduce((s, p) => s + Number(p.amount || 0), 0)),
          observaciones: observations || null,
          responsable_id: responsableId ? Number(responsableId) : null,
          // Con fecha anterior, `creado_at` es el día de la venta; `registrada_at` (por defecto, ahora) la carga real.
          ...(backdate ? { creado_at: backdate.createdAt, fecha_ajustada_por_id: backdate.backdatedById } : {}),
        }
      });

      const ventaId = venta.id;

      // Convertir una cotización: se enlaza en la misma transacción. Solo vale una
      // aceptada, viva y sin venta (dos pestañas no crean dos ventas); si no, se deshace todo.
      if (quoteId !== undefined && quoteId !== null) {
        const enlazada = await tx.cotizaciones.updateMany({
          where: {
            id: Number(quoteId), deleted_at: null, estado: 'aceptada', venta_id: null,
            ...(alcance.cotizacionesSoloPropias ? { usuario_id: alcance.user.id } : {}),
          },
          data: { venta_id: ventaId },
        });
        if (enlazada.count === 0) {
          throw new ConflictError('La cotización no está aceptada, ya tiene una venta o no se puede convertir');
        }
      }

      // Completar un borrador (spec 068): se borra aquí, así que si la venta falla sigue intacto y si se crea ya
      // no está. Un borrador que ya no existe (completado en otra pestaña) es un 409 que la deshace entera.
      if (draftId !== undefined && draftId !== null) {
        await consumeSaleDraft(tx, draftId, alcance.user.id);
      }

      // Los productos y sus personas, a razón de una inserción por tabla (saleProducts.js).
      await escribirProductos(tx, {
        ventaId, body, catalogos, tarjetaDe,
        planEquipajeId: (v) => productValidation.planEquipajeId(v, catalogos),
        tipoDocumento: (v) => productValidation.tipoDocumento(v, catalogos),
      });

      // Spec 071: `app_validar_tope_venta` (dentro de `registrarIngreso`, más abajo) lee
      // `ventas.monto_total` tal cual está en la fila — y hasta aquí todavía es el valor provisional
      // del cuerpo de la petición, no el que acaba de salir de sumar los productos recién escritos.
      // Sin este recálculo, un `total` del cliente que no cuadrara con los productos dejaría pasar (o
      // rechazaría de más) un ingreso por el motivo equivocado. El segundo recálculo, al final de este
      // bloque, sigue haciendo falta: ese ya refleja los pagos.
      if (payments.length) await recalcularVenta(tx, ventaId);

      // Los abonos: primero el ingreso (lo que de verdad transfirió el cliente), después —si el
      // reparto no lo deja todo sin aplicar— la aplicación a los servicios recién escritos. Un
      // método que no consta se guarda como NULL (ya se comprobó que existe).
      if (payments.length) {
        const lineas = await loadLineBalances(tx, ventaId);
        for (const [i, p] of payments.entries()) {
          const montoIngreso = aCentimos(p.amount);
          const ingreso = await registrarIngreso(tx, {
            ventaId, clienteId: Number(clientId),
            monto: montoIngreso,
            metodoPagoId: metodosDeAbono.get(Number(p.method)) ?? null,
            referencia: p.reference || null,
            actorId: asesorPedido ?? alcance.user?.id ?? null,
            ...(backdate ? { fecha: backdate.paymentDates[i] } : {}),
          });

          // El asistente nombra cada servicio por su lista y posición en el cuerpo (`lineRef`), y
          // `escribirProductos` dejó en él su `_generatedId` (spec 069).
          const allocations = (p.allocations || []).map(a => ({
            lineId: body[a?.lineRef?.field]?.[a?.lineRef?.index]?._generatedId,
            supplierAmount: a.supplierAmount,
            agencyAmount: a.agencyAmount,
          }));
          const limpio = checkAllocations({ amount: montoIngreso, allocations, lines: lineas });
          const montoAplicado = aCentimos(limpio.reduce((s, a) => s + a.supplierAmount + a.agencyAmount, 0));
          if (montoAplicado > 0) {
            const idPago = uuidv4();
            await tx.pagos_venta.create({
              data: {
                id: idPago, venta_id: ventaId,
                ...(backdate ? { fecha_pago: backdate.paymentDates[i] } : {}),
                monto: montoAplicado,
                ingreso_id: ingreso.id,
              },
            });
            await writeAllocations(tx, idPago, limpio);
            for (const a of limpio) {
              const l = lineas.get(a.lineId);
              l.paidSupplier = aCentimos(l.paidSupplier + a.supplierAmount);
              l.paidAgency = aCentimos(l.paidAgency + a.agencyAmount);
            }
          }
        }
      }

      // Con los productos y los pagos ya escritos, la cabecera se deriva de
      // ellos. El `total` del cuerpo de la petición deja de decidir cuánto
      // debe el cliente: solo lo dice la suma de lo que se le vendió.
      const cabecera = await recalcularVenta(tx, ventaId);
      // El mismo tope que `registerPayment`, contra el total que acaba de
      // calcular la base. Lanzar aquí deshace la venta entera.
      if (aCentimos(commissionAgentAmount) > cabecera.ta_total) {
        throw new BadRequestError('La comisión no puede superar la ganancia (TA) de la venta');
      }
      if (cabecera.monto_pagado_credito > cabecera.monto_total) {
        throw new BadRequestError(
          `Los abonos (${cabecera.monto_pagado_credito}) superan el total de la venta (${cabecera.monto_total})`
        );
      }
      return cabecera;
    });

    // Return the new sale in the same format used by listSales
    return {
      id: created.id,
      // El número que la agencia acaba de estrenar. Faltaba, y el listado sí lo
      // devuelve: quien creaba la venta no podía enseñar con qué número quedó
      // hasta que se recargaba la lista.
      numero: created.numero,
      clientId: created.cliente_id,
      asesorId: created.usuario_id,
      ...momentFields('date', created.creado_at),
      total: created.monto_total,
      status: created.status,
      observations: created.observaciones,
      isCredit: created.es_credito,
      payments: [],
      servicesSummary: [],
      // Las líneas creadas, en el orden de cada lista del cuerpo. El navegador
      // sube a cada una su voucher, que no viaja en este JSON:
      // PUT /sales/:id/products/:detalleId/voucher.
      products: SLUGS.flatMap(slug =>
        (Array.isArray(body[CATALOG[slug].responseKey]) ? body[CATALOG[slug].responseKey] : [])
          .map((item, index) => ({ category: slug, index, detalleId: item?._generatedId ?? null }))
      ),
    };
  }


  async _loadProducts(where) {
    const base = await prisma.detalle_venta.findMany({
      where,
      include: {
        pasajeros_detalle: { include: { personas: true } },
        proveedores: true,
        tarjetas_agencia: true,
      }
    });

    const detalles = await Promise.all(base.map(async (d) => {
      const entry = CATALOG[d.categoria];
      if (!entry) return d;
      const inner = entry.include[entry.relationKey];
      const queryOptions = { where: { detalle_venta_id: d.id } };
      if (inner && typeof inner === 'object' && inner.include) queryOptions.include = inner.include;
      const productData = await prisma[entry.relationKey].findUnique(queryOptions);
      return { ...d, [entry.relationKey]: productData };
    }));

    const byCategory = {};
    for (const d of detalles) {
      const entry = CATALOG[d.categoria];
      if (!entry) continue;
      const arr = byCategory[d.categoria] = byCategory[d.categoria] || [];
      // El transform emite el id del prod_*, no el del detalle_venta. El vínculo
      // padre-hijo va por detalle_venta, así que lo sellamos aquí.
      const desde = arr.length;
      entry.transform(d, mapPassengers(d), arr);
      for (let i = desde; i < arr.length; i++) arr[i].detalleId = d.id;
    }
    return byCategory;
  }

  // Cabecera de la venta, sin los datos de los productos.
  // Los productos se piden aparte con getSaleProducts / getSaleProductsByCategory.

  _saleHeader(venta) {
    return {
      id: venta.id,
      clientId: venta.cliente_id,
      clientName: `${venta.clientes.personas.nombres} ${venta.clientes.personas.apellidos}`,
      clientDocType: venta.clientes.personas.tipo_documento || null,
      clientDocNumber: venta.clientes.personas.documento || null,
      clientEmail: venta.clientes.personas.email || null,
      clientPhone: venta.clientes.personas.telefono || null,
      asesorId: venta.usuario_id,
      asesorName: `${venta.usuarios.personas.nombres} ${venta.usuarios.personas.apellidos}`,
      responsableId: venta.responsable_id || null,
      responsableName: venta.responsables ? `${venta.responsables.personas.nombres} ${venta.responsables.personas.apellidos}` : null,
      // Spec 048: día y hora de Bogotá por separado.
      ...momentFields('date', venta.creado_at),
      total: venta.monto_total,
      paymentMethod: venta.metodos_pago?.nombre || null,
      // El número que ve la agencia. El `id` sigue siendo la clave interna y
      // lo que va en la URL; esto es lo que se pinta.
      numero: venta.numero,
      status: venta.status,
      observations: venta.observaciones,
      isCredit: venta.es_credito,
      creditDueDate: storedDay(venta.fecha_vence_credito),
      creditPaidAmount: venta.monto_pagado_credito,
      isReviewed: venta.is_reviewed,
      // Para corregir un servicio (spec 045): sube con cada cambio de la venta.
      version: venta.version,
      // Spec 047: cuándo se cargó de verdad, y quién le puso la fecha anterior (si se la pusieron).
      ...momentFields('registeredDate', venta.registrada_at),
      backdatedBy: venta.fecha_ajustada_por
        ? `${venta.fecha_ajustada_por.personas.nombres} ${venta.fecha_ajustada_por.personas.apellidos}`.trim()
        : null,
      commissionAgentId: venta.comisionista_id,
      commissionAgentName: venta.comisionistas ? `${venta.comisionistas.personas.nombres} ${venta.comisionistas.personas.apellidos}` : null,
      commissionAgentAmount: venta.monto_comision_bruto,
      commissionAgentRetentionPercentage: venta.porcentaje_retencion_comision || 0,
      commissionAgentNetPayment: venta.monto_comision_neto,
      supplierCost: venta.costo_proveedor_total,
      ta: venta.ta_total,
      iva: venta.iva_total,
      isSettled: venta.comision_liquidada,
      payments: venta.pagos_venta.map(paymentResponse)
    };
  }

  async getSaleById(id, alcance = {}) {
    await ventaVisible(id, alcance);
    const [venta, inventario] = await Promise.all([
      // `findFirst` con `deleted_at: null`, no `findUnique`: una venta eliminada
      // seguía devolviendo 200 por su id aunque no apareciera en ningún listado.
      prisma.ventas.findFirst({
        where: { id, deleted_at: null },
        include: {
          clientes: { include: { personas: true } },
          usuarios: { include: { personas: true } },
          // Quién le puso una fecha anterior (spec 047).
          fecha_ajustada_por: { include: { personas: true } },
          comisionistas: { include: { personas: true } },
          responsables: { include: { personas: true } },
          metodos_pago: true,
          // Spec 074: se listan vigentes Y revertidos (tachados en pantalla, con su motivo); ningún cálculo de
          // dinero suma de esta lista — `monto_pagado_credito`/`saldosVenta`/el reparto por servicio siguen
          // sumando solo lo `vigente` desde sus propias consultas, sin tocar.
          pagos_venta: { select: PAYMENT_SELECT }
        }
      }),
      // Inventario: solo productos de primer nivel. Los hijos de un plan
      // se cuentan dentro de su plan, no como entradas propias.
      prisma.detalle_venta.groupBy({
        by: ['categoria'],
        where: { venta_id: id, parentDetalleId: null },
        _count: { _all: true }
      })
    ]);

    if (!venta) throw new NotFoundError('Venta no encontrada');

    // El último envío del voucher al cliente (spec 011), para el detalle de la venta.
    const ultimoEnvio = await prisma.vouchers_venta.findFirst({
      where: { venta_id: id }, orderBy: { enviado_at: 'desc' }, select: { enviado_a: true, enviado_at: true },
    });
    return {
      ...this._saleHeader(venta),
      lastVoucherSent: ultimoEnvio ? { to: ultimoEnvio.enviado_a, ...momentFields('date', ultimoEnvio.enviado_at) } : null,
      products: inventario
        .filter(r => CATALOG[r.categoria])
        .map(r => ({ category: r.categoria, label: labelOf(r.categoria), count: r._count._all }))
    };
  }

  // Todos los productos de la venta. Lo usa el voucher, que necesita la venta entera.
  async getSaleProducts(id, alcance = {}) {
    await ventaVisible(id, alcance);
    const venta = await prisma.ventas.findFirst({ where: { id, deleted_at: null }, select: { id: true } });
    if (!venta) throw new NotFoundError('Venta no encontrada');

    const byCategory = await this._loadProducts({ venta_id: id, parentDetalleId: null });
    const children = await this._loadProducts({ venta_id: id, parentDetalleId: { not: null } });
    this._attachChildren(byCategory, children);

    const out = {};
    for (const slug of SLUGS) out[CATALOG[slug].responseKey] = byCategory[slug] || [];
    return out;
  }

  // Una sola categoría. Un producto hijo de un plan no sale aquí:
  // solo aparece dentro del GET de su plan.
  async getSaleProductsByCategory(id, category, alcance = {}) {
    await ventaVisible(id, alcance);
    const entry = CATALOG[category];
    if (!entry) throw new NotFoundError(`Categoría de producto desconocida: ${category}`);

    const venta = await prisma.ventas.findFirst({ where: { id, deleted_at: null }, select: { id: true } });
    if (!venta) throw new NotFoundError('Venta no encontrada');

    const byCategory = await this._loadProducts({
      venta_id: id, categoria: category, parentDetalleId: null
    });

    if (category === 'plan') {
      const children = await this._loadProducts({
        venta_id: id, parentDetalleId: { not: null }
      });
      this._attachChildren(byCategory, children);
    }

    return byCategory[category] || [];
  }

  // Cuelga cada producto hijo bajo el plan al que pertenece.
  _attachChildren(byCategory, children) {
    const planes = byCategory.plan || [];
    if (!planes.length) return;
    const porId = new Map(planes.map(p => [p.detalleId, p]));
    for (const slug of CHILD_SLUGS) {
      for (const child of children[slug] || []) {
        const padre = porId.get(child.parentDetalleId);
        if (!padre) continue;
        padre.includedProducts = padre.includedProducts || {};
        padre.includedProducts[slug] = padre.includedProducts[slug] || [];
        padre.includedProducts[slug].push(child);
      }
    }
  }


  async voidSale(id, reason, alcance = {}) {
    if (!reason) throw new BadRequestError('Debe proporcionar un motivo para anular la venta');
    await ventaVisible(id, alcance, { paraEscribir: true });

    // Spec 071 (revisión): la comprobación de la regla 5 y el cambio de estado van en una sola transacción, con la
    // venta bloqueada — `prestarSaldo` y las devoluciones bloquean las mismas ventas, así que un préstamo
    // simultáneo no puede colarse entre leer los préstamos y anular.
    await prisma.transaccion(async (tx) => {
      await bloquearVenta(tx, id);
      const venta = await tx.ventas.findFirst({ where: { id, deleted_at: null }, select: { status: true, observaciones: true } });
      if (!venta) throw new NotFoundError('Venta no encontrada');
      // Anular otra vez solo añadiría un segundo "[ANULADA]" a las observaciones.
      if (venta.status === 'anulado') throw new BadRequestError('La venta ya está anulada');

      // Spec 071, regla 5 (alcance acordado con el usuario 2026-12-13): anular esta venta mientras
      // prestó o recibió un préstamo vigente corrompería la contabilidad de la OTRA venta (su sin
      // aplicar/prestado pendiente quedaría apuntando a una venta que ya no cuenta para nada). Un abono
      // normal, aplicado o no, no bloquea — la lectura literal de la regla ("ingresos, aplicaciones")
      // habría impedido anular casi cualquier venta que haya recibido plata, sin ninguna forma de
      // deshacer una aplicación normal (solo existen reversiones para préstamos y devoluciones).
      const prestamosDeEstaVenta = await tx.balance_loans.findMany({
        where: { estado: 'vigente', OR: [{ venta_origen_id: id }, { venta_destino_id: id }] },
        select: { id: true, monto: true },
      });
      if (prestamosDeEstaVenta.length > 0) {
        // Un préstamo sigue `vigente` para siempre salvo que se revierta —ni devolverlo del todo le
        // cambia el estado—, así que bloquear por `estado` solo habría impedido anular incluso un
        // préstamo ya saldado. Lo que de verdad importa es si le queda algo PENDIENTE (misma resta que
        // `prestamosOrigen.sql`/`prestamosDestino.sql`): monto menos sus devoluciones vigentes.
        const devueltos = await tx.cash_receipts.groupBy({
          by: ['prestamo_id'],
          where: {
            prestamo_id: { in: prestamosDeEstaVenta.map((p) => p.id) },
            tipo: { in: ['devolucion_prestamo', 'traslado_saldo'] },
            estado: 'vigente',
          },
          _sum: { monto: true },
        });
        const devueltoPorPrestamo = new Map(devueltos.map((d) => [d.prestamo_id, Number(d._sum.monto) || 0]));
        const quedaPendiente = prestamosDeEstaVenta.some(
          (p) => Number(p.monto) - (devueltoPorPrestamo.get(p.id) || 0) > 0,
        );
        if (quedaPendiente) {
          throw new ConflictError('Esta venta tiene un préstamo pendiente con otra venta: devuélvelo o revierte el préstamo antes de anularla');
        }
      }

      // Los importes no se tocan: el estado basta. La comisión pendiente deja de
      // contar porque el acumulado y la liquidación excluyen las anuladas
      // (`commissions.service.js`), y una sola regla ahí no puede desincronizarse
      // de un borrado aquí. Los pagos se conservan: registran dinero que entró, y
      // devolverlo es otra operación. Una comisión ya liquidada tampoco se revierte:
      // se pagó, y la liquidación que la incluye tiene que seguir cuadrando.
      const newObservaciones = venta.observaciones ? `${venta.observaciones}\n[ANULADA] Motivo: ${reason}` : `[ANULADA] Motivo: ${reason}`;
      await tx.ventas.update({
        where: { id },
        data: { status: 'anulado', observaciones: newObservaciones }
      });
    });

    return { message: 'Venta anulada correctamente' };
  }

  async registerPayment(id, { amount, isTotal, method, reference, allocations, ingresoId }, alcance = {}) {
    await ventaVisible(id, alcance, { paraEscribir: true });
    const { randomUUID } = require('crypto');
    // `method` llega como NOMBRE ("Efectivo"): así lo envía el modal de venta y
    // así se buscaba. Se acepta también el id, porque `createSale` sí usa el id
    // para el mismo campo y enviarlo aquí guardaba el pago sin método, en
    // silencio. Con las dos formas, ninguna de las dos convenciones pierde el
    // dato mientras se unifican. Sin método si se aplica un ingreso ya existente
    // (`ingresoId`): esta llamada no trae plata nueva, el método ya quedó en el
    // ingreso original.
    let metodo_pago_id = null;
    if (!ingresoId && method !== undefined && method !== null && method !== '') {
      const comoId = Number(method);
      if (Number.isInteger(comoId) && comoId > 0) {
        const m = await prisma.metodos_pago.findUnique({ where: { id: comoId } });
        if (!m) throw new BadRequestError('El método de pago no existe');
        metodo_pago_id = m.id;
      } else {
        metodo_pago_id = await idPorNombre('metodos_pago', method, 'method');
      }
    }

    // Antes había dos ramas: si el cuerpo traía `saleTotal` y `currentPaidAmount`
    // se calculaba con ellos, y solo si faltaban se miraba la base. Eso ponía el
    // importe de la deuda en manos del cliente: un POST de un peso con
    // `saleTotal: 1` dejaba una venta de 3.000.000 en `pagado`. Ningún cliente
    // los enviaba —eran superficie de ataque y nada más—, así que se van.
    const resultado = await prisma.transaccion(async (tx) => {
      // Primero el cerrojo, después la lectura: si no, dos cobros a la vez leen
      // el mismo pendiente y los dos caben. Spec 073: el cobro puede reponer los préstamos que la venta
      // recibió (`registrarDevolucion` bloquea también su venta de origen), así que esas ventas se
      // bloquean ya, todas juntas y en orden ascendente, como prestar y devolver: con la destino primero y
      // la origen después, un préstamo entre las dos a la vez las bloqueaba al revés y una se abortaba.
      const origenesDe = async () => (await tx.$queryRaw`
        SELECT DISTINCT venta_origen_id AS id FROM balance_loans
        WHERE venta_destino_id = ${id} AND estado = 'vigente' AND venta_origen_id IS NOT NULL`).map((o) => Number(o.id));
      const bloqueadas = [id, ...(await origenesDe())];
      await bloquearVentas(tx, bloqueadas);
      // Con la venta ya bloqueada no puede entrarle otro préstamo (prestar también la bloquea). Si entró uno
      // entre la lectura y el bloqueo, su venta de origen quedó fuera del orden: se pide repetir el cobro.
      if ((await origenesDe()).some((origen) => !bloqueadas.includes(origen))) {
        throw new ConflictError('Esta venta recibió un préstamo mientras se registraba el cobro. Vuelve a registrarlo.');
      }
      const venta = await tx.ventas.findFirst({
        where: { id, deleted_at: null },
        select: { cliente_id: true, monto_total: true, monto_pagado_credito: true, status: true },
      });
      if (!venta) throw new NotFoundError('Venta no encontrada');
      if (venta.status === 'anulado') {
        throw new BadRequestError('No se pueden registrar pagos sobre una venta anulada');
      }

      const lineas = await loadLineBalances(tx, id);
      let montoParaReparto;
      let idIngresoDeLaAplicacion;
      // Spec 073: qué préstamo(s) recibidos repuso este cobro, aparte de lo que aplicó a la venta.
      const reposicionesPrestamo = [];

      if (ingresoId) {
        // Spec 071: aplicar lo que ya está sin aplicar de esta venta — nada de plata nueva.
        const ingreso = await tx.cash_receipts.findFirst({ where: { id: ingresoId, venta_id: id, estado: 'vigente', ...DINERO_DE_LA_VENTA } });
        if (!ingreso) throw new NotFoundError('El ingreso no existe o no es de esta venta');
        // Solo lo que le queda a ESE ingreso (y que la venta todavía tenga sin aplicar): la aplicación lleva su
        // `ingreso_id`, y con él su método y su referencia. El resto de la venta se aplica desde su propio ingreso.
        const { sinAplicar } = await saldosVenta(tx, id);
        montoParaReparto = await disponibleDeIngreso(tx, ingreso, sinAplicar);
        if (!(montoParaReparto > 0)) throw new BadRequestError('Este ingreso no tiene nada sin aplicar para repartir');
        idIngresoDeLaAplicacion = ingresoId;
      } else {
        // `isTotal` sigue siendo la comodidad de pantalla de siempre ("saldar todo"); ya no es un
        // tope — eso lo decide `validarTope`, dentro de `registrarIngreso`, contra el total real. Se pide
        // siempre (no solo con `isTotal`): spec 073 la necesita para el tope combinado de abajo.
        const saldos = await saldosVenta(tx, id);
        let monto = aCentimos(amount);
        if (isTotal) {
          // Lo que falta por RECIBIR, no por aplicar: la venta ya puede tener plata sin aplicar o prestada a otra,
          // y el tope (aplicado + sin aplicar + prestado pendiente ≤ total) la cuenta. Spec 073: si la venta
          // recibió un préstamo sin reponer, «saldar todo» también lo cubre — si no, el botón de un clic dejaría
          // el préstamo sin tocar.
          if (!(saldos.pendiente > 0) && !(saldos.recibidoPrestamoPendiente > 0)) {
            throw new BadRequestError('La venta ya está pagada');
          }
          monto = aCentimos(
            saldos.pendiente + saldos.recibidoPrestamoPendiente - saldos.sinAplicar - saldos.prestadoPendiente
          );
          if (!(monto > 0)) {
            throw new BadRequestError('La venta ya recibió lo que le falta: aplica su saldo sin aplicar en lugar de registrar otro abono');
          }
        }
        if (!(monto > 0)) throw new BadRequestError('El monto del pago debe ser mayor que cero');

        // Spec 073: si la venta recibió un préstamo sin reponer, lo que exceda su propio pendiente no
        // queda sin aplicar — repone ese préstamo, y el tope de este cobro pasa a ser los dos juntos.
        // Lo que la venta todavía puede recibir como ingreso propio no es `pendiente` a secas: el tope de
        // `app_validar_tope_venta` ya cuenta su sin aplicar y lo prestado sin reponer. Con `pendiente`, una venta
        // con algo sin aplicar mandaba a `registrarIngreso` más de lo que cabe (400 «supera su total»).
        const cabeComoIngreso = aCentimos(Math.max(0, saldos.pendiente - saldos.sinAplicar - saldos.prestadoPendiente));
        let montoParaReponer = 0;
        if (saldos.recibidoPrestamoPendiente > 0) {
          const topeCombinado = aCentimos(cabeComoIngreso + saldos.recibidoPrestamoPendiente);
          if (monto > topeCombinado) {
            throw new BadRequestError(
              `No puede transferir más de lo que la venta debe en total, incluido el préstamo pendiente que recibió: ${pesos(topeCombinado)}`
            );
          }
          montoParaReponer = aCentimos(Math.max(0, monto - cabeComoIngreso));
        } else if (monto > cabeComoIngreso) {
          // El mismo tope que `app_validar_tope_venta`, pero dicho antes y con el número visible: el mensaje de la base
          // lleva el `id` global de la venta y cifras sin formato.
          throw new BadRequestError(saldos.sinAplicar > 0
            ? `Esta venta solo puede recibir ${pesos(cabeComoIngreso)} más: ya tiene ${pesos(saldos.sinAplicar)} sin aplicar. Aplica ese saldo en lugar de registrarlo de nuevo.`
            : `Esta venta solo puede recibir ${pesos(cabeComoIngreso)} más.`);
        }
        const montoIngreso = aCentimos(monto - montoParaReponer);

        const ingreso = montoIngreso > 0 ? await registrarIngreso(tx, {
          ventaId: id, clienteId: venta.cliente_id, monto: montoIngreso, metodoPagoId: metodo_pago_id,
          referencia: reference || null, actorId: alcance.user?.id ?? null,
        }) : null;
        montoParaReparto = montoIngreso;
        idIngresoDeLaAplicacion = ingreso?.id ?? null;

        // Spec 073: repone los préstamos recibidos vigentes de la venta, del más antiguo al más nuevo, con la
        // misma plata (mismo método/referencia) — sin esto, el asesor tendría que abrir aparte «Devolver» y
        // escribir otra vez el monto que ya transfirió el cliente.
        if (montoParaReponer > 0) {
          let resto = montoParaReponer;
          const prestamosPendientes = (await prestamosDestinoVigentes(tx, id)).filter((p) => p.pendiente > 0);
          for (const prestamo of prestamosPendientes) {
            if (!(resto > 0)) break;
            const aplicar = aCentimos(Math.min(resto, prestamo.pendiente));
            await registrarDevolucion(tx, {
              prestamoId: prestamo.id, fuente: 'efectivo', monto: aplicar,
              metodoPagoId: metodo_pago_id, referencia: reference || null, actorId: alcance.user?.id ?? null,
            });
            reposicionesPrestamo.push({ prestamoId: prestamo.id, monto: aplicar });
            resto = aCentimos(resto - aplicar);
          }
        }
      }

      // Spec 069: el reparto entre servicios, comprobado contra lo que ya se abonó a cada uno (con la venta
      // bloqueada) — spec 071: puede sumar menos que `montoParaReparto`, nunca más.
      const limpio = checkAllocations({ amount: montoParaReparto, allocations, lines: lineas });
      // Spec 069 (decisión 5a), que la 071 había perdido: en una venta antigua a cuyos servicios ya no les falta nada,
      // lo pendiente es lo no desglosado y el abono se aplica entero sin repartir. Sin esto quedaba como ingreso sin
      // aplicar, que no cuenta como pagado y no se puede aplicar a ningún servicio. Si supera lo pendiente,
      // `validarTope` lo rechaza.
      const pendienteVenta = aCentimos(venta.monto_total - (venta.monto_pagado_credito || 0));
      const sinDesglose = limpio.length === 0 && pendienteVenta > 0 && noGapLeft(lineas);
      const montoAplicado = sinDesglose
        ? montoParaReparto
        : aCentimos(limpio.reduce((s, a) => s + a.supplierAmount + a.agencyAmount, 0));

      let pago = null;
      if (montoAplicado > 0) {
        pago = await tx.pagos_venta.create({
          data: { id: randomUUID(), venta_id: id, monto: montoAplicado, ingreso_id: idIngresoDeLaAplicacion },
        });
        await writeAllocations(tx, pago.id, limpio);
        await validarTope(tx, id);
      }

      // El monto pagado y el estado salen de la suma de los pagos, no de un
      // acumulado que se va arrastrando y puede desviarse.
      const actualizada = await recalcularVenta(tx, id);
      // Spec 072: el pago se devuelve con la misma forma que el detalle y la lista (método y referencia del
      // ingreso, origen, proveedor de cada parte); antes la pantalla lo pintaba «Sin proveedor» hasta reabrirla.
      if (pago) pago = await tx.pagos_venta.findUnique({ where: { id: pago.id }, select: PAYMENT_SELECT });
      return { pago, actualizada, reposicionesPrestamo };
    });

    // `payment` es la aplicación, no el ingreso: si todo quedó sin aplicar (spec 071), no hay
    // ninguna — el ingreso sí se registró, pero eso lo refleja `creditPaidAmount`/`status` igual.
    // Pendiente de que la pantalla (tarea 9) sepa mostrar este caso.
    //
    // Spec 073: `loanRepayment` solo aparece si este cobro repuso algo de un préstamo recibido —
    // `null` en el caso normal (la inmensa mayoría), sin que la pantalla tenga que distinguir montos
    // en cero.
    const totalRepuesto = aCentimos(resultado.reposicionesPrestamo.reduce((s, r) => s + r.monto, 0));
    return {
      creditPaidAmount: resultado.actualizada.monto_pagado_credito,
      status: resultado.actualizada.status,
      payment: resultado.pago ? paymentResponse(resultado.pago) : null,
      loanRepayment: totalRepuesto > 0 ? { amount: totalRepuesto, loans: resultado.reposicionesPrestamo } : null,
    };
  }

  // `deletePayment` se quitó (spec 071): borrar un abono dejó de existir como operación. Un
  // ingreso sin usar se anula (`cashReceipts.anularIngreso`) y un préstamo se revierte
  // (`balanceLoans.revertirPrestamo`) — los dos, con motivo, nunca borran la fila. Endpoints en la
  // tarea 7 del plan de la spec 071.

  /**
   * Editar la cabecera de una venta.
   *
   * Antes de esto el endpoint devolvía `200 {"message":"Sale updated"}` sin
   * tocar la base: la interfaz decía que había guardado y no guardaba nada.
   *
   * Lo editable es la cabecera y solo lo que no se deriva —ver
   * `CAMPOS_EDITABLES` y `NO_EDITABLES`, donde está el razonamiento—. El
   * cuerpo se compara contra esa lista y lo que no encaje sale por un 400 que
   * dice por dónde se cambia; los productos y los abonos tienen sus propios
   * endpoints, y el total y el estado no los decide nadie desde fuera.
   *
   * Tres invariantes que se comprueban antes de escribir, porque después ya no
   * se pueden distinguir de un dato válido:
   *
   * - **Las relaciones existen.** Un `clientId` inexistente daría un error de
   *   clave ajena de Postgres, que llega como 500 y sin decir qué campo era.
   * - **La comisión liquidada no se toca.** Ya se pagó al comisionista;
   *   cambiar el importe ahora descuadra la liquidación que lo incluyó.
   * - **A crédito, con fecha de vencimiento.** El alta ya lo exige; aquí hay
   *   que reevaluarlo porque una edición puede dejar a crédito una venta sin
   *   fecha, y sin fecha no hay mora que reclamar.
   */
  async updateSale(id, body = {}, alcance = {}) {
    const ventaId = Number(id);

    const invalidos = Object.keys(body)
      .filter(clave => !(clave in CAMPOS_EDITABLES))
      .map(clave => (NO_EDITABLES[clave] ? `${clave} (${NO_EDITABLES[clave]})` : clave));
    if (invalidos.length) {
      throw new BadRequestError(
        `Campos no editables: ${invalidos.join('; ')}. ` +
        `Se aceptan: ${Object.keys(CAMPOS_EDITABLES).join(', ')}`
      );
    }
    if (!Object.keys(body).length) throw new BadRequestError('No se envió ningún campo que editar');

    const venta = await ventaVisible(ventaId, alcance, { paraEscribir: true });
    // Una venta anulada ya salió del circuito de cobro, y `voidSale` deja el
    // motivo en las observaciones: reescribirlas borraría la traza.
    if (venta.status === 'anulado') throw new BadRequestError('Una venta anulada no se puede editar');

    const data = {};
    for (const [clave, valor] of Object.entries(body)) {
      data[CAMPOS_EDITABLES[clave].columna] = leerCampo(clave, CAMPOS_EDITABLES[clave], valor);
    }

    if (venta.comision_liquidada && CLAVES_COMISION.some(clave => clave in body)) {
      throw new BadRequestError('La comisión de esta venta ya fue liquidada y no se puede modificar');
    }
    // Quitar el comisionista sin borrar sus importes dejaría una comisión sin
    // dueño en el informe de liquidaciones.
    if ('commissionAgentId' in body && data.comisionista_id === null) {
      data.monto_comision_bruto = 0;
      data.porcentaje_retencion_comision = 0;
      data.monto_comision_neto = 0;
    }

    // El neto nunca se toma del cliente, y el bruto no puede superar la ganancia de la venta (spec 039, H7).
    if ('commissionAgentAmount' in body && (data.monto_comision_bruto || 0) > venta.ta_total) {
      throw new BadRequestError('La comisión no puede superar la ganancia (TA) de la venta');
    }
    if (CLAVES_COMISION.some(clave => clave in body)) {
      data.monto_comision_neto = comisionNeta(
        'monto_comision_bruto' in data ? data.monto_comision_bruto : venta.monto_comision_bruto,
        'porcentaje_retencion_comision' in data ? data.porcentaje_retencion_comision : venta.porcentaje_retencion_comision,
      );
    }

    // La misma comprobación que en el alta, con el mismo helper: los ids que
    // llegan tienen que ser de la empresa activa.
    await comprobarReferencias(
      Object.fromEntries(Object.keys(body).map(clave => [clave, CAMPOS_EDITABLES[clave]])),
      Object.fromEntries(Object.keys(body).map(clave => [clave, data[CAMPOS_EDITABLES[clave].columna]])),
    );
    // Solo si cambia: editar otra cosa de una venta con un responsable ajeno sigue valiendo.
    if ('responsable_id' in data && data.responsable_id !== venta.responsable_id) {
      await comprobarResponsablePropio(data.responsable_id, alcance);
    }

    const esCredito = 'es_credito' in data ? data.es_credito : Boolean(venta.es_credito);
    const conSaldo = aCentimos(venta.monto_pagado_credito) < aCentimos(venta.monto_total);
    const vence = 'fecha_vence_credito' in data ? data.fecha_vence_credito : venta.fecha_vence_credito;
    if ((esCredito || conSaldo) && !vence) {
      throw new BadRequestError('Una venta a crédito necesita fecha de vencimiento (creditDueDate)');
    }

    await prisma.transaccion(async (tx) => {
      // Solo lo que cambia: editar otra cosa de una venta cuyo cliente o deudor ya está inactivo, o
      // cuyo comisionista ya se dio de baja, sigue valiendo. Subirle la comisión a un comisionista
      // de baja no: no se podría liquidar nunca (`createSettlement` exige `deleted_at: null`).
      const cambiaAgente = 'comisionista_id' in data && data.comisionista_id !== venta.comisionista_id;
      const subeComision = 'monto_comision_neto' in data
        && aCentimos(data.monto_comision_neto) > aCentimos(venta.monto_comision_neto);
      await lockActiveParties(tx, {
        clientId: 'cliente_id' in data && data.cliente_id !== venta.cliente_id ? data.cliente_id : null,
        responsableId: 'responsable_id' in data && data.responsable_id !== venta.responsable_id ? data.responsable_id : null,
        agentId: cambiaAgente ? data.comisionista_id : (subeComision ? venta.comisionista_id : null),
      });
      await tx.ventas.update({ where: { id: ventaId }, data });
      // Ningún campo editable mueve dinero, así que el recálculo es un no-op
      // hoy. Va igual: si mañana entra un campo que sí lo mueva, el total y el
      // estado no podrán quedarse atrás sin que nadie se acuerde.
      await recalcularVenta(tx, ventaId);
    });

    // Lo editado, con su valor guardado, más el estado y el total, que pueden cambiar sin que se
    // manden (spec 034). La venta entera (cliente, productos, pagos) no viaja: la pantalla recarga
    // la lista, y quien quiera el detalle lo pide con GET /sales/:id.
    const { status, monto_total } = await prisma.ventas.findUnique({
      where: { id: ventaId }, select: { status: true, monto_total: true },
    });
    return {
      id: ventaId,
      ...Object.fromEntries(Object.keys(body).map(clave => [clave, data[CAMPOS_EDITABLES[clave].columna]])),
      status,
      total: Number(monto_total),
    };
  }

  async updateReviewStatus(saleId, isReviewed, alcance = {}) {
    await ventaVisible(saleId, alcance, { paraEscribir: true });
    // Revisar es del administrador: quien solo edita las suyas ('own') no marca como
    // revisada ni su propia venta (spec 025, H1). Solo editar en 'all' lo permite.
    if (alcanceDeEscritura(alcance) !== 'all') {
      throw new ForbiddenError('Solo un administrador puede marcar una venta como revisada');
    }
    const sale = await prisma.ventas.findFirst({ where: { id: saleId, deleted_at: null } });
    if (!sale) throw new NotFoundError('Venta no encontrada');
    if (sale.status !== 'pagado') throw new BadRequestError('La venta debe estar pagada para ser revisada');
    // `is_reviewed`, que es como se llama la columna. Con `isReviewed` esta
    // guarda nunca saltaba —leía siempre undefined— y el update de abajo
    // rechazaba la petición entera: marcar una venta como revisada daba 500 sin
    // excepción. `check:prisma` no lo vio porque su regex pide `nombre:` y esto
    // iba abreviado.
    if (sale.is_reviewed) throw new BadRequestError('Esta venta ya fue revisada y no se puede modificar su estado');

    await prisma.ventas.update({
      where: { id: saleId },
      data: { is_reviewed: isReviewed }
    });

    // Solo lo que cambió (spec 034): antes volvía la fila cruda de `ventas`, con `empresa_id`, costos y ganancias.
    return { id: saleId, isReviewed };
  }

  async listPayments(saleId, alcance = {}) {
    await ventaVisible(saleId, alcance);
    // Los pagos de una venta eliminada tampoco se leen: era el último hueco
    // por el que una venta borrada seguía asomando. Spec 074: se listan vigentes Y revertidos
    // (tachados en pantalla, con su motivo) — ningún cálculo de dinero suma de esta lista.
    const payments = await prisma.pagos_venta.findMany({
      where: { venta_id: saleId, ventas: { deleted_at: null } },
      select: PAYMENT_SELECT,
      orderBy: { fecha_pago: 'asc' }
    });

    return payments.map(paymentResponse);
  }

  /** Saldos de dinero de la venta (spec 071): aplicado, sin aplicar, prestado pendiente y pendiente. */
  async saldosDeVenta(saleId, alcance = {}) {
    await ventaVisible(saleId, alcance);
    return prisma.transaccion(async (tx) => {
      const venta = await tx.ventas.findFirst({ where: { id: saleId, deleted_at: null }, select: { id: true } });
      if (!venta) throw new NotFoundError('Venta no encontrada');
      return saldosVenta(tx, saleId);
    });
  }

  /**
   * Préstamos vigentes que esta venta prestó a otras, con algo todavía pendiente de reponer (spec
   * 071): lo que el panel de saldo necesita para ofrecer «Devolver»/«Revertir» sobre un préstamo
   * creado en una visita anterior, no solo el recién creado en la actual.
   */
  async prestamosDeVenta(saleId, alcance = {}) {
    await ventaVisible(saleId, alcance);
    return prisma.transaccion(async (tx) => {
      const venta = await tx.ventas.findFirst({ where: { id: saleId, deleted_at: null }, select: { id: true } });
      if (!venta) throw new NotFoundError('Venta no encontrada');
      return prestamosOrigenVigentes(tx, saleId);
    });
  }

  /**
   * Préstamos vigentes que esta venta RECIBIÓ de otras, con algo todavía pendiente de reponer (spec
   * 071): aquí vive el estado `prestamo`, así que es donde «Devolver»/«Revertir» se ofrecen.
   */
  async prestamosRecibidosDeVenta(saleId, alcance = {}) {
    await ventaVisible(saleId, alcance);
    return prisma.transaccion(async (tx) => {
      const venta = await tx.ventas.findFirst({ where: { id: saleId, deleted_at: null }, select: { id: true } });
      if (!venta) throw new NotFoundError('Venta no encontrada');
      return prestamosDestinoVigentes(tx, saleId);
    });
  }

  /**
   * Los servicios de la venta con lo que vale cada parte y lo ya abonado a cada una (spec 069): lo que necesita la
   * pantalla de cobro para repartir un abono. Los abonos sin repartir no cuentan aquí.
   */
  async listPaymentLines(saleId, alcance = {}) {
    await ventaVisible(saleId, alcance);
    const lineas = await prisma.transaccion(async (tx) => {
      const venta = await tx.ventas.findFirst({ where: { id: saleId, deleted_at: null }, select: { id: true } });
      if (!venta) throw new NotFoundError('Venta no encontrada');
      return loadLineBalances(tx, saleId);
    });
    return linesResponse(lineas);
  }

}

// El listado y la cartera viven en sus propios archivos; el controlador los sigue viendo aquí.
module.exports = Object.assign(new SalesService(), { listSales, getCreditPortfolio, getClientCredits, resolveBackdate, lockActiveParties });
