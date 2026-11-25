/**
 * Cómo sale un documento de proveedor (spec 060) hacia la API, sin dependencias: lo usan el servicio de
 * documentos, el catálogo de paquetes, la línea de paquete de una venta y el envío del voucher.
 *
 * Se envía al cliente solo un PDF, JPG o PNG que quien lo subió marcó como enviable (`enviable_al_cliente`): un
 * documento puede ser una cotización con tarifas netas o una muestra del paquete. Un Word queda siempre interno.
 */
const SENDABLE_MIME_TYPES = new Set(['application/pdf', 'image/jpeg', 'image/png']);

/** Si el tipo de archivo se puede enviar al cliente (también lo usan los vouchers de la reserva, spec 062). */
const isSendable = (mimeType) => SENDABLE_MIME_TYPES.has(mimeType);

/** El nombre del objeto en el bucket `adjuntos`, a partir de lo que guarda la fila (`/uploads/<fichero>`). */
const storedFileName = (archivo) => String(archivo).split('/').pop();

function supplierDocumentToApi(row) {
  return {
    id: row.id,
    numero: row.numero,
    name: row.nombre,
    fileName: row.nombre_original,
    mimeType: row.tipo_mime,
    size: row.tamano_bytes,
    // Lo marcado por quien lo subió; `sendable` es lo que de verdad puede salir (marcado y de un tipo enviable).
    shareWithClient: Boolean(row.enviable_al_cliente),
    sendable: Boolean(row.enviable_al_cliente) && isSendable(row.tipo_mime),
    // `/uploads/<fichero>` del bucket `adjuntos`. No es una URL para el navegador: para abrirlo se pide una
    // firmada con `GET /config/supplier-documents/:id/download` (un documento en uso no se borra, así que sigue ahí).
    storagePath: row.archivo,
    createdAt: row.creado_at,
  };
}

module.exports = { isSendable, storedFileName, supplierDocumentToApi };
