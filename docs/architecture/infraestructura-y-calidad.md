# Infraestructura y calidad

Documento vivo: describe cómo se despliega, dónde se guardan los archivos, cómo se trabaja en local, qué se comprueba y las reglas generales de la API. Cada regla cita la spec de donde sale; la historia y el detalle están en esa spec. La visión general está en [overview](overview.md). Separación definida en la [spec 049](../specs/049-documentos-vivos/spec.md).

Fuentes: specs [002](../specs/002-estabilizacion-multi-tenant/spec.md), [010](../specs/010-calidad-y-rendimiento/spec.md), [022](../specs/022-cierre-de-pendientes/spec.md), [031](../specs/031-adjuntos-en-storage/spec.md), [032](../specs/032-despliegue-vercel-render/spec.md), [033](../specs/033-revision-de-la-rama/spec.md), [034](../specs/034-respuestas-minimas/spec.md), [035](../specs/035-sesion-en-el-navegador/spec.md), [036](../specs/036-deuda-tecnica-de-la-revision/spec.md) y [038](../specs/038-base-local-en-docker/spec.md). Reglas de trabajo en `.claude/rules/` y comandos en `README.md`.

## Despliegue

- El frontend está en Vercel (raíz `frontend/`) y el backend en Render (`render.yaml`, plan gratuito, región Virginia, junto a Supabase `us-east-1`). La base y el Storage de producción están en Supabase (032).
- El plan gratuito de Render duerme el servicio tras 15 minutos sin tráfico; la primera petición tarda (032, decisión del usuario).
- El navegador habla solo con su dominio: Vercel reenvía `/api` a Render con un rewrite, y `vercel.json` manda cualquier otra ruta a `index.html` (032, 035).
- Node 22 en los dos paquetes (`engines.node`), como en la CI (032): el backend admite `22.x`; el frontend exige `^22.22.2` porque jsdom, que usa `test:list-toolbar`, no funciona con versiones anteriores (050).
- Las migraciones no corren en el build ni al arrancar. En producción se aplican a mano con `pnpm db:migrate:produ` y solo por orden expresa del usuario (032, 038; `.claude/rules/database.md`).
- En producción, el servidor no arranca sin `JWT_SECRET`, `FRONTEND_URL`, `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` y `ORIGIN_SECRET` (`[MISSING_ENV]`), ni con un rol de base que salte la RLS (002 B1, 032 B3, 033). `JWT_SECRET` y `FRONTEND_URL` son obligatorios en cualquier entorno: no hay clave por defecto en el código.
- `trust proxy` sale de `TRUST_PROXY` (1 por defecto; `render.yaml` pone 4: Vercel, Cloudflare y los proxies de Render). Con 2, `req.ip` era la de un proxy y cambiaba entre peticiones, y los límites por IP no servían, sin dar error. Para comprobarlo tras un cambio de infraestructura: en peticiones seguidas a `/api/health` por Vercel, `X-RateLimit-Remaining` debe bajar de uno en uno. Quien llame directo a Render podría inventar su `X-Forwarded-For`; lo impide la clave de origen (abajo).
- Clave de origen (077): `vercel.json` añade a todo `/api` la cabecera `x-origin-secret` con la variable `ORIGIN_SECRET` de Vercel (Production y Preview), reemplazando lo que mande el visitante. Render tiene la misma variable y, en producción, responde 403 `ORIGIN_DENIED` a lo que llegue sin ella (`middleware/originGuard.js`), antes de CORS y de los límites. `/api/health` queda libre, porque Render lo llama directamente, y dice en `viaProxy` si la petición la trajo. Fuera de producción no se comprueba.
- Cambiar la clave sin corte: añadir la nueva a `ORIGIN_SECRET` en Render separada por una coma, ponerla en Vercel y quitar la vieja de Render, desplegando tras cada cambio.
- CORS solo acepta `FRONTEND_URL`, la URL de producción de Vercel; las vistas previas de Vercel quedan fuera (032, 035).

## Sesión y cabeceras del navegador

- El token va en la cookie `nexus_sesion`, `httpOnly; SameSite=Strict; Path=/api`, y `Secure` en producción; nunca en el cuerpo del login. Con «recordarme» dura 30 días, lo mismo que su JWT; sin él, es una cookie de sesión del navegador. Al suplantar, la del superadmin se guarda en `nexus_sesion_original` y al salir vuelve a `nexus_sesion`, las dos con lo que le quede a su token si era de «recordarme» (`cookieOptionsForToken`; antes volvía como cookie de sesión del navegador, 035).
- `Authorization: Bearer` sigue valiendo; lo usan las suites de prueba. Si hay cookie, manda la cookie (035).
- El navegador solo guarda en `localStorage` la empresa y el usuario de la sesión, para las claves de las cachés (035).
- `vercel.json` pone una Content-Security-Policy estricta (`script-src 'self'`; imágenes solo del propio sitio, `data:`, DiceBear y Supabase), más `X-Content-Type-Options: nosniff` y `Referrer-Policy` (035).
- Duración e inactividad de la sesión: ver [multitenencia y permisos](multitenencia-y-permisos.md).

## Archivos

- Nada se escribe en el disco del servidor: Render lo borra en cada despliegue (031, 032).
- Todo vive en buckets privados de Supabase Storage, con una carpeta por agencia: `logos`, `vouchers`, `quotes`, `cotizacion-imagenes` y `adjuntos`. Los buckets se crean a mano en producción y con `setupBuckets.js` en local (011, 021, 031, 038).
- Solo el backend habla con Storage, con la clave de servicio, y toda ruta se arma desde la empresa de la sesión en `utils/almacenamiento.js` (011).
- Los vouchers del proveedor y los documentos de check-in van a `adjuntos/<empresa>/<fichero>`; la fila guarda `/uploads/<fichero>`. Se bajan con URL firmada de 5 minutos por un endpoint de `/api/v1` que comprueba la agencia y el alcance (404 si el registro es ajeno): `GET /sales/:id/product-vouchers/:voucherId/download` (061). Los documentos de proveedor del catálogo (060) se retiraron en la 063. `GET /uploads/:fichero` (022 T5, 031) se retiró en la 061: ninguna pantalla podía alcanzarlo. Los de check-in no tienen descarga por ahora.
- Los nombres de los adjuntos no son predecibles (`crypto.randomUUID`). Reemplazar un voucher o los documentos de un check-in borra los anteriores, y un fallo después de subir no deja huérfanos (031, 033).
- Las subidas se reciben en memoria, con un tope de 5 MB por archivo (031, 033).
- Los avatares son una URL del selector (DiceBear), de hasta 300 caracteres; no hay subida de avatares (031, 036).

## Desarrollo local

- Desarrollo y pruebas usan Postgres y la API de Storage de Supabase en Docker (`docker-compose.yml`), solo en `127.0.0.1`, cada persona en su máquina. Producción no se usa para desarrollar (038).
- `pnpm local:up` levanta los contenedores y `pnpm local:preparar` deja una base nueva usable: migraciones, buckets, catálogos, una agencia y un superadmin de desarrollo, sin datos reales (038).
- Las variables de producción viven en `backend/.env.produ`, sin versionar; `.env` y `.env.example` tienen las locales (038).
- Protecciones: `tests/montaje.js` se niega si la base no es local; el arranque en desarrollo se niega contra un Storage real sin `ALMACENAMIENTO_PREFIJO`; migrar producción es un script explícito (038).
- La base local se conecta directo, sin pooler: un fallo propio del pooler no se ve en local (038).

## Comprobaciones

- No hay runner de pruebas: cada suite es un script de Node en `backend/tests/` o `frontend/tests/` (jsdom) con su `pnpm test:<nombre>`; qué cubre cada una está en el `README.md` de esas carpetas y cuál corre según el cambio, en `.claude/rules/testing.md`. En `frontend/` también se comprueba con `pnpm build` (`tsc && vite build`).
- La CI (`.github/workflows/ci.yml`) corre en cada push y pull request: `pnpm build` y `test:login` del frontend y, en el backend, `prisma generate`, `check:prisma`, `test:validaciones`, `test:voucher-plantilla`, `test:password-recovery`, `test:origin-guard`, `test:auth-throttle` y `test:reglas-espejo`. Las suites con base no corren en la CI (010 T2, 022, 038).
- `check:prisma` revisa los nombres de campo de las consultas y falla si un `$queryRawUnsafe` o `$executeRawUnsafe` interpola un `${…}` que no esté en la lista de fragmentos permitidos (036 A).
- `test:reglas-espejo` compara las reglas de personas del backend y del frontend (003 T6). Ningún test compara las dos copias de `SCOPED_ACTIONS` (045).
- El aislamiento se comprueba en la base (`test:aislamiento`) y por la API con usuarios reales de dos agencias (`test:aislamiento-api`) (001, 002).

## Reglas de la API

- Un solo prefijo, `/api/v1`; `GET /api/health` es el health check de Render (036).
- Una escritura devuelve solo lo que se pidió: editar responde `{ id, ...campos enviados }` ya normalizados; cambiar un estado, `{ id, status }`; crear, el `id`, el `numero` visible y lo enviado, más lo que cada spec nombre. Nunca viajan contraseñas, tokens que no sean de la sesión, `empresa_id` ni datos que el formulario no tocó. La pantalla mezcla la respuesta con la fila que ya tiene (034).
- Los errores de validación son 422 con `details: [{ field, message }]` (003).
- Una venta se escribe por lotes, una inserción por tabla, así que el número de viajes a la base no depende del tamaño de la venta (010 T5).
- Las transacciones usan `transaccion(fn)` (10 s de espera y 30 s de duración por defecto) (002).

## Contraseñas

- Una sola política (`schemas/contrasena.js`, con su espejo en `frontend/src/utils/contrasena.ts`): de 8 a 72 caracteres, con minúscula, mayúscula, número y símbolo. Se exige al crear un usuario, al restablecer y en el alta de una agencia; el login no la comprueba, así que una clave vieja sigue entrando (010 T6).
- El correo de bienvenida no lleva la contraseña (044).

## Lo que no se hizo

- Pasar los importes de `Float` a `Decimal` (039, fuera de alcance).
- Pasar las consultas crudas a `$queryRawTyped` (036, fuera de alcance).
