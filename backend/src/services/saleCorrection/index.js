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

// El mensaje lleva solo los textos para la persona (sin repetir); la ruta de cada campo va en `details`.
const invalido = (titulo, detalles) => new AppError(
  `${titulo}: ${[...new Set(detalles.map(d => d.message))].join('; ')}`, 422, 'VALIDATION_ERROR', detalles,
);

/** La línea con todo lo que necesitan `lineToForm` y `lockState`. */
function includeDeLinea(slug) {
  const propio = JSON.parse(JSON.stringify(PRODUCT_INCLUDES[slug]));
  // El plan de equipaje del tiquete se escribe por su nombre "<aerolínea> - <tarifa>".
  if (slug === 'ticket') propio.prod_tiqueteria.include.politicas_equipaje = { include: { aerolineas: true } };
  return { ...propio, proveedores: true, pasajeros_detalle: { include: { personas: { include: { tipos_documento: true, clientes: { select: { id: true } } } } } } };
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

/**
 * Los campos cuyo formato se endureció después de que existieran ventas (reserva de 3 a 8, número de tiquete y de
 * vuelo, números del paquete y correo). Una línea guardada antes puede no cumplirlo: al corregirla, la regla se exige
 * solo si ese campo cambia, para que corregir el precio no obligue a rehacer un dato que ya estaba.
 */
const STRICTER_FORMAT_FIELDS = new Set(['nroReserva', 'nroTiquete', 'flightNumber', 'ticketNumber', 'confirmationNumber', 'email']);
const valueAt = (obj, path) => path.reduce((o, k) => (o === null || o === undefined ? undefined : o[k]), obj);
const sinValor = (v) => (v === undefined || v === null || (typeof v === 'string' && !v.trim()) ? null : v);
// Obligatorios en una venta desde la misma fecha (`validarTiquetes`). La reserva del titular ya lo era: esa no se exime.
const NEWLY_REQUIRED_TICKET_FIELDS = new Set(['nroTiquete', 'flightNumber']);
const keptFromStored = (path, item, previous, fields = STRICTER_FORMAT_FIELDS) => !!previous
  && fields.has(String(path[path.length - 1]))
  && sinValor(valueAt(item, path)) === sinValor(valueAt(previous, path));
const withoutAt = (obj, path) => {
  const copia = structuredClone(obj);
  const padre = valueAt(copia, path.slice(0, -1));
  if (padre && typeof padre === 'object') delete padre[path[path.length - 1]];
  return copia;
};

// Spec 076, corrección: un pasajero sin cambios frente a lo guardado no se juzga con la regla de cliente de una venta
// nueva. «Sin cambios» = mismo documento normalizado y mismo nombre que un pasajero guardado de la línea, y el mismo
// cliente (o ninguno). Un pasajero nuevo, cambiado o con otro cliente sigue exigiendo su `clientId`.
const nombreLimpio = (s) => String(s ?? '').trim().replace(/\s+/g, ' ');
const documentoDe = (s) => (s ? normalizarDocumento(String(s)) : '');
function pasajeroSinCambios(p, guardados) {
  const guardado = (guardados || []).find(g => documentoDe(g.docNumber) === documentoDe(p?.docNumber)
    && nombreLimpio(g.name) === nombreLimpio(p?.name));
  if (!guardado) return false;
  return p?.clientId == null || Number(p.clientId) === Number(guardado.clientId);
}
// El detalle `ticketData.0.passengers.<j>.clientId` de un pasajero sin cambios no cuenta como error.
function clienteDeSinCambios(campo, datos, previous) {
  const m = /^ticketData\.0\.passengers\.(\d+)\.clientId$/.exec(campo);
  return Boolean(m) && pasajeroSinCambios(datos.passengers?.[Number(m[1])], previous?.passengers);
}

// Spec 076, corrección: un id de catálogo que ya estaba guardado no se juzga por estar desactivado o (aerolínea y
// proveedor) por faltar. Los tramos se emparejan por su `id`, no por posición: uno nuevo nunca cuenta como sin cambios.
const tramosDe = (t) => [...(t?.legs || []), ...(t?.outboundStops || []), ...(t?.returnLeg ? [t.returnLeg] : []), ...(t?.returnStops || [])];
const catalogoSinCambio = (datos, previous) => (campo) => {
  const ruta = campo.split('.').slice(2).map(k => (/^\d+$/.test(k) ? Number(k) : k));
  const clave = ruta.pop();
  const actual = ruta.length ? valueAt(datos, ruta) : datos;
  const guardado = ruta.length ? actual?.id && tramosDe(previous).find(l => l.id === actual.id) : previous;
  return Boolean(guardado) && sinValor(actual[clave]) === sinValor(guardado[clave]);
};

/**
 * Valida el servicio igual que la creación de la venta; los campos del 422 van con `item.`. `previous` es la línea
 * guardada en la forma del formulario: lo que no cambia de ella no se juzga con las reglas más estrictas.
 */
async function validar(slug, item, previous = null) {
  const cat = CATEGORY_BY_SLUG[slug];
  const limpio = slug === 'ticket' ? asientosAlDia(item) : item;
  let esquema = esquemaDeCategoria(slug).safeParse(limpio);
  if (!esquema.success) {
    const conservados = esquema.error.issues.filter(i => keptFromStored(i.path, limpio, previous));
    const resto = esquema.error.issues.filter(i => !conservados.includes(i));
    if (resto.length) {
      throw invalido('Datos inválidos', resto.map(i => ({ field: ['item', ...i.path].join('.'), message: i.message })));
    }
    // Solo fallan datos que ya estaban: se valida el resto sin ellos y se devuelven tal como venían.
    const sinConservados = conservados.reduce((obj, i) => withoutAt(obj, i.path), limpio);
    esquema = esquemaDeCategoria(slug).safeParse(sinConservados);
    if (!esquema.success) {
      throw invalido('Datos inválidos', esquema.error.issues.map(i => ({ field: ['item', ...i.path].join('.'), message: i.message })));
    }
    for (const i of conservados) {
      const padre = valueAt(esquema.data, i.path.slice(0, -1));
      if (padre && typeof padre === 'object') padre[i.path[i.path.length - 1]] = valueAt(limpio, i.path);
    }
  }
  const datos = esquema.data;
  const cuerpo = { [cat.campo]: [datos] };
  const catalogos = await productValidation.precargarCatalogos(cuerpo);
  const prefijo = new RegExp(`^(ticketData|${cat.campo})\\.0`);
  try {
    if (slug === 'ticket') {
      try {
        productValidation.validarTiquetes([datos], catalogos, { sinCambio: catalogoSinCambio(datos, previous) });
      } catch (err) {
        if (!Array.isArray(err.details)) throw err;
        // El número de tiquete del titular y el vuelo de cada tramo son obligatorios desde hace poco: una línea
        // guardada sin ellos se corrige igual mientras no se toquen.
        const resto = err.details.filter(d => !keptFromStored(d.field.replace(/^ticketData\.0\./, '').split('.').map(k => (/^\d+$/.test(k) ? Number(k) : k)), datos, previous, NEWLY_REQUIRED_TICKET_FIELDS)
          && !clienteDeSinCambios(d.field, datos, previous));
        if (resto.length) throw invalido('Datos de vuelo inválidos', resto);
      }
    }
    productValidation.validarPersonas(cuerpo, catalogos);
  } catch (err) {
    if (!Array.isArray(err.details)) throw err;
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

// Una persona de la línea, comparable con una de `lineRows` sin depender del orden (no se guarda). Un pasajero con
// cliente (spec 076) se compara por la persona de ese cliente, no por el documento y nombre que manda el formulario.
const firmaAsientos = (a) => (Array.isArray(a) && a.length ? a.map(x => [Number(x.tramo), String(x.asiento)]) : null);
const firmaGuardada = (pd, deClientes) => JSON.stringify([
  deClientes.has(pd.persona_id) ? `p:${pd.persona_id}` : pd.personas?.documento ? `d:${pd.personas.documento}` : `n:${`${pd.personas?.nombres || ''} ${pd.personas?.apellidos || ''}`.trim()}`,
  Boolean(pd.es_titular), pd.nro_reserva ?? null, pd.nro_tiquete ?? null, firmaAsientos(pd.asientos),
]);
const firmaNueva = (p, personaId) => JSON.stringify([
  personaId ? `p:${personaId}` : p.docNumber ? `d:${normalizarDocumento(p.docNumber)}` : `n:${(p.name || '').trim()}`,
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
    // La línea tal como está guardada: lo que la corrección no cambia no se juzga con reglas posteriores a ella.
    const stored = await cargarLinea(prisma, visible.id, lineId);
    const { datos, catalogos, tarjetaId } = await validar(slug, item, stored ? lineToForm(slug, stored) : null);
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
      // Un tramo de antes de la spec 076 no tiene `sentido`: completarlo al corregir no es un cambio del tramo.
      const guardados = (own.tramos_vuelo || []).map(g => (g.sentido == null
        ? { ...g, sentido: rows.legs.find(l => l.id === g.id)?.sentido ?? null } : g));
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
      // Como al crear (`escribirProductos`): un pasajero con cliente es la persona de ese cliente.
      const personaDe = (p) => (p.clienteId ? catalogos.clientesPorId.get(p.clienteId)?.persona_id : undefined);
      const personasConClave = rows.people.filter(p => personaDe(p) || p.name || p.docNumber);
      const deClientes = new Set(personasConClave.map(personaDe).filter(Boolean));
      const personasCambian = JSON.stringify(loaded.pasajeros_detalle.map(pd => firmaGuardada(pd, deClientes)).sort())
        !== JSON.stringify(personasConClave.map(p => firmaNueva(p, personaDe(p))).sort());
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
        const sinCliente = await resolvePeople(tx, personasConClave.filter(p => !personaDe(p)), catalogos, tipoDocumento);
        let k = 0;
        const ids = personasConClave.map(p => personaDe(p) ?? sinCliente[k++]);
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
