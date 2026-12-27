const prisma = require('../config/db');
const { AppError, BadRequestError } = require('../errors/AppError');
const { normalizarDocumento, mensajeDocumento } = require('../utils/datosPersona');
const { CATALOG, SLUGS } = require('../catalog/products');

/**
 * La validación de los productos de un cuerpo de venta o de cotización (spec 007): los
 * catálogos que hacen falta para comprobarlos, y las dos reglas que antes vivían como
 * métodos privados de `SalesService` (`_precargarCatalogos`, `_validarTiquetes`,
 * `_validarPersonas`, `_planEquipajeId`, `_tipoDocumento`).
 *
 * Se sacó de ahí porque una cotización necesita exactamente la misma comprobación que
 * una venta (mismo aeropuerto, mismo plan de equipaje, mismo documento de cada
 * pasajero) antes de guardar — y la regla tiene que ser una sola, no una copia por
 * cada lado que termine divergiendo.
 */

const CAMPOS_DE_PRODUCTO = SLUGS.map(slug => CATALOG[slug].responseKey);

// Los ids de un tiquete que hay que buscar en la base (spec 076), sin repetir ni basura.
const idsEnteros = (valores) => [...new Set(valores
  .map(v => (v === null || v === undefined || v === '' ? NaN : Number(v)))
  .filter(n => Number.isInteger(n) && n > 0))];

// Un cliente sirve para un tiquete si no está dado de baja ni su persona desactivada o borrada (spec 076, D2).
const clienteActivo = (c) => !c.deleted_at && c.personas?.status === 'active' && !c.personas?.deleted_at;

// Los catálogos que hacen falta para validar los productos del cuerpo, precargados
// fuera de la transacción: dentro de ella solo van escrituras.
async function precargarCatalogos(body) {
  const items = CAMPOS_DE_PRODUCTO.flatMap(c => Array.isArray(body[c]) ? body[c] : []);
  const tiquetes = Array.isArray(body.ticketData) ? body.ticketData : [];

  const codigosIata = new Set();
  const documentos = new Set();
  for (const it of items) {
    for (const leg of [...(it.legs || []), ...(it.outboundStops || []),
                       ...(it.returnLeg ? [it.returnLeg] : []), ...(it.returnStops || [])]) {
      if (leg?.origin) codigosIata.add(leg.origin);
      if (leg?.destination) codigosIata.add(leg.destination);
    }
    for (const p of [...(it.passengers || []), ...(it.guests || []),
                     ...(it.travelers || []), ...(it.members || [])]) {
      if (p?.docNumber) documentos.add(normalizarDocumento(p.docNumber));
    }
    if (it.docNumber) documentos.add(normalizarDocumento(it.docNumber));
  }
  const codigosBuscados = [...codigosIata].map(c => String(c).trim().toUpperCase());

  // Los ids que manda el formulario de tiquetes (spec 076): aerolínea, proveedor, aeropuertos, planes y clientes.
  const tramosDeTiquetes = tiquetes.flatMap(t => [...(t.legs || []), ...(t.outboundStops || []),
                                                  ...(t.returnLeg ? [t.returnLeg] : []), ...(t.returnStops || [])]);
  const aeropuertoIds = idsEnteros(tramosDeTiquetes.flatMap(l => [l?.originId, l?.destinationId]));
  const clienteIds = idsEnteros(tiquetes.flatMap(t => (Array.isArray(t.passengers) ? t.passengers : []).map(p => p?.clientId)));

  // Los paquetes del catálogo que usa la venta (spec 060): de ellos sale el tipo de la línea.
  const packageIds = [...new Set((Array.isArray(body.planData) ? body.planData : [])
    .map(p => Number(p?.packageId)).filter(id => Number.isInteger(id) && id > 0))];

  const [proveedores, aerolineas, aeropuertos, personas, tarjetas, politicasEquipaje, tiposDocumento, paquetes, clientes] = await Promise.all([
    prisma.proveedores.findMany({ select: { id: true, nombre: true, status: true } }),
    prisma.aerolineas.findMany({ select: { id: true, nombre: true, status: true } }),
    prisma.aeropuertos.findMany({
      where: { OR: [{ codigo_iata: { in: codigosBuscados } }, { id: { in: aeropuertoIds } }] },
      select: { id: true, codigo_iata: true, status: true },
    }),
    documentos.size
      ? prisma.personas.findMany({
          where: { documento: { in: [...documentos] } },
          select: { id: true, documento: true },
        })
      : [],
    prisma.tarjetas_agencia.findMany({ select: { id: true, nombre: true } }),
    prisma.politicas_equipaje.findMany({
      select: { id: true, tipo_tarifa: true, aerolinea_id: true, aerolineas: { select: { nombre: true } } },
    }),
    prisma.tipos_documento.findMany({ select: { id: true, nombre: true, abreviatura: true } }),
    packageIds.length
      ? prisma.paquetes.findMany({ where: { id: { in: packageIds } }, select: { id: true, origen: true } })
      : [],
    clienteIds.length
      ? prisma.clientes.findMany({
          where: { id: { in: clienteIds } },
          select: {
            id: true, persona_id: true, deleted_at: true,
            personas: { select: { status: true, deleted_at: true, documento: true, tipos_documento: { select: { abreviatura: true } } } },
          },
        })
      : [],
  ]);

  // Los planes de equipaje de los ids que manda el formulario, aunque no sean de la lista completa.
  const planesPorId = new Map(politicasEquipaje.map(p => [p.id, p.aerolinea_id]));
  return {
    proveedores,
    aerolineas,
    tarjetas,
    politicasEquipaje: new Map(politicasEquipaje.map(p => [
      `${p.aerolineas.nombre} - ${p.tipo_tarifa}`.toLowerCase(), p.id,
    ])),
    idsPoliticasEquipaje: new Set(politicasEquipaje.map(p => p.id)),
    planesPorId,
    aeropuertos: new Map(aeropuertos.map(a => [a.codigo_iata, a.id])),
    aeropuertosPorId: new Map(aeropuertos.map(a => [a.id, a])),
    aerolineasPorId: new Map(aerolineas.map(a => [a.id, a])),
    proveedoresPorId: new Map(proveedores.map(p => [p.id, p])),
    clientesPorId: new Map(clientes.map(c => [c.id, c])),
    personas: new Map(personas.map(p => [p.documento, p.id])),
    paquetes: new Map(paquetes.map(p => [p.id, p])),
    tiposDocumento: new Map(tiposDocumento.flatMap(t => [
      [t.abreviatura.toUpperCase(), t], [t.nombre.trim().toLowerCase(), t],
    ])),
  };
}

function tipoDocumento(valor, catalogos) {
  const texto = String(valor ?? '').trim();
  if (!texto) return null;
  return catalogos.tiposDocumento.get(texto.toUpperCase()) || catalogos.tiposDocumento.get(texto.toLowerCase()) || undefined;
}

// El documento de cada persona (pasajeros, huéspedes, asegurados y el titular de los
// productos de un solo titular), con las mismas reglas que un cliente (spec 003, T4).
function validarPersonas(body, catalogos) {
  const detalles = [];
  const revisar = (ruta, p) => {
    if (!p || p.docNumber === undefined || p.docNumber === null || String(p.docNumber).trim() === '') return;
    const tipo = tipoDocumento(p.docType, catalogos);
    if (tipo === undefined) {
      detalles.push({ field: `${ruta}.docType`, message: `El tipo de documento "${p.docType}" no existe` });
      return;
    }
    const mensaje = mensajeDocumento(tipo?.abreviatura, normalizarDocumento(p.docNumber));
    if (mensaje) detalles.push({ field: `${ruta}.docNumber`, message: mensaje });
  };
  for (const campo of CAMPOS_DE_PRODUCTO) {
    (Array.isArray(body[campo]) ? body[campo] : []).forEach((it, i) => {
      revisar(`${campo}.${i}`, it);
      for (const lista of ['passengers', 'guests', 'travelers', 'members']) {
        (Array.isArray(it?.[lista]) ? it[lista] : []).forEach((p, j) => revisar(`${campo}.${i}.${lista}.${j}`, p));
      }
    });
  }
  if (detalles.length) {
    throw new AppError(
      `Datos de personas inválidos: ${detalles.map(d => `${d.field}: ${d.message}`).join('; ')}`,
      422, 'VALIDATION_ERROR', detalles,
    );
  }
}

// El id del plan de equipaje a partir de lo que manda el formulario: el texto
// "<aerolínea> - <tarifa>" o el id. `null` si no se eligió ninguno, `undefined` si se
// eligió uno que no existe.
function planEquipajeId(valor, catalogos) {
  if (valor === undefined || valor === null || String(valor).trim() === '') return null;
  const texto = String(valor).trim();
  if (/^\d+$/.test(texto)) {
    const id = Number(texto);
    return catalogos.idsPoliticasEquipaje.has(id) ? id : undefined;
  }
  return catalogos.politicasEquipaje.get(texto.toLowerCase());
}

// Los aeropuertos y los planes de equipaje de los tiquetes, comprobados ANTES de
// guardar: un aeropuerto que no existe no se crea como "UNK", es un 422 con su campo.
//
// `exigirReserva` (spec 076): es una venta directa. Entonces son obligatorios la aerolínea, el proveedor, el
// pasajero titular con su cliente, la reserva y el tiquete del titular, el origen, el destino y el número de vuelo
// de cada tramo, y las escalas y la vuelta que el tiquete declara. Una cotización no es una venta —todavía no hay
// reserva hecha— así que `quotes.service.js` llama esto con `false`: ahí solo se comprueba lo que se mandó (que
// exista, que esté activo y que el plan sea de su aerolínea).
//
// `sinCambio(campo)`: solo al corregir una venta. Dice si el valor de ese campo es el ya guardado: entonces no se
// juzga que el catálogo se desactivara después, ni que falten la aerolínea o el proveedor, ni el plan frente a su
// aerolínea. Un aeropuerto vacío sí se exige siempre: sin él el tramo no se podría guardar.
function validarTiquetes(ticketData, catalogos, { exigirReserva = true, sinCambio = () => false } = {}) {
  const detalles = [];
  const error = (field, message) => detalles.push({ field, message });

  // Un catálogo por id: si se mandó, debe existir y estar activo; si es obligatorio y falta, también es un error.
  // Los mensajes van escritos a mano para que el género concuerde («La aerolínea está desactivada»).
  const comprobarCatalogo = (field, valor, mapa, { faltante, inexistente, desactivado, obligatorio, vacioConservable }) => {
    if (valor === null || valor === undefined) {
      if (obligatorio && exigirReserva && !(vacioConservable && sinCambio(field))) error(field, faltante);
      return undefined;
    }
    const fila = mapa.get(valor);
    if (!fila) {
      error(field, inexistente);
      return undefined;
    }
    if (fila.status !== 'active' && !sinCambio(field)) error(field, desactivado);
    return fila;
  };
  ticketData.forEach((t, i) => {
    const base = `ticketData.${i}`;
    const pasajeros = Array.isArray(t.passengers) ? t.passengers : [];
    const titular = pasajeros.find(p => p?.esTitular) || pasajeros[0];
    const indiceTitular = pasajeros.indexOf(titular);

    const aerolinea = comprobarCatalogo(`${base}.airlineId`, t.airlineId ?? null, catalogos.aerolineasPorId, {
      faltante: 'Falta la aerolínea', inexistente: 'La aerolínea no existe', desactivado: 'La aerolínea está desactivada', obligatorio: true, vacioConservable: true,
    });
    comprobarCatalogo(`${base}.supplierId`, t.supplierId ?? null, catalogos.proveedoresPorId, {
      faltante: 'Falta el proveedor', inexistente: 'El proveedor no existe', desactivado: 'El proveedor está desactivado', obligatorio: true, vacioConservable: true,
    });

    if (exigirReserva && pasajeros.length === 0) error(`${base}.passengers`, 'Debe haber al menos un pasajero');
    if (exigirReserva && (t.legs || []).length + (t.outboundStops || []).length === 0) {
      error(`${base}.legs`, 'Debe haber al menos un trayecto');
    }
    const clientesVistos = new Set();
    pasajeros.forEach((p, j) => {
      const campo = `${base}.passengers.${j}`;
      const cliente = p?.clientId === undefined || p?.clientId === null
        ? undefined
        : catalogos.clientesPorId.get(p.clientId);
      if (p?.clientId === undefined || p?.clientId === null) {
        if (exigirReserva) error(`${campo}.clientId`, 'Elige el cliente del pasajero o quita el pasajero');
      } else {
        if (!cliente) {
          error(`${campo}.clientId`, 'El cliente no existe');
        } else if (!clienteActivo(cliente)) {
          error(`${campo}.clientId`, 'El cliente está desactivado');
        }
        // Un mismo cliente no puede viajar dos veces en el mismo tiquete: el segundo y los siguientes dan error.
        if (exigirReserva) {
          const clave = Number(p.clientId);
          if (clientesVistos.has(clave)) error(`${campo}.clientId`, 'Este cliente ya viaja en este tiquete');
          clientesVistos.add(clave);
        }
      }
      if (j === indiceTitular && exigirReserva) {
        // La reserva del titular puede venir en el pasajero o, de respaldo, a nivel de tiquete (como `reservaDelTitular`).
        if (!String(p.nroReserva || t.reservationNumber || '').length) error(`${campo}.nroReserva`, 'El número de reserva del titular es obligatorio');
        if (!String(p.nroTiquete ?? '').length) error(`${campo}.nroTiquete`, 'El número de tiquete del titular es obligatorio');
      }
      const nTramos = (t.legs || []).length + (t.outboundStops || []).length + (t.returnLeg ? 1 : 0) + (t.returnStops || []).length;
      (Array.isArray(p?.asientos) ? p.asientos : []).forEach((a, k) => {
        if (Number(a?.tramo) > nTramos) {
          error(`${campo}.asientos.${k}.tramo`, `El tiquete solo tiene ${nTramos} tramo(s)`);
        }
      });
    });

    // Escalas y vuelta: lo que el formulario declara debe venir con sus tramos (spec 076, D8).
    if (exigirReserva) {
      if (t.hasStops && !(t.outboundStops || []).length) error(`${base}.outboundStops`, 'Escalas de ida requeridas');
      if (t.flightMode === 'round_trip') {
        if (!t.returnLeg) error(`${base}.returnLeg`, 'Vuelo de vuelta requerido');
        if (t.returnHasStops && !(t.returnStops || []).length) error(`${base}.returnStops`, 'Escalas de vuelta requeridas');
      }
    }

    // El plan de equipaje de un tramo (o del tiquete) es de la aerolínea del tramo, o de la del tiquete (D7).
    const comprobarPlan = (campo, planId, aerolineaId, { nombre, campoAerolinea }) => {
      if (planId !== null && planId !== undefined) {
        const aerolineaDelPlan = catalogos.planesPorId.get(planId);
        if (aerolineaDelPlan === undefined) {
          error(campo, 'El plan de equipaje no existe en el catálogo');
          return;
        }
        if (aerolineaId != null && aerolineaDelPlan !== aerolineaId && !(sinCambio(campo) && sinCambio(campoAerolinea))) {
          error(campo, 'El plan de equipaje no es de esa aerolínea');
        }
        return;
      }
      // Sin id, el texto «<aerolínea> - <tarifa>» (borradores, cotizaciones y datos viejos) también se escribe
      // (`saleProducts.js`): si no casa con un plan, no se guarda null en silencio.
      if (nombre && planEquipajeId(nombre, catalogos) === undefined) {
        error(campo, `El plan de equipaje "${nombre}" no existe en el catálogo`);
      }
    };
    comprobarPlan(`${base}.baggagePlanId`, t.baggagePlanId ?? null, aerolinea?.id ?? t.airlineId ?? null,
      { nombre: t.baggagePlan, campoAerolinea: `${base}.airlineId` });

    const tramos = [
      ...(t.legs || []).map((l, j) => [`legs.${j}`, l]),
      ...(t.outboundStops || []).map((l, j) => [`outboundStops.${j}`, l]),
      ...(t.returnLeg ? [['returnLeg', t.returnLeg]] : []),
      ...(t.returnStops || []).map((l, j) => [`returnStops.${j}`, l]),
    ];
    for (const [ruta, leg] of tramos) {
      const campoTramo = `${base}.${ruta}`;
      if (!leg) continue;
      if (exigirReserva && !String(leg.flightNumber ?? '').length) {
        error(`${campoTramo}.flightNumber`, 'El número de vuelo es obligatorio');
      }
      comprobarCatalogo(`${campoTramo}.originId`, leg.originId ?? null, catalogos.aeropuertosPorId, {
        faltante: 'Falta el aeropuerto de origen', inexistente: 'El aeropuerto de origen no existe', desactivado: 'El aeropuerto de origen está desactivado', obligatorio: true,
      });
      comprobarCatalogo(`${campoTramo}.destinationId`, leg.destinationId ?? null, catalogos.aeropuertosPorId, {
        faltante: 'Falta el aeropuerto de destino', inexistente: 'El aeropuerto de destino no existe', desactivado: 'El aeropuerto de destino está desactivado', obligatorio: true,
      });
      const aerolineaDelTramo = comprobarCatalogo(`${campoTramo}.airlineId`, leg.airlineId ?? null, catalogos.aerolineasPorId, {
        faltante: '', inexistente: 'La aerolínea del tramo no existe', desactivado: 'La aerolínea del tramo está desactivada', obligatorio: false,
      });
      comprobarPlan(`${campoTramo}.baggagePlanId`, leg.baggagePlanId ?? null,
        aerolineaDelTramo?.id ?? aerolinea?.id ?? t.airlineId ?? null,
        { nombre: leg.baggagePlan, campoAerolinea: `${campoTramo}.airlineId` });

      // Sin id, el código del aeropuerto solo lo aceptan las cotizaciones (datos que no llevan el formulario nuevo).
      if (!exigirReserva && leg.origin && leg.originId == null && !catalogos.aeropuertos.has(String(leg.origin).trim().toUpperCase())) {
        error(`${campoTramo}.origin`, `El aeropuerto "${leg.origin}" no existe en el catálogo`);
      }
      if (!exigirReserva && leg.destination && leg.destinationId == null && !catalogos.aeropuertos.has(String(leg.destination).trim().toUpperCase())) {
        error(`${campoTramo}.destination`, `El aeropuerto "${leg.destination}" no existe en el catálogo`);
      }
    }
  });
  if (detalles.length) {
    throw new AppError(
      `Datos de vuelo inválidos: ${detalles.map(d => d.message).join('; ')}`,
      422, 'VALIDATION_ERROR', detalles,
    );
  }
}

/**
 * El medio de la agencia (tarjeta, cuenta, caja…) con el que se le paga al proveedor de un producto. Llega por id; por nombre en los
 * borradores guardados antes de que el formulario mandara el id. Una que no existe —o es de otra
 * agencia, que con la RLS es lo mismo— es un 400, no un null callado. La comparten la creación de
 * la venta y la corrección de un servicio (spec 045).
 */
function supplierCardId(item, catalogos) {
  const valor = item?.supplierPaymentMethod;
  if (valor === undefined || valor === null || valor === '') return null;
  const id = Number(valor);
  const tarjeta = Number.isInteger(id) && id > 0
    ? catalogos.tarjetas.find(t => t.id === id)
    : catalogos.tarjetas.find(t => t.nombre === String(valor))
      || catalogos.tarjetas.find(t => t.nombre.toLowerCase() === String(valor).toLowerCase());
  if (!tarjeta) throw new BadRequestError(`El medio de pago al proveedor no existe: "${valor}"`);
  return tarjeta.id;
}

module.exports = {
  CAMPOS_DE_PRODUCTO, precargarCatalogos, tipoDocumento, validarPersonas, planEquipajeId, validarTiquetes, supplierCardId,
};
