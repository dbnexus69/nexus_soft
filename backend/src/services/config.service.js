const prisma = require('../config/db');
const { AppError, NotFoundError, BadRequestError, ConflictError } = require('../errors/AppError');
const { TIPOS_DE_MEDIO } = require('../schemas/config.schema');
const { buildMeta } = require('../utils/paginationHelper');
const { idPorNombre } = require('../utils/idPorNombre');
const { columnasDeDocumento } = require('../utils/tipoDocumento');
const almacenamiento = require('../utils/almacenamiento');
const { nombreUnico } = require('../middleware/upload');

/**
 * El proveedor va por id (spec 065): una agencia puede tener dos proveedores con el mismo nombre, y por nombre se
 * tomaba el primero que apareciera. Uno que no es de la agencia no se ve (RLS) y da 422.
 */
async function findAgencySupplier(supplierId) {
  const proveedor = await prisma.proveedores.findFirst({ where: { id: Number(supplierId) }, select: { id: true } });
  if (!proveedor) {
    throw new AppError('Datos inválidos: supplierId: El proveedor no existe', 422, 'VALIDATION_ERROR',
      [{ field: 'supplierId', message: 'El proveedor no existe' }]);
  }
  return proveedor.id;
}

const SECTION_MAP = {
  // Medios de pago de la agencia: de dónde sale el dinero para pagar a
  // proveedores y comisionistas. La sección y la tabla conservan el nombre de
  // cuando solo eran tarjetas (docs/designs/medios-de-pago-de-la-agencia.md).
  'cards': {
    model: 'tarjetas_agencia', idField: 'id', include: { metodos_pago: true },
    buscarEn: ['nombre', 'ultimos_cuatro'],
    // Un medio con el que ya se pagó a un proveedor o a un comisionista no se
    // borra: la venta o la liquidación perdería de dónde salió el dinero.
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
    buscarEn: ['nombre', 'codigo_iata'],
    orden: { defecto: 'name', campos: { name: 'nombre', code: 'codigo_iata', type: 'tipo', id: 'id' } },
    usos: [
      { etiqueta: 'tiquetes', modelo: 'prod_tiqueteria', campo: 'aerolineaId' },
      { etiqueta: 'tramos de vuelo', modelo: 'tramos_vuelo', campo: 'aerolinea_id' },
      { etiqueta: 'políticas de equipaje', modelo: 'politicas_equipaje', campo: 'aerolinea_id' },
      { etiqueta: 'planes vendidos', modelo: 'prod_planes', campo: 'aerolineaId' },
    ],
    transform: (r) => ({ id: r.id, name: r.nombre, code: r.codigo_iata, type: r.tipo, website: r.web }),
    reverseTransform: async (d) => ({
      nombre: d.name || 'Sin nombre',
      codigo_iata: d.code,
      tipo: d.type === 'Nacional' ? 'Nacional' : (d.type === 'Ambos' ? 'Ambos' : 'Internacional'),
      web: d.website
    })
  },
  'suppliers': {
    model: 'proveedores', idField: 'id',
    buscarEn: ['nombre', 'email_contacto', 'telefono'],
    usos: [
      { etiqueta: 'servicios de venta', modelo: 'detalle_venta', campo: 'proveedor_id' },
      { etiqueta: 'paquetes', modelo: 'paquete_proveedor', campo: 'proveedor_id' },
    ],
    orden: { defecto: 'name', campos: { name: 'nombre', type: 'tipo', id: 'id' } },
    transform: (r) => ({
      id: r.id, numero: r.numero, name: r.nombre, type: r.tipo, email: r.email_contacto, phone: r.telefono, website: r.web,
      observations: r.observaciones || '',
      docTypeId: r.tipo_documento_id ?? null, docNumber: r.documento ?? null,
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
    })
  },
  'airports': {
    model: 'aeropuertos', idField: 'id',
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
    ],
    orden: { defecto: 'airlineName', campos: { airlineName: 'aerolineas.nombre', fareType: 'tipo_tarifa', id: 'id' } },
    transform: (r) => ({ id: r.id, airlineName: r.aerolineas?.nombre || null, fareType: r.tipo_tarifa, personalItem: r.articulo_personal, carryOn: r.equipaje_mano, checkedBag: r.equipaje_bodega, notes: r.notas }),
    reverseTransform: async (d) => {
      // NUNCA caer en la aerolínea 1. Era `let airlineId = 1`, así que un
      // nombre que no casaba atribuía la política de equipaje a la primera
      // aerolínea del catálogo, en silencio y para siempre.
      let airlineId = Number(d.airlineId) || null;
      if (!airlineId && d.airlineName) airlineId = await idPorNombre('aerolineas', d.airlineName, 'airlineName');
      if (!airlineId) {
        throw new BadRequestError(`No existe la aerolínea "${d.airlineName}" en el catálogo`);
      }
      return {
        aerolinea_id: airlineId,
        tipo_tarifa: d.fareType || 'N/A',
        articulo_personal: d.personalItem,
        equipaje_mano: d.carryOn,
        equipaje_bodega: d.checkedBag,
        notas: d.notes
      };
    }
  },
  'packages': {
    model: 'paquetes', idField: 'id',
    // `paquetes` es el único catálogo con borrado lógico.
    soloVigentes: { deleted_at: null },
    buscarEn: ['nombre', 'destino'],
    usos: [{ etiqueta: 'planes vendidos', modelo: 'prod_planes', campo: 'paqueteId' }],
    orden: { defecto: 'name', campos: { name: 'nombre', destination: 'destino', id: 'id' } },
    // Spec 060: filtrar la lista por proveedor — cualquier id vale (`libre`), no una lista cerrada como los demás
    // filtros. Desde 2026-11-27 el proveedor de uno por proveedor se guarda en `paquete_proveedor` aunque no tenga
    // documento; el del documento queda para los creados antes, que no lo guardaban.
    filtros: {
      supplierId: {
        libre: true, parse: Number,
        where: (id) => ({
          origen: 'supplier',
          OR: [{ paquete_proveedor: { some: { proveedor_id: id } } }, { documentos_proveedor: { proveedor_id: id } }],
        }),
      },
    },
    include: {
      paquete_hotel: true, paquete_tarifas: true, paquete_asistencia_medica: true,
      paquete_vuelo: { include: { aerolineas: true } }, paquete_proveedor: { include: { proveedores: true } },
      documentos_proveedor: { include: { proveedores: true } },
    },
    // El listado solo necesita lo que se ve en la tabla y en el selector.
    // El include completo son 5 relaciones = 6 viajes a la base por consulta;
    // el detalle entero se pide con GET /config/packages/:id al elegir uno.
    listSelect: {
      id: true, numero: true, nombre: true, destino: true, origen: true,
      paquete_hotel: { select: { noches: true } },
      paquete_tarifas: { select: { tarifa_adulto: true, tarifa_menor: true } },
      documentos_proveedor: { select: { proveedor_id: true, proveedores: { select: { nombre: true } } } },
      paquete_proveedor: { select: { proveedores: { select: { nombre: true } } } },
    },
    listTransform: (r) => ({
      id: r.id,
      numero: r.numero,
      name: r.nombre,
      destination: r.destino,
      origin: r.origen,
      supplierName: r.origen === 'supplier'
        ? (r.paquete_proveedor?.[0]?.proveedores?.nombre || r.documentos_proveedor?.proveedores?.nombre)
        : undefined,
      nights: r.paquete_hotel?.[0]?.noches || null,
      rates: r.paquete_tarifas?.[0]
        ? { adult: r.paquete_tarifas[0].tarifa_adulto, child: r.paquete_tarifas[0].tarifa_menor }
        : undefined
    }),
    transform: (r) => ({
      id: r.id,
      name: r.nombre,
      destination: r.destino,
      nights: r.paquete_hotel?.[0]?.noches || null,
      origin: r.origen,
      documentId: r.documentos_proveedor?.id,
      // El proveedor de uno por proveedor: el guardado, o el de su documento si se creó antes de guardarlo (2026-11-27).
      ...(r.origen === 'supplier' ? {
        supplierId: r.paquete_proveedor?.[0]?.proveedor_id ?? r.documentos_proveedor?.proveedor_id,
        supplierName: r.paquete_proveedor?.[0]?.proveedores?.nombre || r.documentos_proveedor?.proveedores?.nombre,
      } : {}),
      // `Por proveedor` (spec 060): sin secciones de detalle, solo el documento.
      document: r.documentos_proveedor ? {
        id: r.documentos_proveedor.id,
        name: r.documentos_proveedor.nombre,
        url: r.documentos_proveedor.archivo,
        supplierId: r.documentos_proveedor.proveedor_id,
        supplierName: r.documentos_proveedor.proveedores?.nombre,
      } : undefined,
      includedServices: r.servicios_incluidos,
      notIncluded: r.no_incluido,
      // El proveedor sale aunque no haya hotel: un paquete por proveedor no tiene hotel y el asistente lo precarga
      // desde aquí (`PlanForm.tsx::handleSelectPackage`); en ese caso es el proveedor de su documento (spec 060).
      accommodation: r.paquete_hotel?.[0] ? {
        hotel: r.paquete_hotel[0].hotel_nombre,
        supplier: r.paquete_proveedor?.[0]?.proveedores?.nombre,
        hotelType: r.paquete_hotel[0].tipo_hotel,
        mealPlan: r.paquete_hotel[0].regimen,
      } : (() => {
        const proveedor = r.paquete_proveedor?.[0]?.proveedores?.nombre || r.documentos_proveedor?.proveedores?.nombre;
        return proveedor ? { supplier: proveedor } : undefined;
      })(),
      flight: r.paquete_vuelo?.[0] ? {
        airline: r.paquete_vuelo[0].aerolineas?.nombre,
        route: r.paquete_vuelo[0].trayectos ? (typeof r.paquete_vuelo[0].trayectos === 'string' ? JSON.parse(r.paquete_vuelo[0].trayectos).route : r.paquete_vuelo[0].trayectos.route) : null,
        legs: r.paquete_vuelo[0].trayectos ? (typeof r.paquete_vuelo[0].trayectos === 'string' ? JSON.parse(r.paquete_vuelo[0].trayectos).legs : r.paquete_vuelo[0].trayectos.legs) : [],
        returnLeg: r.paquete_vuelo[0].trayectos ? (typeof r.paquete_vuelo[0].trayectos === 'string' ? JSON.parse(r.paquete_vuelo[0].trayectos).returnLeg : r.paquete_vuelo[0].trayectos.returnLeg) : null,
        baggagePlan: r.paquete_vuelo[0].plan_equipaje,
        transportType: r.paquete_vuelo[0].tipo_transporte
      } : undefined,
      // "Por proveedor" usa el mismo bloque financiero que una línea de venta real (spec 060); "Propio"
      // sigue con la tarifa por persona de siempre.
      rates: r.paquete_tarifas?.[0] ? (r.origen === 'supplier' ? {
        supplierCost: r.paquete_tarifas[0].costo_proveedor || 0,
        ta: r.paquete_tarifas[0].ta || 0,
        incluyeIva: r.paquete_tarifas[0].incluye_iva,
      } : {
        adult: r.paquete_tarifas[0].tarifa_adulto,
        child: r.paquete_tarifas[0].tarifa_menor,
      }) : undefined,
      medicalAssistance: r.paquete_asistencia_medica ? {
        amountUsd: r.paquete_asistencia_medica.cobertura_usd,
        coverageDays: r.paquete_asistencia_medica.dias_cobertura
      } : undefined
    }),
    reverseTransform: async (d, actorId) => {
      // El documento es opcional (spec 060): se puede crear el paquete primero y subirlo después.
      const esPorProveedor = d.origin === 'supplier';
      const airlineId = d.flight?.airline ? await idPorNombre('aerolineas', d.flight.airline, 'flight.airline') : null;
      const supplierId = d.accommodation?.supplier
        ? await idPorNombre('proveedores', d.accommodation.supplier, 'accommodation.supplier')
        : null;
      // Uno por proveedor guarda su proveedor aunque no tenga documento (2026-11-27): antes salía solo del documento y,
      // sin él, el elegido se perdía. Con documento manda el del documento, para que los dos no puedan diferir; uno de
      // otra agencia no se ve (RLS) y la clave ajena lo rechaza al crear (400), como antes.
      let packageSupplierId = null;
      if (esPorProveedor) {
        const doc = d.documentId
          ? await prisma.documentos_proveedor.findFirst({ where: { id: Number(d.documentId), deleted_at: null }, select: { proveedor_id: true } })
          : null;
        if (doc) packageSupplierId = doc.proveedor_id;
        else if (d.supplierId) packageSupplierId = await findAgencySupplier(d.supplierId);
      }

      return {
        nombre: d.name || 'Sin nombre',
        destino: d.destination || 'N/A',
        // "Por proveedor" no llena el resto de secciones: su información vive en el documento (spec 060).
        origen: esPorProveedor ? 'supplier' : 'own',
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
            tipo_hotel: d.accommodation.hotelType || 'hotel',
            regimen: d.accommodation.mealPlan || 'solo_desayuno'
          }]
        } : undefined,
        paquete_vuelo: (!esPorProveedor && d.flight) ? {
          create: [{
            aerolinea_id: airlineId,
            modo_vuelo: d.flight.flightMode || 'round_trip',
            trayectos: { route: d.flight.route, legs: d.flight.legs, returnLeg: d.flight.returnLeg },
            plan_equipaje: d.flight.baggagePlan,
            tipo_transporte: d.flight.transportType || 'Aereo'
          }]
        } : undefined,
        // El bloque financiero se llena a mano siempre, sin importar el origen — pero "Por proveedor"
        // usa el de una venta real (costo, ganancia, IVA) en vez de la tarifa por persona (spec 060).
        paquete_tarifas: d.rates ? {
          // `Number`: el controlador pasa el cuerpo sin la conversión del esquema, que ya comprobó que son números.
          create: [esPorProveedor ? {
            costo_proveedor: Number(d.rates.supplierCost) || 0,
            ta: Number(d.rates.ta) || 0,
            incluye_iva: d.rates.incluyeIva !== false,
          } : {
            tarifa_adulto: Number(d.rates.adult) || 0,
            tarifa_menor: Number(d.rates.child) || 0,
          }]
        } : undefined,
        paquete_asistencia_medica: (!esPorProveedor && d.medicalAssistance?.amountUsd) ? {
          create: { cobertura_usd: d.medicalAssistance.amountUsd, dias_cobertura: d.medicalAssistance.coverageDays || 0 }
        } : undefined,
        paquete_proveedor: (esPorProveedor ? packageSupplierId : supplierId) ? {
          create: [{ proveedor_id: esPorProveedor ? packageSupplierId : supplierId }]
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
      // Un filtro con `where` arma su condición (una relación de varias filas, un OR…). Va en `AND` para no pisar el
      // `OR` de la búsqueda de abajo.
      if (filtro.where) {
        where.AND = [...(where.AND || []), filtro.where(procesado)];
        continue;
      }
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

    let createData;
    if (config.reverseTransform) {
      createData = await config.reverseTransform(data, actorId);
    } else {
      createData = { ...data };
      delete createData.id;
    }

    const created = await prisma[config.model].create({ data: createData, include: config.include });

    return config.transform(created);
  }

  async updateItem(section, id, data) {
    const config = SECTION_MAP[section];
    if (!config) throw new NotFoundError('Sección no encontrada');

    let updateData;
    if (config.reverseTransform) {
      updateData = await config.reverseTransform(data);
    } else {
      updateData = { ...data };
      delete updateData.id;
    }

    const updated = await prisma.transaccion(async (tx) => {
      // En paquetes se limpian las relaciones viejas antes de escribir las nuevas; si la escritura
      // falla, la transacción deja el paquete como estaba.
      if (config.reverseTransform && section === 'packages') {
        await this._assertPackageOriginKept(tx, id, updateData.origen);
        await this._borrarRelacionesDePaquete(tx, id);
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

    await prisma.transaccion(async (tx) => {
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
          `No se puede eliminar: lo usan ${enUso.join(', ')}. Si ya no se usa, márcalo como inactivo.`,
          'IN_USE',
        );
      }
      if (section === 'packages') await this._borrarRelacionesDePaquete(tx, id);
      await tx[config.model].delete({
        where: { [config.idField]: Number(id) }
      });
    });
    return true;
  }

  /**
   * El origen de un paquete ya vendido no cambia (spec 060): sus ventas se armaron con el formulario de ese
   * origen. Uno sin ventas puede cambiar, y `_borrarRelacionesDePaquete` descarta las secciones del anterior.
   */
  async _assertPackageOriginKept(tx, id, newOrigin) {
    const current = await tx.paquetes.findFirst({ where: { id: Number(id) }, select: { origen: true } });
    if (!current || current.origen === newOrigin) return;
    const sold = await tx.prod_planes.count({ where: { paqueteId: Number(id) } });
    if (sold > 0) {
      throw new ConflictError('No se puede cambiar el origen de un paquete que ya se vendió: crea uno nuevo.', 'PACKAGE_ORIGIN_LOCKED');
    }
  }

  async _borrarRelacionesDePaquete(tx, id) {
    const where = { paquete_id: Number(id) };
    await tx.paquete_hotel.deleteMany({ where });
    await tx.paquete_vuelo.deleteMany({ where });
    await tx.paquete_tarifas.deleteMany({ where });
    await tx.paquete_asistencia_medica.deleteMany({ where });
    await tx.paquete_proveedor.deleteMany({ where });
  }

  /**
   * Documentos de un proveedor (spec 060): la cotización/tarifario que sube la agencia, reutilizable
   * entre varios paquetes "Por proveedor". No viven como un catálogo propio de `SECTION_MAP` porque se
   * usan siempre dentro del formulario de Paquetes, nunca en su propia pantalla.
   */

  async documentosDeProveedor(supplierId) {
    const proveedorId = await findAgencySupplier(supplierId);
    const docs = await prisma.documentos_proveedor.findMany({
      where: { proveedor_id: proveedorId, deleted_at: null },
      orderBy: { creado_at: 'desc' },
    });
    return docs.map(d => ({
      id: d.id, name: d.nombre, originalName: d.nombre_original,
      url: d.archivo, mimeType: d.tipo_mime, createdAt: d.creado_at.toISOString(),
    }));
  }

  async subirDocumentoProveedor({ supplierId, nombre, file }, actorId) {
    const proveedorId = await findAgencySupplier(supplierId);

    const nombreArchivo = nombreUnico(file);
    await almacenamiento.subir('adjuntos', nombreArchivo, file.buffer, file.mimetype);
    try {
      const doc = await prisma.documentos_proveedor.create({
        data: {
          proveedor_id: proveedorId,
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

  /** Borrado lógico (como `paquetes`), bloqueado mientras algún paquete lo tenga asignado. */
  async borrarDocumentoProveedor(id) {
    return prisma.transaccion(async (tx) => {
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
    });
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
