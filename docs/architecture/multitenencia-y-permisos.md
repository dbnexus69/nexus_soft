# Multitenencia y permisos

Documento vivo: describe cómo funciona hoy el aislamiento entre agencias, la sesión, la suplantación y los permisos por rol. Cada regla cita la spec de donde sale; la historia y el detalle están en esa spec. Si algo de aquí no coincide con el código, es un error de este documento: anótalo en «Preguntas abiertas». Separación definida en la [spec 049](../specs/049-documentos-vivos/spec.md).

Fuentes (también [022](../specs/022-cierre-de-pendientes/spec.md) y [033](../specs/033-revision-de-la-rama/spec.md)): [decisión de multitenencia](../decisions/multi-tenant-agencias-independientes.md) y specs [001](../specs/001-multi-tenant/spec.md), [002](../specs/002-estabilizacion-multi-tenant/spec.md), [019](../specs/019-alcance-al-escribir-clientes/spec.md), [020](../specs/020-alcance-de-editar-y-borrar/spec.md), [025](../specs/025-auditoria-de-permisos/spec.md), [026](../specs/026-rol-freelancer/spec.md), [027](../specs/027-permisos-coherentes/spec.md), [028](../specs/028-costos-de-proveedor-y-freelancer/spec.md), [029](../specs/029-limite-de-usuarios-por-plan/spec.md), [030](../specs/030-proveedores-iniciales-por-agencia/spec.md) y [039](../specs/039-revision-de-logica-y-permisos/spec.md). Reglas de trabajo en `.claude/rules/database.md` y `.claude/rules/security.md`.

## Aislamiento entre agencias

- Las agencias son independientes: ninguna comparte datos de negocio con otra (decisión, 001).
- Hay una sola base. Cada tabla de agencia lleva `empresa_id`, y la barrera real es la RLS de Postgres, no el código: una consulta que olvide filtrar solo ve lo de la agencia activa (decisión, 001 A1–A2). El código no repite el filtro con `where empresa_id` ni asigna la empresa a mano en los `create` (decisión).
- La empresa activa sale del token, nunca de la URL. Un middleware la guarda en un `AsyncLocalStorage` (`config/tenant.js`), y la extensión de Prisma fija `app.empresa_id` con `SET LOCAL` dentro de una transacción por operación, porque el pooler reparte conexiones entre peticiones y un `SET` de sesión podría filtrarse a otra petición (decisión, 001).
- Las transacciones pasan por `transaccion(fn)` de `config/db.js`: fija la empresa como primera sentencia y marca «ya en transacción» para que la extensión no abra otra en otra conexión, lo que rompería la atomicidad (decisión, 001 A5).
- Las claves ajenas entre tablas de agencia son compuestas `(id, empresa_id)`: la base rechaza colgar una fila de un registro de otra agencia. La única excepción es `suplantaciones.superadmin_id` (decisión, 001).
- La aplicación se conecta con `app_nexus`, un rol sin `BYPASSRLS` que no es dueño de las tablas. El servidor no arranca si el rol de la conexión salta la RLS o si no puede comprobarlo (002 B1). Todo se prueba con `app_nexus`, porque `postgres` tapa justo los fallos que hay que ver (002).
- `app_nexus` no tiene ningún acceso a `_prisma_migrations` (002 B14).
- Son compartidos: aerolíneas, aeropuertos, políticas de equipaje y tipos de documento. Todo lo demás es de cada agencia (decisión). Cualquiera con `config.edit` crea en ellos y lo creado lo ven todas las agencias; editar y borrar son solo del superadmin. Se cierra en dos capas: guarda `superadminOnly` en `PUT`/`PATCH`/`DELETE` de `/config` para esas secciones, y RLS en la base que deja leer e insertar a todos y actualizar o borrar solo con `app_es_superadmin()` (039 H15, decisión 9; el alta abierta, migración `20261210120000_shared_catalogs_open_insert`).
- Los proveedores son de cada agencia, no un catálogo compartido: el contacto es la relación comercial de esa agencia, y los proveedores propios no deben verse en otras. Cada agencia nueva recibe su copia de 21 aerolíneas y 14 cadenas hoteleras, como pasa con los métodos de pago (030).
- Un id de otra agencia se trata como inexistente: leerlo da 404 (001 A3, 002 B3). Un alta que referencia ids de otra agencia da 400 y no crea nada (002 B4).
- Cada agencia numera sus ventas desde 1, sin huecos: `ventas.numero` es único por `(empresa_id, numero)` y se asigna con un cerrojo por empresa dentro de la transacción. El `id` sigue siendo la clave interna y la URL (001 A4).
- Los archivos subidos no se leen sin sesión (401) ni desde otra agencia (404), y tampoco desde la misma agencia si el rol no ve el registro (404, alcance `own`) (001 A9, 002 B6, 022 T5). Hoy viven en el bucket privado `adjuntos` (spec 031, área de infraestructura).
- Las claves de las cachés del navegador llevan la empresa y el usuario, y se vacían al entrar o salir de una suplantación (001; revisado sin hallazgo en 039).

## La URL y la marca

- La URL lleva el slug de la agencia (`app.com/agencia1/...`), pero solo para las personas: la agencia sale del token. Pegar la URL de otra agencia no muestra nada suyo, y la interfaz redirige al slug correcto (decisión; 001 T5b, que retiró el 403 por slug distinto).
- Los slugs que chocan con rutas propias están reservados y se validan en el backend (`SLUGS_RESERVADOS`, `schemas/companies.schema.js`). El slug no se edita (001 T5b).
- El login es uno solo y común, sin marca de agencia (decisión).
- Nombre y logo de la agencia salen en la interfaz; sus colores, solo en el voucher, que es lo que llega al cliente final (decisión, 001 A10). `GET /branding` no lleva id: la marca sale del token (001 T9).

## Superadmin y suplantación

- El superadmin vive en la empresa principal, DB Nexus; para ver datos de otra agencia tiene que suplantarla (confirmado por el usuario, 2026-11-20; la decisión decía `empresa_id = NULL`, cambió al ejecutar).
- Administrar agencias es del sistema, no un permiso delegable: `/companies` está detrás de `superadminOnly`, que mira la fila del usuario y no el token (001 T5b).
- Sin suplantar, el superadmin no ve datos de negocio de otra agencia; ve las cifras de uso de cada una sin abrir un registro (001 A7, T5b).
- Suplantar emite un token nuevo que caduca a los 60 minutos y deja una fila en `suplantaciones` con motivo, hora e IP (001 A7; `SUPLANTACION_MINUTOS`). Se sale desde la pantalla (002 B7). Una suplantación que caduca sin pulsar «Salir» figura como terminada a su hora de caducidad (039 H4).
- Se puede suplantar otra agencia desde dentro de una suplantación; el token conserva la agencia de origen del superadmin (002 T24).
- Suplantando, la sesión sigue siendo la del superadmin (con sus permisos), pero la interfaz muestra la agencia: su nombre y logo, el rol «Superadmin en la agencia» y «Entraste como <nombre>». El enlace a Agencias no se ofrece dentro de una agencia (002 T24).
- Lo creado suplantando queda sin «creado por» (`creado_por_id` nulo), porque nadie del equipo de esa agencia lo creó; quién lo hizo consta en `suplantaciones`. Una venta suplantando exige elegir un asesor de la agencia (400 si no) (002 T19, 026).
- Cerrar sesión durante una suplantación borra la sesión de la agencia de origen (002 B7).
- Suspender una agencia no corta una suplantación abierta en ella: es a propósito, para no cortar el soporte (002 T2; 039 H5, decisión 8).

## Alta, suspensión y plan de una agencia

- El alta crea la agencia entera en una transacción: ficha, sus roles con la matriz por defecto (importada de `authorize.js`, no copiada), su primer administrador, sus métodos de pago y sus proveedores iniciales (001 T5b, 002 T20, 030).
- Suspender bloquea el login de todos sus usuarios y corta al instante las sesiones abiertas, sin esperar la caché (001 A8, 002 B8). El login comprueba el estado después de la contraseña, para no revelar qué agencias están suspendidas (001 T5b).
- Solo se implementa suspender; qué pasa con los datos de una agencia que se va no está decidido (decisión, fuera de alcance).
- Cada agencia puede tener un límite de usuarios activos (`empresas.limite_usuarios`); nulo es sin límite. El admin cuenta dentro del límite. Al llegar al tope, el alta da 422 con el nombre del plan, el límite y el WhatsApp de soporte. Dar de baja a un usuario libera su cupo (029).
- Reactivar a un usuario inactivo también respeta el límite, y dos altas simultáneas con un solo cupo libre dejan entrar una sola (033).
- El estado de un usuario solo es `active` o `inactive` (033).
- Una agencia nueva nace con límite 4, «Plan Base» y precio 300.000; las que existían antes de la 029 quedan sin límite hasta que el superadmin les ponga uno. El nombre y el precio del plan son solo para mostrar; el servidor decide solo con el límite. Los edita únicamente el superadmin, desde `/companies` (029).
- No hay facturación ni cobro dentro del sistema (029).
- Un usuario pertenece a una sola agencia, y el correo es único en todo el sistema (decisión). El correo se guarda en minúsculas (039 H28).

## Sesión

- La sesión caduca tras 30 minutos sin actividad; cada petición la renueva, salvo las que el navegador hace solo con `X-Nexus-Background: 1` (el sondeo de la campana y el refresco del dashboard cada 5 minutos), que validan la sesión sin renovarla ni dejarla en la caché de `auth`: dejar la aplicación abierta no la mantiene viva. Entrar a una pantalla o abrir el panel sí renueva (058). Con «recordarme» la ventana es de 7 días sin uso, renovada igual. El JWT es el tope, que no se renueva ni se reemite (035): 12 h, 30 días con «recordarme», 1 hora al suplantar; al alcanzarlo la respuesta es 401 `SESSION_MAX_AGE` (2026-11-22; antes 1 día y 7 días fijos con «recordarme»; `tokenUtils.js`). La casilla «Recordarme» del login, quitada en `06716ed`, volvió el mismo día.
- Al cargar la aplicación, solo un 401 de `/auth/me` termina la sesión en el navegador. Con un corte de red u otro error se conserva y se muestra `SessionCheckError`, con «Reintentar».
- El código de recuperación dura 15 minutos, admite cinco fallos y vale una vez; se comprueba con la fila bloqueada, para que varios intentos a la vez no cuenten como uno. `forgot-password` responde sin esperar a la búsqueda ni al correo, para que el tiempo no revele qué correos existen, y restablecer la contraseña avisa al dueño por correo.
- Límite por cuenta al entrar (077): solo cuentan los fallos. Tras 5 por correo e IP, o 50 en 24 h desde cualquier IP, hay esperas de 1, 2, 4, 8 y 15 minutos, con 429 `TOO_MANY_ATTEMPTS` y `Retry-After`, igual exista o no el correo. Entrar bien borra los contadores de esa IP y el general; restablecer la contraseña, o que la cambie un administrador, los borra todos. Van en `auth_throttles`, sin `empresa_id` y sin guardar correos ni IP.
- Límite por IP (077), en memoria: 30 fallos al entrar en 10 minutos y 20 peticiones en 10 minutos por cada paso de la recuperación. Es fiable porque en producción el servidor no acepta llamadas directas (ver [infraestructura](infraestructura-y-calidad.md)).
- Códigos de recuperación (077): como mucho uno cada 50 segundos y diez en 24 h por cuenta; pasado el tope no se envía nada y la respuesta es la misma. Todos los números están en `config/authLimits.js`.
- Cuando la sesión caduca, la pantalla vuelve al login y muestra el motivo. Cerrar sesión borra la fila de `sesiones` (002 B19).
- Cambiar la contraseña o desactivar a un usuario cierra sus sesiones. Cambiarle el rol invalida su caché, y el rol nuevo vale desde la siguiente petición, sin cerrar la sesión (039 H2, decisión 2).
- Al cerrar sesión a mano se borran los borradores de venta y cotización del navegador; al caducar por inactividad se conservan (039 H14, decisión 8). La cookie `httpOnly` y la CSP son de la spec 035 (área de infraestructura).

## Roles y matriz de permisos

- Cada agencia tiene sus roles (`admin`, `asesor`, `freelancer`; `superadmin` solo donde vive el superadmin) con su propia matriz en `permisos_rol`. Cambiar un permiso en una agencia no afecta a otra (001 A6). No se pueden crear roles a medida: `authorize.js` deduce la forma de los permisos del nombre del rol (decisión, fuera de alcance).
- La base es la fuente de verdad de asesor y freelancer: `getEffectivePermissions` parte de los valores por defecto de `authorize.js` y superpone `permisos_rol`. Admin y superadmin ignoran la base: tienen sus permisos fijos en código (`authorize.js`).
- Un permiso solo se aplica si su acción existe en la plantilla de `authorize.js`. `PUT /roles/:rol/permissions` solo acepta los módulos y acciones de `MODULE_ACTIONS`, todos y cada uno con su tipo (alcance `all`/`own`/`none` o booleano), y responde 422 con el campo a cualquier otra cosa (`schemas/roles.schema.js`, 059); `GET /roles/:rol/permissions` tampoco devuelve filas de permisos que ya no se declaran. Por eso un módulo o acción nueva se añade en tres sitios: `roles.service.js`, `authorize.js` y `frontend/src/types/index.tsx` (020, 025; ver `.claude/rules/security.md`).
- Hay una sola lectura de un valor guardado (`leerValor` en `utils/alcancePermisos.js`), la que usan `authorize` y el panel. Un valor que no se reconoce no da acceso: `none` o `false` (027).
- Solo el superadmin reescribe la matriz de un rol (`permissions.edit`); el admin de la agencia solo la ve (002 T20). El cambio se aplica al instante en el servidor; la pantalla de quien ya estaba dentro lo ve al recargar (002 T20).
- Una ruta que junta varios módulos no lleva un solo `authorize`: `GET /notifications` resuelve el alcance de ver `itineraries` y `sales` con `viewScopeOf` (`authorize.js`), que lee los permisos igual que `authorize`, y omite la sección que el usuario no puede ver (058).
- La pantalla lee los permisos efectivos de `GET /auth/me/permissions`, lo mismo que aplica `authorize`; `GET /roles/:rol/permissions` es solo para el panel (027).
- Ruta y menú de cada módulo dependen de `canView` de ese módulo, también Usuarios, Gestión Interna, Responsables y Comisiones (025 H3).

## Alcance: Todos · Solo los suyos · Ninguno

- Las acciones con alcance (`all`/`own`/`none`) están en `SCOPED_ACTIONS` (`utils/alcancePermisos.js`): ver en dashboard, ventas, cotizaciones, clientes, responsables y vuelos (`itineraries`); editar en ventas, cotizaciones, clientes, responsables y vuelos; borrar en ventas y cotizaciones; corregir servicios (`correct`) en ventas (020, 026, spec 045). El resto de acciones es sí/no; crear es siempre sí/no, porque lo creado es de quien lo crea (020).
- «Suyo» es: en ventas, `ventas.usuario_id`; en cotizaciones, `cotizaciones.usuario_id`; en clientes y responsables, `creado_por_id`; en vuelos, que la venta del vuelo sea suya (020, 026).
- Editar o borrar nunca es más amplio que ver: el alcance efectivo es el más estrecho de los dos. El panel desactiva las opciones más amplias que «Ver» y, al bajar «Ver», baja las demás (020).
- Un registro que no se puede ver responde 404; uno que se ve pero cuyo alcance de la acción no cubre, 403. Vale para leer y escribir por id, incluidas las acciones secundarias (estado, avatar, cobrar, check-in) (019, 020).
- Los botones de editar, borrar, cobrar o check-in de un registro ajeno no se muestran con alcance `own`; el servidor responde 403 igualmente (020).
- El dashboard de un rol que no es admin nunca pasa de `own`, aunque la base diga `all` (`authorize.js`). Todas las consultas de estadísticas aplican `own`, incluido el informe de `/stats/report` (025, 039, 053).
- Los responsables no se borran, solo se desactivan (`PATCH /responsables/:id/status`, con editar). No hay acción «borrar» en ese módulo (confirmado por el usuario, 2026-11-20; la spec 026 hablaba de `delete: 'none'`).
- Con alcance `own` no se crea una venta ni una cotización a nombre de otro asesor (403) (025). Con responsables en `none`, poner un responsable en una venta da 403; con `own`, solo uno suyo (026).
- Ver costos de proveedor no es un permiso aparte: quien ve una venta o cotización ve su costo. Con los valores por defecto, asesor y freelancer solo ven los de lo suyo; si el admin les da `all`, ven los ajenos (028).

## Valores por defecto por rol

Admin y superadmin tienen todo en `all`/`true`, salvo `permissions.edit`, que es solo del superadmin (`authorize.js`).

| Módulo | Asesor | Freelancer |
|---|---|---|
| Dashboard | ver `own` | ver `own` |
| Ventas | ver `own`, crear, editar `own`, borrar `none`, corregir `none`, fecha anterior no | igual que el asesor |
| Cotizaciones | ver `own`, crear, editar `own`, borrar `none` | igual que el asesor |
| Clientes | ver `own`, crear, editar `own` | igual que el asesor |
| Responsables | ver `none`, crear no, editar `none` | ver `own`, crear, editar `own` |
| Vuelos | ver `own`, editar `none` | igual que el asesor |
| Comisiones | nada | nada |
| Usuarios | nada | nada |
| Gestión Interna (`config`) | ver | ver |
| Permisos | nada | nada |

De dónde sale: asesor y freelancer sin lista de usuarios (025 H2, 027 D2); responsables del freelancer (026); corregir servicios (spec 045) y fecha anterior (spec 047), nadie por defecto. Las agencias existentes se migraron a estos valores en el freelancer (026) y en `users.view` del asesor (027), aunque un admin los hubiera cambiado.

## Reglas sobre quién toca qué

- Solo un superadmin asigna el rol `superadmin` o edita (también da de baja) a un superadmin. La contraseña, el correo o el rol de otro admin solo los cambia el superadmin. Resetear la contraseña de otro deja una fila en `logs_usuarios` y avisa por correo al afectado (039 H1, H26).
- Marcar una venta como revisada exige editar ventas en `all` (025 H1). Borrar un abono también, y nunca en una venta pagada (039 H16, decisiones 6 y 10).
- Las ventas no se borran: `DELETE /sales/:id` se retiró y solo se anulan, con el permiso `sales.delete` (039 H10, decisión 7).
- Enviar el voucher de una venta que se puede ver solo exige verla (025).

## Preguntas abiertas

Ninguna. Las tres que salieron al escribirlo las respondió el usuario el 2026-11-20 y están incorporadas arriba.
