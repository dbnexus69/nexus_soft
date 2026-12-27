# Plan — 077

Tres entregas que se despliegan por separado. La 1 y la 2 van en ese orden; la 3 no depende de ellas, pero sus límites por IP solo son fiables con la 2 en producción. Sin dependencias nuevas.

## Entrega 1 — Vercel manda la clave

- `frontend/vercel.json`: la regla de `routes` de A1, junto a los `rewrites` y `headers` actuales, que no cambian.
- `backend/src/config/env.js`: `originSecrets`, la lista de `ORIGIN_SECRET` separada por comas, sin vacíos. Aún no es obligatoria.
- `backend/src/middleware/originGuard.js`: `hasOriginSecret(req, secrets)` compara los SHA-256 de los dos valores con `timingSafeEqual` (los hashes miden siempre lo mismo) y prueba todos los valores de la lista.
- `backend/src/index.js`: `/api/health` añade `viaProxy`. No revela nada: quien no tiene la clave solo ve `false`.
- `render.yaml`: `ORIGIN_SECRET` con `sync: false`.

Las vistas previas también reenvían a la API de producción, así que la variable se crea en Vercel para Production y Preview; si no, la entrega 2 las dejaría sin API.

## Entrega 2 — El servidor la exige

- `originGuard(secrets)`: deja pasar `/api/health`; en lo demás, 403 `ORIGIN_DENIED` y `[ORIGIN_DENIED]` en el log, sin la IP.
- `index.js`: se monta solo con `NODE_ENV=production`, después de `helmet` y antes de CORS, de los límites y de leer el cuerpo.
- `env.js`: `ORIGIN_SECRET` entra en la lista de variables obligatorias en producción. Si falta en Render, el arranque falla.

**Vuelta atrás:** revertir este commit basta; la cabecera de más no molesta a la versión anterior.

## Entrega 3 — Límites

### Base

Migración `<fecha>_auth_throttles`, escrita a mano sobre lo que dé `prisma migrate diff`:

- La tabla de la spec, con `account_hash` e `ip_hash` `TEXT NOT NULL` y fechas `TIMESTAMPTZ(3)`. Las demás tablas usan `TIMESTAMP` sin zona y obligan a convertir a mano (`auth.js`); aquí se compara con `now()` directamente.
- Índice por `window_started_at`, para la limpieza.
- `ENABLE` y `FORCE ROW LEVEL SECURITY` con una política `FOR ALL TO app_nexus USING (true) WITH CHECK (true)`; `REVOKE ALL` a `PUBLIC`, `anon` y `authenticated`; `GRANT SELECT, INSERT, UPDATE, DELETE` a `app_nexus`. El `GRANT` va explícito porque en local un olvido no falla.
- El modelo en `schema.prisma`, para que `migrate diff` no quiera borrar la tabla.

### `backend/src/config/authLimits.js`

Todos los números de B1, C1 y C2, y nada más: fallos libres (5 y 50), escala en minutos (1, 2, 4, 8, 15), ventana de 24 h, topes por IP, 50 s entre códigos y 10 códigos al día.

### `backend/src/services/authThrottle.js`

- `consumeAttempt(email, ip)`: en `prisma.transaccion`, primero la fila de cualquier IP y luego la de correo + IP, siempre en ese orden para que dos peticiones no se bloqueen entre sí. Cada una es un `INSERT … ON CONFLICT DO UPDATE … WHERE blocked_until IS NULL OR blocked_until <= now() RETURNING failures`. Reinicia la cuenta si la ventana venció. Al llegar al último fallo libre escribe ya `blocked_until`: ese intento se comprueba y el siguiente espera. Si no devuelve fila, está en espera: se lanza `TooManyAttemptsError` y la transacción se deshace, para que un rechazo no sume en el otro contador.
- `clearAttempts(email, ip)`: al entrar bien, borra la fila de esa IP y la general.
- `clearAccount(email)`: al restablecer, borra todas las de la cuenta.
- Limpieza: al empezar una espera, sin `await` y con `.catch`, borra hasta 100 filas con la ventana vencida y sin espera en curso, con `FOR UPDATE SKIP LOCKED`.
- Hash: HMAC con `env.jwtSecret` y un prefijo propio (`auth-throttle:`), sin otra variable de entorno. Cambiar esa clave solo pone los contadores a cero.
- IP: una IPv6 se agrupa por su /64, porque un solo cliente dispone de todo ese rango; una IPv4 escrita como IPv6 (`::ffff:1.2.3.4`) se trata como IPv4. La misma función da la clave a los límites en memoria.

### Uso

- `auth.controller.js` pasa `req.ip` a `login`.
- `auth.service.js`, `login`: `consumeAttempt` antes de buscar el correo; `clearAttempts` en cuanto la contraseña es correcta, antes de mirar si el usuario o la agencia están activos.
- `auth.service.js`, `resetPassword`: `clearAccount` tras confirmar la transacción.
- `users.service.js`: `clearAccount` cuando un administrador cambia la contraseña de otro, con el correo que queda guardado.
- `auth.service.js`, `_sendRecoveryCode`: dentro de la transacción bloquea la fila del usuario (`FOR UPDATE`), cuenta sus códigos de las últimas 24 h y mira la fecha del último. Si toca esperar, sale sin invalidar el código vigente ni enviar nada. El bloqueo evita que dos peticiones a la vez pasen el tope o dejen dos códigos vivos.
- `errors/AppError.js`: `TooManyAttemptsError(seconds)`, 429 `TOO_MANY_ATTEMPTS`, con el texto «Demasiados intentos. Espera N minutos o restablece tu contraseña». `errorHandler.js` pone `Retry-After` si el error trae los segundos.
- `index.js`: `authLimiter` se cambia por cuatro limitadores independientes. El de entrar cuenta solo respuestas 401 y 429 (`skipSuccessfulRequests` con `requestWasSuccessful`): un 422 o un 500 no es un intento. `AUTH_RATE_LIMIT_MAX` sigue sustituyendo el tope de los cuatro en las pruebas.

La pantalla no cambia: el login ya muestra el mensaje del servidor.

### Coste

Un login suma una transacción de dos sentencias antes de comprobar la contraseña y un borrado después. Si la base no responde, el login tampoco funcionaba: no hay un modo «sin límites».

## Pruebas

| Suite | Qué cubre | Permiso |
|---|---|---|
| `test:origin-guard` (nueva) | A2, A3, A4 y `viaProxy`, con `pasaPor` | No |
| `test:auth-throttle` (nueva, `fakeDb`) | Hash, IPv6, escala, orden de las sentencias, 429 idéntico, sin bcrypt en espera, borrados | No |
| `test:password-recovery` (amplía) | Tope de códigos: misma respuesta, sin envío y sin invalidar el vigente; borrado al restablecer | No |
| `test:aislamiento-api` (amplía) | 20 intentos a la vez, espera desde otra IP, permisos de la tabla | Sí |

`fakeDb` no ejecuta SQL: que la escala y la ventana se calculen bien en la sentencia solo lo prueba la suite con base. Esta fuerza las esperas cambiando `blocked_until` con el cliente de administración, sin dormir minutos. Para simular otra IP basta la cabecera `X-Forwarded-For`, porque el servidor de pruebas confía en un salto.

Las dos suites nuevas entran en la CI, en `.claude/rules/testing.md` y en `backend/tests/README.md`.

## Riesgos

| Riesgo | Cómo se controla |
|---|---|
| La regla `continue` no se combina con el `rewrite` | Se ve en `viaProxy` antes de la entrega 2; alternativa: `dest` en la propia regla |
| Render despliega antes que Vercel | Entregas separadas |
| La clave se filtra | A4: se cambia sin corte |
| Un tercero hace esperar al dueño | Tope de 50, 15 minutos como mucho y salida por la recuperación |
| Una oficina llega a 30 fallos en 10 minutos | Solo cuentan los fallos; el tope está en un archivo |
