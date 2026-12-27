const prisma = require('../config/db');
const { AppError, NotFoundError, BadRequestError, ConflictError } = require('../errors/AppError');
const { TIPOS_DE_MEDIO, SUPPLIER_TYPES } = require('../schemas/config.schema');
const { buildMeta } = require('../utils/paginationHelper');
const { idPorNombre } = require('../utils/idPorNombre');
const { insensitiveEquals } = require('../utils/insensitiveEquals');
const { columnasDeDocumento } = require('../utils/tipoDocumento');
const almacenamiento = require('../utils/almacenamiento');
const { nombreUnico } = require('../middleware/upload');

/** `paquete_vuelo.trayectos`: JSON `{ route, legs, returnLeg, company? }`; filas antiguas lo guardaron como texto. */
function trayectosDe(valor) {
  if (!valor) return {};
  return typeof valor === 'string' ? JSON.parse(valor) : valor;
}

/** Un 422 con su campo, como los de `validateBySection`. */
function invalidField(field, message) {
  return new AppError(`Datos inválidos: ${field}: ${message}`, 422, 'VALIDATION_ERROR', [{ field, message }]);
}

/**
 * Los tramos aéreos de la plantilla de un paquete, con sus códigos en mayúsculas y comprobados contra
 * `aeropuertos`: el campo del formulario deja escribir cualquier cosa y antes se guardaba «XYZ». Un
 * código desconocido es un 422 con su campo (`flight.legs.0.origin`, `flight.returnLeg.destination`).
 */
async function tramosConAeropuertos(flight) {
  const codigo = (v) => (typeof v === 'string' && v.trim() ? v.trim().toUpperCase() : v);
  const normalizar = (tramo) => (tramo ? { ...tramo, origin: codigo(tramo.origin), destination: codigo(tramo.destination) } : tramo);
  const legs = (flight.legs || []).map(normalizar);
  const returnLeg = normalizar(flight.returnLeg);

  const campos = [];
  legs.forEach((leg, i) => ['origin', 'destination'].forEach(k => { if (leg?.[k]) campos.push([`flight.legs.${i}.${k}`, leg[k]]); }));
  ['origin', 'destination'].forEach(k => { if (returnLeg?.[k]) campos.push([`flight.returnLeg.${k}`, returnLeg[k]]); });
  if (campos.length) {
    const conocidos = new Set((await prisma.aeropuertos.findMany({
      where: { codigo_iata: { in: [...new Set(campos.map(([, c]) => c))] } },
      select: { codigo_iata: true },
    })).map(a => a.codigo_iata));
    const details = campos.filter(([, c]) => !conocidos.has(c)).map(([field, c]) => ({ field, message: `No existe el aeropuerto "${c}"` }));
    if (details.length) {
      throw new AppError(`Datos inválidos: ${details.map(x => `${x.field}: ${x.message}`).join('; ')}`, 422, 'VALIDATION_ERROR', details);
    }
  }
  return { legs: flight.legs ? legs : flight.legs, returnLeg };
}

/** El estado de cada pieza de equipaje en la API y su columna (spec 067). */
const BAGGAGE_STATUS_COLUMNS = {
  personalItemStatus: 'estado_articulo_personal',
  carryOnStatus: 'estado_equipaje_mano',
  checkedBagStatus: 'estado_equipaje_bodega',
};

const SECTION_MAP = {
  // Medios de pago de la agencia: de dónde sale el dinero para pagar a
  // proveedores y comisionistas. La sección y la tabla conservan el nombre de
  // cuando solo eran tarjetas (docs/designs/medios-de-pago-de-la-agencia.md).
  'cards': {
    model: 'tarjetas_agencia', idField: 'id', include: { metodos_pago: true },
    hasStatus: true,
    // Un medio de pago no se borra nunca: `DELETE` lo desactiva. Así la venta o la liquidación que se
    // pagó con él conserva de dónde salió el dinero, y se puede reactivar editándolo.
    deactivateOnDelete: true,
    buscarEn: ['nombre', 'ultimos_cuatro'],
    // Lo que el panel de detalle enseña como uso del medio.
    usos: [
      { etiqueta: 'servicios de venta', modelo: 'detalle_venta', campo: 'tarjeta_proveedor_id' },
      { etiqueta: 'liquidaciones de comisión', modelo: 'liquidaciones_comision', campo: 'medio_pago_id' },
    ],
    orden: { defecto: 'name', campos: { name: 'nombre', type: 'tipo', status: 'status', id: 'id' } },
    // `?type=cash` deja solo los medios de ese tipo.
    filtros: { type: { campo: 'tipo', valores: TIPOS_DE_MEDIO } },
    // `paymentMethod` solo lo tienen los medios anteriores a `type`; ya no se escribe.
    transform: (r) => ({ id: r.id, numero: r.numero, name: r.nombre, type: r.tipo, paymentMethod: r.metodos_pago?.nombre || null, lastFourDigits: r.ultimos_cuatro, description: r.descripcion, status: r.status === 'active' || r.status === 'Activo' ? 'Activo' : 'Inactivo' }),
    // Sin `metodo_pago_id`: el formulario ya no lo manda, y escribirlo a null
    // al editar borraría la forma de pago de los medios antiguos.
    reverseTransform: async (d) => ({
      nombre: d.name || 'Sin nombre',
      tipo: d.type,
      ultimos_cuatro: d.lastFourDigits || null,
      descripcion: d.description,
      status: d.status === 'Inactivo' ? 'inactive' : 'active'
    })
  },
  'payment-methods': {
    model: 'metodos_pago', idField: 'id',
    buscarEn: ['nombre'],
    orden: { defecto: 'name', campos: { name: 'nombre', id: 'id' } },
    usos: [
      { etiqueta: 'ventas', modelo: 'ventas', campo: 'metodo_pago_principal_id' },
      { etiqueta: 'pagos registrados', modelo: 'pagos_venta', campo: 'metodo_pago_id' },
      // Spec 071: un ingreso nuevo guarda el método aquí, no en `pagos_venta` (que pasa a ser solo la aplicación).
      { etiqueta: 'ingresos registrados', modelo: 'cash_receipts', campo: 'metodo_pago_id' },
      { etiqueta: 'servicios de venta', modelo: 'detalle_venta', campo: 'metodo_pago_proveedor_id' },
      { etiqueta: 'medios de pago de la agencia', modelo: 'tarjetas_agencia', campo: 'metodo_pago_id' },
      // Las liquidaciones anteriores a los medios de pago guardan la forma de pago.
      { etiqueta: 'liquidaciones de comisión', modelo: 'liquidaciones_comision', campo: 'metodo_pago_id' },
    ],
    transform: (r) => ({ id: r.id, numero: r.numero, name: r.nombre }),
    reverseTransform: async (d) => ({ nombre: d.name || 'Sin nombre' })
  },
  'document-types': {
    model: 'tipos_documento', idField: 'id',
    buscarEn: ['nombre', 'abreviatura'],
    usos: [
      { etiqueta: 'personas', modelo: 'personas', campo: 'tipo_documento_id' },
      { etiqueta: 'proveedores', modelo: 'proveedores', campo: 'tipo_documento_id' },
    ],
    orden: { defecto: 'name', campos: { name: 'nombre', abbreviation: 'abreviatura', id: 'id' } },
    transform: (r) => ({ id: r.id, name: r.nombre, abbreviation: r.abreviatura }),
    reverseTransform: async (d) => ({
      nombre: d.name || 'Sin nombre',
      abreviatura: d.abbreviation || d.abreviatura || (d.name ? d.name.substring(0, 3).toUpperCase() : 'NA')
    })
  },
  'airlines': {
    model: 'aerolineas', idField: 'id',
    // Spec 076 (P1): una aerolínea desactivada no se elige en un tiquete nuevo.
    hasStatus: true,
    buscarEn: ['nombre', 'codigo_iata'],
    orden: { defecto: 'name', campos: { name: 'nombre', code: 'codigo_iata', type: 'tipo', id: 'id' } },
    usos: [
      { etiqueta: 'tiquetes', modelo: 'prod_tiqueteria', campo: 'aerolineaId' },
      { etiqueta: 'tramos de vuelo', modelo: 'tramos_vuelo', campo: 'aerolinea_id' },
      { etiqueta: 'políticas de equipaje', modelo: 'politicas_equipaje', campo: 'aerolinea_id' },
      { etiqueta: 'planes vendidos', modelo: 'prod_planes', campo: 'aerolineaId' },
    ],
    transform: (r) => ({ id: r.id, name: r.nombre, code: r.codigo_iata, type: r.tipo, website: r.web, status: r.status === 'active' || r.status === 'Activo' ? 'Activo' : 'Inactivo' }),
    // Las ventas buscan la aerolínea, y el plan de equipaje, por su nombre: con dos iguales salía cualquiera.
    // El índice único de la base lo garantiza; esto da el 422 con su campo.
    checkDuplicate: async (fila, id) => {
      const duplicate = await prisma.aerolineas.findFirst({
        where: { nombre: insensitiveEquals(fila.nombre), ...(id ? { id: { not: Number(id) } } : {}) },
        select: { id: true },
      });
      if (duplicate) throw invalidField('name', 'Ya existe una aerolínea con ese nombre');
    },
    reverseTransform: async (d) => ({
      nombre: d.name || 'Sin nombre',
      codigo_iata: d.code,
      tipo: d.type === 'Nacional' ? 'Nacional' : (d.type === 'Ambos' ? 'Ambos' : 'Internacional'),
      web: d.website,
      // Solo si el formulario lo manda: una edición sin estado no reactiva una aerolínea desactivada.
      ...(d.status !== undefined ? { status: d.status === 'Inactivo' ? 'inactive' : 'active' } : {}),
    })
  },
  'suppliers': {
    model: 'proveedores', idField: 'id',
    hasStatus: true,
    buscarEn: ['nombre', 'email_contacto', 'telefono'],
    usos: [
      { etiqueta: 'servicios de venta', modelo: 'detalle_venta', campo: 'proveedor_id' },
      { etiqueta: 'paquetes', modelo: 'paquete_proveedor', campo: 'proveedor_id' },
    ],
    orden: { defecto: 'name', campos: { name: 'nombre', type: 'tipo', id: 'id' } },
    // `?type=Hotel` deja solo los proveedores de ese tipo (la lista de `SUPPLIER_TYPES`).
    filtros: { type: { campo: 'tipo', valores: SUPPLIER_TYPES } },
    transform: (r) => ({
      id: r.id, numero: r.numero, name: r.nombre, type: r.tipo, email: r.email_contacto, phone: r.telefono, website: r.web,
      observations: r.observaciones || '',
      docTypeId: r.tipo_documento_id ?? null, docNumber: r.documento ?? null,
      status: r.status === 'active' || r.status === 'Activo' ? 'Activo' : 'Inactivo',
    }),
    reverseTransform: async (d) => ({
      nombre: d.name || 'Sin nombre',
      tipo: d.type,
      email_contacto: d.email,
      telefono: d.phone,
      web: d.website,
      observaciones: d.observations || d.observaciones || '',
      // Spec 037, fase 0: el documento con que se relaciona en el software contable.
      ...(await columnasDeDocumento(d)),
      ...(d.status !== undefined ? { status: d.status === 'Inactivo' ? 'inactive' : 'active' } : {}),
    })
  },
  'airports': {
    model: 'aeropuertos', idField: 'id',
    hasStatus: true,
    buscarEn: ['nombre', 'ciudad', 'pais', 'codigo_iata'],
    usos: [
      { etiqueta: 'tramos con este origen', modelo: 'tramos_vuelo', campo: 'aeropuerto_origen_id' },
      { etiqueta: 'tramos con este destino', modelo: 'tramos_vuelo', campo: 'aeropuerto_destino_id' },
    ],
    orden: { defecto: 'name', campos: { name: 'nombre', abbreviation: 'codigo_iata', city: 'ciudad', type: 'tipo', status: 'status', id: 'id' } },
    transform: (r) => ({ id: r.id, name: r.nombre, abbreviation: r.codigo_iata, city: r.ciudad, country: r.pais, location: [r.ciudad, r.pais].filter(Boolean).join(', '), type: r.tipo, status: r.status === 'active' || r.status === 'Activo' ? 'Activo' : 'Inactivo' }),
    reverseTransform: async (d) => ({
      nombre: d.name || 'Sin nombre',
      codigo_iata: d.abbreviation || d.codigo_iata,
      ciudad: d.city || d.ciudad,
      pais: d.country || d.pais,
      tipo: d.type === 'Nacional' ? 'Nacional' : (d.type === 'Internacional' ? 'Internacional' : 'Ambos'),
      status: d.status === 'Inactivo' ? 'inactive' : 'active'
    })
  },
  'baggage': {
    model: 'politicas_equipaje', idField: 'id', include: { aerolineas: true },
    // La ruta con punto busca en la relación: `aerolineas.nombre`.
    buscarEn: ['tipo_tarifa', 'aerolineas.nombre'],
    usos: [
      { etiqueta: 'tiquetes', modelo: 'prod_tiqueteria', campo: 'planEquipajeId' },
      { etiqueta: 'tramos de vuelo', modelo: 'tramos_vuelo', campo: 'plan_equipaje_id' },
      { etiqueta: 'paquetes', modelo: 'paquete_vuelo', campo: 'plan_equipaje_id' },
    ],
    orden: { defecto: 'airlineName', campos: { airlineName: 'aerolineas.nombre', fareType: 'tipo_tarifa', id: 'id' } },
    transform: (r) => ({
      id: r.id, airlineId: r.aerolinea_id, airlineName: r.aerolineas?.nombre || null, fareType: r.tipo_tarifa,
      personalItem: r.articulo_personal, carryOn: r.equipaje_mano, checkedBag: r.equipaje_bodega,
      // Spec 067: `null` en las políticas anteriores a la spec.
      personalItemStatus: r.estado_articulo_personal ?? null, carryOnStatus: r.estado_equipaje_mano ?? null,
      checkedBagStatus: r.estado_equipaje_bodega ?? null,
      notes: r.notas,
    }),
    // Al editar, una pieza sin estado en la petición conserva el guardado; sin esto, su texto se escribía
    // aunque estuviera guardada como «No incluido» (spec 067).
    completeUpdate: async (d, id) => {
      const missing = Object.keys(BAGGAGE_STATUS_COLUMNS).filter(key => d[key] === undefined);
      if (!missing.length) return d;
      const stored = await prisma.politicas_equipaje.findUnique({
        where: { id: Number(id) },
        select: Object.fromEntries(missing.map(key => [BAGGAGE_STATUS_COLUMNS[key], true])),
      });
      if (!stored) return d;
      return { ...d, ...Object.fromEntries(missing.map(key => [key, stored[BAGGAGE_STATUS_COLUMNS[key]]])) };
    },
    // `airlineId` y `fareType` llegan obligatorios y validados por `config.schema.js`.
    reverseTransform: async (d) => {
      const airline = await prisma.aerolineas.findUnique({ where: { id: d.airlineId }, select: { id: true } });
      if (!airline) throw invalidField('airlineId', 'No existe esa aerolínea');
      // Lo que no va incluido no tiene peso ni medidas: no se guarda un texto que el formulario ya no muestra.
      const detail = (status, text) => (status === 'not_included' ? null : text);
      return {
        aerolinea_id: d.airlineId,
        tipo_tarifa: d.fareType,
        articulo_personal: detail(d.personalItemStatus, d.personalItem),
        equipaje_mano: detail(d.carryOnStatus, d.carryOn),
        equipaje_bodega: detail(d.checkedBagStatus, d.checkedBag),
        estado_articulo_personal: d.personalItemStatus,
        estado_equipaje_mano: d.carryOnStatus,
        estado_equipaje_bodega: d.checkedBagStatus,
        notas: d.notes
      };
    },
    // Las ventas buscan el plan por el texto "<aerolínea> - <tarifa>" (`productValidation.js`): con dos
    // iguales se quedaban con cualquiera. El índice único de la base lo garantiza; esto da el 422 con su campo.
    checkDuplicate: async (fila, id) => {
      const duplicate = await prisma.politicas_equipaje.findFirst({
        where: {
          aerolinea_id: fila.aerolinea_id,
          tipo_tarifa: insensitiveEquals(fila.tipo_tarifa),
          ...(id ? { id: { not: Number(id) } } : {}),
        },
        select: { id: true },
      });
      if (duplicate) throw invalidField('fareType', 'Esa aerolínea ya tiene un plan con esta tarifa');
    },
  },
  'packages': {
    model: 'paquetes', idField: 'id',
    // `paquetes` es el único catálogo con borrado lógico.
    soloVigentes: { deleted_at: null },
    buscarEn: ['nombre', 'destino'],
    usos: [{ etiqueta: 'planes vendidos', modelo: 'prod_planes', campo: 'paqueteId' }],
    orden: { defecto: 'name', campos: { name: 'nombre', destination: 'destino', id: 'id' } },
    // Spec 060: filtrar la lista por el proveedor del documento — cualquier id vale (`libre`), no una
    // lista cerrada como los demás filtros.
    filtros: { supplierId: { campo: 'documentos_proveedor.proveedor_id', libre: true, parse: Number } },
    include: {
      paquete_hotel: true, paquete_tarifas: true, paquete_asistencia_medica: true,
      paquete_vuelo: { include: { aerolineas: true, politicas_equipaje: { include: { aerolineas: true } } } },
      paquete_proveedor: { include: { proveedores: true } },
      documentos_proveedor: { include: { proveedores: true } },
    },
    // El listado solo necesita lo que se ve en la tabla y en el selector.
    // El include completo son 5 relaciones = 6 viajes a la base por consulta;
    // el detalle entero se pide con GET /config/packages/:id al elegir uno.
    listSelect: {
      id: true, numero: true, nombre: true, destino: true, origen: true,
      paquete_hotel: { select: { noches: true } },
      paquete_tarifas: { select: { costo_proveedor: true, ta: true } },
      documentos_proveedor: { select: { proveedor_id: true, proveedores: { select: { nombre: true } } } },
    },
    listTransform: (r) => ({
      id: r.id,
      numero: r.numero,
      name: r.nombre,
      destination: r.destino,
      origin: r.origen,
      supplierName: r.documentos_proveedor?.proveedores?.nombre,
      nights: r.paquete_hotel?.[0]?.noches || null,
      rates: r.paquete_tarifas?.[0]
        ? { supplierCost: r.paquete_tarifas[0].costo_proveedor, ta: r.paquete_tarifas[0].ta }
        : undefined
    }),
    transform: (r) => ({
      id: r.id,
      name: r.nombre,
      destination: r.destino,
      nights: r.paquete_hotel?.[0]?.noches || null,
      origin: r.origen,
      documentId: r.documentos_proveedor?.id,
      // `Por proveedor` (spec 060): sin secciones de detalle, solo el documento.
      document: r.documentos_proveedor ? {
        id: r.documentos_proveedor.id,
        name: r.documentos_proveedor.nombre,
        url: r.documentos_proveedor.archivo,
        // Spec 060 (ajuste 2026-11-28): para que el formulario de venta sepa si puede mostrarlo como
        // imagen (JPG/PNG) o solo como un botón para abrirlo (PDF, Word).
        mimeType: r.documentos_proveedor.tipo_mime,
        supplierId: r.documentos_proveedor.proveedor_id,
        supplierName: r.documentos_proveedor.proveedores?.nombre,
      } : undefined,
      includedServices: r.servicios_incluidos,
      notIncluded: r.no_incluido,
      accommodation: r.paquete_hotel?.[0] ? {
        hotel: r.paquete_hotel[0].hotel_nombre,
        supplier: r.paquete_proveedor?.[0]?.proveedores?.nombre,
        hotelType: r.paquete_hotel[0].tipo_hotel,
        mealPlan: r.paquete_hotel[0].regimen,
      } : undefined,
      flight: r.paquete_vuelo?.[0] ? (() => {
        const vuelo = r.paquete_vuelo[0];
        const t = trayectosDe(vuelo.trayectos);
        return {
          // Terrestre: la empresa es texto libre (`trayectos.company`), no una aerolínea del catálogo.
          airline: vuelo.aerolineas?.nombre || t.company || undefined,
          airlineId: vuelo.aerolinea_id,
          route: t.route ?? null,
          legs: t.legs || [],
          returnLeg: t.returnLeg ?? null,
          // El id lo elige el formulario; el nombre, como lo ve el selector de un tiquete, es para mostrarlo.
          baggagePlanId: vuelo.plan_equipaje_id,
          baggagePlan: vuelo.politicas_equipaje
            ? `${vuelo.politicas_equipaje.aerolineas?.nombre ?? ''} - ${vuelo.politicas_equipaje.tipo_tarifa}`
            : null,
          transportType: vuelo.tipo_transporte,
        };
      })() : undefined,
      // "Propio" y "Por proveedor" usan el mismo bloque financiero que una línea de venta real (costo
      // proveedor, ganancia, IVA) — para que elegir cualquiera de los dos en Cotizaciones o Ventas
      // autocomplete el precio sin chocar con lo que espera el formulario (spec 060, ajuste 2026-11-28).
      rates: r.paquete_tarifas?.[0] ? {
        supplierCost: r.paquete_tarifas[0].costo_proveedor || 0,
        ta: r.paquete_tarifas[0].ta || 0,
        incluyeIva: r.paquete_tarifas[0].incluye_iva,
      } : undefined,
      medicalAssistance: r.paquete_asistencia_medica ? {
        amountUsd: r.paquete_asistencia_medica.cobertura_usd,
        coverageDays: r.paquete_asistencia_medica.dias_cobertura
      } : undefined
    }),
    reverseTransform: async (d, actorId) => {
      // El documento es opcional (spec 060, ajuste 2026-11-27): se puede crear el paquete primero y
      // subirlo después.
      const esPorProveedor = d.origin === 'supplier';
      const conVuelo = !esPorProveedor && !!d.flight;
      const esTerrestre = d.flight?.transportType === 'Terrestre';
      // Aéreo: la aerolínea es del catálogo y va por id (`flight.airlineId`; el nombre no es único).
      // Terrestre: la empresa de buses no lo es —antes había que registrarla como aerolínea—, así que se
      // guarda como texto en `trayectos.company`.
      const airlineId = conVuelo && !esTerrestre && d.flight.airlineId ? d.flight.airlineId : null;
      if (conVuelo && !esTerrestre && !airlineId && d.flight.airline?.trim()) {
        // Un nombre sin id (un cliente viejo, o lo escrito sin elegir de la lista) no se descarta en silencio.
        throw invalidField('flight.airlineId', 'Elige la aerolínea de la lista');
      }
      if (airlineId && !await prisma.aerolineas.findUnique({ where: { id: airlineId }, select: { id: true } })) {
        throw invalidField('flight.airlineId', 'No existe esa aerolínea');
      }
      const supplierId = !esPorProveedor && d.accommodation?.supplier
        ? await idPorNombre('proveedores', d.accommodation.supplier, 'accommodation.supplier')
        : null;
      const tramos = conVuelo && !esTerrestre ? await tramosConAeropuertos(d.flight) : d.flight;
      // El equipaje es de un vuelo: en terrestre no se guarda aunque el formulario lo traiga.
      const baggagePlanId = conVuelo && !esTerrestre && d.flight.baggagePlanId ? d.flight.baggagePlanId : null;
      if (baggagePlanId) {
        const plan = await prisma.politicas_equipaje.findUnique({ where: { id: baggagePlanId }, select: { aerolinea_id: true } });
        if (!plan) throw invalidField('flight.baggagePlanId', 'No existe ese plan de equipaje');
        // El plan es de una aerolínea: con otra, el paquete mostraría el equipaje de quien no vuela.
        if (airlineId && plan.aerolinea_id !== airlineId) {
          throw invalidField('flight.baggagePlanId', 'Ese plan de equipaje es de otra aerolínea');
        }
      }

      return {
        nombre: d.name || 'Sin nombre',
        destino: d.destination || 'N/A',
        // "Por proveedor" no llena el resto de secciones: su información vive en el documento (spec 060).
        origen: esPorProveedor ? 'supplier' : 'own',
        // Sin documento (`undefined`, `null` o `''`) queda en `null`: antes `Number(undefined)` daba `NaN`
        // y un paquete «Por proveedor» sin documento todavía no se podía guardar.
        documento_proveedor_id: esPorProveedor && d.documentId ? Number(d.documentId) : null,
        servicios_incluidos: esPorProveedor ? '' : (d.includedServices || ''),
        no_incluido: esPorProveedor ? '' : (d.notIncluded || ''),
        // Solo al crear: `createItem` manda `actorId` (el id de quien actúa, o
        // `null` si está suplantando — su id no pertenece a esta agencia, y
        // la columna es una clave ajena compuesta). Al editar, `updateItem`
        // no lo manda, `actorId` queda `undefined` y Prisma omite el campo:
        // editar un paquete no debe cambiar quién lo creó. Antes era
        // `d.creado_por_id || 1`, que ni leía el id real ni distinguía crear
        // de editar — un id fijo que además no pertenece a todas las agencias.
        creado_por_id: actorId,
        // Hotel, vuelo, asistencia médica y el proveedor del hotel/vuelo son detalle que, en un paquete
        // "Por proveedor", vive en el documento en vez de en estos campos (spec 060, decisión 4).
        paquete_hotel: (!esPorProveedor && d.accommodation?.hotel) ? {
          create: [{
            hotel_nombre: d.accommodation.hotel,
            noches: d.nights || 0,
            // Sin elegir queda vacío: antes se guardaba «hotel» / «solo desayuno» y el detalle mostraba
            // un tipo y un régimen que nadie escogió.
            tipo_hotel: d.accommodation.hotelType || null,
            regimen: d.accommodation.mealPlan || null
          }]
        } : undefined,
        paquete_vuelo: conVuelo ? {
          create: [{
            aerolinea_id: airlineId,
            modo_vuelo: d.flight.flightMode || 'round_trip',
            trayectos: {
              route: d.flight.route,
              legs: tramos.legs,
              returnLeg: tramos.returnLeg,
              ...(esTerrestre && d.flight.airline ? { company: d.flight.airline } : {}),
            },
            plan_equipaje_id: baggagePlanId,
            tipo_transporte: d.flight.transportType || 'Aereo'
          }]
        } : undefined,
        // El bloque financiero se llena a mano siempre, con el mismo costo/ganancia/IVA de una línea de
        // venta real, sin importar el origen (spec 060, ajuste 2026-11-28: "Propio" dejó la tarifa por
        // persona para que autocompletar desde el catálogo no choque con lo que pide el formulario).
        paquete_tarifas: d.rates ? {
          create: [{
            costo_proveedor: d.rates.supplierCost || 0,
            ta: d.rates.ta || 0,
            incluye_iva: d.rates.incluyeIva !== false,
          }]
        } : undefined,
        paquete_asistencia_medica: (!esPorProveedor && d.medicalAssistance?.amountUsd) ? {
          create: { cobertura_usd: d.medicalAssistance.amountUsd, dias_cobertura: d.medicalAssistance.coverageDays || 0 }
        } : undefined,
        paquete_proveedor: (!esPorProveedor && supplierId) ? {
          create: [{ proveedor_id: supplierId }]
        } : undefined
      };
    }
  }
};

class ConfigService {
  /**
   * Un catálogo, paginado, buscado y ordenado.
   *
   * Reescrito por tres motivos:
   *
   * 1. **No había ORDER BY.** Se paginaba con skip/take sobre un orden que
   *    Postgres no garantiza, así que una fila podía salir en dos páginas o en
   *    ninguna. Ahora todas las consultas ordenan, y siempre desempatan por id.
   * 2. **La búsqueda era una cadena de if/else por nombre de sección**, con un
   *    `else` final que asumía que toda tabla tiene `nombre`. Ahora cada
   *    sección declara sus campos en `buscarEn`, al lado de su transform.
   * 3. **Devolvía dos formas distintas**: `{data, meta}` con paginación y un
   *    array pelado sin ella. Ahora siempre `{data, meta}`, con `buildMeta`,
   *    que es lo que usa el resto del repo.
   */
  async getSection(section, pagination = null, { search = '', sortBy, sortOrder, filters = {} } = {}) {
    const config = SECTION_MAP[section];
    if (!config) throw new NotFoundError('Sección no encontrada');

    const where = { ...(config.soloVigentes || {}) };

    // Solo los filtros que la sección declara; el resto del query (página, orden…) no son filtros.
    // Un valor que no está en la lista es un 422 con su campo, no una lista vacía que parezca real.
    // `libre: true` (spec 060, filtrar Paquetes por proveedor) se salta esa lista cerrada: cualquier
    // valor vale, y `campo` puede apuntar a una relación con un punto, igual que `buscarEn`.
    for (const [clave, filtro] of Object.entries(config.filtros || {})) {
      const valor = filters[clave];
      if (valor === undefined || valor === '') continue;
      if (!filtro.libre && !filtro.valores.includes(valor)) {
        throw new AppError(`Filtro inválido: ${clave}`, 422, 'VALIDATION_ERROR', [
          { field: clave, message: `Valores válidos: ${filtro.valores.join(', ')}` },
        ]);
      }
      const procesado = filtro.parse ? filtro.parse(valor) : valor;
      const [rel, sub] = filtro.campo.split('.');
      if (sub) where[rel] = { ...(where[rel] || {}), [sub]: procesado };
      else where[filtro.campo] = procesado;
    }

    if (search) {
      const como = { contains: search, mode: 'insensitive' };
      // Una ruta con punto ('aerolineas.nombre') busca dentro de la relación.
      where.OR = (config.buscarEn || []).map(campo => {
        const [rel, sub] = campo.split('.');
        return sub ? { [rel]: { [sub]: como } } : { [campo]: como };
      });
      if (where.OR.length === 0) delete where.OR;
    }

    const columnas = config.orden?.campos || { id: 'id' };
    if (sortBy && !columnas[sortBy]) {
      throw new BadRequestError(
        `Orden inválido para ${section}: ${sortBy}. Válidos: ${Object.keys(columnas).join(', ')}`
      );
    }
    const sentido = sortOrder ? String(sortOrder).toLowerCase() : 'asc';
    if (sentido !== 'asc' && sentido !== 'desc') {
      throw new BadRequestError(`Sentido de orden inválido: ${sortOrder}. Válidos: asc, desc`);
    }

    // El desempate por id va siempre al final: sin él, dos filas con el mismo
    // valor en la columna de orden pueden cambiar de sitio entre páginas.
    const columna = columnas[sortBy || config.orden?.defecto] || 'id';
    const [rel, sub] = columna.split('.');
    const orderBy = [
      sub ? { [rel]: { [sub]: sentido } } : { [columna]: sentido },
      { id: 'asc' },
    ];

    // select e include son excluyentes en Prisma: si hay listSelect, manda.
    const proyeccion = config.listSelect
      ? { select: config.listSelect }
      : (config.include ? { include: config.include } : {});
    const transformar = config.listSelect ? config.listTransform : config.transform;

    const { page = 1, perPage = 20, skip = 0 } = pagination || {};
    const [total, rows] = await Promise.all([
      prisma[config.model].count({ where }),
      prisma[config.model].findMany({ where, ...proyeccion, orderBy, skip, take: perPage }),
    ]);

    return { data: rows.map(transformar), meta: buildMeta(total, page, perPage) };
  }

  // Un elemento con su detalle completo. Es lo que se pide al seleccionar algo
  // en un listado ligero (un paquete en el formulario de planes, por ejemplo).
  async getItem(section, id) {
    const config = SECTION_MAP[section];
    if (!config) throw new NotFoundError('Sección no encontrada');

    // `findFirst`, no `findUnique`: hace falta poder añadir el filtro de
    // vigencia de los paquetes, que tienen borrado lógico.
    const row = await prisma[config.model].findFirst({
      where: { [config.idField]: Number(id), ...(config.soloVigentes || {}) },
      include: config.include
    });
    if (!row) throw new NotFoundError('Elemento no encontrado');

    // Dónde se usa este registro.
    //
    // Es la pregunta que hay que responder antes de tocar un catálogo, y la que
    // el aviso de borrado dejaba en manos del operador: "asegúrate de que no
    // esté siendo referenciado por tiquetes o ventas activas". Ahora se
    // cuenta, en vez de pedirle que se acuerde.
    //
    // Va en el mismo endpoint y no en uno aparte: es un atributo del elemento,
    // no otro recurso, y así la modal de detalle se pinta con un solo viaje.
    const usos = await Promise.all(
      (config.usos || []).map(async u => ({
        etiqueta: u.etiqueta,
        count: await prisma[u.modelo].count({ where: { [u.campo]: Number(id) } }),
      }))
    );

    return {
      ...config.transform(row),
      usage: usos.filter(u => u.count > 0),
      // `true` si no lo referencia nada: es lo que hace seguro borrarlo.
      unused: usos.every(u => u.count === 0),
    };
  }

  // Catálogos que los selectores necesitan desde el primer render.
  // 'packages' queda fuera a propósito: son 5 relaciones anidadas por fila y
  // solo lo usa el formulario de planes, que lo pide por su cuenta.
  static SECCIONES_ARRANQUE = [
    'cards', 'payment-methods', 'document-types',
    'airlines', 'suppliers', 'airports', 'baggage'
  ];

  async getAll({ sections } = {}) {
    // El cliente puede pedir un subconjunto con ?sections=airlines,suppliers
    const pedidas = Array.isArray(sections) && sections.length
      ? sections.filter(s => SECTION_MAP[s])
      : ConfigService.SECCIONES_ARRANQUE;

    // Las secciones son independientes: se piden en paralelo.
    //
    // Los selectores necesitan el catálogo COMPLETO, no una página: se pide con
    // un perPage alto explícito en vez de apoyarse en que `getSection` devuelva
    // todo cuando no se le pasa paginación, que era la ambigüedad que hacía que
    // el mismo método devolviera dos formas distintas.
    const rows = await Promise.all(
      pedidas.map(s => this.getSection(s, { page: 1, perPage: 500, skip: 0 }))
    );
    return Object.fromEntries(pedidas.map((s, i) => [s, rows[i].data]));
  }

  async createItem(section, data, actorId) {
    const config = SECTION_MAP[section];
    if (!config) throw new NotFoundError('Sección no encontrada');

    const createData = await config.reverseTransform(data, actorId);
    await config.checkDuplicate?.(createData);

    const created = await prisma[config.model].create({
      data: createData,
      include: config.include
    });

    return config.transform(created);
  }

  async updateItem(section, id, data) {
    const config = SECTION_MAP[section];
    if (!config) throw new NotFoundError('Sección no encontrada');

    const updateData = await config.reverseTransform(config.completeUpdate ? await config.completeUpdate(data, id) : data);
    await config.checkDuplicate?.(updateData, id);

    const updated = await prisma.transaccion(async (tx) => {
      // En paquetes se limpian las relaciones viejas antes de escribir las nuevas; si la escritura
      // falla, la transacción deja el paquete como estaba. El documento del proveedor no se toca:
      // editar no es borrar, y el paquete lo sigue usando.
      if (section === 'packages') {
        await this._deletePackageRelations(tx, id);
      }
      return tx[config.model].update({
        where: { [config.idField]: Number(id) },
        data: updateData,
        include: config.include
      });
    });

    // El id y lo que se mandó, con su valor guardado (spec 034). La pantalla ya aplicó el cambio en
    // optimista; un campo que el catálogo llame distinto al guardar simplemente no vuelve.
    const ficha = config.transform(updated);
    return {
      id: ficha.id,
      ...Object.fromEntries(Object.keys(data).filter(campo => campo in ficha).map(campo => [campo, ficha[campo]])),
    };
  }

  async deleteItem(section, id) {
    const config = SECTION_MAP[section];
    if (!config) throw new NotFoundError('Sección no encontrada');

    if (config.deactivateOnDelete) {
      await this._setStatus(config, id, 'inactive');
      return true;
    }

    let archivoHuerfano = null;
    await prisma.transaccion(async (tx) => {
      // Un catálogo compartido solo ve los usos de la agencia de quien borra (RLS); los de otra los
      // frena la base con su clave ajena (`ON DELETE RESTRICT`), y eso llega como P2003 (más abajo).
      // Lo que ya se usa no se borra: varias claves ajenas son `ON DELETE SET NULL`, y la venta o la
      // liquidación perderían el dato sin aviso. Son los mismos `usos` que enseña el detalle; la
      // pantalla no oculta el botón de borrar, así que la regla vive aquí.
      const enUso = [];
      for (const u of config.usos || []) {
        const count = await tx[u.modelo].count({ where: { [u.campo]: Number(id) } });
        if (count > 0) enUso.push(`${u.etiqueta} (${count})`);
      }
      if (enUso.length) {
        throw new ConflictError(
          // Desactivar solo es la salida en los catálogos con estado (`hasStatus`).
          `No se puede eliminar: lo usan ${enUso.join(', ')}.${config.hasStatus ? ' Si ya no se usa, márcalo como inactivo.' : ''}`,
          'IN_USE',
        );
      }
      if (section === 'packages') {
        await this._deletePackageRelations(tx, id);
        archivoHuerfano = await this._releasePackageDocument(tx, id);
      }
      await tx[config.model].delete({
        where: { [config.idField]: Number(id) }
      });
    }).catch(err => {
      if (err.code !== 'P2003') throw err;
      throw new ConflictError(
        'No se puede eliminar: lo siguen usando otros registros, quizá de otra agencia.',
        'IN_USE',
      );
    });
    // El archivo del documento se borra del storage aparte, ya confirmado el borrado en la base
    // (ajuste 2026-11-28): si esto falla, el paquete ya quedó borrado, solo se avisa en el log.
    if (archivoHuerfano) {
      await almacenamiento.borrar('adjuntos', archivoHuerfano)
        .catch(err => console.warn('[SUPPLIER_DOCUMENT_FILE_DELETE_FAILED]', err.message));
    }
    return true;
  }

  /** Vuelve a activar lo que `deleteItem` desactivó. Solo existe en los catálogos con `deactivateOnDelete`. */
  async reactivateItem(section, id) {
    const config = SECTION_MAP[section];
    if (!config?.deactivateOnDelete) throw new NotFoundError('Sección no encontrada');
    await this._setStatus(config, id, 'active');
    return { id: Number(id), status: 'Activo' };
  }

  /** Cambia solo el estado. `updateMany`: la RLS deja fuera las filas de otra agencia, y ninguna fila es un 404, no un 500. */
  async _setStatus(config, id, status) {
    const { count } = await prisma.transaccion(tx => tx[config.model].updateMany({
      where: { [config.idField]: Number(id) },
      data: { status },
    }));
    if (count === 0) throw new NotFoundError('Registro no encontrado');
  }

  /** Las relaciones propias del paquete (hotel, vuelo, tarifas, asistencia, proveedor). Al editar y al borrar. */
  async _deletePackageRelations(tx, id) {
    const where = { paquete_id: Number(id) };
    await tx.paquete_hotel.deleteMany({ where });
    await tx.paquete_vuelo.deleteMany({ where });
    await tx.paquete_tarifas.deleteMany({ where });
    await tx.paquete_asistencia_medica.deleteMany({ where });
    await tx.paquete_proveedor.deleteMany({ where });
  }

  /**
   * Solo al borrar el paquete: su documento de proveedor, si ningún otro paquete lo usa (spec 060,
   * ajuste 2026-11-28). El documento es reutilizable entre paquetes (decisión original), así que solo
   * se borra —de la base y, después, del storage— cuando este era el último paquete que lo tenía.
   * Devuelve el nombre del archivo a borrar, o `null`. Nunca al editar: antes la edición compartía esta
   * limpieza y daba de baja el documento que el paquete seguía usando.
   */
  async _releasePackageDocument(tx, id) {
    const paquete = await tx.paquetes.findUnique({ where: { id: Number(id) }, select: { documento_proveedor_id: true } });
    if (!paquete?.documento_proveedor_id) return null;
    const otrosUsos = await tx.paquetes.count({
      where: { documento_proveedor_id: paquete.documento_proveedor_id, id: { not: Number(id) } },
    });
    if (otrosUsos > 0) return null;
    const doc = await tx.documentos_proveedor.update({
      where: { id: paquete.documento_proveedor_id },
      data: { deleted_at: new Date() },
    });
    return doc.archivo.split('/').pop();
  }

  /**
   * Documentos de un proveedor (spec 060): la cotización/tarifario que sube la agencia, reutilizable
   * entre varios paquetes "Por proveedor". No viven como un catálogo propio de `SECTION_MAP` porque se
   * usan siempre dentro del formulario de Paquetes, nunca en su propia pantalla.
   */
  /** `proveedorNombre`, no un id: el combobox de proveedor de este formulario (`ui/Form.tsx::Combobox`)
   *  solo da nombres, igual que el resto de referencias a proveedor en este mismo catálogo. */
  async documentosDeProveedor(proveedorNombre) {
    const proveedorId = await idPorNombre('proveedores', proveedorNombre, 'supplierName');
    const docs = await prisma.documentos_proveedor.findMany({
      where: { proveedor_id: proveedorId, deleted_at: null },
      orderBy: { creado_at: 'desc' },
    });
    return docs.map(d => ({
      id: d.id, name: d.nombre, originalName: d.nombre_original,
      url: d.archivo, mimeType: d.tipo_mime, createdAt: d.creado_at.toISOString(),
    }));
  }

  async subirDocumentoProveedor({ proveedorNombre, nombre, file }, actorId) {
    const proveedorId = await idPorNombre('proveedores', proveedorNombre, 'supplierName');

    const nombreArchivo = nombreUnico(file);
    await almacenamiento.subir('adjuntos', nombreArchivo, file.buffer, file.mimetype);
    try {
      const doc = await prisma.documentos_proveedor.create({
        data: {
          proveedor_id: Number(proveedorId),
          nombre: nombre || file.originalname,
          archivo: `/uploads/${nombreArchivo}`,
          nombre_original: file.originalname,
          tipo_mime: file.mimetype,
          tamano_bytes: file.size,
          creado_por_id: actorId,
        },
      });
      return { id: doc.id, name: doc.nombre, originalName: doc.nombre_original, url: doc.archivo, mimeType: doc.tipo_mime };
    } catch (err) {
      // Igual que `uploadVoucher`: si la fila no se pudo escribir, no queda un archivo huérfano.
      await almacenamiento.borrar('adjuntos', nombreArchivo).catch(() => {});
      throw err;
    }
  }

  /**
   * Borrado lógico (como `paquetes`), bloqueado mientras algún paquete lo tenga asignado. El archivo
   * del bucket `adjuntos` se borra aparte, al final (ajuste 2026-11-28): si eso falla, el documento
   * queda igual borrado, solo se avisa en el log — no tiene sentido deshacer el borrado por eso.
   */
  async borrarDocumentoProveedor(id) {
    let archivo = null;
    await prisma.transaccion(async (tx) => {
      const doc = await tx.documentos_proveedor.findFirst({ where: { id: Number(id), deleted_at: null } });
      if (!doc) throw new NotFoundError('Documento no encontrado');

      const enUso = await tx.paquetes.count({ where: { documento_proveedor_id: doc.id } });
      if (enUso > 0) {
        throw new ConflictError(
          `No se puede eliminar: lo usa${enUso === 1 ? '' : 'n'} ${enUso} paquete${enUso === 1 ? '' : 's'}. Quítalo del paquete primero.`,
          'IN_USE',
        );
      }
      await tx.documentos_proveedor.update({ where: { id: doc.id }, data: { deleted_at: new Date() } });
      archivo = doc.archivo;
    });
    if (archivo) {
      await almacenamiento.borrar('adjuntos', archivo.split('/').pop())
        .catch(err => console.warn('[SUPPLIER_DOCUMENT_FILE_DELETE_FAILED]', err.message));
    }
  }

  /**
   * URL firmada para ver/descargar un documento ya elegido (el botón de solo lectura en Ventas, spec
   * 060, decisión 12). No usa `GET /uploads/:fichero`: esa ruta vive fuera de `/api`, sin el rewrite de
   * Vercel ni el proxy de Vite en desarrollo, así que el navegador nunca llega a ella.
   */
  async urlDeDocumentoProveedor(id) {
    const doc = await prisma.documentos_proveedor.findFirst({ where: { id: Number(id), deleted_at: null } });
    if (!doc) throw new NotFoundError('Documento no encontrado');
    // Sin `descarga`: es un botón de "ver", no de bajar — el navegador lo abre en la pestaña si puede.
    const fichero = doc.archivo.split('/').pop();
    const url = await almacenamiento.firmar('adjuntos', fichero, 300);
    return { url, expiraEn: 300 };
  }
}

/**
 * Comprobación al arrancar de que los campos de `usos` existen.
 *
 * `scripts/check-prisma-fields.js` valida las claves parseando el literal que
 * sigue a `prisma.<modelo>.<método>(`, y el recuento de usos se escribe como
 * `prisma[u.modelo].count({ where: { [u.campo]: ... } })`: modelo y campo son
 * dinámicos, así que el validador no ve ninguno de los dos. Así se colaron
 * `prod_tiqueteria.aerolinea_id` y `plan_equipaje_id`, que en ese modelo se
 * llaman `aerolineaId` y `planEquipajeId`, y el detalle de una aerolínea
 * respondía 500.
 *
 * Se comprueba contra el DMMF al cargar el módulo: un nombre mal escrito
 * revienta el arranque, no la pantalla de quien haga clic.
 */
function comprobarCamposDeUso() {
  const { Prisma } = require('@prisma/client');
  const modelos = new Map(
    Prisma.dmmf.datamodel.models.map(m => [m.name, new Set(m.fields.map(f => f.name))])
  );
  const errores = [];
  for (const [seccion, config] of Object.entries(SECTION_MAP)) {
    for (const u of config.usos || []) {
      const campos = modelos.get(u.modelo);
      if (!campos) errores.push(`${seccion}: el modelo ${u.modelo} no existe`);
      else if (!campos.has(u.campo)) errores.push(`${seccion}: ${u.modelo}.${u.campo} no existe`);
    }
  }
  if (errores.length) {
    throw new Error(`Campos de uso mal declarados en config.service:\n  ${errores.join('\n  ')}`);
  }
}
comprobarCamposDeUso();

module.exports = new ConfigService();
