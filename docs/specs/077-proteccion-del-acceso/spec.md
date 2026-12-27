# 077 — Protección del acceso: límite por cuenta y servidor solo a través de Vercel

**Estado:** en curso (2026-12-27): las tres entregas en producción (2026-12-27); falta probar con una cuenta real que restablecer la contraseña quita la espera (T23) · **Rama:** `feat-bayrol` · **Toca la base compartida:** sí, una tabla nueva · **Relacionadas:** 032 (despliegue), 035 (cookie y proxy), 036 (`/api/v1`)

## Por qué

La auditoría del login (2026-12-27) dejó tres huecos que no se arreglan con un cambio pequeño:

1. **El límite por IP se puede esquivar.** `TRUST_PROXY=2` cuenta con dos saltos, Vercel y el balanceador de Render. Quien llama directo a `onrender.com` se salta el primero y puede inventar su IP con `X-Forwarded-For` en cada petición. La 035 (decisión 4) lo dejó anotado como hueco conocido.
2. **No hay límite por cuenta.** `authLimiter` (`backend/src/index.js`) solo mira la IP. Quien reparta los intentos entre muchas direcciones puede probar contraseñas de un mismo correo sin freno.
3. **El límite actual estorba a quien no debe.** Son 5 peticiones por minuto y por IP, compartidas entre entrar y los tres pasos de recuperar la contraseña, y cuentan también las correctas. Una recuperación sin errores gasta 4, y una oficina entera sale por la misma IP.

Lo que ya está resuelto y no cambia: un código de recuperación admite cinco fallos y vale una vez, también con peticiones a la vez, y ninguna respuesta dice si un correo existe.

## Objetivo

Que probar contraseñas o códigos a gran escala no sea viable, sin que un tercero pueda dejar a nadie fuera de su cuenta y sin molestar a una oficina que comparte IP.

## Referencias

- [OWASP, Authentication](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html): los fallos se cuentan por cuenta y no por IP, con esperas que pueden crecer, y con cuidado de que el bloqueo no sirva para dejar fuera a otros; propone que recuperar la contraseña permita entrar aunque la cuenta esté bloqueada.
- [OWASP, Forgot Password](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html): límite por cuenta al pedir códigos, para no inundar el buzón, y no bloquear la cuenta por esas peticiones.
- [Auth0, fuerza bruta](https://auth0.com/docs/secure/attack-protection/brute-force-protection) e [IP sospechosas](https://auth0.com/docs/secure/attack-protection/suspicious-ip-throttling): un control por cuenta e IP y otro por IP para muchas cuentas, que cuenta los fallos.
- [NIST SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b/authenticators/): como mucho 100 fallos seguidos por cuenta antes de desactivar la contraseña. Aquí se toma como orden de magnitud: esta spec no busca cumplir la norma, porque desactivar la contraseña es justo lo que permitiría dejar fuera a otro.
- [Vercel, restringir el origen](https://vercel.com/docs/routing/rewrites#restricting-your-origin-to-vercel-traffic) y [`routes` en `vercel.json`](https://vercel.com/docs/project-configuration/vercel-json#routes): cabecera secreta puesta por Vercel y comprobada en el origen.

## A — El servidor solo acepta lo que llega por Vercel

**A1. Cabecera secreta.** Vercel añade `x-origin-secret` a todo lo que reenvía bajo `/api`, con el valor de su variable de entorno `ORIGIN_SECRET`. Usa la operación `set`, que reemplaza lo que mande el visitante. La 035 lo descartó porque un `rewrite` no puede añadir cabeceras; hoy lo hace una regla de `routes`, que según la documentación puede convivir con los `rewrites` y `headers` que ya hay, así que la CSP no se toca:

```json
"routes": [
  {
    "src": "/api/(.*)",
    "continue": true,
    "transforms": [
      { "type": "request.headers", "op": "set", "target": { "key": "x-origin-secret" }, "args": "$ORIGIN_SECRET", "env": ["ORIGIN_SECRET"] }
    ]
  }
]
```

La combinación exacta (`continue` más el `rewrite` externo) no aparece tal cual en la documentación: se comprueba en una vista previa antes de exigir la cabecera. Si no funciona, la alternativa documentada es que la propia regla lleve el `dest` a Render.

**A2. Comprobación en el servidor.** Un middleware propio, antes de los límites y de leer el cuerpo, responde 403 `ORIGIN_DENIED` si la cabecera falta o no coincide. Compara en tiempo constante. `/api/health` queda libre, porque Render lo llama directamente.

**A3. Obligatoria en producción.** `ORIGIN_SECRET` se suma a las variables sin las que el servidor no arranca con `NODE_ENV=production`. Fuera de producción no se comprueba: en local no hay Vercel. Nunca hay un modo «si falta, se acepta».

**A4. Cambio de clave sin corte.** `ORIGIN_SECRET` en Render admite varios valores separados por comas. Se añade el nuevo, se cambia en Vercel y se quita el viejo.

**A5. Orden del despliegue.** Vercel y Render despliegan el mismo commit por separado: si Render termina antes, rechazaría todo hasta que acabe Vercel. Van en dos entregas: primero la variable en los dos sitios y el `vercel.json`; comprobado que la cabecera llega, el middleware. Para comprobarlo sin adivinar, `/api/health` dice en `viaProxy` si la petición trajo la clave correcta: `true` por Vercel, `false` llamando directo. Si la variable falta en Vercel, este manda el texto literal `$ORIGIN_SECRET`, que el servidor rechaza como cualquier otro valor.

## B — Límites al entrar

**B1. Tres contadores, solo de fallos.** Entrar bien no gasta nada y borra los dos primeros.

| Contador | Para qué | Fallos libres | Después |
|---|---|---|---|
| Correo + IP | Quien prueba una cuenta desde un sitio | 5 | Espera de 1, 2, 4, 8 y 15 minutos; se queda en 15 |
| Correo, desde cualquier IP | Un ataque repartido entre muchas IP | 50 en 24 h | La misma escala de esperas |
| IP, para cualquier correo | Una IP que recorre muchas cuentas | 30 en 10 minutos | Se rechaza hasta que acabe la ventana |

Con el primero, quien ataca desde otra IP no afecta al dueño de la cuenta. El segundo sí puede hacerlo esperar, y por eso su tope es alto y tiene salida (B3).

**B2. La espera se dice, y es igual exista o no el correo.** Responde 429 `TOO_MANY_ATTEMPTS` con `Retry-After` y un mensaje con los minutos. Los contadores se llevan sobre el correo escrito, esté registrado o no: si solo contaran los registrados, el 429 diría cuáles existen. Durante la espera no se comprueba la contraseña, ni siquiera la correcta.

**B3. Nunca un bloqueo permanente.** Toda espera termina sola, y restablecer la contraseña, por código o por un administrador, borra los contadores de ese correo desde todas las IP: el dueño siempre puede entrar demostrando que controla su buzón.

**B4. El intento se apunta antes de comprobar la contraseña.** Si se contara después, muchas peticiones a la vez pasarían todas antes del primer fallo, el mismo problema que tenía el código de recuperación. Cada contador se apunta en una sola sentencia (`INSERT … ON CONFLICT DO UPDATE … RETURNING`), los dos en la misma transacción, y se borran si la contraseña era correcta.

## C — Límites al recuperar la contraseña

**C1. Códigos por cuenta.** Como mucho uno cada 50 segundos y diez en 24 h. Pasado el tope no se envía nada y la respuesta es la misma de siempre. Se cuenta con las filas de `codigos_recuperacion`, sin tabla nueva. Con cinco fallos por código son como mucho 50 intentos al día sobre un millón de códigos posibles: un 0,005 % diario.

**C2. Un límite por IP para cada paso.** Pedir, comprobar y restablecer dejan de compartir contador entre sí y con la entrada: 20 peticiones por paso cada 10 minutos.

**C3. La pantalla ya espera 60 s** para reenviar. El servidor pide 50 y no 60 a propósito: crea el código después de responder, así que con 60 exactos quien pulsa «Reenviar» justo al acabar la espera se quedaría sin correo y sin aviso.

## Datos

Tabla nueva `auth_throttles`: `account_hash`, `ip_hash` (vacío en el contador de cualquier IP), `failures`, `window_started_at`, `blocked_until`; clave primaria (`account_hash`, `ip_hash`). Con el correo en su propia columna se pueden borrar de una vez los contadores de una cuenta.

- **No es de una agencia:** se escribe antes de saber quién entra, así que no lleva `empresa_id`. Lleva RLS con una política solo para `app_nexus`, sin permisos para `anon` ni `authenticated`, y su `GRANT`.
- **No guarda correos ni IP:** los dos hashes son HMAC-SHA-256 con una clave del servidor. Con un hash simple bastaría una lista de correos para recuperarlos.
- **Se limpia sola:** al escribir se borran, en tandas pequeñas, las filas sin uso en 24 h.
- **Por qué en la base y no en memoria:** Render duerme y reinicia el servicio en el plan gratuito, y el contador volvería a cero. Los contadores por IP sí siguen en memoria con `express-rate-limit`: perderlos en un reinicio importa poco.

## Registro

Cada vez que empieza una espera se registra `[AUTH_THROTTLED]` con el contador y los primeros caracteres de `account_hash`, nunca el correo ni la IP. Un rechazo por la cabecera se registra como `[ORIGIN_DENIED]`.

## Fuera de alcance

- Segundo factor, passkeys, CAPTCHA y aviso de acceso desde un dispositivo nuevo.
- Comprobar la contraseña contra listas de filtradas.
- Una pantalla para ver o levantar esperas: terminan solas.
- Cerrar sesión sin conexión y volver a la pantalla anterior: van en otra spec.

## Cómo se comprueba

**Sin base:** la escala de esperas; el mismo 429 con correo registrado y sin registrar; que en espera no se llega a comparar la contraseña; que el intento se apunta antes; que entrar bien y restablecer borran los contadores; el tope de códigos con la misma respuesta; el middleware de la cabecera (falta, no coincide, uno de dos valores, `/api/health` libre) y que en producción no se arranca sin la clave.

**Con la base local y permiso:** 20 intentos a la vez no pasan más de los 5 libres; la RLS y los permisos de la tabla; `test:aislamiento` y `test:aislamiento-api`.

**En la vista previa y en producción, con orden del usuario:** la cabecera llega a Render; una llamada directa a `onrender.com` da 403 y por Vercel funciona; `/api/health` sigue respondiendo; la CSP sigue en las respuestas.

## Decisiones del usuario (2026-12-27)

- **P1.** Se aceptan los números de B1 y C1. Van como constantes en un solo archivo.
- **P2.** Se incluye el contador por correo desde cualquier IP, con tope de 50 en 24 h.
- **P3.** Nada llama directo a `onrender.com`: la segunda entrega no corta a nadie.
