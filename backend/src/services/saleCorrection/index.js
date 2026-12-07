// Corregir un servicio de una venta (spec 045): el mismo camino que la creación.
//
// El servicio se entrega en la forma del formulario (`lineToForm`) y vuelve por la misma validación
// y la misma conversión a filas (`lineRows`) que al crear la venta. Se conservan la línea de
// `detalle_venta` (su id, `voucher_url` y `parentDetalleId`), la fila de la categoría y los tramos
// (por id, con su check-in y sus documentos); los pasajeros se rehacen.
const { randomUUID: uuidv4 } = require('crypto');
const { isDeepStrictEqual } = require('util');
const prisma = require('../../config/db');
const { AppError, NotFoundError, BadRequestError, ForbiddenError, ConflictError } = require('../../errors/AppError');
const { PRODUCT_INCLUDES } = require('../../catalog/products');
const { esquemaDeCategoria } = require('../../schemas/products.schema');
const productValidation = require('../productValidation');
const { lineRows, lineToForm, CATEGORY_BY_SLUG, rowsContext, resolvePeople } = require('../saleProducts');
const { recalcularVenta, bloquearVenta } = require('../saleTotals');
const { recalcularProducto } = require('../flights.service');
const { ventaVisible, esDeOtro } = require('../ventasAlcance');
const { normalizarDocumento } = require('../../utils/datosPersona');
const { momentFields } = require('../../utils/fechas');
const rules = require('./rules');
const { loadLineBalances } = require('../paymentAllocations');

const invalido = (titulo, detalles) => new AppError(
  `${titulo}: ${detalles.map(d => `${d.field}: ${d.message}`).join('; ')}`, 422, 'VALIDATION_ERROR', detalles,
);

/** La línea con todo lo que necesitan `lineToForm` y `lockState`. */
function includeDeLinea(slug) {
  const propio = JSON.parse(JSON.stringify(PRODUCT_INCLUDES[slug]));
  // El plan de equipaje del tiquete se escribe por su nombre "<aerolínea> - <tarifa>".
  if (slug === 'ticket') propio.prod_tiqueteria.include.politicas_equipaje = { include: { aerolineas: true } };
  return { ...propio, proveedores: true, pasajeros_detalle: { include: { personas: { include: { tipos_documento: true } } } } };
}

async function cargarLinea(db, ventaId, lineId) {
  const encabezado = await db.detalle_venta.findFirst({ where: { id: String(lineId), venta_id: Number(ventaId) }, select: { categoria: true } });
  if (!encabezado) return null;
  return db.detalle_venta.findFirst({ where: { id: String(lineId) }, include: includeDeLinea(encabezado.categoria) });
}

const tieneVoucherEnviado = async (db, ventaId) => (await db.vouchers_venta.count({ where: { venta_id: Number(ventaId) } })) > 0;

// Un asiento con `legId` toma la posición actual de su tramo en el formulario (o se descarta si el
// tramo ya no está), antes de validar: `validarTiquetes` comprueba `tramo` contra los tramos que hay.
function asientosAlDia(item) {
  const ids = [...(item.legs || []), ...(item.outboundStops || []), ...(item.returnLeg ? [item.returnLeg] : []), ...(item.returnStops || [])]
    .map(l => l?.id);
  return {
    ...item,
    passengers: (item.passengers || []).map(p => ({
      ...p,
      asientos: (p.asientos || [])
        .filter(a => !a?.legId || ids.includes(a.legId))
        .map(a => (a?.legId ? { ...a, tramo: ids.indexOf(a.legId) + 1 } : a)),
    })),
  };
}

/** Valida el servicio igual que la creación de la venta; los campos del 422 van con `item.`. */
async function validar(slug, item) {
  const cat = CATEGORY_BY_SLUG[slug];
  const limpio = slug === 'ticket' ? asientosAlDia(item) : item;
  const esquema = esquemaDeCategoria(slug).safeParse(limpio);
  if (!esquema.success) {
    throw invalido('Datos inválidos', esquema.error.issues.map(i => ({ field: ['item', ...i.path].join('.'), message: i.message })));
  }
  const datos = esquema.data;
  const cuerpo = { [cat.campo]: [datos] };
  const catalogos = await productValidation.precargarCatalogos(cuerpo);
  try {
    if (slug === 'ticket') productValidation.validarTiquetes([datos], catalogos);
    productValidation.validarPersonas(cuerpo, catalogos);
  } catch (err) {
    if (!Array.isArray(err.details)) throw err;
    const prefijo = new RegExp(`^(ticketData|${cat.campo})\\.0`);
    err.details = err.details.map(d => ({ ...d, field: d.field.replace(prefijo, 'item') }));
    throw err;
  }
  const tarjetaId = productValidation.supplierCardId(datos, catalogos);
  return { datos, catalogos, tarjetaId };
}

// Igualdad de un valor guardado con uno recién calculado: fechas por su instante, vacío es null y
// los JSON (itinerario) sin importar el orden de sus claves, que `jsonb` cambia.
const nulo = (v) => (v === undefined ? null : v);
function mismo(guardado, nuevo) {
  const g = nulo(guardado);
  const n = nulo(nuevo);
  if (g instanceof Date || n instanceof Date) return (g ? new Date(g).getTime() : null) === (n ? new Date(n).getTime() : null);
  if (g && typeof g === 'object') return isDeepStrictEqual(g, n);
  return g === n;
}
const cambia = (guardada, nueva, ignorar = []) => Object.keys(nueva).some(k => !ignorar.includes(k) && !mismo(guardada?.[k], nueva[k]));

// Una persona de la línea, comparable con una de `lineRows` sin depender del orden (no se guarda).
const firmaAsientos = (a) => (Array.isArray(a) && a.length ? a.map(x => [Number(x.tramo), String(x.asiento)]) : null);
const firmaGuardada = (pd) => JSON.stringify([
  pd.personas?.documento ? `d:${pd.personas.documento}` : `n:${`${pd.personas?.nombres || ''} ${pd.personas?.apellidos || ''}`.trim()}`,
  Boolean(pd.es_titular), pd.nro_reserva ?? null, pd.nro_tiquete ?? null, firmaAsientos(pd.asientos),
]);
const firmaNueva = (p) => JSON.stringify([
  p.docNumber ? `d:${normalizarDocumento(p.docNumber)}` : `n:${(p.name || '').trim()}`,
  Boolean(p.extra.es_titular), p.extra.nro_reserva ?? null, p.extra.nro_tiquete ?? null, firmaAsientos(p.extra.asientos),
]);

class SaleCorrectionService {
  /** El servicio en la forma del formulario, lo bloqueado y la versión de la venta. */
  async getLineForCorrection(saleId, lineId, alcance) {
    const venta = await ventaVisible(saleId, alcance, { paraEscribir: true });
    if (venta.status === 'anulado') throw new BadRequestError('Una venta anulada no se corrige');
    const loaded = await cargarLinea(prisma, venta.id, lineId);
    if (!loaded) throw new NotFoundError('Servicio no encontrado en esta venta');
    const slug = loaded.categoria;
    const tramos = loaded.prod_tiqueteria?.tramos_vuelo || [];
    return {
      saleId: venta.id,
      version: venta.version,
      status: venta.status,
      category: slug,
      item: lineToForm(slug, loaded),
      lock: rules.lockState(slug, loaded),
      // Para avisar antes de guardar si se va a borrar un tramo con documentos de check-in.
      legsWithCheckinDocs: tramos.filter(t => Array.isArray(t.checkin_docs) && t.checkin_docs.length).map(t => t.id),
      voucherSent: await tieneVoucherEnviado(prisma, venta.id),
    };
  }

  /**
   * Guarda el servicio corregido. `version` es la de la venta al abrir el formulario: si cambió,
   * 409 y no se escribe nada. Sin cambios en las filas, `changed: false` y tampoco se escribe.
   */
  async correctLine(saleId, lineId, { version, item }, alcance) {
    const visible = await ventaVisible(saleId, alcance, { paraEscribir: true });
    const linea = await prisma.detalle_venta.findFirst({ where: { id: String(lineId), venta_id: visible.id }, select: { categoria: true } });
    if (!linea) throw new NotFoundError('Servicio no encontrado en esta venta');
    const slug = linea.categoria;
    const cat = CATEGORY_BY_SLUG[slug];
    const { datos, catalogos, tarjetaId } = await validar(slug, item);
    const ctx = rowsContext(catalogos, {
      tarjetaDe: () => tarjetaId,
      planEquipajeId: (v) => productValidation.planEquipajeId(v, catalogos),
    });
    const tipoDocumento = (v) => productValidation.tipoDocumento(v, catalogos);

    return prisma.transaccion(async (tx) => {
      // Primero el cerrojo, después la lectura: dos correcciones, o una corrección y un pago, no se pisan.
      await bloquearVenta(tx, visible.id);
      const venta = await tx.ventas.findFirst({ where: { id: visible.id, deleted_at: null } });
      if (!venta) throw new NotFoundError('Venta no encontrada');
      if (venta.version !== Number(version)) {
        throw new ConflictError('Esta venta cambió mientras la editabas, recárgala', 'SALE_VERSION_CONFLICT');
      }
      if (venta.status === 'anulado') throw new BadRequestError('Una venta anulada no se corrige');
      if (esDeOtro(venta, alcance)) throw new ForbiddenError('No puede modificar una venta de otro asesor');

      // El mismo cerrojo que el check-in (`recalcularProducto`): un tramo no se marca mientras se lee lo bloqueado.
      if (slug === 'ticket') {
        await tx.$queryRaw`SELECT id FROM prod_tiqueteria WHERE detalle_venta_id = ${String(lineId)} FOR UPDATE`;
      }
      const loaded = await cargarLinea(tx, venta.id, lineId);
      const own = loaded[cat.tabla];
      const before = lineToForm(slug, loaded);
      const lock = rules.lockState(slug, loaded);
      const violaciones = rules.lockViolations(slug, before, datos, lock);
      if (violaciones.length) {
        throw invalido('No se puede corregir', violaciones.map(v => ({ ...v, field: `item.${v.field}` })));
      }

      // Spec 060: si el paquete del catálogo no cambia, la línea conserva el tipo con que se vendió. Si cambia, se
      // deriva del paquete nuevo.
      const keepsPackage = slug === 'plan' && own.paqueteId && Number(datos.packageId) === own.paqueteId;
      const lineCtx = keepsPackage ? { ...ctx, packageOf: () => ({ origen: own.tipo_paquete }) } : ctx;
      const rows = lineRows(cat, datos, lineCtx, { detalleId: loaded.id, ownId: own.id, keepLegIds: true });
      if (slug === 'plan') {
        const alterados = rules.planRowViolations(own, rows.own, lock);
        if (alterados.length) throw invalido('No se puede corregir', alterados);
      }
      const guardados = own.tramos_vuelo || [];
      // Un tramo bloqueado tampoco cambia por lo que hereda del tiquete (su plan de equipaje, su aerolínea).
      const bloqueados = new Set(lock.legIds);
      const tocaBloqueado = rows.legs.some(l => bloqueados.has(l.id)
        && cambia(guardados.find(g => g.id === l.id), l, ['id', 'prod_tiqueteria_id', 'orden']));
      if (tocaBloqueado) {
        throw invalido('No se puede corregir', [{ field: 'item', message: 'El cambio alteraría un tramo con check-in hecho o cancelado: devuélvelo a pendiente primero' }]);
      }

      // ¿Cambia alguna fila? Se compara con lo guardado, no con el formulario.
      const lineaCambia = cambia(loaded, rows.line, ['id']);
      const propiaCambia = cambia(own, rows.own, ['id', 'detalle_venta_id', 'checkin_status']);
      const idsNuevos = rows.legs.map(l => l.id);
      const tramosCambian = guardados.length !== rows.legs.length
        || rows.legs.some(l => cambia(guardados.find(g => g.id === l.id), l, ['prod_tiqueteria_id']));
      const personasConClave = rows.people.filter(p => p.name || p.docNumber);
      const personasCambian = JSON.stringify(loaded.pasajeros_detalle.map(firmaGuardada).sort())
        !== JSON.stringify(personasConClave.map(firmaNueva).sort());
      const estabaRevisada = Boolean(venta.is_reviewed);
      const voucherSent = await tieneVoucherEnviado(tx, venta.id);

      if (!lineaCambia && !propiaCambia && !tramosCambian && !personasCambian) {
        return { id: loaded.id, saleId: venta.id, status: venta.status, version: venta.version, changed: false, voucherSent };
      }

      // La línea: nunca `parentDetalleId` (no viene en `rows.line`), ni su id ni su categoría.
      const { id: _l, categoria: _c, ...linea } = rows.line;
      await tx.detalle_venta.update({ where: { id: loaded.id }, data: linea });
      // La fila de la categoría se actualiza, no se borra: de ella cuelgan los tramos, y el check-in del
      // plan vive en ella. Sin `checkin_status`: el del tiquete sale de sus tramos.
      const { id: _o, detalle_venta_id: _d, checkin_status: _s, ...propia } = rows.own;
      await tx[cat.tabla].update({ where: { detalle_venta_id: loaded.id }, data: propia });

      if (cat.tramos) {
        const existentes = new Set(guardados.map(g => g.id));
        for (const { id, prod_tiqueteria_id: _p, ...tramo } of rows.legs) {
          if (existentes.has(id)) await tx.tramos_vuelo.updateMany({ where: { id, prod_tiqueteria_id: own.id }, data: tramo });
          else await tx.tramos_vuelo.create({ data: { id, prod_tiqueteria_id: own.id, ...tramo } });
        }
        // Los que faltan, salvo los bloqueados (que `lockViolations` ya exige que lleguen).
        await tx.tramos_vuelo.deleteMany({
          where: {
            prod_tiqueteria_id: own.id, id: { notIn: idsNuevos },
            OR: [{ checkin_status: null }, { checkin_status: { notIn: rules.LOCKED_CHECKIN } }],
          },
        });
        await recalcularProducto(tx, own.id);
      }

      if (personasCambian) {
        const ids = await resolvePeople(tx, personasConClave, catalogos, tipoDocumento);
        // El asiento heredado de antes de la spec 012 no se escribe al crear: se conserva por persona.
        const heredado = new Map(loaded.pasajeros_detalle.filter(p => p.asiento).map(p => [p.persona_id, p.asiento]));
        await tx.pasajeros_detalle.deleteMany({ where: { detalle_venta_id: loaded.id } });
        const filas = personasConClave.map((p, i) => ({
          id: uuidv4(), detalle_venta_id: loaded.id, persona_id: ids[i], ...p.extra,
          ...(heredado.has(ids[i]) ? { asiento: heredado.get(ids[i]) } : {}),
        }));
        if (filas.length) await tx.pasajeros_detalle.createMany({ data: filas });
      }

      const cabecera = await recalcularVenta(tx, venta.id);
      const dinero = rules.moneyViolations({
        total: cabecera.monto_total, paid: cabecera.monto_pagado_credito,
        taTotal: cabecera.ta_total, grossCommission: venta.monto_comision_bruto,
      });
      // Spec 069: y el servicio corregido, contra lo ya abonado a su proveedor y a la agencia.
      dinero.push(...rules.allocationViolations((await loadLineBalances(tx, venta.id)).get(loaded.id)));
      if (dinero.length) throw new BadRequestError(dinero.join('. '));

      // Corregida, deja de estar revisada: vuelve a "pendiente de revisión".
      const final = await tx.ventas.update({ where: { id: venta.id }, data: { is_reviewed: false } });

      const despues = lineToForm(slug, await cargarLinea(tx, venta.id, loaded.id));
      await tx.correcciones_venta.create({
        data: {
          venta_id: venta.id, detalle_venta_id: loaded.id,
          // Durante una suplantación el id es de otra agencia (.claude/rules/security.md).
          usuario_id: alcance.suplantando ? null : alcance.user.id,
          autor_nombre: alcance.user.nombre || alcance.user.email || 'Desconocido',
          categoria: slug, estaba_revisada: estabaRevisada,
          cambios: rules.formDiff(before, despues),
        },
      });

      return { id: loaded.id, saleId: venta.id, status: final.status, version: final.version, changed: true, voucherSent };
    });
  }

  /** El historial de correcciones de una venta, de la más reciente a la más antigua. */
  async listCorrections(saleId, alcance) {
    const venta = await ventaVisible(saleId, alcance);
    const filas = await prisma.correcciones_venta.findMany({
      where: { venta_id: venta.id },
      orderBy: [{ creado_at: 'desc' }, { id: 'desc' }],
    });
    return filas.map(f => ({
      id: f.id, ...momentFields('date', f.creado_at), author: f.autor_nombre, category: f.categoria,
      lineId: f.detalle_venta_id, wasReviewed: f.estaba_revisada, changes: f.cambios,
    }));
  }
}

module.exports = new SaleCorrectionService();
