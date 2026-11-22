/**
 * La caché de autenticación, en su propio archivo.
 *
 * Vivía dentro del middleware, que la exportaba como efecto colateral
 * (`module.exports.AUTH_CACHE`), y quien necesitaba invalidarla tenía que
 * importar el middleware entero. Ahora el cierre de sesión y el cambio de
 * contraseña pueden olvidar lo que les toca sin arrastrar el middleware.
 *
 * **Se indexa por el hash del token, no por el id de usuario.** Con la clave
 * anterior las dos sesiones de una misma persona compartían entrada, así que
 * cerrar una cerraba la otra —y, peor, no se podía invalidar una sola—.
 *
 * Es memoria del proceso: con varias instancias detrás de un balanceador, cada
 * una tiene la suya y una revocación tarda en propagarse lo que dure el TTL.
 * Era ya así antes de esto; queda anotado porque es el límite real de esta
 * caché, no un descuido.
 */
const AUTH_CACHE = new Map();
const CACHE_TTL_MS = 5 * 60 * 1000;

function leer(hash) {
  const entrada = AUTH_CACHE.get(hash);
  if (!entrada) return null;
  if (entrada.expiresAt <= Date.now()) {
    AUTH_CACHE.delete(hash);
    return null;
  }
  return entrada.user;
}

/**
 * Una entrada vencida solo se borraba al volver a leer ese mismo token, y un
 * token que se deja de usar (navegador cerrado, sesión caducada) no vuelve: la
 * caché crecía mientras viviera el proceso, y con ella el recorrido de
 * `olvidarUsuario`/`olvidarEmpresa`. Al guardar se barren las vencidas, como
 * mucho una vez por TTL, así que el coste se reparte entre muchas entradas.
 */
let nextSweepAt = 0;

function sweepExpired(now) {
  if (now < nextSweepAt) return;
  nextSweepAt = now + CACHE_TTL_MS;
  for (const [hash, entry] of AUTH_CACHE) {
    if (entry.expiresAt <= now) AUTH_CACHE.delete(hash);
  }
}

function remember(hash, user) {
  const now = Date.now();
  sweepExpired(now);
  AUTH_CACHE.set(hash, { user, expiresAt: now + CACHE_TTL_MS });
}

/** Al cerrar una sesión: solo esa. */
function olvidarToken(hash) {
  AUTH_CACHE.delete(hash);
}

/**
 * Al dar de baja a alguien o cambiarle la contraseña: todas sus sesiones.
 *
 * Sin esto, desactivar un usuario le dejaba entrar hasta cinco minutos más,
 * porque el middleware no volvía a mirar la base mientras la entrada siguiera
 * viva. `users.service` ya importaba la caché para algo así y no la usaba.
 */
function olvidarUsuario(usuarioId) {
  for (const [hash, entrada] of AUTH_CACHE) {
    if (entrada.user?.id === usuarioId) AUTH_CACHE.delete(hash);
  }
}

/**
 * Al suspender una agencia: todas las sesiones de su gente.
 *
 * Suspender borra las filas de `sesiones` de la empresa, pero eso solo se mira
 * cuando la entrada de caché ha expirado, así que sin esto quien ya estuviera
 * dentro seguía trabajando hasta cinco minutos más y suspender no suspendía.
 *
 * Compara contra la empresa del USUARIO, no contra la que esté visitando. Así
 * un superadministrador que esté suplantando la agencia suspendida no se cae de
 * ella: su entrada lleva su propia empresa, y dar soporte a una agencia
 * suspendida es justamente cuando hace falta.
 */
function olvidarEmpresa(empresaId) {
  for (const [hash, entrada] of AUTH_CACHE) {
    if (entrada.user?.empresa_id === empresaId) AUTH_CACHE.delete(hash);
  }
}

/** Al cambiar los permisos de un rol, que afectan a todo el mundo. */
function olvidarTodo() {
  AUTH_CACHE.clear();
}

module.exports = { AUTH_CACHE, CACHE_TTL_MS, leer, remember, olvidarToken, olvidarUsuario, olvidarEmpresa, olvidarTodo };
