const prisma = require('../config/db');
const { success, noContent } = require('../utils/apiResponse');
const { BadRequestError, ConflictError, ForbiddenError, NotFoundError } = require('../errors/AppError');
const { ventaVisible } = require('../services/ventasAlcance');
const { getEffectivePermissions } = require('../middleware/authorize');
const { masEstrecho } = require('../utils/alcancePermisos');
const almacenamiento = require('../utils/almacenamiento');
const { nombreUnico } = require('../middleware/upload');

/**
 * Los productos de una venta se crean con ella, en un solo `POST /sales`: el
 * asistente arma el borrador en el navegador y lo manda entero, y el backend lo
 * escribe en una transacción. Aquí ya no hay alta, edición ni baja de productos
 * sueltos: ninguna pantalla las usaba, obligaban a mantener una segunda copia de
 * cada transform de categoría y dejaban caminos a medias (el PUT de un tiquete
 * ignoraba sus tramos). Se retiraron en la spec 002 (T8).
 *
 * Lo que queda son los vouchers del proveedor de cada producto (spec 061): archivos
 * que no viajan dentro del JSON de la venta. El asistente los sube justo después del
 * 201, a la línea que `POST /sales` le devuelve, y el detalle de la venta agrega,
 * descarga y quita después.
 */

/** Borra un adjunto del bucket (`/uploads/<fichero>`) sin fallar si ya no está. */
async function borrarFichero(ruta) {
  if (!ruta) return;
  await almacenamiento.borrar('adjuntos', ruta.split('/').pop()).catch(() => {});
}

/**
 * La venta a la que pertenece el producto.
 *
 * `deleted_at: null`: una venta eliminada no aparece en ningún listado y no se
 * toca. Y con el alcance de quien pide: si su permiso de ver ventas es 'own', no
 * puede tocar la venta de otro. Es el alcance de VER, no el de la acción:
 * `create` y `edit` son booleanas y no llevan alcance.
 */
async function getSale(saleId, req) {
  const id = parseInt(saleId);
  const venta = await prisma.ventas.findFirst({ where: { id, deleted_at: null } });
  if (!venta) return null;
  // Su propia venta, siempre (es el paso que sigue a crearla). La de otro asesor, solo
  // con editar ventas en 'all' —con el tope de ver— (spec 020).
  if (req?.user && venta.usuario_id !== req.user.id) {
    const ventas = getEffectivePermissions(req.user).permissions.sales || {};
    if (masEstrecho(ventas.edit, ventas.view) !== 'all') {
      throw new ForbiddenError('No puede modificar una venta de otro asesor');
    }
  }
  return venta;
}

// Spec 061: hasta 5 vouchers del proveedor por línea, internos (no se envían al cliente).
const MAX_VOUCHERS_PER_LINE = 5;
const DOWNLOAD_SECONDS = 300;

const voucherToApi = (v) => ({
  id: v.id,
  detalleId: v.detalle_venta_id,
  fileName: v.nombre_original,
  mimeType: v.tipo_mime,
  size: v.tamano_bytes,
  createdAt: v.creado_at,
});

/** El alcance de ver ventas de quien pide, como lo arma `sales.controller.js` para `ventaVisible`. */
const readScope = (req) => ({ permissionScope: req.permissionScope, viewScope: req.viewScope, user: req.user });

/**
 * POST /sales/:saleId/products/:detalleId/vouchers — agrega un voucher del proveedor a la línea (spec 061).
 *
 * - El producto tiene que ser de la venta de la URL (T9): uno de otra venta responde 404, igual que uno que no
 *   existe. La venta, con la regla de `getSale`: la propia siempre, la de otro solo con editar ventas en 'all'.
 * - Hasta 5 por línea. Se cuenta antes de subir (para no subir en vano) y otra vez al insertar, con la línea
 *   bloqueada, para que dos subidas a la vez no pasen de 5.
 * - El fichero se sube al bucket `adjuntos` solo después de comprobar la venta; si algo falla tras subirlo, se
 *   borra para no dejar huérfanos (spec 031).
 */
exports.addVoucher = async (req, res, next) => {
  let subido = null;
  try {
    if (!req.file) throw new BadRequestError('Falta el archivo del voucher (campo "file")');

    const venta = await getSale(req.params.saleId, req);
    const linea = venta && await prisma.detalle_venta.findFirst({
      where: { id: req.params.detalleId, venta_id: venta.id },
      select: { id: true },
    });
    if (!linea) throw new NotFoundError('Producto no encontrado en esta venta');
    const limite = () => new ConflictError(`Esta línea ya tiene ${MAX_VOUCHERS_PER_LINE} vouchers: quita uno para agregar otro`, 'VOUCHER_LIMIT');
    if (await prisma.vouchers_linea.count({ where: { detalle_venta_id: linea.id } }) >= MAX_VOUCHERS_PER_LINE) throw limite();

    const nombre = nombreUnico(req.file);
    await almacenamiento.subir('adjuntos', nombre, req.file.buffer, req.file.mimetype);
    subido = `/uploads/${nombre}`;
    const creado = await prisma.transaccion(async (tx) => {
      await tx.$queryRaw`SELECT id FROM detalle_venta WHERE id = ${linea.id} FOR UPDATE`;
      if (await tx.vouchers_linea.count({ where: { detalle_venta_id: linea.id } }) >= MAX_VOUCHERS_PER_LINE) throw limite();
      return tx.vouchers_linea.create({
        data: {
          detalle_venta_id: linea.id,
          archivo: subido,
          nombre_original: req.file.originalname,
          tipo_mime: req.file.mimetype,
          tamano_bytes: req.file.size,
          // Suplantando, el id de quien actúa es de otra agencia y la columna es una clave ajena compuesta.
          creado_por_id: req.suplantacion ? null : req.user.id,
        },
      });
    });

    success(res, voucherToApi(creado), null, 201);
  } catch (err) {
    await borrarFichero(subido);
    next(err);
  }
};

/** DELETE /sales/:saleId/products/:detalleId/vouchers/:voucherId — quita un voucher y su archivo. Misma regla que subir. */
exports.removeVoucher = async (req, res, next) => {
  try {
    const venta = await getSale(req.params.saleId, req);
    const voucher = venta && await prisma.vouchers_linea.findFirst({
      where: { id: Number(req.params.voucherId), detalle_venta_id: req.params.detalleId, detalle_venta: { venta_id: venta.id } },
      select: { id: true, archivo: true },
    });
    if (!voucher) throw new NotFoundError('Voucher no encontrado en esta línea');
    await prisma.vouchers_linea.delete({ where: { id: voucher.id } });
    await borrarFichero(voucher.archivo);
    noContent(res);
  } catch (err) { next(err); }
};

/** GET /sales/:id/product-vouchers — los vouchers de todas las líneas de la venta, con el alcance de ver ventas. */
exports.listVouchers = async (req, res, next) => {
  try {
    const venta = await ventaVisible(req.params.id, readScope(req));
    const vouchers = await prisma.vouchers_linea.findMany({
      where: { detalle_venta: { venta_id: venta.id } },
      orderBy: [{ creado_at: 'asc' }, { id: 'asc' }],
    });
    success(res, vouchers.map(voucherToApi));
  } catch (err) { next(err); }
};

/**
 * GET /sales/:id/product-vouchers/:voucherId/download — URL firmada de 5 minutos, que el navegador baja con el
 * nombre original. Reemplaza a `GET /uploads/:fichero`, que ninguna pantalla podía alcanzar (spec 061).
 */
exports.voucherDownloadUrl = async (req, res, next) => {
  try {
    const venta = await ventaVisible(req.params.id, readScope(req));
    const voucher = await prisma.vouchers_linea.findFirst({
      where: { id: Number(req.params.voucherId), detalle_venta: { venta_id: venta.id } },
      select: { archivo: true, nombre_original: true },
    });
    if (!voucher) throw new NotFoundError('Voucher no encontrado en esta venta');
    const url = await almacenamiento.firmar('adjuntos', voucher.archivo.split('/').pop(), DOWNLOAD_SECONDS, { descarga: voucher.nombre_original });
    success(res, { url, expiraEn: DOWNLOAD_SECONDS });
  } catch (err) { next(err); }
};
