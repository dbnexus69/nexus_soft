# Nexus Soft

Software de gestión para agencia de viajes: ventas, clientes, comisionistas,
itinerarios y configuración.

- **backend** — Express 5 + Prisma sobre PostgreSQL (Supabase)
- **frontend** — React 19 + Vite + TypeScript + Tailwind

## Puesta en marcha

Cada persona desarrolla contra su propia base y su propio Storage, en Docker (spec 038). Hace falta Docker Desktop abierto.

```bash
# backend
cd backend && pnpm install
cp .env.example .env        # funciona tal cual: todo es local y de mentira
pnpm local:up               # Postgres, Storage y su pasarela
pnpm local:preparar         # migraciones, cliente de Prisma, buckets, catálogos y datos de prueba
pnpm dev                    # http://localhost:3000

# frontend
cd frontend && pnpm install
pnpm dev                    # http://localhost:5173
```

Entra con `admin@nexus.local` (contraseña `Admin123*`) o `super@nexus.local` como superadministrador, y con `admin@casa.local` o `admin@demo.local` como administrador de agencia (contraseña `Local-nexus-1!`).

### Base local (spec 038)

| Comando (desde `backend/`) | Qué hace |
|---|---|
| `pnpm local:up` / `pnpm local:down` | Levanta / apaga los contenedores; los datos quedan en los volúmenes |
| `pnpm local:preparar` | Deja la base lista. Se puede repetir, y se niega si algo no apunta a esta máquina |
| `docker compose down -v` (desde la raíz) | Borra los datos locales. Después, `local:up` y `local:preparar` |
| `pnpm db:migrate:produ` | Aplica las migraciones en **producción**, con `backend/.env.produ` |

- **Consumo:** unos 165–230 MB de memoria entre los tres contenedores (medido con `docker stats`, sin carga), más lo que use Docker Desktop. Las imágenes ocupan unos 1,9 GB de disco.
- **Producción no cambia:** Supabase, Render y Vercel. `.env.produ` no se versiona y solo lo usa `db:migrate:produ`; Render tiene sus variables en su panel.
- **Protecciones:** las suites y `local:preparar` se niegan si la base o Storage no son locales (`scripts/localOnly.js`), y fuera de producción el servidor no arranca contra un Storage real sin `ALMACENAMIENTO_PREFIJO`.
- **En qué se diferencia de producción:**
  - No hay pooler: un fallo propio del pooler no se ve en local.
  - Una migración que olvide su `GRANT` a `app_nexus` no falla en local, porque ahí los permisos se dan por defecto (`docker/postgres/init/01-roles.sql`). Hay que revisarlo a mano.
  - Postgres es la imagen oficial, no la de Supabase.

### Conectarse con DBeaver

Los datos están en `DBEAVER_*`, en `backend/.env` (local) y `backend/.env.produ` (producción). DBeaver no lee esos archivos: se copian a su formulario (Nueva conexión → PostgreSQL). Si `DBEAVER_SSL=require`, va también en la pestaña SSL (modo `require`).

- **Local:** hay que tener los contenedores arriba (`pnpm local:up`). Se usa `postgres` a propósito: con `app_nexus` y sin contexto de empresa, la RLS no deja ver ninguna fila de las tablas de negocio. Las tablas de Storage están en otra base, `nexus_storage`.
- **Producción:** en DBeaver, marca el tipo de conexión como *Production* y actívale *Read-only*. Ese usuario salta la RLS: ve y puede cambiar los datos de todas las agencias.

### La conexión a la base de datos en producción


`DATABASE_URL` apunta al *pooler* de Supabase (puerto 6543) y **debe** llevar:

```
?pgbouncer=true&connection_limit=10&pool_timeout=20
```

`connection_limit=1` es la recomendación de Prisma para entornos *serverless*, donde
hay muchas instancias efímeras. Este backend es un servidor de larga vida: con una
sola conexión, todas las consultas se encolan contra sí mismas y la carga inicial de
la aplicación agota el `pool_timeout` y devuelve errores 500. Medido con las mismas
8 consultas en paralelo: `limit=1` → 4182 ms, `limit=10` → 1212 ms.

El archivo `.env` no se versiona: cada persona debe aplicar este valor en el suyo.

**`DIRECT_URL` debe apuntar al pooler en modo sesión, no al host directo.** Supabase
dejó de exponer `db.<proyecto>.supabase.co:5432` por IPv4, así que ese host **no
responde**: es el mismo pooler, puerto 5432 y sin los parámetros de pgbouncer.

```
DIRECT_URL=postgresql://<usuario>:<clave>@aws-1-us-east-1.pooler.supabase.com:5432/postgres
```

No es opcional. `prisma db push` y `prisma generate --sql` usan `directUrl`, y con el
host viejo los dos fallan con `P1001 Can't reach database server`. Como `pnpm build`
ejecuta `prisma generate --sql`, sin este valor no se puede ni generar el cliente.

### Archivos en Supabase Storage (specs 011, 007, 021 y 031)

Los archivos viven en cinco buckets **privados** de Supabase Storage, con una carpeta por empresa (`<empresa_id>/…`),
declarados en `BUCKETS` de `src/utils/almacenamiento.js`:

| Bucket | Qué guarda |
|---|---|
| `logos` | el logo de la agencia |
| `vouchers` | el PDF del voucher de una venta |
| `quotes` | el PDF de una cotización |
| `cotizacion-imagenes` | hasta 5 fotos por servicio cotizado |
| `adjuntos` | voucher del proveedor y documentos de check-in |

Solo los toca el backend, con estas variables en `backend/.env`:

- `SUPABASE_URL` — la URL del proyecto, `https://<ref>.supabase.co` (no la clave *publishable*).
- `SUPABASE_SERVICE_ROLE_KEY` — la clave `service_role`. Salta las políticas de Storage, así que nunca sale del backend; el
  aislamiento entre agencias lo pone `src/utils/almacenamiento.js`, que antepone siempre la carpeta de la empresa del token.

Los vouchers del proveedor (hasta 5 por línea, spec 061), los documentos de proveedor (spec 060) y los documentos de check-in van al bucket privado `adjuntos` (spec 031): la fila guarda `/uploads/<fichero>` y la API da una URL firmada de 5 minutos a quien puede ver la venta o el catálogo. `GET /uploads/:fichero` se retiró en la spec 061.
El servidor no escribe nada en disco.

En local, `pnpm storage:buckets` ejecuta `scripts/setupBuckets.js` (versionado): crea los buckets ausentes y ajusta privacidad, tamaño y tipos desde `BUCKETS`, sin borrar objetos. Comprueba antes que BD y Storage apunten a localhost. `pnpm local:preparar` incluye este paso. En producción, los buckets se configuran por separado con autorización expresa. El navegador nunca recibe la ruta de un objeto: recibe una URL
firmada que caduca (1 h el logo, 5 min un voucher).

El **voucher** se genera en el servidor con `pdfmake` (`src/services/voucher/`), con la marca de la agencia: logo, colores,
datos de contacto, términos y pie, que el admin edita en *Mi empresa*. Cada PDF se guarda con un hash de su contenido; si
nada cambió se reutiliza, y si cambió algo (un abono, otro logo) se genera otro. Los envíos al cliente quedan en
`vouchers_venta`, solo cuando el correo salió.

## Despliegue (spec 032)

Frontend en Vercel, backend en Render (plan free: duerme a los 15 min y el primer request tarda ~30–60 s).

1. **Render** → New → Blueprint con este repo: lee `render.yaml`. Cargar en el panel las variables `sync: false`
   (las mismas de `backend/.env.example`; `DATABASE_URL` con el rol `app_nexus`). `JWT_SECRET` se genera solo.
2. Copiar la URL del servicio (`https://<nombre>.onrender.com`) y comprobar `/api/health`.
3. **Vercel** → New Project, Root Directory `frontend`, **sin** `VITE_API_URL`: el navegador llama a `/api` del propio
   sitio y `vercel.json` lo reenvía a Render, para que la cookie de sesión sea del mismo sitio (spec 035). Si la URL
   de Render no es `nexus-backend.onrender.com`, cambiarla en el rewrite de `frontend/vercel.json`.
4. Copiar la URL de producción de Vercel a `FRONTEND_URL` en Render (sin barra final; si hay más de un dominio, separados por comas) y redeployar el backend. Es la única lista de orígenes que acepta CORS.
   Las URLs de vista previa de Vercel quedan fuera de CORS a propósito.

Las migraciones siguen siendo manuales desde local (`migrate diff` → leer el SQL → `migrate deploy`), nunca en el build.
Nada se guarda en el disco del servidor: los adjuntos van al bucket `adjuntos` (spec 031), que hay que crear a mano en Supabase.

## Convenciones de la API

### Paginación

Toda colección se pagina. **10 por página** es el valor por defecto, con un tope de 100
por petición para que un `?perPage=99999` no tumbe el servidor.

```json
{
  "success": true,
  "data": [ ... ],
  "meta": { "page": 1, "perPage": 10, "total": 47,
            "totalPages": 5, "hasNext": true, "hasPrev": false }
}
```

**El `count` y las filas deben construirse con el mismo filtro.** Es el error que más
veces ha aparecido en este repo: el SQL filtraba y el `count` de Prisma no, así que una
búsqueda sin resultados seguía informando de que había N registros.

La forma de no volver a cometerlo es **no escribir el filtro dos veces**. Con el API de
objetos hay un solo `where` y lo comparten `count` y `findMany`, así que es imposible que
discrepen. Con `$queryRawUnsafe` hay que mantener a mano el texto del SQL y el `where` de
Prisma en paralelo, que es de donde salió el bug.

### SQL tipado para lo que el API no expresa

Las consultas que necesitan `SUM`, `CASE`, `COUNT FILTER` o CTEs viven en
`backend/prisma/sql/*.sql` y se llaman con `$queryRawTyped()`. Prisma **las valida contra
la base al generar el cliente**, así que una columna mal escrita o un cast imposible
rompen el build en vez de la petición — es la red de seguridad que `check:prisma` no
puede dar, porque no puede mirar dentro de una cadena de SQL.

Requisitos y avisos:

- `previewFeatures = ["typedSql"]` en el generador. Es una *preview*.
- `build` y `db:generate` llevan `--sql`. **Sin él, `@prisma/client/sql` no existe** en un
  clon nuevo y el servicio falla al importar.
- El build **necesita conexión a la base** (ver `DIRECT_URL` arriba).
- **Los filtros opcionales van dentro del SQL**, no concatenados: TypedSQL necesita una
  consulta estática. El patrón es `AND ($1::timestamptz IS NULL OR creado_at >= $1)`.
- En este backend, que es JavaScript sin `tsc`, **la comprobación de tipos en compilación
  no aporta nada**: nadie lee los `.d.ts` generados. Lo que se gana es la validación del
  SQL en el build y que la parametrización sea obligatoria por API.

### No partir una consulta agregada en varias

Es tentador mover cada agregado a `count()`/`aggregate()` de Prisma. Va al revés: lo que
cuesta es el viaje a la base, no el cálculo. Medido, cuatro agregados sobre `ventas`:

```
1 consulta SQL con los cuatro:            408 ms
4 consultas de objetos en paralelo:       889 ms
```

`dashboardAggregates.sql` calcula **doce** en una sola consulta. Por la misma razón se
descartó doblar el `count` de los listados dentro de la consulta de filas con
`COUNT(*) OVER()`: las dos ya iban en `Promise.all`, así que el ahorro era cero, y una
página vacía no devuelve total y obliga a contar aparte — 520 ms → 892 ms en una búsqueda
sin coincidencias.

**Con una base a decenas o cientos de milisegundos de distancia, lo que importa no es el
número de consultas sino cuántas van en serie.** Reducir consultas paralelas no hace nada.

### Objetos o SQL crudo

**Por defecto, el API de objetos.** Con `relationLoadStrategy: 'join'` resuelve el árbol
en una sola consulta, así que el argumento clásico de "SQL crudo para no hacer N viajes"
ya no aplica. Medido convirtiendo `listClients` y `listUsers`, 13 casos con salida
idéntica: **~483-530 ms → ~375 ms**, mismo número de consultas. Además queda cubierto por
`pnpm check:prisma`, que no puede mirar dentro de una cadena de SQL.

**SQL crudo solo para lo que el API no expresa:** `SUM`, `COUNT(*) FILTER`, CTEs, `CASE`.
Es el caso de `sales.getCreditPortfolio`, `commissions.listAgents`,
`responsables.listResponsables` y `stats.*` — 13 de las 15 consultas crudas del repo.

Cuando toque SQL crudo: **parámetros posicionales, nunca interpolación**. `listUsers`
metía los valores en el texto y los escapaba con `replace(/'/g, "''")`; eso ya no está.

### Nunca calcular totales en el navegador

Si una pantalla necesita una suma o un conteo, lo devuelve el servidor. Sumar en el
cliente sobre una lista paginada da un número incorrecto, no solo lento — y no se nota
mirando la pantalla.

| Necesidad | Endpoint |
|---|---|
| Cartera de crédito por cliente | `GET /sales/credit` → `meta.totals` |
| Acumulado de un comisionista | `GET /commissions/agents` → `accumulated` (SUM en SQL) |
| Compras de un cliente | `GET /clients/:id?includeSales=true` → `salesCount`, `salesTotal` |
| Ventas de un asesor | `GET /users/:id` → `salesCount`, `salesTotal` |
| Check-ins por estado | `GET /flights/checkins` → `meta.counts` (pendiente, crítico, realizado, cancelado) |

### Cargar solo lo que se pide

`GET /sales/:id` devuelve cabecera, pagos y un **inventario** de qué categorías tiene
la venta. Los productos se piden aparte:

```
GET /sales/:id                      cabecera + products: [{category, label, count}]
GET /sales/:id/products/:categoria  una categoría
GET /sales/:id/products             todas (lo usa el voucher, que necesita la venta entera)
```

Lo mismo en configuración: `GET /config/packages` devuelve un listado ligero y
`GET /config/packages/:id` el detalle completo. `select` e **include son excluyentes**
en Prisma, y un `include` de cinco relaciones son seis viajes a la base por fila.

**Cuando el `include` anidado hace falta, usar `relationLoadStrategy: 'join'`**
(preview `relationJoins`, activada en el generador). Resuelve todo el árbol con un JOIN
lateral en vez de una consulta por nivel. Medido en `GET /flights/checkins`, que anida
cuatro niveles: **27 consultas y ~1900 ms por petición → 12 consultas y ~350 ms**. Cada
viaje al pooler cuesta 75-160 ms, así que el coste no era el SQL sino el número de idas
y vueltas.

Lo que queda son en su mayoría `BEGIN`/`COMMIT`/`DEALLOCATE ALL`: Prisma envuelve cada
operación en su transacción implícita. **No agruparlas con `$transaction([...])`**: las
consultas independientes van hoy en `Promise.all` y se solapan; dentro de una
transacción se ejecutarían en serie y el tiempo de pared empeoraría.

### Selectores con muchas opciones

Usar `AsyncCombobox`, que busca en el servidor, en vez de cargar el catálogo entero.
Cuando de verdad haga falta la lista completa en memoria, `api/fetchAll.ts` recorre
todas las páginas: pedir `perPage: 100` y quedarse con lo que venga corta la lista en
silencio en cuanto hay más de 100 registros.

### Categorías de producto

Las 15 categorías tienen **un solo nombre** en todo el sistema —segmento de URL, valor
de `detalle_venta.categoria` y clave del catálogo— definido en
`backend/src/catalog/products.js`:

```
ticket · hotel · insurance · plan · checkin · migration · simcard · car
finca · tour · convention · restaurant · visa · passport · pet
```

`detalle_venta.categoria` es un enum de Postgres (`ProductCategory`). Añadir una
categoría se hace en el catálogo y en el enum, no repartido por quince sitios.

**Productos dentro de un plan:** un plan puede contener vuelos, hotelería y seguros.
Se guardan con `parentDetalleId` apuntando al plan, y **solo aparecen dentro del GET de
su plan**, nunca en el de su propia categoría.

### Vuelos y check-in

La pantalla vive en `/flights` (antes `/itineraries`, que redirige) y la sirve
`/api/flights`. El módulo de permisos sigue llamándose `itineraries`, porque es una clave
almacenada en `permisos_rol`.

```
GET  /flights                              calendario: un tramo por fila, filtrable por fechas
GET  /flights/checkins                     check-ins, con meta.counts por estado
PUT  /flights/:id/checkin                  registra el check-in de UN tramo y envía los adjuntos
POST /flights/:id/checkin/cancellation     cancela el check-in; el motivo es obligatorio
```

**El estado del check-in vive en `tramos_vuelo.checkin_status`, por tramo.** No en el
producto: el check-in aéreo se hace vuelo a vuelo, y con el estado a nivel de
`prod_tiqueteria` hacer el check-in de la ida marcaría el regreso como realizado y lo
haría desaparecer de la lista de pendientes sin que nadie lo hubiera hecho.

`prod_tiqueteria.checkin_status` se conserva porque la lee el detalle de venta
(`catalog/products.js`), y se mantiene como **agregado**: pasa a `realizado` solo cuando
lo están todos los tramos del producto. Ese recálculo va en la misma transacción que la
escritura del tramo.

**`critico` no se almacena.** Depende de la hora actual, así que guardarlo exigiría un
cron y quedaría desincronizado. Se deriva: pendiente y salida dentro de las próximas 48
horas. Por eso `?status=critico` no es una igualdad de enum sino un predicado compuesto,
y por eso `meta.counts.critico` sale de un `count` aparte y no del `groupBy` —agrupar por
la columna daría siempre 0—. Es un **subconjunto** de `pendiente`, no un estado disjunto:
si excluyera a los críticos de la lista de pendientes, los vuelos más urgentes
desaparecerían justo de la pantalla que sirve para no olvidarlos.

`checkin_status` es nullable, así que el filtro de pendientes casa también los NULL. Con
la igualdad a secas, una fila con NULL se mostraría como pendiente pero no la encontraría
ningún filtro ni la contaría ningún contador.

El correo del check-in se envía **después** del commit, nunca dentro de la transacción, y
un fallo de envío no revierte el check-in: se devuelve `emailSent: false` con el motivo.

**La cancelación es un recurso aparte,** no un valor más del `PUT`. Cancelar exige un
motivo (`reasonCanceled`, 5-255 caracteres, `trim` antes de medir), y como endpoint propio
esa obligación la impone el schema en vez de una validación condicional según el estado
pedido, que es la clase de regla que se escapa. Guarda `canceled_at` y `reason_canceled`,
y limpia `checkin_at` porque el check-in deja de estar hecho.

`cancelado` es **terminal y disjunto**: no cuenta como pendiente, así que nunca es crítico
—sale gratis, porque el predicado de pendiente solo casa `pendiente` y NULL—. El
invariante de los contadores es `pendiente + realizado + cancelado == total`, con
`critico <= pendiente`. Revertir una cancelación equivocada se hace con el `PUT`, que
limpia los dos campos: dejar el motivo puesto contradiría al estado.

En el rollup, **un tramo cancelado no bloquea**: si el resto está hecho el producto queda
`realizado`, porque un tramo que ya no se vuela no puede dejarlo pendiente para siempre.
Si todos están cancelados, el producto es `cancelado`.

En el calendario el **rojo es cancelado**. Antes lo usaba "vencido", que pasó a ámbar: con
los dos en rojo el color no distinguiría "el check-in se pasó de fecha" de "el vuelo se
canceló".

**Las fechas son días de Bogotá.** `dateFrom` y `dateTo` de `GET /flights` y
`GET /flights/checkins` son `AAAA-MM-DD` (o un instante, del que se toma su día de Bogotá) y
**ambos días entran**: por dentro es `salida >= desde AND salida < día siguiente`. El navegador
manda el mes como dos cadenas, no con `toISOString()`, que lo corría según su zona. Los vuelos
de paquete reciben el mismo rango en SQL.

**Ida o regreso se deduce al leer,** no se guarda. En un `round_trip` los tramos se ordenan por
salida y se corta en el mayor hueco entre uno y el siguiente. Falla solo si una escala dura más
que la estancia. Ver `docs/designs/vuelos-fechas-de-bogota-y-direccion.md`.

**Cada tramo lleva su aerolínea** (la del producto es la reserva) y su estado de check-in.

**El alta de un tiquete solo acepta aeropuertos y planes de equipaje que existen.** Un
aeropuerto desconocido o un plan inexistente dan 422 con el campo (`ticketData.0.legs.1.origin`);
ya no hay aeropuerto comodín `UNK`. El plan de equipaje llega como el texto del selector,
`"<aerolínea> - <tarifa>"`, o como id.

**El resumen del producto se recalcula bajo bloqueo de fila** (`SELECT … FOR UPDATE` en
`recalcularProducto`): sin él, dos check-ins simultáneos en tramos distintos dejaban el producto
pendiente con todos los tramos hechos.

**Los vuelos de un paquete** se leen de `prod_planes` (ida y regreso, con
`checkin_status_ida/regreso`), salvo los de transporte terrestre. **No se pueden cancelar:**
no hay dónde guardar el motivo, y el servidor lo rechaza con un mensaje claro.

### Otras reglas

- `POST` devuelve **201**; `DELETE` devuelve **204** sin cuerpo. La excepción es
  `DELETE /sales/:id/payments/:id`, que devuelve el estado recalculado de la venta
  porque borrar un pago la muta y el cliente necesita el resultado.
- Los errores de validación devuelven **422** con `error.details: [{field, message}]`.
- Los recursos son sustantivos: la anulación es `POST /sales/:id/cancellation`.
- Nunca interpolar valores en SQL. Los servicios con `$queryRawUnsafe` usan parámetros
  posicionales. Los enums de Postgres necesitan cast explícito: `?::"UserStatus"`.

### Nombres de Prisma

El schema declara los campos en **snake_case** (`monto_total`, `creado_at`,
`detalle_venta_id`). Escribirlos en camelCase no da error al programar: Prisma falla en
ejecución, y solo si esa rama llega a ejecutarse. Así estuvieron rotos durante meses
`createSale` con productos, los 45 endpoints de producto, `getClientById`,
`updatePermissions`, `listPayments`, `sendVoucher` y `getResponsableById`.

La excepción es cuando el schema usa `@map`: ahí el nombre que espera Prisma es el del
**schema**, no el de la columna. `parentDetalleId @map("parent_detalle_id")` se escribe
`parentDetalleId`.

Antes de subir cambios que toquen consultas:

```bash
cd backend && pnpm check:prisma
```

Valida cada llamada contra el modelo correspondiente y sugiere el nombre correcto.
Sale con código 1 si encuentra algo, así que sirve tal cual en CI.

Cubre los literales dentro de la llamada y los objetos que `products.controller.js`
construye en sus *transforms*. Lo que **no** puede ver es un objeto armado en una
variable y pasado después a `create`: para eso está la prueba de humo, que ejercita
los endpoints de verdad.

## Permisos

Los permisos son **por rol** (`admin`, `asesor`, `freelancer`) y viven en la base de
datos, en `permisos_rol`. Se leen y editan con:

```
GET  /roles/:rol/permissions
PUT  /roles/:rol/permissions     body: { permissions: { modulo: { accion: valor } } }
```

**La base es la fuente.** `authorize.js` arranca de un objeto por defecto en el código y
superpone encima lo que diga `permisos_rol`. Comprobado cambiando un valor en la tabla:
con `sales.view = all` el asesor ve 8 de 8 ventas; con `own`, 1 de 8.

Las constantes de `frontend/src/types/index.tsx` son la red de seguridad para cuando esa
petición aún no ha respondido o falla, **nunca la fuente**. `DataContext` las reutiliza:
tenía una cuarta copia escrita a mano, con valores propios que contradecían al backend.

### Al añadir un módulo o una acción

Hay que tocar **tres** sitios, y omitir cualquiera falla en silencio:

1. `roles.service.js` → `MODULE_ACTIONS`, y `SCOPED_VIEW_MODULES` si su `view` tiene
   alcance (`all` / `own` / `none`) en vez de sí/no. `getPermissions` deriva los módulos
   de `MODULE_ACTIONS`, así que ahí no hay que repetir nada.
2. `authorize.js` → `ADMIN_PERMISSIONS` y `ROLE_DEFAULT_PERMISSIONS`. **Imprescindible:**
   la superposición solo aplica un valor `if (pr.accion in mod)`, así que un permiso que
   no exista en ese objeto se guarda en la base y se ignora sin avisar.
3. `frontend/src/types/index.tsx` → `RolePermissions` y las tres constantes.

Las filas de la tabla `permisos` no hay que crearlas a mano: `updatePermissions` las crea
al guardar si no existen.

### La ruta tiene que llamar a `authorize`

`auth` solo comprueba que el token sea válido. Sin `authorize` no hay `req.permissionScope`
y el servicio devuelve datos globales. Esto costó cuatro agujeros reales:

- **Comisiones**: sus seis rutas iban solo con `auth`. El asesor tenía `commissions.* =
  false` y podía leer, crear, editar y **borrar** comisionistas y liquidaciones.
- **Stats**: cuatro de cinco endpoints sin `authorize`. Un asesor veía el rendimiento de
  todos los demás asesores y los mejores clientes de la agencia.
- **`GET /roles/:rol/permissions`**: sin comprobar, mientras el `PUT` sí.
- **Responsables**: cerrado, pero con un `requireAdmin` a mano que comparaba el rol y
  saltaba el sistema. Ahora va por `authorize('responsables', ...)`.

Que un rechazo devuelva **404 o 422 en lugar de 403** es la señal de que la autorización
no corrió: la petición llegó al manejador y falló buscando o validando.

### Alcance solo donde se puede aplicar

`responsables` es un sí/no, no `all`/`own`/`none`: su tabla no tiene columna de dueño, así
que un `own` se comportaría como `all` sin avisar.

`itineraries` sí tiene alcance —`flights.service.js` lo aplica— y faltaba en
`SCOPED_VIEW_MODULES`: la lectura devolvía `false` para un `own` guardado, así que la
interfaz lo mostraba apagado mientras el backend seguía dejando pasar.

`users` y `config` ya son configurables. Siguen en `view: true` por defecto porque el
asistente de ventas necesita los catálogos y la lista de asesores; revocarlos rompe crear
una venta, pero ahora al menos se puede.

### Los roles fijos y el `superadmin`

Hay dos roles cuyos permisos **no salen de la base**, y por tanto no se editan:

| Rol | Qué puede | Por qué es fijo |
|---|---|---|
| `superadmin` | todo, **incluido reescribir permisos** | si alguien pudiera quitarle permisos, nadie podría devolvérselos |
| `admin` | todo **menos** editar permisos | evita que alguien se bloquee fuera del sistema |

`superadmin` lo tiene el usuario 1 (Admin Nexus). Es el único con
`permissions.edit`, así que es el único que puede cambiar lo que puede hacer un rol.

`PUT /roles/:rol/permissions` rechaza los dos con un 400: la pantalla los ofrecía como
editables y guardar no hacía nada, que es peor que no dejar. El selector de la interfaz
solo lista `asesor` y `freelancer`.

**Editar permisos es su propio módulo, no `config.edit`.** Compartían llave con el
catálogo (aerolíneas, proveedores, métodos de pago), así que cualquiera que pudiera
añadir una aerolínea podía además reescribir los permisos de todos los roles.

Y ojo con `PUT /roles/:rol/permissions`: **reemplaza el rol entero**, no fusiona. Enviar
`{ sales: { view: 'own' } }` deja al rol con ese único permiso y borra los demás.

Los permisos individuales por usuario se retiraron: la tabla estaba vacía y el endpoint
que los guardaba nunca llegó a funcionar.

## Documentación

- `docs/designs/` — decisiones de diseño, con el problema, las alternativas descartadas
  y el resultado medido.
- `docs/specs/` — trabajo dirigido por especificación, una carpeta numerada por spec con `spec.md`
  (qué y cómo se comprueba), `plan.md` (cómo) y `tasks.md` (hecho y pendiente, con lo verificado).
  El listado de la carpeta es el índice; no se repite aquí para que no quede desfasado.
- `docs/decisions/` — decisiones de arquitectura (p. ej. la multiempresa) con las alternativas descartadas.
- `docs/architecture/overview.md` — visión general de paquetes, despliegue, tenencia y permisos.

## Herramientas de agentes

`skills-lock.json` es el manifiesto de las skills que el equipo usa en este proyecto.
Para reinstalarlas:

```bash
npx skills add <owner/repo@skill>
```
