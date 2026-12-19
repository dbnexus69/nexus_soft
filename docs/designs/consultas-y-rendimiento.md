# Consultas, rendimiento y convenciones de la API

Por qué la API y sus consultas tienen la forma que tienen, con las mediciones que lo decidieron. Las reglas vigentes
están en `.claude/rules/backend.md` y `.claude/rules/database.md`; este documento explica su porqué.

## Paginación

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

## SQL tipado para lo que el API no expresa

Las consultas que necesitan `SUM`, `CASE`, `COUNT FILTER` o CTEs viven en
`backend/prisma/sql/*.sql` y se llaman con `$queryRawTyped()`. Prisma **las valida contra
la base al generar el cliente**, así que una columna mal escrita o un cast imposible
rompen el build en vez de la petición — es la red de seguridad que `check:prisma` no
puede dar, porque no puede mirar dentro de una cadena de SQL.

Requisitos y avisos:

- `previewFeatures = ["typedSql"]` en el generador. Es una *preview*.
- `build` y `db:generate` llevan `--sql`. **Sin él, `@prisma/client/sql` no existe** en un
  clon nuevo y el servicio falla al importar.
- El build **necesita conexión a la base**: `prisma generate --sql` valida cada consulta contra ella.
- **Los filtros opcionales van dentro del SQL**, no concatenados: TypedSQL necesita una
  consulta estática. El patrón es `AND ($1::timestamptz IS NULL OR creado_at >= $1)`.
- En este backend, que es JavaScript sin `tsc`, **la comprobación de tipos en compilación
  no aporta nada**: nadie lee los `.d.ts` generados. Lo que se gana es la validación del
  SQL en el build y que la parametrización sea obligatoria por API.

## No partir una consulta agregada en varias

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

## Objetos o SQL crudo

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

## Nunca calcular totales en el navegador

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

## Cargar solo lo que se pide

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

## Selectores con muchas opciones

Usar `AsyncCombobox`, que busca en el servidor, en vez de cargar el catálogo entero.
Cuando de verdad haga falta la lista completa en memoria, `api/fetchAll.ts` recorre
todas las páginas: pedir `perPage: 100` y quedarse con lo que venga corta la lista en
silencio en cuanto hay más de 100 registros.

## Categorías de producto

Las categorías tienen **un solo nombre** en todo el sistema —segmento de URL, valor
de `detalle_venta.categoria` y clave del catálogo— definido en
`backend/src/catalog/products.js` (la lista vigente es su `SLUGS`).

`detalle_venta.categoria` es un enum de Postgres (`ProductCategory`). Añadir una
categoría se hace en el catálogo y en el enum, no repartida por cada sitio que la usa.

**Productos dentro de un plan:** un plan puede contener vuelos, hotelería y seguros.
Se guardan con `parentDetalleId` apuntando al plan, y **solo aparecen dentro del GET de
su plan**, nunca en el de su propia categoría.

## Otras reglas

- `POST` devuelve **201**; `DELETE` devuelve **204** sin cuerpo.
- Los errores de validación devuelven **422** con `error.details: [{field, message}]`.
- Los recursos son sustantivos: la anulación es `POST /sales/:id/cancellation`.
- Nunca interpolar valores en SQL. Los servicios con `$queryRawUnsafe` usan parámetros
  posicionales. Los enums de Postgres necesitan cast explícito: `?::"UserStatus"`.

## Nombres de Prisma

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
