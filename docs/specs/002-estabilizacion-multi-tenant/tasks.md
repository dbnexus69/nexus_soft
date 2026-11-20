# Tareas — Spec 002

Cada tarea deja el sistema funcionando. Ninguna se da por hecha sin su comprobación.

Leyenda: `[x]` hecho · `[~]` hecho, con algo por confirmar · `[ ]` pendiente

**Estado (2026-10-03).** Hechas T0–T11, T15–T23 (T4, T5 y T20 confirmadas en el navegador).
Pendiente T12 (despliegue, cuando haya hosting). T14 (deuda menor) cerrada el 2026-10-15.
T13 fuera de alcance: `moon-travel` es de otro proyecto.

---

## T0 · La barrera estaba inerte en esta máquina `[x]`

`DATABASE_URL` del `.env` local usaba `postgres.<ref>`, que tiene `BYPASSRLS`. Las 44 políticas
estaban puestas y no filtraban nada: las tres agencias veían las mismas ventas y los mismos usuarios,
sin un solo error. `pnpm test:aislamiento` lo detectaba, pero solo si alguien lo corría: se corta en
su primera comprobación.

El rol `app_nexus` existía y estaba bien montado (sin `BYPASSRLS`, con permisos sobre las tablas,
las secuencias y las funciones `app_*`). Su contraseña se había generado en la T2 de la spec 001 y
escrita solo en el `.env` de quien la creó: nadie más la tenía, y la base nunca la muestra.

**Lo hecho:** se restableció con `ALTER ROLE` y una contraseña aleatoria escrita directamente en el
`.env` sin pasar por pantalla. Se cambió `DATABASE_URL` a `app_nexus.<ref>`, conservando host, puerto
y parámetros del pooler, y de paso `connection_limit=1` pasó a `10&pool_timeout=20`, que es lo que el
README exige.

**Comprobado:** conecta como `app_nexus` con `rolbypassrls = false` · `pnpm test:aislamiento` pasa
las 15 comprobaciones · los catálogos compartidos (18 aerolíneas, 57 aeropuertos) son iguales para las
tres agencias y los propios (proveedores, tarjetas) son distintos.

**Efecto que hay que comunicar:** la contraseña anterior de `app_nexus` deja de valer. Quien la tenga
—otro `.env`, el hosting— debe pedir la nueva. La base `nexus-bd` es compartida con otra persona.

## T1 · El servidor se niega a arrancar con un rol que salta la RLS `[x]`

Es el arreglo de fondo de T0, y salda la deuda que la T4 de la 001 dejó apuntada ("merece una
comprobación al arrancar"). `src/index.js` consulta el rol de la conexión antes de abrir el puerto y
sale con código 1 si salta la RLS o si no puede comprobarlo. Detalle de la decisión en `plan.md`.

**Comprobado**, arrancando el servidor real en otro puerto: con el `.env` (rol `app_nexus`) levanta y
`/api/health` da 200. Forzando `postgres` por variable de entorno: sale con código 1, con el mensaje
que dice qué rol usó y qué hacer, y no llega a abrir el puerto.

## T2 · Suplantación: entrar, salir, cerrar sesión y suspender `[x]`

Cuatro fallos, todos en el mismo punto ciego: **al suplantar, la empresa del usuario y la empresa en la
que trabaja dejan de ser la misma**, y cada sitio que asumía que lo eran fallaba en silencio.

- **Salir no hacía nada.** `/auth/me` no devolvía `empresaId` ni `empresaSlug` (el login sí). Entrar
  en una agencia recarga la página, y tras la recarga el usuario se rehidrata solo con `/auth/me`. El
  manejador del botón empezaba con `if (user.suplantacionId && user.empresaId)`: la segunda mitad era
  falsa y se iba sin pedir nada ni avisar. El aviso rojo sí salía, porque solo mira `suplantacionId`.
  El registro de la 001 del 2026-09-12 daba esto por arreglado: se había corregido el 404 de `/auth/me`
  al leer al superadmin en la agencia visitada, pero no el campo que faltaba.
- **Cerrar sesión durante una suplantación no la cerraba.** La fila de `sesiones` vive en la empresa
  de origen y el borrado corría en la de destino: la política no la veía y `deleteMany` borraba cero
  filas sin error. Como la caché sí se olvidaba, la siguiente petición volvía a la base, encontraba la
  fila intacta y revalidaba el token.
- **Suspender una agencia dejaba entrar hasta cinco minutos más.** Se borraban sus sesiones, pero el
  middleware devuelve desde la caché antes de mirar la fila.
- **En el navegador:** el borrador del asistente de venta no llevaba la empresa en la clave y saltaba
  de una agencia a otra; suplantar una segunda agencia desde dentro de la primera pisaba el token
  original del superadmin, y cerrar sesión dejaba ese token, que es válido, en el `localStorage`.

**Lo hecho:** `me` devuelve los dos campos de la empresa de trabajo y `getMe()` está tipado con el
contrato del login · el botón solo exige `suplantacionId` y muestra el error si falla · el
controlador de `logout` abre el contexto de la empresa de origen · la caché guarda la empresa del
usuario y `olvidarEmpresa` la invalida por agencia · la clave del borrador lleva la empresa · el token
original no se pisa y se borra al cerrar sesión, junto con las cachés.

**Comprobado:** `tsc --noEmit` limpio · `me` reproducido contra la base devuelve `empresaId` y
`empresaSlug` · el verificador de T3 confirma que un admin de agencia recibe 403 al intentar suplantar
o suspender otra.

**Cerrado el 2026-09-27, con un superadmin real (`admin@nexus.com`) contra `Test-agency`:**
- **Entrar:** token de suplantación real inyectado en `localStorage` igual que hace `suplantar()`; al
  recargar, la marca cambia a la agencia visitada y sale el aviso rojo "Estás operando en nombre de
  Test-agency" con el botón *Salir*.
- **Salir:** vuelve a "DB Nexus" sin el aviso; en la base, `suplantaciones.terminada_at` queda puesto.
- **Cerrar sesión durante una suplantación:** `POST /auth/logout` con el token de suplantación borra
  la fila real de `sesiones` (la de la empresa de origen) — comprobado en la base antes (existe) y
  después (no existe).
- **Suspender expulsa al instante:** probado con una sesión normal (no superadmin) de una agencia
  desechable — el mismo token que daba 200 antes de suspender da 401 `SESSION_REVOKED` inmediatamente
  después, sin esperar el TTL de la caché. Con el superadmin suplantando la agencia suspendida, el
  mismo token **sigue funcionando**: no es un fallo, es la regla que ya documenta `authCache.js`
  (`olvidarEmpresa` compara contra la empresa del usuario, no la que visita, justo para no cortarle el
  soporte al superadmin en el momento en que más hace falta).

**B7 y B8 cumplidos.**

## T3 · Verificación del aislamiento por la API `[x]`

Dos agencias de prueba con un admin en cada una, datos creados por la API real y ataques en los dos
sentidos. Diseño en `plan.md` y en la sección de más abajo.

**Comprobado (80 comprobaciones, 0 fallos):**

| Qué | Resultado |
|---|---|
| Listados: 24 rutas x 3 pasadas x 2 sentidos | 144 lecturas sin rastro de la otra agencia |
| Acceso por id a lo ajeno: leer, editar, borrar, en clientes, ventas (con pagos, cancelación, productos), usuarios, responsables, comisionistas y proveedores | 52 intentos, ninguno 2xx; los datos ajenos quedan idénticos antes y después |
| El hueco que señalaba la auditoría: `PUT`/`DELETE` de un producto ajeno pasando una venta propia | Rechazado con 404: la RLS lo cubre |
| Altas con ids de otra agencia | 10 intentos, todos 400, y el recuento de ventas no cambia |
| Sin sesión / token falso | 401 |
| Un admin de agencia sobre `/companies`, suplantar, suspender, reescribir permisos | 403 |
| Ficheros: voucher de A sin sesión, con la de B, con la de A | 401, 404, 200 |
| Numeración, con seis altas simultáneas | Cada agencia recibe 3, 4 y 5, sin choques ni huecos |
| Roles y permisos | Cada agencia tiene sus tres roles, y ningún permiso apunta a un rol de otra |

Los 54 errores que el servidor registra en una corrida son los rechazos esperados: 38 "no
encontrado", 10 "no existe" de las altas cruzadas y 6 `update`/`delete` de filas que la base no ve.

**Lo que no cubre:** la suplantación de punta a punta, el check-in de vuelos con archivos (usa el
arreglo de T3a, pero no hay vuelo de prueba), el logo de agencia, las liquidaciones de comisiones y
los usuarios que no son admin (`asesor`, `freelancer`).

**Dos fallos que solo existen con la barrera puesta**, y por eso solo salieron aquí:

### T3a · Las subidas daban 404 sobre recursos propios `[x]`

Voucher, avatar de usuario, avatar de cliente, check-in y logo. Todas usan `multer`, que lee el
request en callbacks de eventos: el `AsyncLocalStorage` se pierde, el handler corre sin empresa y la
política no deja ver ni la fila que se acaba de autenticar. El avatar del propio usuario respondía
`Usuario no encontrado`. Con `postgres` funcionaba, por eso nadie lo vio.

**Lo hecho:** `middleware/conservarContexto.js`, aplicado en `upload.js` y `uploadLogo.js` sin tocar
las rutas.

**Comprobado:** voucher y avatares propios 200 · ajenos 404 · sin sesión 401 · el otro tenant queda
sin avatar ni voucher.

**Un efecto lateral, anotado:** `multer` escribe el fichero a disco **antes** de que el handler
decida. Una subida rechazada (por ser de otra agencia) deja igualmente un fichero huérfano en
`uploads/`. No filtra nada, pero llena disco.

### T3b · Los 500 intermitentes en dashboard y estadísticas `[x]`

En la primera corrida fallaron `/sales`, `/config/all` y `/stats/attention`; en otra, `/stats/dashboard`
con `Transaction not found`. No se repetían al pedirlos en serie, y no había registro del servidor de
la primera vez. Medido después: la ida y vuelta al pooler desde esta máquina es de 0,8 a 1,2 s, y
`/stats/attention` falló 3 de 25 veces con `Unable to start a transaction in the given time`, con una
llamada de 49 s. Prisma da 2 s para abrir una transacción interactiva y 5 s para terminarla; el
dashboard abre una con seis consultas dentro.

**Lo hecho:** `transaccion()` pasa 10 s y 30 s por defecto (`plan.md`, decisión 5).

**Comprobado:** 25 llamadas seguidas a cada uno de los cuatro endpoints con transacción: 0 errores de
100, y el máximo de `/stats/attention` baja de 49 s a 1,4 s. Medianas: dashboard 2,0 s, atención
1,3 s, config 1,3 s, ventas 1,1 s.

## T4 · Ventas: campos que el asistente perdía `[x]`

`createSale` leía nombres de campo distintos de los que manda el formulario, y guardaba `null` o un
valor por defecto sin avisar. El endpoint suelto de cada categoría usaba los nombres correctos: el
fallo estaba solo en el camino del asistente. Es la misma familia que corrigió el commit `40661a3`,
con cinco casos que sobrevivieron.

| Categoría | Manda el formulario | Leía `createSale` | Efecto |
|---|---|---|---|
| Migración | `requestedDocType` | `tramiteType` | Trámite migratorio siempre `null` |
| Auto | `mainDriver` | `driverName` | Conductor principal `null` |
| Finca | `responsibleName` | `responsible` | Responsable `null` |
| Restaurante | `peopleCount`, `dietaryRestrictions` (lista) | `personsCount`, `dietRestrictions` | Comensales siempre 1, sin dieta |
| Convención | `requiredSpace`, `avEquipment`, `hasCatering` | `spaceRequired`, y los otros dos ni se leían | Sin espacio, equipo audiovisual ni catering |

**Comprobado:** `check:prisma` limpio · cada nombre contrastado con su formulario del frontend.

**Por confirmar:** no hay prueba automática de que una venta creada con cada categoría conserve todos
sus campos. **Las ventas ya guardadas con esos campos vacíos no se reparan.**

*Anotado sin arreglar:* el formulario de migración manda el número de documento como `docNumber`,
mientras el contrato de lectura y el endpoint suelto usan `passportNumber`. Cada camino es coherente
consigo mismo; conviene comprobar que el modal de edición no los cruza.

**Confirmado en el navegador (2026-10-03)**, con una agencia desechable (`verif-ui-*`): un restaurante
creado desde el asistente guarda comensales, mesa, menú, ocasión y celular; y una venta con las cinco
categorías, con los nombres de campo del formulario, devuelve trámite, conductor, responsable, dieta
(`"Vegano, Halal"`), espacio, equipo audiovisual y catering.

**Salió un sexto caso de la misma familia: el proveedor.** Las 11 categorías que usan
`FinancialSection` (check-in, migración, SIM, auto, finca, tour, convención, restaurante, visa,
pasaporte, mascotas) mandan el proveedor como `supplierName`, y `createSale` solo escribía
`proveedor_id` en tiquete, hotel, seguro y plan, que lo mandan como `supplier`: el proveedor elegido se
perdía siempre (`supplier: null` al leer). Ahora esos 11 inserts escriben
`proveedor_id: findProveedorId(x.supplierName)`. **Comprobado:** restaurante y tour vuelven con
"Proveedor Prueba" (y con otra capitalización también); `check:prisma` limpio. Las ventas ya guardadas
sin proveedor no se reparan.

## T5 · Una sola copia de los catálogos de gestión interna `[x]`

Al crear una aerolínea en gestión interna no aparecía en el selector del tiquete. La pantalla de
configuración leía y escribía un `ConfigContext` con su propio estado, y el asistente de venta leía el
de `DataContext`: dos copias del mismo catálogo que nada mantenía en sincronía, hasta el siguiente
inicio de sesión. Es el patrón que ya se corrigió para ventas
(`docs/designs/retirar-rama-sales-datacontext.md`), sin aplicar todavía a configuración.

**Lo hecho:** `Config.tsx` usa `useData()`; se retiran `ConfigContext.tsx` y `hooks/useConfig.ts`, y
el tipo `ConfigData` que quedaba duplicado. Alcanza a los ocho catálogos, no solo a las aerolíneas. Los
paquetes no compartían el bug: el formulario de planes los pide fresco cada vez.

**Comprobado:** `tsc --noEmit` limpio · el backend devuelve las 18 aerolíneas a cualquier agencia
(catálogo compartido, sin RLS).

**Confirmado en el navegador (2026-10-03):** una tarjeta creada en gestión interna ("Visa Prueba T5",
terminada en 5555) aparece en el selector de pago al proveedor del asistente sin recargar la página.

## T6 · Rama y base al día `[x]`

`nexus-bd` tenía aplicadas dos migraciones de otra persona que `feat-dbmoon` no tenía:
`cerrar_la_api_rest_de_supabase` y `sin_permisos_para_anon_ni_authenticated`, que quitan a `anon` y
`authenticated` (la API REST pública de Supabase) todo acceso a la base. Las traía un commit de
`origin/main`.

**Lo hecho:** merge de `origin/main` en la rama. `CLAUDE.md` existía en las dos con contenido
distinto: se fusionó tomando de `main` las secciones de migraciones y tenencia, conservando las
convenciones de API y permisos de esta rama, y corrigiendo tres datos de `main` que no coincidían con
el código (la clave del token es `nexus_token`; el comodín `*.vercel.app` ya no está en el CORS; las
subcarpetas de `sales/`).

**Comprobado:** `prisma migrate status` → "Database schema is up to date", 14 migraciones · el aviso
de seguridad de Supabase sale vacío · `anon` y `authenticated` no pueden leer `ventas`.

**Cerrado el 2026-09-25:** los cambios de T1, T3a y T3b van en el commit `e697576`, ya en
`origin/feat-dbmoon`, y `feat-bayrol` está en ese mismo commit.

**Cómo se trabaja con dos ramas:** `feat-bayrol` y `feat-dbmoon` son las dos ramas de trabajo de
esta spec, una por persona, sobre la misma base `nexus-bd`. Cada una se pone al día con la otra
antes de tocar la base: una migración aplicada desde una rama que la otra no tiene deja
`migrate status` desincronizado para quien no la tiene, que es lo que obligó a hacer esta tarea.

---

## Después de la verificación

## T7 · El dinero de una venta `[x]`

Cuatro fallos de la auditoría de ventas, anteriores al multi-tenant, y un quinto, peor, que salió al
leer el código. Ninguno tiene nada que ver con la RLS.

- **Sobrepago sin control.** `registerPayment` solo limitaba el monto en la rama `isTotal`: un pago
  manual mayor que la deuda se aceptaba y dejaba lo pagado por encima del total. Lo mismo en el alta:
  los abonos de `createSale` no se comparaban con el total.
- **Carrera en "saldar todo".** El pendiente se leía sin bloqueo: dos pagos simultáneos con `isTotal`
  leían el mismo pendiente y se insertaban los dos.
- **Anular no liberaba la comisión.** El acumulado de comisionistas sumaba `monto_comision_neto` de
  todas las ventas con `comision_liquidada = false`, sin excluir anuladas ni borradas, y
  `createSettlement` no miraba el estado. En la base había una venta borrada sumando al acumulado.
- **La comisión al crear no se redondeaba.** `createSale` guardaba `Number(x) || 0`; `updateSale` sí
  pasaba por `aCentimos`.
- **Liquidar no liquidaba nada** (encontrado aquí). La pantalla manda `amount` y nunca `salesIds`, y
  el servicio solo marcaba las ventas de `salesIds`: la liquidación se guardaba sin ventas, ninguna
  pasaba a liquidada y el mismo acumulado se podía volver a pagar. El monto era el que llegara en el
  cuerpo. En la base no hay ninguna liquidación todavía, así que no hay datos que reparar.

**Lo hecho:**
- `bloquearVenta` (`saleTotals.js`): `SELECT … FOR UPDATE` sobre la venta antes de leer importes.
  `registerPayment` lo usa y rechaza con 400 un pago mayor que el pendiente, o sobre una venta ya
  pagada.
- `createSale` redondea la comisión y los abonos con `aCentimos`, y tras `recalcularVenta` rechaza
  (y deshace la venta) si los abonos superan el total.
- `voidSale` rechaza anular dos veces. No toca importes ni pagos: los pagos registran dinero que
  entró (devolverlo es otra operación) y una comisión ya liquidada se pagó y no se revierte.
- `commissions.service.js`: una sola definición, `VENTA_CON_COMISION_PENDIENTE` (no liquidada, no
  borrada, no anulada), compartida por el acumulado y la liquidación.
- `createSettlement` decide qué se paga: sin `salesIds`, todo lo pendiente; con `salesIds`, solo
  esas y todas pendientes (400 si no). Bloquea las ventas antes de sumar, calcula el monto, y si el
  `amount` recibido no coincide con esa suma responde 409. Comprueba el comisionista y el método de
  pago. `amount` pasa a ser opcional en el esquema.

**Comprobado** con el servidor real, `app_nexus` y una agencia `verif-t7-*` montada y desmontada
(27 comprobaciones, 0 fallos): la comisión se guarda en céntimos (100,456 → 100,46) · abonos por
encima del total: 400 y la venta no se crea · pago manual mayor que la deuda: 400 · **dos "saldar
todo" simultáneos: uno 200 y el otro 400 "La venta ya está pagada"**, con lo pagado igual al total y
dos pagos · pagar una venta pagada: 400 · anular dos veces: 400 · el acumulado excluye la anulada y
la borrada · liquidar con monto distinto: 409, con una venta anulada: 400, con un método de pago
inexistente: 400, y ningún rechazo deja liquidación · liquidar como la pantalla: 201, el monto lo
pone el servidor, marca A, B y C (no la anulada) y el acumulado vuelve a 0 · liquidar sin
pendientes: 400 · **dos liquidaciones simultáneas: una 201 y otra 400**, la venta se paga una vez.
`check:prisma` limpio. **B12 cumplido.**

El verificador vive en el scratchpad de la sesión, fuera del repo: pasarlo a `backend/tests/` es
parte de T11.

**Los mensajes de la liquidación** (2026-09-25). Ningún error de la pantalla de comisionistas llegaba
al usuario, no solo los de liquidar: `useCommissions` relanzaba cada error como
`new Error(err.message)`, que descarta la respuesta, y la página leía `response.data.message` en vez de
`response.data.error.message`. Crear, editar, borrar y liquidar enseñaban siempre el texto genérico.

- Cada rechazo de `POST /commissions/settlements` lleva su `code` y un mensaje escrito para quien
  liquida, con el nombre del comisionista y el número de venta que ve la agencia (antes salía el id
  interno): `SETTLEMENT_AMOUNT_CHANGED` (409), `NO_PENDING_COMMISSIONS`, `SALES_NOT_SETTLEABLE` y
  `PAYMENT_METHOD_NOT_FOUND` (400). `AppError` acepta `details`, que el manejador de errores devuelve
  en `error.details`; en el 409 y en "sin pendientes", `details` trae el acumulado actual en `value`.
- En pantalla, el rechazo se enseña dentro del modal, junto al botón. Con 409 o sin pendientes, el
  modal pasa a mostrar la cifra de la base y la lista se refresca; sin nada pendiente el botón se
  deshabilita. Un canal de pago que ya no existe marca su campo.
- El historial leía `data.commissionSettlements` de `DataContext`, una segunda copia que nadie
  refrescaba al liquidar: la liquidación recién hecha no aparecía. Pasa a la lista del hook, paginada.

**Comprobado en pantalla** con una agencia de prueba montada y desmontada: con el modal abierto se
añade una venta por detrás y confirmar da el 409 dentro del modal, con el monto actualizado de
$55.000 a $65.000; confirmar otra vez liquida y la liquidación aparece en el historial. Anulando por
detrás las ventas pendientes, confirmar da el 400 "no tiene comisiones pendientes", el monto pasa a
$0 y el botón queda deshabilitado. `tsc` limpio y el verificador por la API sigue en verde.

*Resuelto después (2026-09-25):*
- **La fecha de una liquidación salía un día antes.** Se elegía el 25 y el historial decía el 24:
  `new Date('2026-09-25')` es medianoche UTC y se formateaba con la hora del servidor (UTC-5). Ahora se
  guarda como día de Colombia (`enHoraColombia`) y se lee con `fechaEnColombia`, nuevo en
  `utils/fechas.js`; los filtros `dateFrom`/`dateTo` cubren el día entero de Colombia. Comprobado por la
  API con el servidor en hora de Bogotá y en UTC (el 25 se guarda, se lee y se filtra como el 25, y
  el 24 y el 26 no lo encuentran) y en pantalla.
- `DataContext` tenía `commissionSettlements`, `fetchSettlements` y `refreshSettlements`, que nadie
  llamaba (no se descargaban al iniciar sesión, como se anotó antes: era código muerto). Retirados,
  junto con el campo de `AppData`.
- Editar un producto ya no es posible (T8). Borrarlo sí: ver la nota de T8.

## T8 · Los tramos de un tiquete no se pueden editar `[x]` — cerrada retirando la edición

> **2026-11-17:** la decisión de cerrar la edición la reemplaza la spec 045 (`docs/specs/045-corregir-servicios-venta/`): los servicios de una venta se corrigen con `PUT /sales/:id/products/:lineId`, con su propio permiso (`sales.correct`) y por el mismo código que los crea, tramos incluidos.

El `update` de `products.controller.js` nunca leía `legs` ni escribía en `tramos_vuelo`: un `PUT` con
tramos modificados los ignoraba sin error.

**Decisión (2026-09-25): los productos de una venta no se editan.** Ninguna pantalla lo hacía:
`updateProduct` estaba en `api/sales.ts` desde el primer commit (`94385ba`) y nada lo llamaba, ni con
`PUT` ni con `PATCH`. El check-in de vuelos no pasa por aquí: usa `PUT /flights/:id/checkin`, con su
propio servicio (el `productsController.updateCheckin` que se retira es el de la *categoría* de
producto "checkin", sin uso). En vez de arreglar un camino que nadie usa, se retira:

- Los 15 `PUT /sales/:saleId/products/<categoría>/:productId` y el `PATCH` genérico, con el manejador
  `update`, `ACTUALIZADORES` y `patchProducto`. `updateProduct` sale del frontend.
- Cualquier ruta inexistente bajo `/api` responde 404 en el formato de la API (`ROUTE_NOT_FOUND`); antes
  era la página HTML de Express ("Cannot PUT …").
- Lo que la pantalla llamaba "editar" una venta es gestionar sus abonos: `SaleEditModal` pasa a
  `SalePaymentsModal` (prop `sale`, sin las props `user` ni `onAddSale`, que no se usaban),
  `onEdit`/`canEditThis` a `onManagePayments`/`canManagePayments` y el botón dice "Gestionar abonos".
  Conserva `onUpdateSale` porque ahí también se cambia la fecha de vencimiento del crédito.

**Comprobado** con el servidor real y una agencia de prueba montada y desmontada: `PUT` y `PATCH` de
un producto responden 404 `ROUTE_NOT_FOUND` y el producto queda intacto · añadir un producto sigue
(201, el total pasa de 1000 a 1500) y borrarlo también (204). En pantalla, "Gestionar abonos" abre
`SalePaymentsModal`. `tsc` y `check:prisma` limpios. **B13 cumplido, por retirada.**

*Después:* `createProduct` y `deleteProduct` tampoco los usaba ninguna pantalla, y se retiraron en T15.

## T9 · El producto y la venta no se validan entre sí `[x]`

`delete` comprueba que la línea pertenezca a la venta de la URL; `uploadVoucher` no (`update` ya no
existe, T8). Con la RLS activa no es explotable entre agencias (verificado en T3: 404), pero dentro de
una agencia se puede subir el voucher de un producto de otra venta pasando el `saleId` propio.
Igualarlo con `delete`.

**Cerrada en T15:** la subida de voucher busca la línea por `id` **y** `venta_id` de la URL. Comprobado:
con la línea de otra venta de la misma agencia responde 404, la otra venta queda sin voucher y el
archivo rechazado no queda en disco.

## T10 · La aplicación no debe poder escribir el historial de migraciones `[x]`

`app_nexus` tiene `SELECT`, `INSERT`, `UPDATE` y `DELETE` sobre `_prisma_migrations`, y no lo necesita:
las migraciones corren con `postgres`. Es una migración de una línea (`REVOKE ALL … FROM app_nexus`).
Se hace después de T6, porque toca la base compartida. **Comprobación de cierre:** B14.

**Hecho (2026-09-25):** migración `20260925160000_la_app_no_toca_el_historial_de_migraciones`,
`REVOKE ALL ON "_prisma_migrations" FROM app_nexus`. Tenía `SELECT`, `INSERT`, `UPDATE` y `DELETE`.

**Comprobado:** conectado como `app_nexus`, leer, escribir y borrar el historial dan `42501 permission
denied` · `migrate status` (con `postgres`) sigue diciendo "up to date" · `/api/health` 200,
`test:aislamiento` "Todo aislado" y el verificador de T7 en verde · aviso de seguridad de Supabase
vacío. **B14 cumplido.**

## T11 · Convertir el verificador en prueba del repo `[x]`

El verificador vivía en una carpeta temporal, fuera del repositorio. Ahora es
`backend/tests/aislamiento-api.js`, con `pnpm test:aislamiento-api`.

Levanta su propio servidor en otro puerto (`TEST_PORT`, 3917 por defecto) con el rol de la aplicación,
monta dos agencias con el servicio real de altas (`prueba-api-a-…`, `prueba-api-b-…`) más un
superadministrador de prueba dentro de la primera, y al terminar lo desmonta todo —agencias, usuarios y
los ficheros subidos— pase lo que pase. Solo toca agencias cuyo slug empieza por `prueba-api-`.
Tarda ~1–2 min por la latencia del pooler.

**Qué comprueba (58):** sin sesión y con un token inventado (401) · **A3**: un id de otra agencia
responde 404 sin revelar que existe (ver, editar, borrar, productos, abonar, cliente), los listados no
cruzan, y cada agencia numera desde 1 · **A9**: un voucher no se lee sin sesión (401) ni con la de otra
agencia (404), sí con la propia, y no se sube a una venta ajena · **un asesor**: ve a sus compañeros pero
no crea, edita ni borra usuarios (403, no 404/422), no ve ni reescribe permisos, no administra agencias,
y su listado de ventas son solo las propias (la ajena: 404; editarla o anularla, rechazado) ·
**liquidaciones**: B no puede liquidar al comisionista de A ni verlo, A liquida por el neto de la venta
(60.000), una segunda liquidación sin ventas pendientes no pasa, y cada agencia ve solo las suyas ·
**suplantación**: un admin corriente no puede (403), suplantar la propia agencia (400), suplantando se
ve la agencia visitada y nada más, `/auth/me` sigue siendo el superadministrador, crear una venta sin
asesor da un 400 claro, el rol `admin` no se reescribe (400), y al salir el token deja de valer (401).

**Comprobado:** corre en verde de punta a punta contra la base compartida y la deja limpia (0 agencias
`prueba-api-` y puerto libre al terminar).

*Dos cosas que la prueba fijó tal como están hoy, para que no se confundan con un fallo:*
- Salir de la suplantación se hace con el propio token suplantado (es el que se invalida) y responde
  **200** con un mensaje, no 204.
- Un fichero ajeno responde **404**, no el 403 que decía la 001 (A9): es lo correcto, no revelar que existe.

## T12 · Despliegue `[x]`

> **2026-11-20:** hecho en la [spec 032](../032-despliegue-vercel-render/spec.md) (Vercel y Render); el usuario confirma que está desplegado. El texto de abajo es el de antes del despliegue.

**El proyecto aún no está desplegado en ningún lado** (todo se prueba en local, ver `CLAUDE.md`);
esto aplica cuando haya un hosting. `DATABASE_URL` del hosting tiene que usar `app_nexus`; con la comprobación de T1, un despliegue que
siga con `postgres` **no arrancará**. `backend/.env.production` (local, apuntaba a otro proyecto de Supabase ajeno a
`nexus-bd`) se eliminó el 2026-10-15: el entorno de producción se configura cuando haya hosting.

## T13 · Un proyecto de Supabase sin el multi-tenant — fuera de alcance

**Cerrada el 2026-10-01 sin cambios:** `moon-travel` es la base de otro proyecto, no un entorno de
Nexus Soft. No se toca. Lo de abajo queda como contexto de por qué se anotó.

`moon-travel`, creado el 2026-09-24, tiene las 47 tablas del esquema anterior con la RLS activada y
**cero políticas**, sin migraciones y sin rol `app_nexus`. El código actual no funciona contra él (le
faltan `empresas`, `empresa_id`, `numero` y las funciones `app_*`). Si va a ser un entorno, hay que
aplicar las migraciones y crear el rol; si no, borrarlo.

## T14 · Deuda menor `[x]`

- **Coherencia de búsquedas:** unas 16 (persona por documento, rol por nombre, método de pago por
  nombre). *Avance (2026-10-03):* la del método de pago principal en `createSale` pasa de `contains` a
  coincidencia exacta sin distinguir mayúsculas (`equals` + `mode: 'insensitive'`); el frontend manda el
  nombre del catálogo, o "Mixto" con varios abonos, que no existe y queda en `NULL` como antes. Falta
  el resto, una por una: unificar el criterio exige decidir cuál es el contrato de cada una (lo mismo
  que anota la spec 003 T4 para el tipo de documento).
  *Cerrado (2026-10-15), con la regla que eligió el usuario:* método de pago, aerolínea y proveedor por
  nombre se buscan recortados y sin distinguir mayúsculas, y **un nombre que no existe es un 422 con su
  campo** en vez de una clave vacía guardada en silencio. Un solo helper, `utils/idPorNombre.js`, en los
  5 sitios: `config.service.js` (tarjeta → `paymentMethod`, política de equipaje → `airlineName`,
  paquete → `flight.airline` y `accommodation.supplier`) y `registerPayment` de `sales.service.js`
  (`method`). Queda como estaba, a propósito, el método principal de `createSale`: "Mixto" no existe y
  debe seguir en `NULL`. El resto no necesitaba cambio: la persona por documento ya compara el número
  normalizado (spec 003) contra el único `(empresa_id, documento)`; el rol por nombre se valida contra la
  base (400 si no existe); y los buscadores de las listas ya son todos sin mayúsculas (`contains` +
  `insensitive` o `ILIKE`). **Comprobado:** `node --check` y `check:prisma`; sin prueba por la API (toca la
  BD, pendiente de permiso).
- ~~**Marca por agencia:** el texto legal del voucher dice "DB Nexus", la marca de la casa parpadea
  mientras carga `/branding`, y el `<title>` es fijo.~~ Hecho (2026-10-03): el texto legal del voucher
  usa el nombre de la agencia (`DB Nexus` solo si no hay marca); el `<title>` lleva el de la agencia y
  vuelve al de `index.html` al salir; y el parpadeo era del login, que pedía la marca sin esperarla y
  antes de guardar el token, así que la primera pantalla salía con la de la casa — ahora guarda el
  token, espera la marca y recién entonces fija el usuario (al recargar ya esperaba). `tsc` limpio.
  **Confirmado en pantalla** (2026-10-08).
- ~~**Ruido en el registro:** el manejador de errores escribe con traza cada 404 de negocio.~~ Hecho
  (2026-10-03): lo previsto (4xx propios, y los errores de Prisma, Zod y multer que se traducen) escribe
  una línea `[REQUEST_REJECTED]`; `[ERROR]` con meta y traza queda para lo inesperado. Comprobado
  llamando al manejador con un `NotFoundError` y con un `Error` cualquiera.
- ~~**`.env.example`:** tiene erratas de una edición a mano (`FRONTEND_URL` con el puerto cortado y
  una línea final corrupta: `L_FROM=""FROM=""`).~~ Resuelto (commit `de9c1d8`): puerto `5173`,
  línea corrupta fuera, y el `.env.example` del frontend apunta a `/api/v1`.
- **Ids no numéricos dan 500:** 24 `parseInt(req.params…)` en 6 controladores. Un id que no es un
  número llega a Prisma como `NaN` y responde 500 en vez de 400. Lo anotó el rediseño de la
  cartera; el arreglo es un middleware de validación en los routers, no 24 parches.
  *Avance (2026-10-01):* el middleware ya existe (`middleware/numericParams.js`, `paramsNumericos`)
  y está puesto en 7 routers (clients, commissions, companies, config, responsables, sales, users).
  *Revisado (2026-10-03):* `roles` recibe un nombre de rol que ya se valida contra la base (400 si no
  existe), `uploads` recibe un nombre de fichero (`basename`) y `stats` no tiene parámetros de ruta:
  ninguno necesita el middleware. `flights` usa ids de tramo no numéricos (spec 004 ya los valida con
  400). **De paso salió otro 500 de la misma clase:** `?limit=-5` en `top-clients`, `asesor-performance`
  y `category-distribution` llegaba como `LIMIT -5` y Postgres lo rechazaba; ahora un helper (`topeDe`)
  fija el piso en 1, como ya hacía `credit-breakdown`.


## T15 · La venta se crea entera: validación en su única puerta y vouchers `[x]`

**Decisión, con las skills de diseño de API y de arquitectura backend** (esta última auditada antes de
usarla: un solo `SKILL.md` de texto, sin ejecutables, scripts, URLs, texto codificado ni caracteres
invisibles). La venta y sus productos son un **agregado**: el navegador arma el borrador (ya lo guarda
en `localStorage` por agencia y usuario) y el backend lo escribe entero en un `POST /sales`, en una
transacción. Hacerlo con una petición por producto no compensa aquí: cada ida y vuelta al pooler
cuesta 0,8–1,2 s (T3b), un fallo a mitad deja una venta a medias, una venta abandonada gastaría un
`numero` visible que no se reutiliza, y habría que añadir un estado de borrador y su limpieza.

La consecuencia es que `POST /sales` es la única puerta, y al mirarla aparecieron tres fallos,
**reproducidos por la API** antes de tocar nada:

| Fallo | Antes |
|---|---|
| "Hotel Turístico" y "Finca / Casa Rural" | 500 y la venta no se registraba: el formulario mandaba `hotel_turistico` y `finca`; el enum tenía `fincas` y no `hotel_turistico` |
| Voucher adjuntado en el asistente | Viajaba en base64 dentro de `POST /sales` y el backend lo ignoraba: 0 de 37 productos con voucher en la base. El asistente decía "vouchers enviados al cliente" |
| `ta` negativo | Se aceptaba: una venta de 1000 con `ta = -500` quedaba en 400. La validación estaba solo en los POST de productos sueltos, que nadie usaba |

**Lo hecho:**
- Migración `20260925120000_tipo_hotel_turistico`: `hotel_turistico` entra en `TipoHotel` (decisión
  del equipo). Una sola línea: el `migrate diff` traía ~290 más que borrarían las claves compuestas.
  El formulario manda `fincas`; `createSale` traduce el `finca` de los borradores guardados antes.
- `POST /sales` valida cada producto con `products.schema.js` (dinero no negativo, forma de pasajeros
  y tramos, enums), que pasa a ser su único uso. Sin las comprobaciones de id de proveedor: el
  asistente manda proveedor y tarjeta por nombre, y exigir un id habría rechazado esas ventas.
- Retirados `POST` y `DELETE` de productos sueltos, con sus 15 transforms duplicados y
  `comprobarColumnas`. `products.controller.js` queda con la subida del voucher.
- El voucher: `PUT /sales/:saleId/products/:detalleId/voucher` (multipart), permiso `sales.create`
  (completa el alta; en `db-nexus` el freelancer crea pero no edita). Reemplaza el anterior y lo
  borra del disco, exige que la línea sea de la venta (T9) y borra el archivo si rechaza.
- `POST /sales` devuelve `products: [{ category, index, detalleId }]`; cada producto guarda en
  `_generatedId` el id de su línea (antes solo los planes).
- El asistente quita los archivos del JSON, sube cada voucher tras el 201 y lo dice: "Venta N.º 0003
  registrada con 1 voucher". Si uno falla, avisa cuál y con qué error. Desaparece el mensaje falso.
- `useSales` deja pasar el error original, como `useCommissions`: el 422 llega al asistente con su
  campo en vez de "error interno".

**Comprobado** con el servidor real y una agencia de prueba montada y desmontada (21 comprobaciones,
0 fallos): los tres tipos de hotel dan 201 y se guardan bien · tipo inventado y `ta` negativo, 422
con su campo y sin venta · la respuesta trae las líneas en orden y cada `detalleId` es la línea real ·
subir, servir con sesión y reemplazar (el anterior sale del disco) · línea de otra venta 404 ·
`detalleId` no uuid 400 · sin archivo 400 · `.exe` 400 · en disco solo queda el voucher vigente ·
`POST`/`DELETE` de producto suelto y la ruta vieja de voucher, 404 · leer productos sigue. Desde el
navegador, con el cliente real del frontend: venta con "Hotel Turístico" y voucher, JSON de 287 bytes,
voucher subido y leído igual. El verificador de T7 sigue en verde, `tsc` y `check:prisma` limpios, y
el aviso de seguridad de Supabase vacío tras la migración.

*No probado:* el recorrido completo del asistente en pantalla con un archivo, porque el navegador de
pruebas no puede adjuntar ficheros a un `<input type="file">`.

*Anotado sin arreglar:*
- ~~`createSale` ignora `supplierPaymentMethod`~~: resuelto en T17.
- La casilla `sendVoucher` ("enviar al cliente") no hace nada en el backend.
- Si falla la subida de un voucher no hay pantalla para adjuntarlo después: el aviso pide conservar
  el archivo.
- `feat-dbmoon` tiene que traer la migración nueva: la base ya la tiene aplicada.


## T16 · La sesión caducaba trabajando, y la pantalla no se enteraba `[x]`

Reportado con la consola del navegador: una ristra de 401 en todas las peticiones y, encima, "`useData`
must be used within DataProvider". Cuatro cosas distintas:

- **La sesión duraba 30 minutos desde el login, se usara o no** (`getExpiryTime`). Decisión del
  equipo: 30 minutos **sin actividad**. El middleware de auth ya consultaba `sesiones` cuando la caché
  (5 min) no tenía la sesión; ese `findFirst` pasa a ser un `UPDATE … SET expires_at = GREATEST(…, ahora
  + 30 min) … RETURNING`: comprueba y renueva en el mismo viaje, sin una escritura por petición.
  `GREATEST` no acorta "recordarme" (7 días), y el JWT sigue caducando a su hora (1 día; 1 hora al
  suplantar), así que la renovación no estira nada más allá de su token.
- **Al caducar, la pantalla seguía dentro.** `client.ts` borraba el token pero React no se enteraba:
  cada pantalla seguía pidiendo datos y todo daba 401, sin llegar nunca al login. Ahora un 401 de una
  petición con sesión emite `nexus:sesion-caducada`; `AuthContext` cierra la sesión en pantalla (la
  misma limpieza que `logout`) y el login enseña el motivo que dio la API.
- **Cerrar sesión no la cerraba en el servidor** (encontrado al probar lo anterior). `logout` borraba
  el token en el mismo tick en que pedía `POST /auth/logout`, y axios lee las cabeceras en un
  interceptor asíncrono: la petición salía sin token, daba 401 y la fila de `sesiones` seguía viva.
  Comprobado en el navegador antes y después: 1 sesión viva tras salir → 0. El token va explícito.
  La T2 lo daba por arreglado en el servidor; el fallo estaba en el cliente.
- **`CommissionsProvider` pedía comisionistas y liquidaciones al montarse**, en la raíz de la app: en
  cualquier pantalla, el login incluido y sin sesión. Su único consumidor (`CommissionAgents`) ya los
  pide al abrirse. Se quita.

El "`useData`/`useAuth` must be used within…" **no es un fallo del código**: sale justo después de
avisos de Vite `Could not Fast Refresh (… export is incompatible)` al cambiar un archivo de contexto,
cuando el módulo nuevo crea un contexto nuevo y el provider montado sigue con el viejo. Con una recarga
limpia no aparece.

**Comprobado** con un servidor propio (6 comprobaciones): una sesión a 1 minuto de caducar se usa y
vuelve a tener 30 · una ya caducada da 401 `SESSION_REVOKED` y no revive · "recordarme" sigue en 7
días · `logout` con token la borra y el token deja de entrar. En el navegador: con la sesión caducada
a mitad de uso, al navegar se vuelve al login sin ristra ni caída; abriendo la app con una sesión
caducada, el login muestra "La sesión ya no es válida, vuelve a iniciar sesión"; comisionistas sigue
cargando sus datos. `tsc` limpio.

*Anotado sin arreglar:* `ClientsProvider` y `SalesProvider` también piden datos al montarse, en el
login y sin sesión (dos 401 de ruido; no disparan el aviso porque no llevan token). Clientes y Ventas
dependen de esa carga inicial, así que gatearla por sesión es un cambio propio.


## T17 · La tarjeta con la que se paga al proveedor se perdía `[x]`

El asistente pide, por producto, con qué tarjeta de la agencia se le paga al proveedor (en los paquetes
es obligatorio) y `createSale` no leía el campo: se perdía siempre. Además había un desajuste de
modelo: el formulario elige una **tarjeta** (`tarjetas_agencia`, "Visa Empresa ****4242") y la columna
que existía, `metodo_pago_proveedor_id`, apunta a un **método** genérico, que no dice qué tarjeta fue.

**Decisión del equipo: guardar la tarjeta exacta.** Su método sale de `tarjetas_agencia.metodo_pago_id`.

**Lo hecho:**
- Migración `20260925150000_tarjeta_de_pago_al_proveedor`: `detalle_venta.tarjeta_proveedor_id` →
  `tarjetas_agencia`, con su índice y la clave ajena compuesta `(tarjeta_proveedor_id, empresa_id)`
  (nuevo único `(id, empresa_id)` en `tarjetas_agencia`), `ON DELETE SET NULL` de la columna. Del diff
  se descartó el `SET DEFAULT … , 1)` de `empresa_id`, que reintroducía el respaldo que quitó la 001.
- `createSale` resuelve la tarjeta de cada producto (por id; por nombre en borradores viejos) y la
  guarda en las 15 líneas. Una tarjeta que no existe, o de otra agencia, es 400 y no crea la venta.
- Los 5 selectores (`VoucherField`, tiquete, hotel, seguro, plan) mandan el **id**, no el nombre: un
  nombre se rompe al renombrar la tarjeta o con dos iguales.
- El detalle de la venta devuelve `supplierPaymentCard: { id, name, lastFourDigits }`, y el detalle de
  una tarjeta en configuración dice en cuántos servicios de venta se usó.
- `test:aislamiento` pasa a esperar 54 claves compuestas (53 + esta).

**Comprobado** con el servidor real y dos agencias de prueba (13 comprobaciones): por id y por nombre
se guarda · sin tarjeta queda vacía · inexistente, de la otra agencia y por el nombre de la otra: 400
sin venta · el detalle la devuelve con sus últimos cuatro · la tarjeta dice "servicios de venta: 2" ·
borrarla deja la línea sin tarjeta y la venta se sigue leyendo · la clave compuesta está puesta.
`test:aislamiento` (54 de 54), verificadores de venta y de T7 en verde, `tsc` y `check:prisma`
limpios, aviso de seguridad de Supabase vacío.

*Anotado sin arreglar:* los catálogos de configuración (los 8) **se pueden borrar aunque estén en
uso**: `usos` solo informa en el modal y lo que apuntaba queda en `NULL`. Es el contrato actual de
todos; bloquearlo es una decisión para los ocho a la vez. `feat-dbmoon` tiene que traer esta migración.

## T18 · `POST /sales` sin `asesorId` tumbaba la venta, y logs sin convención `[x]`

`createSale` guardaba `usuario_id: Number(asesorId)` a secas. El asistente real siempre manda
`asesorId` (cae al usuario logueado si el formulario no lo trae), así que nunca se vio por pantalla,
pero cualquier otro llamador de la API que omitiera el campo recibía `NaN` y un 500 crudo de Prisma
en vez de un rechazo con sentido.

De paso, revisando los logs sueltos del backend y del frontend: cinco `console.error`/`console.warn`
fuera de `errorHandler.js` mezclaban español e inglés sin criterio, y uno de ellos (`users.service.js`)
reusaba el tag `[ERROR]` que `errorHandler.js` reserva para los 500 no previstos con su `referencia` —
mezclar los dos bajo el mismo tag hace imposible distinguirlos al buscar en el log.

**Lo hecho:**
- `usuario_id: asesorPedido ?? alcance.user.id` en vez de `Number(asesorId)`.
- Convención fijada en `CLAUDE.md`: comentarios en español, pero cualquier log fuera de
  `errorHandler.js` en inglés con un tag `SCREAMING_SNAKE_CASE` que nombra el fallo, al estilo de los
  `code` de `AppError` (`NOT_FOUND`, `VALIDATION_ERROR`...). Aplicada en los cinco sitios que la
  incumplían: `[WELCOME_EMAIL_FAILED]`, `[RECOVERY_EMAIL_FAILED]`, `[EMAIL_SEND_FAILED]` /
  `[EMAIL_SEND_ERROR]`, y en el frontend `[fetchAllPages]` (traducido) y `[DRAFT_SAVE_FAILED]`.

**Comprobado** con el servidor real y una agencia de prueba montada y desmontada: `POST /sales` sin
`asesorId` da 201 con el usuario autenticado como asesor, en vez de 500. `check:prisma` limpio y
`test:aislamiento` 15/15 tras el cambio.

## T19 · Suplantando, crear un cliente (o un paquete) daba un 400 de clave ajena `[x]`

Reportado: entrando como una agencia (suplantación), crear un cliente o un usuario no se dejaba.
Reproducido por la API real con una agencia y un superadministrador de prueba, ambos desechables:
crear un cliente sí fallaba, con un 400 que no decía nada útil
(`FOREIGN_KEY_ERROR` sobre `clientes_creado_por_id_empresa_fkey`); crear un usuario, no.

**La causa:** `clientes.creado_por_id` es una clave ajena **compuesta**,
`(creado_por_id, empresa_id) → usuarios(id, empresa_id)` (T3b, spec 001), para que una fila de una
agencia no pueda apuntar a un usuario de otra. `clients.controller.js` escribía
`creado_por_id: req.user.id` sin excepción — correcto para cualquier usuario normal, cuyo id vive en
la misma agencia en la que trabaja, pero no para el superadministrador suplantando: su fila vive en
su propia agencia, no en la visitada, así que esa pareja `(id, empresa)` no existe. Ningún permiso
fallaba — el atajo de permisos del superadministrador es completo — fallaba una capa más abajo, la
integridad referencial.

**El mismo patrón, en dos sitios más**, el segundo sin que el usuario lo reportara:
- Crear un paquete de viaje desde Configuración (`config.service.js`) escribía
  `creado_por_id: d.creado_por_id || 1` — el id fijo `1` ni siquiera pertenece a todas las agencias,
  un bug propio anterior a este.
- `ventas.usuario_id` (el asesor) es la misma clave compuesta, pero **no admite nulo**. Sin un
  `asesorId` explícito, `createSale` ya caía en `alcance.user.id`: suplantando, el mismo 400 sin
  sentido. El asistente real siempre manda un asesor explícito, así que no es lo que se reportó, pero
  es el mismo riesgo.

**Crear un usuario no falló en la prueba** porque `usuarios` no tiene columna "creado por": lo único
que depende de quien actúa es el rol, que se busca por **nombre** y la RLS ya lo filtra a la agencia
correcta sin ningún id cruzado de por medio.

**Lo hecho:** `middleware/auth.js` ya marca `req.suplantacion` cuando se está suplantando — no hizo
falta ningún estado nuevo.
- `clients.controller.js`: `creado_por_id: req.suplantacion ? null : req.user.id`. Un cliente creado
  durante soporte queda sin "creado por" de esa agencia (la columna es nulable), que es lo correcto:
  nadie de su equipo lo creó. Quién lo hizo de verdad sigue constando en `suplantaciones`.
- `config.controller.js` / `config.service.js`: `createItem` recibe un tercer argumento, el mismo
  `req.suplantacion ? null : req.user.id`, y el `reverseTransform` de `paquetes` lo usa en vez del
  `|| 1`. Al **editar** un paquete no se manda ese argumento (queda `undefined`, que Prisma omite):
  editar ya no reescribe quién lo creó, que era otro efecto colateral del `|| 1`.
- `sales.service.js`, `createSale`: si no hay `asesorId` y se está suplantando, 400 con un mensaje
  claro — "Elige un asesor: quien suplanta no puede quedar como el asesor de la venta" — antes de
  llegar al insert.

**Comprobado** con el servidor real y una agencia de prueba desechable (suplantada de verdad, por
`POST /companies/:id/impersonations`, no simulada): crear un cliente suplantando, 201 con
`creado_por_id = null`; crear un paquete suplantando, 201, igual; crear una venta suplantando sin
asesor, 400 con el mensaje nuevo; con un asesor de la agencia visitada, 201; editar y desactivar el
cliente, y editar y borrar el paquete, suplantando: sin cambios, seguían funcionando (no tocan
`creado_por_id`) y el paquete editado conserva su `creado_por_id = null`. Sin suplantar, un admin
real creando su propio cliente sigue guardando su propio id, no `null`. `check:prisma` limpio,
`test:aislamiento` 54/54.

*No resuelto, porque no se pudo reproducir:* el fallo al crear un usuario suplantando que se
reportó. Queda para revisar si vuelve a pasar, con el mensaje exacto que dé la pantalla.

## T20 · Verificación del módulo de permisos, sobre Usuarios `[x]`

Pedido: comprobar que los permisos de la pantalla de Usuarios funcionan de verdad.

**El backend, comprobado por la API real** con una agencia de prueba desechable, un asesor y un
freelancer creados dentro de ella, y un superadministrador de prueba aparte (22 comprobaciones,
0 fallos):

- La matriz por defecto se cumple al pie de la letra: un asesor ve a **todos** los usuarios de su
  agencia (`users.view` es un sí/no, no `own`/`all` — no tiene sentido ocultarle a un asesor quiénes
  son sus compañeros), pero no puede crear, editar ni borrar ninguno (**403**, nunca 404 ni 422, que
  habría sido la señal de que `authorize` no corrió).
- El admin de la agencia sí puede todo eso — **pero no puede guardar la matriz de permisos**: solo
  puede verla (403 al intentar un `PUT /roles/:rol/permissions`). No es un hallazgo, es el diseño: en
  `authorize.js`, `ADMIN_PERMISSIONS.permissions.edit` es `false` a propósito — "editar los permisos
  de un rol no es `config.edit`" — y la pantalla ya lo refleja mostrando la rejilla en solo lectura.
  Reescribir permisos es exclusivo del superadministrador, suplantando la agencia que se quiere
  ajustar.
- Suplantando, el superadministrador sí guarda la matriz, y el cambio se nota **al instante** en una
  sesión de asesor ya abierta, sin volver a entrar (`updatePermissions` llama a `olvidarTodo()`, que
  vacía la caché de autenticación entera). Revertir el permiso también se nota al instante.
- `admin` y `superadmin` siguen sin poder editarse ni suplantando (**400**, "no es editable").
- Sin sesión, `/users` da 401.
- Comparadas las cuatro copias de la matriz de permisos que debían coincidir
  (`authorize.js`, `roles.service.js` → `DEFAULT_ROLE_VALUES`, `companies.service.js` → siembra de
  una agencia nueva, `frontend/src/types/index.tsx`): `companies.service.js` **importa** las plantillas
  de `authorize.js` en vez de copiarlas (tal como pide su propio comentario), así que esas dos nunca
  pueden discrepar. `DEFAULT_ROLE_VALUES` y el frontend sí son copias de mano, y hoy coinciden
  campo por campo con `authorize.js` para `users` — pero es la clase de triple copia que ya ha
  causado bugs en este repo (ver `CLAUDE.md`, "Adding a module or action touches exactly three
  places"); conviene recordar que están para no dejarlas desviarse en un cambio futuro.

**El frontend tenía un hallazgo real.** `Users.tsx` nunca llamaba a `canCreate`/`canEdit`/`canDelete`
para el módulo `users` — a diferencia de **todas** las pantallas comparables (`Clients.tsx`,
`Responsables.tsx`, `CommissionAgents.tsx`, que sí lo hacen). El botón "Nuevo Usuario" y los íconos
de editar/borrar de cada fila se mostraban a cualquiera que pudiera entrar a la pantalla —cualquier
asesor o freelancer, porque `users.view` es `true` por defecto—, así que una persona sin el permiso
veía los tres controles, los usaba, y el backend se lo rechazaba con un 403 que no tenía por qué
llegar a verse.

**Lo hecho:** `Users.tsx` desestructura `canCreate`/`canDelete` además de `canEdit`; el botón "Nuevo
Usuario" queda dentro de `{canCreate('users') && …}`, igual que en las otras pantallas; `UserTable`
gana dos props, `canEdit` y `canDelete`, que ocultan el lápiz y la papelera de cada fila cuando
no corresponde (el ojo de "ver detalle" se queda, porque ver ya lo permite la propia pantalla).
`handleOpenModal` y `handleDeleteUser` llevan además su propia comprobación por si alguna vez algo
más los llama saltándose el botón.

**Comprobado:** `tsc --noEmit` limpio. El backend no se tocó —ya estaba bien— y la verificación de
la API sigue en verde tras el cambio.

**Después (2026-10-02), reportado por el usuario: "puse unos permisos y no se vieron reflejados en
los asesores" y el botón de guardar no avisaba de que estaba trabajando.** Dos cosas distintas.

1. **Un bug real en `fetchConfig()`** (`DataContext.tsx`). Guardar los permisos hace dos cosas: la
   escritura (`PUT /roles/:rol/permissions`) y, justo después, un releer de vuelta
   (`fetchConfig()`) para que la pantalla muestre lo que quedó guardado y no lo que el formulario
   tenía. Pero `fetchConfig` metía los permisos recién leídos —con éxito— **dentro del mismo `if`
   que decidía si el resto del catálogo (aerolíneas, proveedores…) había venido bien**. Si
   `GET /config/all` fallaba o tardaba, por el motivo que fuera, los permisos que SÍ se habían
   leído bien se tiraban igual, y la pantalla —la del propio superadministrador que acababa de
   guardar, y la de cualquier asesor que recargara después— seguía mostrando la matriz vieja. Ahora
   los permisos se aplican siempre que esa petición conteste algo, sin depender de si el resto del
   catálogo vino bien.
2. **El botón "Guardar cambios" no tenía ningún estado de carga.** Entre el clic y el aviso hay una
   escritura más un releer de vuelta — medio segundo, quizás más con el pooler —, y en ese rato no
   pasaba nada en pantalla: parecía que el clic no había hecho nada. Ahora se deshabilita y dice
   "Guardando…" mientras tanto, igual que "Creando…"/"Guardando…" en las modales de Agencias; la
   rejilla de permisos también queda de solo lectura durante ese rato, para no editar sobre un envío
   en curso.

**Lo que esto NO cambia, y conviene saberlo:** un asesor que ya tenga la pantalla abierta no ve el
permiso nuevo hasta que recarga o vuelve a entrar — los permisos se leen una sola vez por sesión
(`fetchConfig` solo corre al montar la aplicación), igual que el resto del catálogo. No es un bug de
seguridad: la comprobación en el servidor (`authorize()`) ya aplica el cambio al instante incluso con
el mismo token sin volver a entrar (comprobado arriba, T20); lo único que tarda es que el navegador
de quien ya estaba dentro se entere de que ahora puede ver un botón nuevo.

**Comprobado:** `tsc --noEmit` limpio.

**Confirmado en el navegador (2026-10-03):** el superadministrador, suplantando una agencia de prueba,
activa "Usuarios: crear" para asesores y guarda: el botón pasa a "Guardando…" deshabilitado, la rejilla
queda de solo lectura mientras tanto, y la API devuelve después el permiso guardado. Revertido igual.

Lo de ocultar "Nuevo Usuario" y editar/borrar a un asesor **no se puede ver hoy en pantalla**: la ruta
`/users` está envuelta en `AdminRoute` (`App.tsx`) y un asesor que entra por la URL vuelve al inicio.
La comprobación de `Users.tsx` queda como defensa por si esa ruta se abre alguna vez a otros roles.

*Anotado sin arreglar:* la pantalla de permisos llama a `/api/roles/...`, no a `/api/v1/...` como el
resto del frontend. Es el mismo router y funciona; solo se sale de la convención.

## T21 · El detalle de una venta podía mostrar los servicios de otra `[x]`

Encontrado al probar la 004 en el navegador. `SaleDetailModal.tsx` pide cada categoría al desplegarla
(`alternar`) y guarda la respuesta en `productos`, sin comprobar que la venta abierta siga siendo la
misma. Si se abre una venta, se despliega un servicio y se cierra antes de que llegue (con el pooler,
1–3 s), la respuesta tardía cae en el estado de la siguiente venta, y desplegar la misma categoría ahí
muestra los productos de la anterior. **Reproducido:** el detalle de la venta #0006 mostraba el tiquete
de la #0007.

**Lo hecho:** una referencia `ventaAbierta` con la venta abierta ahora; la respuesta, el error y el fin
de la carga solo se aplican si coincide. **Comprobado:** la misma secuencia muestra el tiquete correcto;
devuelto el archivo a su versión anterior, vuelve a fallar; `tsc --noEmit` limpio.

## T22 · El dashboard contaba mal `[x]`

Pedido: una venta de tiquetería con dos pasajeros tiene que contar como dos tiquetes. Al revisar el
dashboard entero salieron tres fallos más.

1. **"Tramos emitidos" contaba productos, no tiquetes.** Era `COUNT(d.id)` sobre las líneas `ticket` de
   `detalle_venta`: una venta con un tiquete y dos pasajeros daba 1 (y tampoco eran tramos). Ahora la
   consulta de categorías (`stats.service.js`, `categorySql`) suma por cada línea sus pasajeros
   (`pasajeros_detalle`, `LEFT JOIN LATERAL`, con índice por `detalle_venta_id`) y 1 si no se registró
   ninguno; `totalFlights` es esa suma para `ticket`. La etiqueta pasa a "Tiquetes emitidos". Los tiquetes
   dentro de un paquete cuentan igual.
2. **"Reservas de hotel", "Pólizas emitidas" y "Paquetes" daban siempre 0.** `useDashboardStats.ts` leía
   `categoryBreakdown.hoteles`, `.seguros_viaje` y `.planes`; el servidor manda las categorías de
   `detalle_venta` (`hotel`, `insurance`, `plan`). Corregidas las claves.
3. **Las ventas anuladas contaban.** Entraban en "operaciones", en la tendencia anual y en las ventas del
   año (comparación interanual), en los conteos por categoría y en los listados de mejores clientes,
   rendimiento de asesores y distribución por método de pago. El resto del sistema ya las excluía (el
   detalle de un cliente, "requiere atención"). Ahora todas esas consultas llevan `status <> 'anulado'`,
   incluida `prisma/sql/dashboardAggregates.sql` (SQL tipado: hay que regenerar con `pnpm db:generate`).

**Comprobado** por la API real, dentro de `pnpm test:aislamiento-api` (sección "Dashboard"): una venta
con un tiquete de 2 pasajeros y otro sin pasajeros suma 3 tiquetes; el desglose trae `hotel` e
`insurance`; anularla baja las operaciones en 1 y devuelve los tiquetes a su valor anterior. `tsc`
limpio.

*Decidido (2026-11-20, spec 049): se queda así.* "Pólizas emitidas" sigue contando seguros (productos), no asegurados. Si cada
asegurado lleva su póliza, es el mismo cambio que los tiquetes (`personas` ya viene en el desglose).

## T23 · El mínimo para retirar, por comisionista `[x]`

La pantalla de comisionistas decidía quién podía liquidar con un **$50.000 fijo** y no miraba el umbral de
cada uno (`comisionistas.umbral_pago`), que además no se podía editar. Ahora cada comisionista tiene su
**mínimo para retirar**: se define en su ficha (campo nuevo, 50.000 por defecto al crearlo), su tarjeta lo
muestra ("Mínimo para retirar: $ X" y la barra de progreso hacia él), "Pendientes" lista a quienes llegaron
al suyo, y la regla de negocio lo explica. Uno sin mínimo propio (0 o nulo, como quedaron los de antes)
usa 50.000; el servidor lo devuelve ya resuelto (`minimoParaRetirar`). **El servidor también lo exige:**
liquidar por debajo da 400 `BELOW_MINIMUM` con el mínimo en el mensaje. Un mínimo negativo da 422.

**Comprobado** en `pnpm test:aislamiento-api`: el mínimo por defecto, la liquidación por debajo (400) y por
encima (201), y el negativo (422). `tsc` limpio. **Por ver en pantalla:** la tarjeta y el campo de la ficha.

## T24 · Suplantar desde dentro de una suplantación `[x]`

**Confirmado en pantalla** (2026-10-08).

Reportado: al recargar estando dentro de una agencia suplantada, la pantalla no mostraba los datos de la
agencia (el superadmin sigue siendo él, con la marca de la agencia). **Comprobado por la API** que, con un
token de suplantación, `/auth/me`, `/branding`, `/config/all`, clientes, ventas, dashboard, usuarios y
permisos devuelven los de la agencia visitada: el servidor no es el problema en el caso simple.

**Sí salió un fallo cercano:** `/companies` sigue accesible dentro de una agencia, y suplantar otra desde
ahí daba un 400 "Referencia inválida en campo: campo". `iniciarSuplantacion` recibía como empresa del
superadmin la **visitada** (`req.empresaId`) en vez de la suya (`req.empresaOrigen`), así que intentaba
guardar su sesión en una agencia a la que no pertenece. Corregido en `companies.controller.js`; el token
nuevo conserva el origen del superadmin y trabaja en la tercera agencia. **Comprobado**: nido B → C da 201,
`/auth/me` sigue siendo el superadmin y `/branding` es la de C; dentro de B, suplantar la propia agencia da un
400 claro (en `pnpm test:aislamiento-api`).

**El síntoma, aclarado después:** dentro de una agencia suplantada el perfil y el menú seguían siendo los
del superadministrador ("Admin Nexus · SUPERADMIN", con el enlace a Agencias). La sesión tiene que seguir
siendo la suya —es lo que le da sus permisos, incluido reescribir los de un rol—, pero lo que se ve tiene
que ser la agencia. Ahora `GET /auth/me` trae también `empresaNombre`; el frontend calcula un
`perfil` visible (`AuthContext`) que, suplantando, muestra el nombre y el logo de la agencia, el rol "Superadmin
en la agencia" y una línea "Entraste como <nombre>"; el menú de arriba, el desplegable y el perfil del menú
móvil lo usan; y el enlace "Agencias" no se ofrece dentro de una agencia (se sale primero con el botón rojo).
**Comprobado:** `tsc` limpio y, por la API, `/auth/me` suplantando trae el superadmin, la agencia y el id de la
suplantación. **Por ver en pantalla.** Sigue pendiente, y es aparte: el asistente de venta firma con el
nombre del usuario (el superadmin) y suplantando el servidor rechaza la venta con un 400 claro (T19).

---

## Registro

| Fecha | Tarea | Qué pasó |
|---|---|---|
| 2026-10-03 | T24 | Suplantar desde dentro de otra agencia fallaba con un error de clave ajena (usaba la empresa visitada como origen); corregido. Queda por aclarar el síntoma de la recarga. |
| 2026-10-03 | T23 | Cada comisionista con su mínimo para retirar, visible en su tarjeta, editable en su ficha y exigido por el servidor. |
| 2026-10-03 | T22 | Dashboard: tiquetes por pasajero, los contadores de hotel/pólizas/paquetes (siempre en 0 por claves equivocadas) y las ventas anuladas fuera de todas las cifras. |
| 2026-10-03 | T11 | El verificador de la API pasa al repo: `pnpm test:aislamiento-api`, 58 comprobaciones (A3, A9, un asesor, liquidaciones, suplantación), en verde y sin dejar restos. |
| 2026-10-03 | T14 | Marca por agencia (texto legal del voucher, título de la pestaña, sin parpadeo al entrar), registro sin traza para los rechazos previstos (`[REQUEST_REJECTED]`), ids revisados en roles, stats y uploads (y un `?limit=-5` que daba 500), y la búsqueda del método de pago principal, exacta. Falta unificar el resto de búsquedas. |
| 2026-10-03 | T21 | El detalle de una venta podía mostrar los servicios de otra si se cambiaba de venta antes de que cargaran. Reproducido y arreglado. |
| 2026-10-03 | T4, T5, T20 | Confirmadas en el navegador. En T4 salió un sexto campo perdido: el proveedor, en las 11 categorías que usan `FinancialSection`; arreglado. |
| 2026-10-02 | T20 | Reportado después de la verificación: un permiso recién guardado podía no reflejarse (un `if` ajeno al catálogo lo descartaba en `fetchConfig`), y el botón de guardar no avisaba que estaba trabajando. Los dos arreglados; queda anotado que un asesor con la pantalla ya abierta necesita recargar para ver un permiso nuevo, por diseño. |
| 2026-10-02 | T20 | El backend del módulo de permisos, comprobado de punta a punta sobre Usuarios: 22/22. La pantalla de Usuarios sí tenía un hueco — no ocultaba "Nuevo Usuario" ni editar/borrar a quien no tenía el permiso, a diferencia de toda pantalla comparable. |
| 2026-10-01 | T12, T13, T14 | Doc al día con lo ya decidido o hecho: T13 fuera de alcance (`moon-travel` es de otro proyecto); T12 aplica cuando haya hosting (no hay despliegue todavía); en T14, el `.env.example` ya estaba corregido y los ids no numéricos ya tienen middleware en 7 routers. |
| 2026-10-01 | T19 | Suplantando, crear un cliente o un paquete de viaje daba un 400 de clave ajena sin explicación: la columna "creado por" exige que quien crea pertenezca a esa agencia, y el superadministrador suplantando no pertenece a ninguna de las que visita. Se deja sin creador (la auditoría de la suplantación ya dice quién fue) en vez de escribir un id ajeno. |
| 2026-09-27 | `feat-bayrol` | La rama se puso al día con las 3 migraciones y el schema que tenía `feat-dbmoon` y ella no (`tipo_hotel_turistico`, `tarjeta_de_pago_al_proveedor`, la que le quita a `app_nexus` el acceso a `_prisma_migrations`). El resto del diff de `schema.prisma` era solo reformateo de `prisma format`. `migrate status` al día (17 migraciones), `test:aislamiento` pasa a esperar 54 claves compuestas. |
| 2026-09-27 | T18 | `createSale` sin `asesorId` daba 500 crudo en vez de caer al usuario autenticado. De paso, convención de logs fijada en `CLAUDE.md` (español en comentarios, inglés con tag de error en los logs) y aplicada en los cinco sitios que la incumplían. |
| 2026-09-27 | T2 | Cerrada de verdad: con un superadmin real se confirmaron los cuatro puntos que quedaban sueltos — entrar, salir, cerrar sesión durante una suplantación y que suspender expulse al instante a los usuarios reales (al superadmin suplantando, no, y es a propósito). B7 y B8 pasan a cumplidos. |
| 2026-09-25 | T10 | `app_nexus` pierde todo acceso a `_prisma_migrations`. |
| 2026-09-25 | T17 | La tarjeta de pago al proveedor se guarda (columna nueva con su clave compuesta) y los formularios mandan su id. |
| 2026-09-25 | T16 | La sesión pasa a caducar por inactividad (30 min) y, al caducar, la pantalla vuelve al login con el motivo. De paso: cerrar sesión no la cerraba en el servidor (el token no viajaba). El error de `useData` en consola era la recarga en caliente de Vite. |
| 2026-09-25 | T15, T9 | La venta se crea entera. Validación de productos en `POST /sales`, fuera los productos sueltos, y los vouchers del asistente por fin se guardan. "Hotel Turístico" entra en la base (migración). T9 cerrada con la nueva subida. |
| 2026-09-25 | T8 | Cerrada retirando la edición de productos: el `PUT` y el `PATCH` no los usaba ninguna pantalla. Las rutas que no existen responden 404 en JSON. El modal de "editar venta" pasa a `SalePaymentsModal`. La fecha de las liquidaciones deja de salir un día antes, y `DataContext` pierde su copia muerta de liquidaciones. |
| 2026-09-25 | T7 (mensajes) | Ningún error de comisionistas llegaba a la pantalla. Los rechazos de liquidar llevan código y un mensaje claro, se enseñan en el modal y el historial deja de leer una copia que no se refrescaba. Probado en pantalla. T8 queda a replantear: los productos no se editan desde ninguna pantalla. |
| 2026-09-25 | T7 | Cerrada, 27 comprobaciones por la API sin fallos. Tope y cerrojo en los cobros, comisiones sin anuladas ni borradas, liquidación decidida por el servidor. De paso: liquidar no marcaba ninguna venta, y el acumulado se podía pagar dos veces. |
| 2026-09-25 | Entorno | **La contraseña de `app_nexus` se restableció otra vez** (desde `feat-bayrol`, con el hash SCRAM generado en local: la contraseña no pasó por el MCP). La del 2026-09-24 deja de valer: el `.env` de `feat-dbmoon` y el hosting, si ya la usan, necesitan la nueva. |
| 2026-09-25 | T6, docs | T6 cerrada: el commit y el push estaban hechos en `e697576`. La prueba de aislamiento pasa de `backend/pruebas/` a `backend/tests/` (script y documentación al día). Las dos ramas de trabajo quedan anotadas. La spec 001 pasa a completada y el rediseño de la cartera, a terminado. |
| 2026-09-24 | T3 (T3a, T3b) | Verificación por la API: 80 comprobaciones sin fallos. Destapó dos fallos que solo existen con la barrera puesta: las subidas de archivos y los 500 intermitentes. |
| 2026-09-24 | T6 | Merge de `origin/main`. Las migraciones de seguridad que ya estaban en la base pasan a estar en la rama. `CLAUDE.md` fusionado. |
| 2026-09-24 | T5 | Al crear una aerolínea en gestión interna no llegaba al selector del asistente de venta: dos copias del catálogo. Una sola. |
| 2026-09-24 | T4 | Cinco categorías de producto perdían campos al crearse desde el asistente. |
| 2026-09-24 | T2 | Cuatro fallos en la suplantación, el más visible: el botón de salir no hacía nada porque `/auth/me` no traía `empresaId`. |
| 2026-09-24 | T1 | El servidor se niega a arrancar con un rol que salta la RLS. |
| 2026-09-24 | T0 | Descubierto que la barrera estaba inerte en una máquina de desarrollo: `DATABASE_URL` con `postgres`. |

---

## La prueba que se queda

Pendiente de T11. Mientras tanto, esto es lo que hace, para poder rehacerla:

1. Levanta un servidor propio en otro puerto con el rol de la aplicación y sin límite de login.
2. Crea dos agencias con el servicio real de altas y entra en cada una por el login.
3. Crea por la API, en cada agencia: dos clientes (uno con el mismo documento en las dos), un
   proveedor, un responsable, un comisionista y una venta a crédito con un producto.
4. **Controles positivos:** `GET` y `PUT` sobre cada recurso propio, todos 200.
5. Lee 24 listados, tres veces, desde cada agencia, y busca la marca única de la otra (sin distinguir
   mayúsculas: el servicio de comisionistas capitaliza los nombres). Comprueba también que cada una
   ve lo suyo.
6. Ataca por id los recursos de la otra: lectura, edición, borrado, pagos, cancelación, productos y
   subida de vouchers y avatares. Cuenta un 2xx como fuga y un 500 como aviso. Después compara los
   datos ajenos con una instantánea anterior.
7. Intenta altas con ids de la otra agencia y comprueba que el recuento de ventas no cambia.
8. Sesión y administración (401, 403), ficheros con y sin dueño, numeración con altas simultáneas,
   y que los permisos de cada agencia apuntan solo a sus roles.
9. Desmonta lo creado con el rol administrador, solo si el identificador empieza por `verif-aisl-`,
   y borra de `uploads/` los ficheros de prueba por su contenido exacto.
