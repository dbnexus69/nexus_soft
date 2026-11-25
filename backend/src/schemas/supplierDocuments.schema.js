const { z } = require('zod');

// Documentos de proveedor (spec 060). Los campos llegan como texto: `POST` es multipart y `GET` es query.
const supplierId = z.coerce.number({ invalid_type_error: 'El proveedor es obligatorio' })
  .int('El proveedor no es válido').positive('El proveedor es obligatorio');

const createSupplierDocumentSchema = z.object({
  supplierId,
  name: z.string({ required_error: 'El nombre del documento es obligatorio' }).trim()
    .min(1, 'El nombre del documento es obligatorio').max(120, 'El nombre admite hasta 120 caracteres'),
});

// `passthrough`: `validateQuery` solo comprueba lo declarado y el resto del query sigue llegando.
const listSupplierDocumentsQuerySchema = z.object({ supplierId }).passthrough();

module.exports = { createSupplierDocumentSchema, listSupplierDocumentsQuerySchema };
