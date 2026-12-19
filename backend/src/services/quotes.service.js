const { quoteEmailHtml } = require('../utils/emailTemplates');
const { splitLegacyItem } = require('../utils/fechas');
const { randomUUID: uuidv4 } = require('crypto');
const prisma = require('../config/db');
const { AppError, BadRequestError, ForbiddenError, NotFoundError } = require('../errors/AppError');
const almacenamiento = require('../utils/almacenamiento');
const { imagenUtilizable } = require('./voucher/template');
const { datosFinancieros } = require('./saleTotals');
const { soloLasSuyas, cotizacionVisible } = require('./quotesAlcance');
const clientsService = require('./clients.service');
const productValidation = require('./productValidation');
const { resumenDe } = require('../catalog/resumenProducto');
const { CATALOG, SLUGS } = require('../catalog/products');
const { buildMeta } = require('../utils/paginationHelper');
const { fechaEnColombia, storedDay, momentFields } = require('../utils/fechas');
const { quoteListWhere } = require('./quotes/listWhere');

const ESTADOS_CERRADOS = ['aceptada', 'rechazada'];

// Spec 021: fotos de un servicio cotizado, para que el cliente vea cómo es.
const BUCKET_IMAGENES = 'cotizacion-imagenes';
const MAX_IMAGENES_POR_LINEA = 5;
const EXT_IMAGEN = { 'image/png': 'png', 'image/jpeg': 'jpg' };
// Cuánto dura la URL firmada que ve el navegador al abrir la cotización — igual de corta que
// la del PDF (`urlDeDescarga`); se vuelve a pedir cada vez que se abre.
const IMAGEN_SEGUNDOS = 300;

/** `null` si no se mandó cliente (una cotización no es una venta: no es obligatorio); si se mandó uno, comprueba que exista. */
async function idDeClienteExistente(clientId) {
  if (clientId === undefined || clientId === null || String(clientId).trim() === '') return null;
  const cliente = await prisma.clientes.findFirst({ where: { id: Number(clientId), deleted_at: null }, select: { id: true } });
  if (!cliente) throw new BadRequestError('El cliente no existe');
  return cliente.id;
}

/**
 * Las líneas de un cuerpo de cotización, una por cada producto de cada categoría —
 * el mismo cuerpo que una venta, agrupado por `ticketData`/`hotelData`/... (spec 007).
 * `detalle` es el objeto completo (`TicketData`/`HotelData`...); `descripcion` se
 * deriva de él, nunca se escribe a mano.
 */
/**
 * Las fotos de una línea solo las escriben `addLineImage`/`removeLineImage` (spec 021). Al guardar la
 * cotización entera, el formulario devuelve las que recibió de `getQuoteById`, que son URLs firmadas
 * de 5 minutos: guardarlas tal cual rompía las fotos al vencer (spec 023 T5). Se vuelve cada una a su
 * ruta y solo se conservan las que ya eran de esta cotización (`guardadas`); lo demás se descarta.
 */
function imagenesConocidas(images, guardadas) {
  if (!Array.isArray(images)) return [];
  const rutas = images.map((img) => {
    if (guardadas.has(img)) return img;
    let camino;
    try { camino = decodeURIComponent(new URL(img).pathname); } catch { return null; }
    return [...guardadas].find(r => camino.endsWith(`/${r}`)) || null;
  });
  return [...new Set(rutas.filter(Boolean))].slice(0, MAX_IMAGENES_POR_LINEA);
}

function lineasDe(body, guardadas = new Set()) {
  const lineas = [];
  // Orden estable y explícito (ajuste 2026-11-28): se reescriben todas en cada guardado
  // (`createMany`), y el `creado_at` por defecto podría empatar entre ellas al quedar en el mismo
  // lote. Un contador propio garantiza que, al leerlas de vuelta por `creado_at` (orden ascendente,
  // igual que siempre), queden en el mismo orden en que se mandaron — lo necesita
  // `services/quotes/template.js` para que `linkedToPlanIndex` (la posición del paquete al que un
  // servicio adicional quedó enlazado en el formulario) siga apuntando al paquete correcto.
  const base = Date.now();
  let i = 0;
  for (const slug of SLUGS) {
    const clave = CATALOG[slug].responseKey;
    for (const item of body[clave] || []) {
      const { ta, costo_proveedor, iva, incluye_iva } = datosFinancieros(item);
      const { images, ...resto } = item;
      const imagenes = imagenesConocidas(images, guardadas);
      lineas.push({
        id: uuidv4(),
        categoria: slug,
        descripcion: resumenDe(slug, item),
        detalle: imagenes.length ? { ...resto, images: imagenes } : resto,
        costo_proveedor,
        ta,
        iva,
        incluye_iva,
        creado_at: new Date(base + i++),
      });
    }
  }
  return lineas;
}

/** Las cuatro cifras de la cotización, suma de sus líneas (no se guardan en la cabecera). */
function totalesDe(lineas) {
  return lineas.reduce((acc, l) => ({
    costoProveedor: acc.costoProveedor + Number(l.costo_proveedor),
    ta: acc.ta + Number(l.ta),
    iva: acc.iva + Number(l.iva),
    total: acc.total + Number(l.costo_proveedor) + Number(l.ta) + Number(l.iva),
  }), { costoProveedor: 0, ta: 0, iva: 0, total: 0 });
}

/**
 * `vencida` no es una columna: se compara `fecha_vencimiento` con hoy en Bogotá al leer,
 * igual que `critico` en vuelos (spec 004). Una cerrada (aceptada/rechazada) no vence. Es un día sin hora, guardado a
 * medianoche UTC: su día se lee con `storedDay`; con `fechaEnColombia` daba el anterior y la cotización salía vencida
 * en su último día válido (spec 048).
 */
function estadoEfectivo(cotizacion) {
  if (cotizacion.estado === 'enviada' && cotizacion.fecha_vencimiento) {
    if (storedDay(cotizacion.fecha_vencimiento) < fechaEnColombia(new Date())) return 'vencida';
  }
  return cotizacion.estado;
}

function mapCotizacion(cotizacion, lineas) {
  return {
    id: cotizacion.id,
    numero: cotizacion.numero,
    name: cotizacion.nombre,
    clientId: cotizacion.cliente_id,
    clientName: cotizacion.clientes
      ? `${cotizacion.clientes.personas.nombres} ${cotizacion.clientes.personas.apellidos}`
      : undefined,
    clientEmail: cotizacion.clientes?.personas?.email || undefined,
    asesorId: cotizacion.usuario_id,
    estado: estadoEfectivo(cotizacion),
    fechaVencimiento: storedDay(cotizacion.fecha_vencimiento),
    observations: cotizacion.observaciones,
    ventaId: cotizacion.venta_id,
    ...momentFields('creadoAt', cotizacion.creado_at),
    lines: lineas.map(l => ({
      id: l.id,
      categoria: l.categoria,
      descripcion: l.descripcion,
      // El detalle completo (el mismo `TicketData`/`HotelData`... del asistente), para
      // reabrir el mismo formulario al editar. Nulo en líneas de antes de este cambio.
      // Spec 048: una cotización guardada antes trae los momentos en un solo campo; se parten en día + hora.
      detalle: splitLegacyItem(l.detalle),
      costoProveedor: Number(l.costo_proveedor),
      ta: Number(l.ta),
      iva: Number(l.iva),
      precio: Number(l.costo_proveedor) + Number(l.ta) + Number(l.iva),
    })),
    totals: totalesDe(lineas),
  };
}

/**
 * Las rutas guardadas en `detalle.images` de cada línea, convertidas a URLs firmadas de corta
 * duración — igual que ya se hace con el PDF. Nunca se manda al navegador la ruta cruda del
 * bucket. Muta `lines` en el sitio; se usa después de `mapCotizacion`, nunca antes (el PDF
 * necesita las rutas crudas para descargar los bytes, no una URL que expira).
 */
async function resolverImagenesDeLineas(lines) {
  for (const l of lines) {
    const rutas = l.detalle?.images;
    if (!Array.isArray(rutas) || !rutas.length) continue;
    l.detalle = {
      ...l.detalle,
      images: await Promise.all(rutas.map(r => almacenamiento.firmar(BUCKET_IMAGENES, r, IMAGEN_SEGUNDOS))),
    };
  }
}


class QuotesService {
  async listQuotes({ pagination, search, status, expiresFrom, expiresTo, alcance = {} }) {
    const { page, perPage, skip } = pagination;
    const where = quoteListWhere({
      search, status, expiresFrom, expiresTo,
      ownerId: soloLasSuyas(alcance) ? alcance.user.id : null,
    });
    const [total, filas] = await Promise.all([
      prisma.cotizaciones.count({ where }),
      prisma.cotizaciones.findMany({
        where,
        orderBy: { creado_at: 'desc' },
        skip,
        take: perPage,
        include: { clientes: { include: { personas: true } }, detalle_cotizacion: true },
      }),
    ]);
    return { data: filas.map(f => mapCotizacion(f, f.detalle_cotizacion)), meta: buildMeta(total, page, perPage) };
  }

  /**
   * `resolverImagenes` en `false` solo lo usa el PDF (`services/quotes/index.js`): necesita la
   * ruta cruda de cada imagen para descargar sus bytes con el service role, no una URL firmada
   * que de todos modos tendría que volver a bajar por HTTP.
   */
  async getQuoteById(id, alcance = {}, { resolverImagenes = true } = {}) {
    const visible = await cotizacionVisible(id, alcance);
    const [cotizacion, lineas] = await Promise.all([
      prisma.cotizaciones.findFirst({ where: { id: visible.id }, include: { clientes: { include: { personas: true } } } }),
      prisma.detalle_cotizacion.findMany({ where: { cotizacion_id: visible.id }, orderBy: { creado_at: 'asc' } }),
    ]);
    const mapeada = mapCotizacion(cotizacion, lineas);
    if (resolverImagenes) await resolverImagenesDeLineas(mapeada.lines);
    return mapeada;
  }

  async createQuote(body, alcance = {}) {
    const { clientId, asesorId, name, fechaVencimiento, observations } = body;

    // Mismo resguardo que `createSale`: sin asesor explícito, `usuario_id` cae en
    // quien crea; suplantando, ese id es del superadministrador, de otra agencia.
    const asesorPedido = asesorId === undefined || asesorId === null ? null : Number(asesorId);
    if (soloLasSuyas(alcance) && asesorPedido !== null && asesorPedido !== alcance.user.id) {
      throw new ForbiddenError('No puede crear una cotización a nombre de otro asesor');
    }
    if (asesorPedido === null && alcance.suplantando) {
      throw new BadRequestError('Elige un asesor: quien suplanta no puede quedar como el asesor de la cotización');
    }
    const usuarioId = asesorPedido ?? alcance.user.id;

    // Sin cliente fijo (spec 007): una cotización no es una venta, así que nada aquí
    // es obligatorio, ni siquiera el cliente. Si se manda uno, tiene que existir.
    const clienteId = await idDeClienteExistente(clientId);

    // Misma validación que una venta, salvo la reserva del titular (no existe
    // todavía mientras se cotiza): aeropuertos y planes de equipaje de los tiquetes,
    // y el documento de cada persona (productValidation.js, compartido).
    const catalogos = await productValidation.precargarCatalogos(body);
    productValidation.validarTiquetes(body.ticketData || [], catalogos, { exigirReserva: false });
    productValidation.validarPersonas(body, catalogos);

    const lineas = lineasDe(body);
    if (!lineas.length) throw new BadRequestError('La cotización necesita al menos un servicio');

    const creada = await prisma.transaccion(async (tx) => {
      const cotizacion = await tx.cotizaciones.create({
        data: {
          cliente_id: clienteId,
          usuario_id: usuarioId,
          nombre: name || null,
          fecha_vencimiento: fechaVencimiento ? new Date(fechaVencimiento) : null,
          observaciones: observations || null,
        },
      });
      await tx.detalle_cotizacion.createMany({
        data: lineas.map(l => ({ ...l, cotizacion_id: cotizacion.id })),
      });
      return cotizacion;
    });

    return this.getQuoteById(creada.id, alcance);
  }

  async updateQuote(id, body, alcance = {}) {
    const cotizacion = await cotizacionVisible(id, alcance, { paraEscribir: true });
    if (ESTADOS_CERRADOS.includes(cotizacion.estado)) {
      throw new BadRequestError('No se puede editar una cotización aceptada o rechazada');
    }
    const { clientId, name, fechaVencimiento, observations } = body;
    const clienteId = clientId !== undefined ? await idDeClienteExistente(clientId) : undefined;

    const catalogos = await productValidation.precargarCatalogos(body);
    productValidation.validarTiquetes(body.ticketData || [], catalogos, { exigirReserva: false });
    productValidation.validarPersonas(body, catalogos);

    const actuales = await prisma.detalle_cotizacion.findMany({
      where: { cotizacion_id: cotizacion.id }, select: { detalle: true },
    });
    const guardadas = new Set(actuales.flatMap(l => (Array.isArray(l.detalle?.images) ? l.detalle.images : [])));
    const lineas = lineasDe(body, guardadas);
    if (!lineas.length) throw new BadRequestError('La cotización necesita al menos un servicio');

    await prisma.transaccion(async (tx) => {
      await tx.cotizaciones.update({
        where: { id: cotizacion.id },
        data: {
          ...(clientId !== undefined ? { cliente_id: clienteId } : {}),
          nombre: name || null,
          fecha_vencimiento: fechaVencimiento ? new Date(fechaVencimiento) : null,
          observaciones: observations || null,
        },
      });
      // Se reescribe entera: más simple que un diff línea a línea, y consistente con
      // que una cotización en borrador/enviada se reemplaza por completo (plan.md).
      await tx.detalle_cotizacion.deleteMany({ where: { cotizacion_id: cotizacion.id } });
      await tx.detalle_cotizacion.createMany({
        data: lineas.map(l => ({ ...l, cotizacion_id: cotizacion.id })),
      });
    });

    // Las fotos que ya no están en ninguna línea (se quitó el servicio o la foto) salen del bucket,
    // después de confirmar la escritura. Cada cotización tiene sus propios archivos (también las
    // duplicadas, ver `duplicateQuote`), así que no se borra nada que use otra.
    const quedan = new Set(lineas.flatMap(l => l.detalle.images || []));
    const sobrantes = [...guardadas].filter(r => !quedan.has(r));
    if (sobrantes.length) {
      await almacenamiento.borrar(BUCKET_IMAGENES, sobrantes)
        .catch(err => console.warn('[QUOTE_IMAGE_DELETE_FAILED]', err.message));
    }

    return this.getQuoteById(cotizacion.id, alcance);
  }

  async deleteQuote(id, alcance = {}) {
    const cotizacion = await cotizacionVisible(id, alcance, { paraEscribir: true });
    // Aceptada o rechazada no se borra: una aceptada puede ya tener venta. El estado va en el
    // mismo UPDATE, no en una lectura previa, para que aceptarla a la vez no se cuele entre los dos.
    const cerrada = new BadRequestError('No se puede borrar una cotización aceptada o rechazada');
    if (ESTADOS_CERRADOS.includes(cotizacion.estado)) throw cerrada;
    const { count } = await prisma.cotizaciones.updateMany({
      where: { id: cotizacion.id, deleted_at: null, estado: { notIn: ESTADOS_CERRADOS } },
      data: { deleted_at: new Date() },
    });
    if (count === 0) throw cerrada;
  }

  async duplicateQuote(id, alcance = {}) {
    const original = await cotizacionVisible(id, alcance);
    const lineas = await prisma.detalle_cotizacion.findMany({ where: { cotizacion_id: original.id } });
    // Cada línea nueva nace sin fotos; las suyas, copiadas, se le ponen después de la transacción.
    const nuevas = lineas.map((l) => {
      const { images, ...detalle } = l.detalle || {};
      return { id: uuidv4(), original: l, detalle };
    });

    // Misma cantidad de días de validez que tenía el original, contados desde hoy;
    // si no tenía fecha de vencimiento, la copia tampoco.
    let fechaVencimiento = null;
    if (original.fecha_vencimiento) {
      const dias = Math.round((original.fecha_vencimiento.getTime() - original.creado_at.getTime()) / 86400000);
      // Contados desde hoy en Bogotá y guardados como el resto de los días: a medianoche UTC (spec 048).
      fechaVencimiento = new Date(new Date(fechaEnColombia(new Date())).getTime() + dias * 86400000);
    }

    const copia = await prisma.transaccion(async (tx) => {
      const cotizacion = await tx.cotizaciones.create({
        data: {
          cliente_id: original.cliente_id,
          usuario_id: original.usuario_id,
          nombre: original.nombre,
          fecha_vencimiento: fechaVencimiento,
          observaciones: original.observaciones,
        },
      });
      if (lineas.length) {
        await tx.detalle_cotizacion.createMany({
          data: nuevas.map(({ id: lineaId, original: l, detalle }) => ({
            id: lineaId, cotizacion_id: cotizacion.id, categoria: l.categoria, descripcion: l.descripcion,
            detalle, costo_proveedor: l.costo_proveedor, ta: l.ta, iva: l.iva,
          })),
        });
      }
      return cotizacion;
    });

    // Las fotos se copian en el bucket (spec 023): si la copia compartiera los archivos del
    // original, borrar una foto en una rompería la otra. Si una copia falla, esa línea queda sin
    // fotos y se borran las que alcanzaron a copiarse; la cotización duplicada sigue valiendo.
    for (const { id: lineaId, original, detalle } of nuevas) {
      const imagenes = Array.isArray(original.detalle?.images) ? original.detalle.images : [];
      if (!imagenes.length) continue;
      const copiadas = [];
      try {
        for (const desde of imagenes) {
          const hacia = `${copia.id}/${lineaId}/${uuidv4()}.${desde.split('.').pop()}`;
          await almacenamiento.copiar(BUCKET_IMAGENES, desde, hacia);
          copiadas.push(hacia);
        }
        await prisma.detalle_cotizacion.update({ where: { id: lineaId }, data: { detalle: { ...detalle, images: copiadas } } });
      } catch (err) {
        console.warn('[QUOTE_IMAGE_COPY_FAILED]', err.message);
        await almacenamiento.borrar(BUCKET_IMAGENES, copiadas).catch(() => {});
      }
    }

    return this.getQuoteById(copia.id, alcance);
  }

  /**
   * Marca la cotización como enviada. Si `viaEmail` (lo elige el asesor al hacer clic en
   * "Enviar": por correo o por otro medio — spec 007 original solo cambiaba el estado, sin opción),
   * además le manda el PDF al cliente por correo, antes del cambio de estado: si el correo falla,
   * la cotización se queda en su estado real en vez de decir "enviada" sin serlo.
   */
  async sendQuote(id, alcance = {}, { viaEmail = false } = {}) {
    const cotizacion = await cotizacionVisible(id, alcance, { paraEscribir: true });
    if (ESTADOS_CERRADOS.includes(cotizacion.estado)) {
      throw new BadRequestError('No se puede enviar una cotización aceptada o rechazada');
    }

    if (!viaEmail) {
      await prisma.cotizaciones.update({ where: { id: cotizacion.id }, data: { estado: 'enviada' } });
      return this.getQuoteById(cotizacion.id, alcance);
    }

    const completa = await this.getQuoteById(cotizacion.id, alcance);
    if (!completa.clientEmail) {
      throw new BadRequestError('El cliente no tiene correo registrado: regístralo para enviarle la cotización');
    }

    // Requires adentro de la función: `services/quotes/index.js` (el PDF) ya importa este archivo
    // para el envío, así que importarlo arriba del todo crearía un ciclo.
    const { obtenerPdf } = require('./quotes');
    const emailService = require('../utils/emailService');
    const almacenamiento = require('../utils/almacenamiento');

    const { nombre, buffer } = await obtenerPdf(cotizacion.id, alcance);
    const pdf = buffer || await almacenamiento.leer('quotes', nombre);
    const { nombre: agencia } = await emailService.marcaDeCorreo();
    const numero = completa.numero ?? completa.id;
    const attachments = [{ filename: `Cotizacion-${numero}.pdf`, content: pdf }];

    // Spec 060: un paquete "Por proveedor" manda su documento aparte, junto al PDF — nunca fusionado.
    const paqueteIds = completa.lines
      .filter(l => l.categoria === 'plan' && l.detalle?.packageId)
      .map(l => Number(l.detalle.packageId));
    if (paqueteIds.length) {
      const paquetes = await prisma.paquetes.findMany({
        where: { id: { in: paqueteIds }, origen: 'supplier' },
        include: { documentos_proveedor: true },
      });
      for (const p of paquetes) {
        const doc = p.documentos_proveedor;
        if (!doc) continue;
        const archivo = await almacenamiento.leer('adjuntos', doc.archivo.split('/').pop());
        if (archivo) attachments.push({ filename: doc.nombre_original, content: archivo });
      }
    }

    const envio = await emailService.sendEmail({
      to: completa.clientEmail,
      subject: `${agencia} · Tu cotización #${numero}`,
      html: quoteEmailHtml({ agency: agencia, clientName: completa.clientName }),
      attachments,
    });
    if (!envio.success) throw new AppError('No se pudo enviar el correo al cliente: vuelve a intentarlo', 502, 'EMAIL_SEND_FAILED');

    await prisma.cotizaciones.update({ where: { id: cotizacion.id }, data: { estado: 'enviada' } });
    return this.getQuoteById(cotizacion.id, alcance);
  }

  async respondQuote(id, { accepted }, alcance = {}) {
    const cotizacion = await cotizacionVisible(id, alcance, { paraEscribir: true });
    if (cotizacion.estado !== 'enviada') {
      throw new BadRequestError('Solo se puede responder una cotización enviada');
    }
    await prisma.cotizaciones.update({ where: { id: cotizacion.id }, data: { estado: accepted ? 'aceptada' : 'rechazada' } });
    return this.getQuoteById(cotizacion.id, alcance);
  }

  /**
   * No escribe la venta: agrupa las líneas por categoría y devuelve el detalle
   * completo de cada una, listo para precargar el borrador del asistente —el mismo
   * objeto que ya validó al guardar la cotización, sin volver a escribirlo.
   */
  async convertToSale(id, alcance = {}) {
    const cotizacion = await cotizacionVisible(id, alcance, { paraEscribir: true });
    if (cotizacion.estado !== 'aceptada') {
      throw new BadRequestError('Solo se puede convertir en venta una cotización aceptada');
    }
    if (cotizacion.venta_id) {
      throw new BadRequestError('Esta cotización ya fue convertida en una venta');
    }
    const [cliente, lineas] = await Promise.all([
      cotizacion.cliente_id ? clientsService.getClientById(cotizacion.cliente_id) : null,
      prisma.detalle_cotizacion.findMany({ where: { cotizacion_id: cotizacion.id }, orderBy: { creado_at: 'asc' } }),
    ]);
    const products = {};
    for (const l of lineas) {
      if (!l.detalle) continue; // Líneas de antes de este cambio: sin detalle, no hay nada que precargar.
      (products[l.categoria] ??= []).push(splitLegacyItem(l.detalle));
    }
    // Un paquete "Por proveedor" sigue a mano al convertir en venta (spec 060, decisión del usuario): no se
    // le baja ningún tipo por adelantado, el formulario pide lo mismo que a un paquete "Propio".
    return { quoteId: cotizacion.id, clientId: cotizacion.cliente_id, client: cliente, products };
  }

  /**
   * Cuáles líneas de plan de una cotización son de un paquete "Por proveedor" del catálogo (tenga o
   * no documento, es opcional) y el documento de las que sí tienen — por id de paquete (spec 060,
   * ajuste 2026-11-28). El PDF lo necesita para mostrar la imagen y para no decirle "2 adultos" a un
   * paquete que nunca pidió esos campos; se busca fresco aquí porque la línea guardada solo trae
   * `packageId`, nunca el origen ni el documento precargados.
   */
  async documentosDePaquetes(planes) {
    const ids = [...new Set((planes || []).map(p => Number(p.packageId)).filter(n => Number.isInteger(n) && n > 0))];
    if (!ids.length) return { porProveedorIds: new Set(), documentos: new Map() };
    const paquetes = await prisma.paquetes.findMany({
      where: { id: { in: ids }, origen: 'supplier' },
      select: { id: true, documentos_proveedor: { select: { nombre: true, archivo: true } } },
    });
    return {
      porProveedorIds: new Set(paquetes.map(p => p.id)),
      documentos: new Map(paquetes.filter(p => p.documentos_proveedor).map(p => [p.id, p.documentos_proveedor])),
    };
  }

  /** La línea, comprobando que de verdad sea de esta cotización (spec 021, mismo resguardo que un producto de venta). */
  async _lineaDeLaCotizacion(cotizacionId, lineId) {
    const linea = await prisma.detalle_cotizacion.findFirst({ where: { id: lineId, cotizacion_id: cotizacionId } });
    if (!linea) throw new NotFoundError('Servicio no encontrado en esta cotización');
    return linea;
  }

  /**
   * Sube una foto de un servicio cotizado (spec 021): primero el archivo al bucket, después la
   * ruta a `detalle.images` de la línea. Si falla escribir la línea, se borra el archivo recién
   * subido — no se queda un huérfano por un fallo a mitad de camino.
   */
  async addLineImage(id, lineId, fichero, alcance = {}) {
    const cotizacion = await cotizacionVisible(id, alcance, { paraEscribir: true });
    if (ESTADOS_CERRADOS.includes(cotizacion.estado)) {
      throw new BadRequestError('No se puede editar una cotización aceptada o rechazada');
    }
    const linea = await this._lineaDeLaCotizacion(cotizacion.id, lineId);
    if (!fichero?.buffer?.length) {
      throw new BadRequestError('No llegó ningún archivo', 'VALIDATION_ERROR', [{ field: 'image', message: 'Elige una imagen' }]);
    }
    const ext = EXT_IMAGEN[fichero.mimetype];
    if (!ext) throw new BadRequestError('La imagen tiene que ser PNG o JPG');
    // El tipo lo declara el navegador; una foto dañada tumbaría el servidor al generar el PDF.
    if (!imagenUtilizable(fichero.buffer)) {
      const mensaje = 'No se pudo leer la imagen. Vuelve a exportarla como PNG o JPG';
      throw new AppError(mensaje, 422, 'VALIDATION_ERROR', [{ field: 'image', message: mensaje }]);
    }

    const imagenes = Array.isArray(linea.detalle?.images) ? linea.detalle.images : [];
    if (imagenes.length >= MAX_IMAGENES_POR_LINEA) {
      throw new BadRequestError(`Esta línea ya tiene el máximo de ${MAX_IMAGENES_POR_LINEA} imágenes`);
    }

    const nombre = `${cotizacion.id}/${lineId}/${uuidv4()}.${ext}`;
    await almacenamiento.subir(BUCKET_IMAGENES, nombre, fichero.buffer, fichero.mimetype);
    try {
      await prisma.detalle_cotizacion.update({
        where: { id: lineId },
        data: { detalle: { ...(linea.detalle || {}), images: [...imagenes, nombre] } },
      });
    } catch (err) {
      await almacenamiento.borrar(BUCKET_IMAGENES, nombre).catch(() => {});
      throw err;
    }
    return this.getQuoteById(cotizacion.id, alcance);
  }

  /** Borra una foto de un servicio cotizado (spec 021). No fallar si el archivo ya no está en el bucket. */
  async removeLineImage(id, lineId, indice, alcance = {}) {
    const cotizacion = await cotizacionVisible(id, alcance, { paraEscribir: true });
    if (ESTADOS_CERRADOS.includes(cotizacion.estado)) {
      throw new BadRequestError('No se puede editar una cotización aceptada o rechazada');
    }
    const linea = await this._lineaDeLaCotizacion(cotizacion.id, lineId);
    const imagenes = Array.isArray(linea.detalle?.images) ? [...linea.detalle.images] : [];
    const i = Number(indice);
    if (!Number.isInteger(i) || i < 0 || i >= imagenes.length) {
      throw new BadRequestError('Esa imagen no existe');
    }
    const [quitada] = imagenes.splice(i, 1);
    await prisma.detalle_cotizacion.update({
      where: { id: lineId },
      data: { detalle: { ...(linea.detalle || {}), images: imagenes } },
    });
    await almacenamiento.borrar(BUCKET_IMAGENES, quitada)
      .catch(err => console.warn('[QUOTE_IMAGE_DELETE_FAILED]', err.message));
    return this.getQuoteById(cotizacion.id, alcance);
  }
}

module.exports = new QuotesService();
