const jwt = require('jsonwebtoken');
const { randomUUID } = require('crypto');
const env = require('../config/env');

/**
 * Cuánto dura una sesión, en dos medidas.
 *
 * - **Inactividad** (`*_IDLE_MS`): la fila de `sesiones` caduca tras este tiempo sin uso, y el middleware de auth
 *   la renueva mientras se usa (ver `auth.js`).
 * - **Tope** (`*_MAX_MS`): la caducidad del JWT. No se renueva nunca —la spec 035 descartó reemitir el token—, así
 *   que es la vida máxima de una sesión por mucho que se use, y la de un token robado.
 *
 * Sin "recordarme": 30 min sin uso y 12 h de tope, una jornada entera. Antes el tope era 1 día, que solo se
 * alcanzaba usando la app cada media hora durante 24 h: valía el doble para quien se llevara el token sin que
 * nadie lo notara trabajando.
 *
 * Con "recordarme": 7 días sin uso y 30 de tope. Antes eran 7 días fijos desde el login, así que quien entraba a
 * diario salía igual al séptimo día; ahora sigue dentro mientras la use al menos una vez por semana.
 */
const IDLE_MS = 30 * 60 * 1000;
const MAX_MS = 12 * 60 * 60 * 1000;
const REMEMBER_IDLE_MS = 7 * 24 * 60 * 60 * 1000;
const REMEMBER_MAX_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * `remember` va dentro del token firmado porque el middleware lo necesita para saber qué ventana de inactividad
 * renovar, y el token es lo único que tiene antes de leer la base. Un token sin él (los de antes de este cambio)
 * se renueva con la de 30 min, como entonces.
 *
 * `jwtid`: sin él, dos entradas del mismo usuario en el mismo segundo daban el mismo token. Compartían la entrada
 * de `authCache` (permisos viejos) y su sesión: cerrar una cerraba la otra (spec 038).
 */
function generateToken(payload, remember = false) {
  const claims = remember ? { ...payload, remember: true } : payload;
  const expiresIn = (remember ? REMEMBER_MAX_MS : MAX_MS) / 1000;
  return jwt.sign(claims, env.jwtSecret, { expiresIn, jwtid: randomUUID() });
}

/**
 * Un token con caducidad propia, en segundos.
 *
 * Lo usa la suplantación: entrar en una agencia para dar soporte no puede durar
 * lo que dura una sesión normal. Que caduque sola es lo que impide que olvidarse
 * de salir equivalga a un acceso permanente.
 */
function generateTokenConCaducidad(payload, segundos) {
  return jwt.sign(payload, env.jwtSecret, { expiresIn: segundos, jwtid: randomUUID() });
}

function verifyToken(token) {
  return jwt.verify(token, env.jwtSecret);
}

/** La ventana de inactividad de una sesión, según su token. */
function idleWindowMs(remember = false) {
  return remember ? REMEMBER_IDLE_MS : IDLE_MS;
}

/**
 * La sesión del navegador viaja en una cookie `httpOnly` (spec 035): ningún
 * script de la página puede leerla, así que un XSS no se lleva el token.
 * `SameSite=Strict` porque el navegador habla con un único sitio (Vercel
 * reenvía `/api` a Render); `Secure` solo en producción, que en local es http.
 *
 * Al suplantar, el token del superadministrador se guarda en la segunda cookie
 * y se restaura al salir: antes vivía en `localStorage`.
 */
const COOKIE_SESION = 'nexus_sesion';
const COOKIE_ORIGINAL = 'nexus_sesion_original';

/** Sin `maxAge` es cookie de sesión del navegador: se va al cerrarlo. */
function opcionesCookie(maxAge) {
  return { httpOnly: true, secure: env.nodeEnv === 'production', sameSite: 'strict', path: '/api', ...(maxAge ? { maxAge } : {}) };
}

/**
 * Las opciones de cookie de un token ya emitido, con la duración que le queda.
 *
 * Al suplantar, el token del superadministrador pasa a `nexus_sesion_original` y al salir vuelve a
 * `nexus_sesion`. Las dos se guardaban sin `maxAge`, así que quien había entrado con "recordarme" acababa
 * con una cookie que el navegador borra al cerrarse. Con "recordarme" la cookie vive lo que le quede al JWT;
 * sin él, o si el token no se puede leer, sigue siendo cookie de sesión del navegador. Que el token valga lo
 * decide `auth` al usarlo, no esto: aquí solo se mide.
 */
function cookieOptionsForToken(token) {
  try {
    const { remember, exp } = verifyToken(token);
    const remainingMs = remember === true ? exp * 1000 - Date.now() : 0;
    return opcionesCookie(remainingMs > 0 ? remainingMs : undefined);
  } catch {
    return opcionesCookie();
  }
}

/**
 * El token de la petición: la cookie del navegador o, si no hay, el `Bearer`.
 * El `Bearer` sigue valiendo para las suites de pruebas y clientes que no son
 * un navegador; no abre nada, porque el navegador ya no tiene el token a mano.
 */
function tokenDe(req) {
  const header = req.headers.authorization || '';
  return req.cookies?.[COOKIE_SESION] || (header.startsWith('Bearer ') ? header.slice(7) : null);
}

module.exports = {
  generateToken, generateTokenConCaducidad, verifyToken, idleWindowMs, REMEMBER_MAX_MS,
  COOKIE_SESION, COOKIE_ORIGINAL, opcionesCookie, cookieOptionsForToken, tokenDe,
};
