const crypto = require('crypto');
const { error } = require('../utils/apiResponse');

const sha256 = (value) => crypto.createHash('sha256').update(value).digest();

/**
 * ¿La petición trae en `x-origin-secret` alguna de las claves? (spec 077).
 * Se comparan los hashes, que miden siempre lo mismo, y se recorren todas las claves sin salir antes:
 * así el tiempo de respuesta no dice nada de la clave.
 */
function hasOriginSecret(req, secrets) {
  const header = req.headers['x-origin-secret'];
  if (!header) return false;
  const received = sha256(header);
  return secrets.reduce((found, secret) => crypto.timingSafeEqual(received, sha256(secret)) || found, false);
}

/**
 * Rechaza lo que no llega por Vercel: quien llama directo a Render puede inventarse la IP y esquivar los límites.
 * `/api/health` queda libre porque Render lo llama directamente. Sin claves se rechaza todo, nunca se acepta.
 */
const originGuard = (secrets) => (req, res, next) => {
  if (req.path === '/api/health' || hasOriginSecret(req, secrets)) return next();
  // Sin la IP ni la query, que puede llevar datos.
  console.warn('[ORIGIN_DENIED]', req.method, req.path);
  return error(res, 'Acceso no permitido', 403, 'ORIGIN_DENIED');
};

module.exports = { hasOriginSecret, originGuard };
