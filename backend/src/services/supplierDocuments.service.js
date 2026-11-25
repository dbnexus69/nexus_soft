const prisma = require('../config/db');
const almacenamiento = require('../utils/almacenamiento');
const { nombreUnico } = require('../middleware/upload');
const { AppError, BadRequestError, ConflictError, NotFoundError } = require('../errors/AppError');
const { isSendable, storedFileName, supplierDocumentToApi: toApi } = require('../utils/supplierDocument');

/**
 * Documentos de proveedor (spec 060): la cotización o el tarifario que manda un proveedor en su propio formato.
 *
 * - Se suben una vez al bucket `adjuntos` y los reutilizan los paquetes del catálogo de origen `supplier`.
 * - No se editan ni se reemplazan: para cambiar uno se sube otro. Así una venta que ya copió el suyo
 *   (`prod_planes.documento_proveedor_id`) nunca ve cambiar el archivo que tenía.
 * - El borrado es lógico (`deleted_at`) y se niega mientras lo use un paquete vigente o una venta.
 */

// El middleware de subida ya filtra por extensión; aquí se exige además que el tipo declarado cuadre.
const ALLOWED_MIME_TYPES = new Set([
  'application/pdf', 'image/jpeg', 'image/png',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

/** Los vigentes de un proveedor, del más reciente al más antiguo. Son pocos por proveedor: sin paginar. */
async function listSupplierDocuments(supplierId) {
  const rows = await prisma.documentos_proveedor.findMany({
    where: { proveedor_id: supplierId, deleted_at: null },
    orderBy: [{ creado_at: 'desc' }, { id: 'desc' }],
  });
  return rows.map(toApi);
}

/**
 * Sube el archivo y crea la fila. El archivo se sube solo después de comprobar el proveedor; si la escritura
 * falla, se borra para no dejar huérfanos (mismo patrón que el voucher de un producto, spec 031).
 */
async function createSupplierDocument({ supplierId, name, shareWithClient = false, file, actorId }) {
  if (!file) throw new BadRequestError('Falta el archivo del documento (campo "file")');
  if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
    throw new BadRequestError('Tipo de archivo no permitido: se aceptan PDF, JPG, PNG, DOC y DOCX');
  }
  assertShareable(shareWithClient, file.mimetype);

  const supplier = await prisma.proveedores.findFirst({ where: { id: supplierId, status: 'active' }, select: { id: true } });
  if (!supplier) throw new NotFoundError('Proveedor no encontrado o inactivo');

  const storedName = nombreUnico(file);
  await almacenamiento.subir('adjuntos', storedName, file.buffer, file.mimetype);
  try {
    const row = await prisma.documentos_proveedor.create({
      data: {
        proveedor_id: supplierId,
        nombre: name,
        archivo: `/uploads/${storedName}`,
        nombre_original: file.originalname,
        tipo_mime: file.mimetype,
        tamano_bytes: file.size,
        enviable_al_cliente: shareWithClient,
        creado_por_id: actorId,
      },
    });
    return toApi(row);
  } catch (err) {
    await almacenamiento.borrar('adjuntos', storedName).catch(() => {});
    throw err;
  }
}

/** Un Word no se envía al cliente: marcarlo como enviable es un error del formulario, no algo que se ignore. */
function assertShareable(shareWithClient, mimeType) {
  if (shareWithClient && !isSendable(mimeType)) {
    const message = 'Solo un PDF o una imagen se puede enviar al cliente';
    throw new AppError(`Datos inválidos: shareWithClient: ${message}`, 422, 'VALIDATION_ERROR', [{ field: 'shareWithClient', message }]);
  }
}

/**
 * PATCH: marca o desmarca si un documento se puede enviar al cliente. Es lo único que cambia de un documento: el
 * archivo no se edita ni se reemplaza. Lo que ya se envió no cambia; vale para los envíos siguientes.
 */
async function updateSupplierDocument(id, { shareWithClient }) {
  const row = await prisma.documentos_proveedor.findFirst({ where: { id, deleted_at: null }, select: { tipo_mime: true } });
  if (!row) throw new NotFoundError('Documento no encontrado');
  assertShareable(shareWithClient, row.tipo_mime);
  const updated = await prisma.documentos_proveedor.update({ where: { id }, data: { enviable_al_cliente: shareWithClient } });
  const { id: docId, shareWithClient: share, sendable } = toApi(updated);
  return { id: docId, shareWithClient: share, sendable };
}

// Lo que dura una URL firmada de descarga, como la del voucher.
const DOWNLOAD_SECONDS = 300;

/** URL firmada (5 min) de un documento vigente, que el navegador baja con su nombre original. */
async function getSupplierDocumentDownloadUrl(id) {
  const row = await prisma.documentos_proveedor.findFirst({
    where: { id, deleted_at: null }, select: { archivo: true, nombre_original: true },
  });
  if (!row) throw new NotFoundError('Documento no encontrado');
  const url = await almacenamiento.firmar('adjuntos', storedFileName(row.archivo), DOWNLOAD_SECONDS, { descarga: row.nombre_original });
  return { url, expiraEn: DOWNLOAD_SECONDS };
}

/**
 * Lo que ya se usa no se borra: un paquete vigente perdería su documento y una venta, el que mandó al cliente.
 * Mismo mensaje y código que `config.service.js::deleteItem`. El archivo se borra del bucket después de marcar
 * la fila: si falla, solo queda un objeto que nadie referencia.
 */
async function deleteSupplierDocument(id) {
  const archivo = await prisma.transaccion(async (tx) => {
    // FOR UPDATE: espera a quien lo esté asociando (`lockLiveSupplierDocuments`, FOR SHARE) y, al seguir, los
    // conteos ya ven su paquete o su venta. Sin el bloqueo, un paquete creado a la vez quedaba apuntando a un
    // documento borrado y sin archivo.
    const [row] = await tx.$queryRaw`
      SELECT id, archivo FROM documentos_proveedor WHERE id = ${id} AND deleted_at IS NULL FOR UPDATE`;
    if (!row) throw new NotFoundError('Documento no encontrado');

    const packages = await tx.paquetes.count({ where: { documento_proveedor_id: id, deleted_at: null } });
    const sales = await tx.prod_planes.count({ where: { documento_proveedor_id: id } });
    const inUse = [
      packages ? `paquetes (${packages})` : null,
      sales ? `planes vendidos (${sales})` : null,
    ].filter(Boolean);
    if (inUse.length) {
      throw new ConflictError(`No se puede eliminar: lo usan ${inUse.join(', ')}.`, 'IN_USE');
    }

    await tx.documentos_proveedor.update({ where: { id }, data: { deleted_at: new Date() } });
    return row.archivo;
  });
  await almacenamiento.borrar('adjuntos', storedFileName(archivo)).catch(() => {});
}

/**
 * Bloquea (FOR SHARE) los documentos que se van a asociar a un paquete o a una venta y comprueba que sigan
 * vigentes, dentro de la transacción que escribe la asociación. Choca con el FOR UPDATE del borrado: o el borrado
 * espera y después ve el uso, o la asociación espera y después ve el documento borrado (409).
 */
async function lockLiveSupplierDocuments(tx, ids) {
  const unique = [...new Set(ids.filter(id => id !== null && id !== undefined).map(Number))];
  if (!unique.length) return;
  const rows = await tx.$queryRaw`
    SELECT id FROM documentos_proveedor WHERE id = ANY(${unique}::int[]) AND deleted_at IS NULL FOR SHARE`;
  if (rows.length !== unique.length) {
    throw new ConflictError('El documento del proveedor se eliminó mientras se guardaba: elige otro', 'SUPPLIER_DOCUMENT_DELETED');
  }
}

module.exports = {
  listSupplierDocuments, createSupplierDocument, updateSupplierDocument, deleteSupplierDocument, getSupplierDocumentDownloadUrl,
  lockLiveSupplierDocuments,
};
