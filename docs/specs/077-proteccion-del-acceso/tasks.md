# Tareas — 077

Cada entrega es un commit. **[U]** lo hace el usuario; **[P]** necesita su permiso expreso.

## Entrega 1 — Vercel manda la clave

- [x] T1. `env.originSecrets` y `hasOriginSecret` en `middleware/originGuard.js`. *Hecho cuando:* acepta cualquiera de los valores de la lista y rechaza ausente, vacío, distinto, de otra longitud y el literal `$ORIGIN_SECRET`.
- [x] T2. `viaProxy` en `/api/health`; `ORIGIN_SECRET` en `render.yaml` y, comentada, en `backend/.env.example`.
- [x] T3. Regla de `routes` en `frontend/vercel.json`. *Hecho cuando:* el JSON es válido y `rewrites` y `headers` quedan idénticos.
- [x] T4. `backend/tests/origin-guard.js` y `test:origin-guard`.
- [x] T5. **[U]** Generar la clave con `openssl rand -hex 32` y ponerla en Render y en Vercel (Production y Preview).
- [x] T6. **[U]** Desplegar. *Hecho cuando:* `/api/health` da `viaProxy: true` por la URL de Vercel, `false` por `onrender.com` y `false` si el visitante manda su propia `x-origin-secret` a `onrender.com`; por Vercel, esa cabecera inventada no impide el `true`. La página conserva la CSP, y el login y una subida de archivo funcionan.

## Entrega 2 — El servidor la exige

No empieza hasta cerrar T6.

- [x] T7. `originGuard` montado en producción antes de CORS y de los límites; `/api/health` libre.
- [x] T8. `ORIGIN_SECRET` obligatoria en producción (`env.js`).
- [x] T9. Ampliar `test:origin-guard`: 403 `ORIGIN_DENIED`, `/api/health` libre, arranque en producción sin la clave.
- [x] T10. **[U]** Desplegar. *Hecho cuando:* `/api/v1/auth/me` da 403 por `onrender.com` y 401 por Vercel, y Render sigue marcando el servicio como sano.

## Entrega 3 — Límites

- [x] T11. `config/authLimits.js` con todos los números.
- [x] T12. Modelo en `schema.prisma` y migración `auth_throttles` con RLS, `REVOKE` y `GRANT`. Revisar el SQL antes de aplicarlo.
- [x] T13. **[P]** Aplicar la migración en la base local y regenerar el cliente (`pnpm db:generate`).
- [x] T14. `services/authThrottle.js`: `consumeAttempt`, `clearAttempts`, `clearAccount`, limpieza, hash e IP.
- [x] T15. `TooManyAttemptsError` y `Retry-After` en `errorHandler.js`.
- [x] T16. `login` y `resetPassword` (`auth.service.js`), `req.ip` en `auth.controller.js` y cambio de contraseña ajena (`users.service.js`).
- [x] T17. Tope de códigos en `_sendRecoveryCode`, con la fila del usuario bloqueada.
- [x] T18. Cuatro limitadores por IP en `index.js` en lugar de `authLimiter`.
- [x] T19. `backend/tests/auth-throttle.js` y `test:auth-throttle`; ampliar `test:password-recovery`.
- [x] T20. Ampliar `aislamiento-api.js`: de 20 intentos fallidos a la vez, 5 dan 401 y 15 dan 429; con la espera puesta, la contraseña correcta da 429 desde esa IP y 200 desde otra; vencida la espera, entra y los contadores desaparecen; tras 50 fallos espera desde cualquier IP; restablecer la quita; un correo sin registrar recibe la misma respuesta; `anon` y `authenticated` no tienen permisos sobre la tabla. Incluye además cinco peticiones de código a la vez, que crean uno solo.
- [x] T21. Sin permiso: `check:prisma`, `test:auth-throttle`, `test:password-recovery`, `test:origin-guard`, `test:validaciones`.
- [x] T22. **[P]** `test:aislamiento` y `test:aislamiento-api`. Quitar el `FOR UPDATE` y el `WHERE` de la espera un momento y confirmar que la suite falla. *Hecho (2026-12-27):* las dos en verde; sin el `WHERE`, sin el `FOR UPDATE` del usuario y sin el del código, falla en cada caso su prueba. La escala, el reinicio a las 24 h y la limpieza se comprobaron aparte contra la base local.
- [x] T23. **[U]** Migración en producción antes de desplegar el código, y después el despliegue. *Hecho cuando:* cinco contraseñas malas con una cuenta de prueba dan la espera y restablecerla la quita. *Desplegado (2026-12-27):* con un correo inventado, el sexto intento da 429. Al principio no lo daba: con `TRUST_PROXY=2` el servidor veía la IP de un proxy, distinta en cada petición (delante de Render también está Cloudflare); con 4 ve la del visitante. Las pruebas locales no lo detectan, porque simulan un solo salto. El usuario confirmó con una cuenta de prueba la espera y que restablecer la contraseña la quita (2026-12-27).

## Cierre

- [x] T24. Las dos suites nuevas en `ci.yml`, `.claude/rules/testing.md` y `backend/tests/README.md`.
- [x] T25. Documentos vivos: `infraestructura-y-calidad.md` (quitar el «hueco conocido» de `trust proxy`, añadir la clave y su cambio) y `multitenencia-y-permisos.md` (límites al entrar). Estado de la spec y del índice.
