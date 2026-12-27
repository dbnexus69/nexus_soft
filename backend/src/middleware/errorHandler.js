const { randomUUID } = require('crypto');
const { error } = require('../utils/apiResponse');

/**
 * Manejador de errores.
 *
 * Regla: **al cliente solo va lo que se decidió contarle.** Los errores con
 * `statusCode` los lanza este código a propósito y su mensaje es para el
 * usuario; todo lo demás es un fallo no previsto y sale como un mensaje
 * genérico con una referencia.
 *
 * Antes la última rama devolvía `err.message + '\n' + err.stack` al cliente,
 * sin mirar el entorno. Una subida con extensión no permitida contestaba con la
 * traza completa y las rutas absolutas del servidor dentro. Con eso se regalan
 * el árbol de directorios, los nombres de los módulos y las versiones.
 *
 * No hay rama "si es desarrollo muestro más": esa condición es justo la que
 * acaba filtrando en producción cuando alguien despliega con NODE_ENV mal
 * puesto. La información completa está en el log del servidor, y la referencia
 * la une con lo que vio el usuario.
 */
function errorHandler(err, req, res, _next) {
  // Identificador corto: el usuario lo puede leer por teléfono y aparece
  // literal en el log del servidor.
  const referencia = randomUUID().slice(0, 8);

  const quien = req.user ? `usuario=${req.user.id}` : 'sin sesión';

  // Un rechazo previsto (4xx nuestro, o un error de Prisma/Zod/multer que se
  // traduce abajo) es el funcionamiento normal: un 404 de negocio no necesita
  // traza. `[ERROR]` con traza queda para lo inesperado, que es lo que se busca
  // al leer el log.
  const previsto = (err.statusCode && err.statusCode < 500)
    || err.name === 'ZodError'
    || ['P2002', 'P2025', 'P2003', 'P2011', 'LIMIT_FILE_SIZE', 'LIMIT_FILE_COUNT', 'LIMIT_UNEXPECTED_FILE'].includes(err.code);

  if (previsto) {
    console.warn('[REQUEST_REJECTED]', referencia, req.method, req.originalUrl, quien, '|', err.code || err.name, err.message);
  } else {
    console.error('[ERROR]', referencia, req.method, req.originalUrl, quien, '|', err.message || err);
    if (err.meta) console.error('[ERROR META]', referencia, JSON.stringify(err.meta));
    if (err.stack) console.error('[ERROR STACK]', referencia, err.stack);
  }

  // ── Errores de Prisma que sí conviene traducir ──────────────────────────
  // Su mensaje describe qué hizo mal quien llamó, no cómo está hecho esto.

  if (err.code === 'P2002') {
    // Con un índice de expresión (`lower(...)`) Prisma da el nombre del índice, no campos: ese nombre es
    // cómo está hecha la base, no algo que diga a quien llama qué repitió.
    const fields = err.meta?.target;
    const duplicateMessage = Array.isArray(fields) && fields.length
      ? `Ya existe un registro con ese valor en: ${fields.join(', ')}`
      : 'Ya existe un registro con esos mismos datos';
    return error(res, duplicateMessage, 409, 'DUPLICATE');
  }

  if (err.code === 'P2025') {
    return error(res, 'Registro no encontrado', 404, 'NOT_FOUND');
  }

  if (err.code === 'P2003') {
    const field = err.meta?.field_name || 'campo';
    return error(res, `Referencia inválida en campo: ${field}`, 400, 'FOREIGN_KEY_ERROR');
  }

  if (err.code === 'P2011') {
    const field = err.meta?.constraint || 'campo';
    return error(res, `Campo requerido nulo: ${field}`, 400, 'NULL_CONSTRAINT');
  }

  if (err.name === 'ZodError') {
    return error(res, 'Datos inválidos', 400, 'VALIDATION_ERROR');
  }

  if (err.code === 'LIMIT_FILE_SIZE') {
    return error(res, 'El archivo es demasiado grande', 413, 'FILE_TOO_LARGE');
  }

  if (err.code === 'LIMIT_FILE_COUNT') {
    return error(res, 'Demasiados archivos', 413, 'TOO_MANY_FILES');
  }

  // Multer da este código, no LIMIT_FILE_COUNT, cuando un campo de `upload.array(campo, n)`
  // trae más de `n` archivos (o llega un campo de archivo que la ruta no espera).
  if (err.code === 'LIMIT_UNEXPECTED_FILE') {
    return error(res, 'Demasiados archivos, o un archivo en un campo que no se esperaba', 400, 'UNEXPECTED_FILE');
  }

  // ── Errores nuestros: el mensaje se escribió para el usuario ────────────
  if (err.statusCode) {
    if (err.retryAfter) res.set('Retry-After', String(err.retryAfter));
    return error(res, err.message, err.statusCode, err.code || 'BAD_REQUEST', err.details || null);
  }

  // ── Cualquier otra cosa: nada del error sale de aquí ────────────────────
  return error(
    res,
    `Error interno del servidor. Si el problema persiste, reporta la referencia ${referencia}.`,
    500,
    'INTERNAL_ERROR'
  );
}

module.exports = errorHandler;
