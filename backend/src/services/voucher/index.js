const { voucherEmailHtml } = require('../../utils/emailTemplates');
const crypto = require('crypto');
const prisma = require('../../config/db');
const { empresaActual } = require('../../config/tenant');
const { AppError, BadRequestError, NotFoundError } = require('../../errors/AppError');
const almacenamiento = require('../../utils/almacenamiento');
const emailService = require('../../utils/emailService');
const { TEMPLATE_VERSION, generar, soloUtilizable, saleNumber, voucherFileName } = require('./template');
const { ticketsOf } = require('./sections');
const VENTA_DE_EJEMPLO = require('./ventaDeEjemplo');
const { isSendable, storedFileName } = require('../../utils/supplierDocument');

/**
 * Generar, guardar y entregar el voucher de una venta (spec 011).
 *
 * Caché por contenido: la huella resume todo lo que entra en el PDF (venta, configuración de la agencia, logo,
 * versión de la plantilla). Si ya hay un PDF con esa huella en `vouchers/<empresa>/<venta>/`, se reutiliza; si
 * algo cambió (un abono, otro logo, otros términos), se genera otro. Los envíos quedan en `vouchers_venta`, y
 * solo si el correo salió.
 */

const DESCARGA_SEGUNDOS = 300;
// Tope de un correo de voucher con archivos aparte (specs 060 y 062). Resend limita el correo a 40 MB con los
// adjuntos ya codificados en Base64, que ocupan 4/3 de su tamaño; se deja 1 MB para el cuerpo y las cabeceras.
const MAX_EMAIL_ENCODED_BYTES = 39 * 1024 * 1024;
const base64Size = (bytes) => Math.ceil(bytes / 3) * 4;

async function empresaYConfig(borrador = {}) {
  const e = await prisma.empresas.findFirst({ where: { id: empresaActual(), deleted_at: null } });
  if (!e) throw new NotFoundError('Empresa no encontrada');
  const valor = (campo, columna) => (campo in borrador ? borrador[campo] : e[columna]);
  const terminos = 'voucherTerminos' in borrador ? borrador.voucherTerminos : e.voucher_terminos;
  return {
    config: {
      nombre: valor('nombreComercial', 'nombre_comercial') || e.nombre,
      nit: valor('nit', 'nit'),
      direccion: valor('direccion', 'direccion'),
      telefono: valor('telefono', 'telefono'),
      emailContacto: valor('emailContacto', 'email_contacto'),
      sitioWeb: valor('sitioWeb', 'sitio_web'),
      colores: {
        primario: valor('colorPrimario', 'color_primario'),
        acento: valor('colorAcento', 'color_acento'),
        realce: valor('colorRealce', 'color_realce'),
      },
      pie: valor('voucherPie', 'voucher_pie'),
      terminos: Array.isArray(terminos) ? terminos : null,
      // Spec 057: con imagen de encabezado, los datos van al pie salvo que la imagen ya los muestre.
      imagenConDatos: Boolean(valor('voucherImagenConDatos', 'voucher_imagen_con_datos')),
    },
    // Un `logo_url` de antes del bucket (`/uploads/…`) no se usa: se vuelve a subir.
    logo: e.logo_url && !e.logo_url.startsWith('/') ? e.logo_url : null,
    // Imágenes propias de encabezado/pie (spec del 2026-11-07): la de encabezado reemplaza del todo la
    // banda de color + logo + nombre; la de pie se agrega sobre el texto de `voucherPie`.
    encabezadoImagen: e.voucher_encabezado_imagen,
    pieImagen: e.voucher_pie_imagen,
  };
}

/**
 * Los nombres de ciudad de los aeropuertos de un conjunto de tiquetes, por código IATA.
 * Toma el array de tiquetes directamente (no una venta completa) para poder reutilizarse
 * también en el PDF de una cotización (spec 007), que no tiene venta.
 */
async function airportInfo(tickets) {
  const codigos = new Set();
  for (const t of tickets || []) {
    for (const l of [...(t.legs || []), ...(t.outboundStops || []), ...(t.returnLeg ? [t.returnLeg] : []), ...(t.returnStops || [])]) {
      if (l?.origin) codigos.add(l.origin);
      if (l?.destination) codigos.add(l.destination);
    }
  }
  if (!codigos.size) return {};
  const filas = await prisma.aeropuertos.findMany({
    where: { codigo_iata: { in: [...codigos] } }, select: { codigo_iata: true, ciudad: true, pais: true },
  });
  // La ciudad, para nombrar el aeropuerto, y el país, para saber si la duración de un tramo es fiable (spec 056).
  return Object.fromEntries(filas.map(f => [f.codigo_iata, { city: f.ciudad || null, country: f.pais || null }]));
}

async function ventaCompleta(ventaId, alcance) {
  // Lo mismo que lee el detalle de la venta: el PDF muestra lo que muestra la pantalla.
  const sales = require('../sales.service');
  const [cabecera, productos] = await Promise.all([sales.getSaleById(ventaId, alcance), sales.getSaleProducts(ventaId, alcance)]);
  return { ...cabecera, ...productos };
}

async function generarCon(venta, { config, logo, encabezadoImagen, pieImagen }) {
  const [logoBuffer, encabezadoBuffer, pieBuffer, aeropuertos] = await Promise.all([
    logo ? almacenamiento.leer('logos', logo) : null,
    encabezadoImagen ? almacenamiento.leer('logos', encabezadoImagen) : null,
    pieImagen ? almacenamiento.leer('logos', pieImagen) : null,
    airportInfo(ticketsOf(venta)),
  ]);
  return generar(venta, config, {
    logo: soloUtilizable(logoBuffer, 'logo'),
    encabezadoImagen: soloUtilizable(encabezadoBuffer, 'voucher_header'),
    pieImagen: soloUtilizable(pieBuffer, 'voucher_footer'),
    aeropuertos,
  });
}

/** El voucher guardado de la venta (generándolo si hace falta): `{ nombre, huella, venta, buffer? }`. */
async function obtenerVoucher(ventaId, alcance) {
  const venta = await ventaCompleta(ventaId, alcance);
  const agencia = await empresaYConfig();
  // Fuera de la huella lo que no sale en el PDF y cambia solo (la revisión interna, la comisión).
  const { isReviewed, lastVoucherSent, commissionAgentAmount, commissionAgentNetPayment, isSettled, ...visible } = venta;
  const huella = crypto.createHash('sha256')
    .update(JSON.stringify({ v: TEMPLATE_VERSION, venta: visible, ...agencia }))
    .digest('hex');
  const nombre = `${venta.id}/${huella}.pdf`;

  if (await almacenamiento.existe('vouchers', nombre)) return { nombre, huella, venta };
  const buffer = await generarCon(venta, agencia);
  await almacenamiento.subir('vouchers', nombre, buffer, 'application/pdf');
  return { nombre, huella, venta, buffer };
}

/**
 * Los documentos de proveedor de las líneas de paquete de la venta, sin repetir (spec 060). Son los que copió
 * cada línea al venderse, no los que tenga hoy el paquete. Un paquete nunca va dentro de otro, así que basta
 * con `planData`.
 */
function supplierDocumentsOf(venta) {
  const byId = new Map();
  for (const plan of venta.planData || []) {
    if (plan.supplierDocument) byId.set(plan.supplierDocument.id, plan.supplierDocument);
  }
  return [...byId.values()];
}

/** `GET /sales/:id/supplier-documents`: lo que el diálogo del voucher necesita para ofrecer la casilla. */
async function listSaleSupplierDocuments(ventaId, alcance) {
  const venta = await ventaCompleta(ventaId, alcance);
  return supplierDocumentsOf(venta).map(({ id, name, fileName, mimeType, sendable }) => ({ id, name, fileName, mimeType, sendable }));
}

/**
 * La URL firmada del voucher. Con `includeSupplierDocuments`, también las de los documentos de proveedor que
 * se pueden enviar al cliente: van aparte, nunca dentro del PDF (spec 060).
 */
/**
 * Los vouchers de la reserva de la venta (spec 061) que se pueden enviar al cliente: PDF e imágenes (spec 062).
 * Un Word queda interno, como el documento del catálogo.
 */
async function reservationVouchersOf(ventaId, lineIds) {
  const rows = await prisma.vouchers_linea.findMany({
    // `lineIds` (el envío al crear la venta): solo esas líneas; siempre dentro de la venta.
    where: { detalle_venta: { venta_id: ventaId }, ...(lineIds ? { detalle_venta_id: { in: lineIds } } : {}) },
    orderBy: [{ creado_at: 'asc' }, { id: 'asc' }],
    select: { id: true, archivo: true, nombre_original: true, tipo_mime: true, tamano_bytes: true },
  });
  return rows.filter(v => isSendable(v.tipo_mime));
}

/**
 * Lo que va aparte del PDF de la venta, según lo que eligió quien envía o baja (specs 060 y 062): el documento del
 * catálogo que quien lo subió marcó como enviable, y los vouchers de la reserva. `[{ kind, name, fileName, path }]`.
 */
async function extraFilesOf(venta, { includeSupplierDocuments, includeReservationVouchers, reservationVoucherLineIds }) {
  const documents = includeSupplierDocuments
    ? supplierDocumentsOf(venta).filter(d => d.sendable)
      .map(d => ({ kind: 'supplierDocument', name: d.name, fileName: d.fileName, path: d.storagePath, size: d.size }))
    : [];
  const vouchers = includeReservationVouchers
    ? (await reservationVouchersOf(venta.id, reservationVoucherLineIds))
      .map(v => ({ kind: 'reservationVoucher', name: v.nombre_original, fileName: v.nombre_original, path: v.archivo, size: v.tamano_bytes }))
    : [];
  return [...documents, ...vouchers];
}

/**
 * La URL firmada del voucher. Con `includeSupplierDocuments` / `includeReservationVouchers`, también las del
 * documento del catálogo enviable y las de los vouchers de la reserva: van aparte, nunca dentro del PDF.
 */
async function getDownloadUrl(ventaId, alcance, { includeSupplierDocuments = false, includeReservationVouchers = false } = {}) {
  const { nombre, venta } = await obtenerVoucher(ventaId, alcance);
  const url = await almacenamiento.firmar('vouchers', nombre, DESCARGA_SEGUNDOS, {
    descarga: voucherFileName(venta),
  });
  if (!includeSupplierDocuments && !includeReservationVouchers) return { url, expiraEn: DESCARGA_SEGUNDOS };

  const extras = await extraFilesOf(venta, { includeSupplierDocuments, includeReservationVouchers });
  const signed = await Promise.all(extras.map(async (f) => ({
    kind: f.kind,
    name: f.name,
    fileName: f.fileName,
    url: await almacenamiento.firmar('adjuntos', storedFileName(f.path), DESCARGA_SEGUNDOS, { descarga: f.fileName }),
  })));
  return {
    url, expiraEn: DESCARGA_SEGUNDOS,
    supplierDocuments: signed.filter(f => f.kind === 'supplierDocument').map(({ kind, ...f }) => f),
    reservationVouchers: signed.filter(f => f.kind === 'reservationVoucher').map(({ kind, ...f }) => f),
  };
}

async function sendVoucher(ventaId, alcance, { includeSupplierDocuments = false, includeReservationVouchers = false, reservationVoucherLineIds } = {}) {
  const { nombre, huella, venta, buffer } = await obtenerVoucher(ventaId, alcance);
  if (venta.status === 'anulado') throw new BadRequestError('Una venta anulada no se envía al cliente');
  if (!venta.clientEmail) throw new BadRequestError('El cliente no tiene correo registrado: regístralo para enviarle el voucher');

  const pdf = buffer || await almacenamiento.leer('vouchers', nombre);
  // Specs 060 y 062: lo que quien envía eligió, y solo lo enviable (PDF, JPG, PNG). El tope se mide en Base64,
  // como lo cuenta Resend. Antes de leer nada se descarta lo que ya se sabe que no cabe (los archivos que guardan
  // su tamaño); luego se lee de a uno y se para al pasarse, para no retener en memoria más de lo que cabe en un
  // correo (los vouchers de antes de la spec 061 no guardan su tamaño).
  const extras = await extraFilesOf(venta, { includeSupplierDocuments, includeReservationVouchers, reservationVoucherLineIds });
  const tooBig = () => new BadRequestError('El voucher con los archivos elegidos supera el tamaño máximo de un correo: envíalo con menos archivos y comparte el resto por otro medio');
  let budget = MAX_EMAIL_ENCODED_BYTES - base64Size(pdf.length);
  if (budget - extras.reduce((sum, f) => sum + (f.size ? base64Size(f.size) : 0), 0) < 0) throw tooBig();
  const extraAttachments = [];
  for (const f of extras) {
    const content = await almacenamiento.leer('adjuntos', storedFileName(f.path));
    if (!content) throw new AppError(`No se encontró el archivo «${f.name}»: el correo no se envió`, 500, 'ATTACHMENT_MISSING');
    budget -= base64Size(content.length);
    if (budget < 0) throw tooBig();
    extraAttachments.push({ kind: f.kind, filename: f.fileName, content });
  }

  const { nombre: agencia } = await emailService.marcaDeCorreo();
  const res = await emailService.sendEmail({
    to: venta.clientEmail,
    subject: `${agencia} · Voucher de tu reserva #${saleNumber(venta)}`,
    html: voucherEmailHtml({ agency: agencia, clientName: venta.clientName }),
    attachments: [{ filename: voucherFileName(venta), content: pdf }, ...extraAttachments.map(({ filename, content }) => ({ filename, content }))],
  });
  if (!res.success) throw new AppError('No se pudo enviar el correo al cliente: vuelve a intentarlo', 502, 'EMAIL_SEND_FAILED');

  // Lo que no salió no consta como enviado. Suplantando, el id del superadministrador es de otra agencia
  // (spec 002, T19): el envío queda sin autor en vez de romper la clave compuesta.
  const fila = await prisma.vouchers_venta.create({
    data: {
      venta_id: venta.id, huella, ruta: nombre, enviado_a: venta.clientEmail,
      enviado_por_id: alcance.suplantando ? null : (alcance.user?.id ?? null),
      incluyo_documentos: extraAttachments.some(a => a.kind === 'supplierDocument'),
      incluyo_vouchers_reserva: extraAttachments.some(a => a.kind === 'reservationVoucher'),
    },
  });
  return { enviadoA: fila.enviado_a, enviadoAt: fila.enviado_at };
}

/** El PDF de la venta de ejemplo con la configuración guardada más el borrador sin guardar. No se guarda nada. */
async function vistaPrevia(borrador) {
  return generarCon(VENTA_DE_EJEMPLO, await empresaYConfig(borrador));
}

// `empresaYConfig` se reexporta para `services/quotes/index.js` (spec 007): la marca de la agencia
// se lee una sola vez, no se duplica la lectura del perfil para el PDF de la cotización.
module.exports = {
  obtenerVoucher, getDownloadUrl, sendVoucher, listSaleSupplierDocuments,
  vistaPrevia, empresaYConfig, airportInfo,
};
