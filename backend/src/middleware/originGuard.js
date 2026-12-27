const crypto = require('crypto');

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

module.exports = { hasOriginSecret };
