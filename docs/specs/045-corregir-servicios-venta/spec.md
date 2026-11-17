# 045 — Corregir los servicios de una venta

Estado: implementada (T1–T7) · 2026-11-17 · pendiente: revisión en navegador, suites de regresión con BD y aplicar las migraciones en producción (solo por orden expresa) · origen: brainstorming con el usuario.

## Por qué

A veces una venta se registra con un error pequeño en un servicio: la fecha o la hora de un vuelo, un destino, un pasajero, un importe. No pasa a menudo, pero hoy la única salida es anular la venta y crearla otra vez, lo que cambia su número, mueve pagos y comisión y pierde los check-in. Los productos de una venta no se pueden editar desde el 2026-09-25 (spec 002, T8): el `PUT` de entonces ignoraba los tramos y ninguna pantalla lo usaba, así que se cerró. Esta spec abre la corrección de servicios de forma controlada, con las mismas validaciones que al crear la venta y un historial de quién cambió qué.

«Opcional por empresa» significa que cada agencia decide, desde su matriz de permisos por rol, quién puede corregir. No hay un interruptor aparte por empresa.

## Objetivos

1. **Corregir los servicios que ya tiene una venta.** Datos de la categoría (fechas, horas, destinos, tramos…), importes (subtotal, TA, IVA, costo del proveedor, `incluye_iva`), proveedor y tarjeta con que se le pagó. No se agregan ni se quitan servicios.
2. **Mismas validaciones que la creación.** El servicio corregido pasa por el esquema de su categoría (`products.schema.js`) y por la misma conversión a filas (`saleProducts.js`) que al crear la venta. Una venta antigua a la que le falte algo que hoy se exige (por ejemplo, la reserva del titular) se abre sin problema, pero no se guarda hasta completarlo: la pantalla marca los campos que faltan.
3. **Permiso nuevo «Ventas › Corregir servicios»,** con alcance todas/propias/ninguna, como `edit` y `delete`. El admin y el superadmin lo tienen siempre (`all`). Por defecto está en `none` para asesor y freelancer; cada agencia lo asigna a los roles que quiera desde la matriz. Con alcance «propias» solo se corrigen las ventas propias, y nunca más de lo que se puede ver (`masEstrecho`, como las demás acciones con alcance).
4. **Cuándo se puede.** En una venta en crédito, abonada o pagada. Nunca en una anulada.
5. **Dinero.**
   - Los totales de la venta se recalculan con `saleTotals.js`.
   - Si el total nuevo queda por debajo de lo ya pagado, se rechaza: no hay devoluciones en el sistema.
   - El estado de cobro se recalcula con `estadoSegunPago`. Una venta pagada cuyo total sube vuelve a «abonado» con saldo; una abonada que baja hasta lo pagado pasa a «pagada».
   - Si la TA total nueva queda por debajo de la comisión bruta, se rechaza, aunque la comisión ya esté liquidada. La comisión no se modifica desde aquí.
6. **Venta revisada.** Si la venta estaba revisada, al corregirla deja de estarlo (`is_reviewed = false`): vuelve a «pendiente de revisión» y al contador del dashboard. El historial guarda que estaba revisada. Es la única forma de quitar la marca; marcarla sigue siendo como hoy.
7. **Vuelos y check-in.**
   - Un tramo con check-in `realizado` o `cancelado` no se corrige; los demás tramos del tiquete sí. Lo mismo vale para el vuelo de ida o de regreso de un plan (`checkin_status_ida` / `_regreso`).
   - Mientras algún tramo del tiquete (o algún sentido del plan) esté realizado o cancelado, no se agregan ni se quitan pasajeros, ni se cambian los asientos de ese tramo.
   - Para corregir algo bloqueado, primero se devuelve el tramo a «pendiente» con la acción de check-in que ya existe (no envía nada, conserva los documentos y borra el motivo de cancelación).
   - Los tramos conservan su identidad (id, check-in, documentos, fecha de check-in) cuando se corrigen. Corregir nunca cambia el estado de check-in del tiquete: se recalcula desde sus tramos, como hoy.
   - Se pueden agregar y quitar tramos no bloqueados, también antes de uno bloqueado. Cada asiento sigue a su tramo (por su id), no a su posición: si cambia el orden de los tramos, los asientos se reasignan y un tramo bloqueado no cuenta como cambiado solo por moverse de posición.
   - Se puede cambiar entre «solo ida» e «ida y vuelta». Si al guardar se va a borrar un tramo que tiene documentos de check-in, la pantalla lo avisa antes de enviar; el servidor sigue rechazando borrar un tramo bloqueado.
8. **Pasajeros.**
   - Se agregan y se quitan con las reglas de la creación (máximo 60 por servicio). En un tiquete siempre queda un titular si queda algún pasajero.
   - Cambiar un pasajero o su documento hace que el servicio apunte a la persona de ese documento, o a una nueva, igual que al crear la venta. La persona anterior no se modifica.
   - El nombre de una persona ya existente no se cambia desde la venta. Se corrige en clientes o personas, con los permisos de esa pantalla.
   - Asiento por tramo, reserva, número de tiquete y nota de cada pasajero se corrigen.
   - Las cantidades que se escriben aparte (huéspedes, adultos, menores, personas) no se recalculan solas; se corrigen a mano, como al crear.
9. **Historial de correcciones.** Cada guardado deja una entrada con quién, cuándo, qué servicio, si la venta estaba revisada, y los cambios campo por campo (antes → después). Se ve en un apartado «Historial de correcciones» del detalle de la venta, para cualquiera que pueda ver esa venta.
10. **Concurrencia.** Si la venta cambió desde que se abrió el formulario (otra corrección, otro pago, otro cambio de cabecera), el guardado se rechaza con «esta venta cambió mientras la editabas, recárgala» (409). Nunca se pisan cambios en silencio.
11. **Voucher ya enviado.** Si la venta tiene vouchers enviados (`vouchers_venta`), al guardar se avisa de que conviene reenviarlo. No se reenvía solo. El PDF se regenera por su huella, que ya cambia con los datos.

## Interfaz

Corrección servicio por servicio desde el detalle de la venta (`SaleDetailModal`). Cada fila de servicio (`ServiceRow`) muestra «Corregir» si quien mira tiene el permiso con alcance suficiente y la venta no está anulada. El botón abre el mismo formulario de la categoría que usan el asistente y las cotizaciones (`components/sales/forms/`), con los datos cargados.

En la matriz de permisos, la acción no es una columna más (solo existe en Ventas): aparece como una subfila sangrada «↳ Corregir servicios» bajo Ventas, con su selector de alcance, limitado por el alcance de «Ver». Las cuatro columnas de la tabla no cambian.

Al corregir, el formulario solo edita ese servicio: no deja cambiar el paquete del que cuelga ni agregarle servicios.

Lo bloqueado se muestra bloqueado y dice por qué (un tramo con check-in hecho: «Devuélvelo a pendiente para corregirlo»), en lugar de fallar al guardar. El servidor aplica igualmente todas las reglas.

```
Venta #1234 · Abonada                         [Historial de correcciones]
✈ Tiquete BOG–MAD · 2 pasajeros · $3.200.000              [Corregir]
🏨 Hotel Madrid · 12–16 dic · 2 huéspedes                  [Corregir]
```

## No objetivos

- Agregar o quitar servicios de una venta.
- Cambiar la cabecera de la venta: ya existe `PUT /sales/:id` con `sales.edit`.
- Cambiar pagos o la comisión: siguen sus propias pantallas.
- Corregir el nombre de una persona ya existente desde la venta.
- Reemplazar el voucher del proveedor subido a un servicio, que ya tiene su acción propia (`products.controller.js`).
- Reenviar el voucher automáticamente.
- Corregir cotizaciones: ya se editan.

## Anti-objetivos

- Que una venta corregida quede distinta de cómo habría quedado si se hubiera creado bien desde el principio.
- Que una corrección pierda un check-in, sus documentos o su fecha.
- Que un asesor con alcance «propias» corrija una venta ajena, o que alguien sin el permiso nuevo pueda corregir, aunque tenga `sales.edit`.
- Que una venta quede con total menor que lo pagado, o con una TA menor que la comisión.
- Que dos correcciones simultáneas se pisen sin aviso.
- Que una corrección deje de aparecer en el historial.

## Enfoques considerados

- **A. Reescribir el servicio con el mismo código que lo crea** — elegido. El servidor entrega el servicio convertido a la forma del formulario (una conversión nueva, de filas a formulario, junto a la de formulario a filas en `saleProducts.js`). Al guardar, el formulario pasa por la misma validación y conversión que la creación. Se rehacen la fila de la categoría y los pasajeros. Se conservan la fila de `detalle_venta` (su id y `voucher_url`) y los tramos, que se actualizan por id. El historial sale de comparar el antes y el después en la forma del formulario. Así hay un solo camino de escritura, y las dos conversiones se prueban ida y vuelta sin base de datos.
- **B. Cambio campo por campo por categoría.** Escribe lo mínimo, pero es un segundo camino de escritura en 16 categorías que se aparta del de creación. Ese tipo de diferencia es lo que llevó a cerrar la edición en 2026-09-25.
- **C. Anular y crear otra venta automáticamente.** Descartado: cambia el número, mueve pagos y comisión y pierde los check-in.

## Restricciones

- Multitenencia: todo dentro de la transacción con `app.empresa_id` (RLS). La tabla nueva lleva `empresa_id` con el mismo default y las mismas políticas que las demás.
- La lista de acciones con alcance es una sola (`utils/alcancePermisos.js`, `SCOPED_ACTIONS`), compartida por `authorize.js` y `roles.service.js`. El frontend la refleja a mano (`types/index.tsx`, `SCOPED_ACTIONS`); ningún test compara las dos copias (`test:reglas-espejo` solo compara `datosPersona`).
- `MODULE_ACTIONS` es exactamente el conjunto de pares de `authorize(...)` en las rutas.
- La fila del catálogo `permisos` se crea sola al guardar la matriz (`roles.service.js`). Los valores por defecto viven en el código (`ROLE_DEFAULT_PERMISSIONS`). No hace falta migrar datos de permisos.
- Migraciones manuales; no se editan las aplicadas. Producción solo por orden expresa del usuario.
- Identificadores nuevos en inglés; tablas y columnas en español, como el resto del esquema.
- Fechas de vuelo y de servicio con la misma interpretación (días y horas de Bogotá) que en la creación.

## Decisiones del constructor (revisables)

- Clave de la acción: `correct` (etiqueta «Corregir servicios»), en `MODULE_ACTIONS.sales` y `SCOPED_ACTIONS.sales`.
- Endpoints: `GET /sales/:id/products/:lineId/correction` (el servicio en forma de formulario, más lo bloqueado y la versión de la venta) y `PUT /sales/:id/products/:lineId` (el servicio corregido y la versión), con `authorize('sales', 'correct')`. `GET /sales/:id/corrections` para el historial, con `sales.view`.
- Historial en una tabla nueva `correcciones_venta` (venta, línea, usuario, fecha, `estaba_revisada`, `cambios` JSON con `{ campo, antes, despues }`), con migración.
- Concurrencia con una columna `version` entera en `ventas` que sube con cada escritura de la venta (corrección, cabecera, pagos, revisión, comisión), con migración. Alternativa equivalente: `updated_at`. Lo decide el plan tras revisar todos los puntos que escriben `ventas`.
- La venta se bloquea con `FOR UPDATE` durante la corrección, como `recalcularProducto` con los tramos.
- Un tramo se identifica por su id en el formulario. Un id que no sea de un tramo de ese mismo tiquete se rechaza con 422 (la RLS solo aísla por agencia, no por venta). Un tramo bloqueado debe llegar idéntico en sus datos, o se rechaza con 422 indicando el tramo. Un tramo sin id es nuevo; uno que falta se borra solo si no está bloqueado.
- El aviso del voucher sale en la respuesta del guardado (`voucherSent: true`) y lo muestra la pantalla.

## Lo que queda al constructor

El orden de tareas, la forma exacta de la conversión de filas a formulario para cada una de las 16 categorías (con prueba ida y vuelta en `test:validaciones` o en una suite nueva sin BD), la forma del historial en pantalla y los textos de error.

## Verificación prevista

Sin BD: `pnpm check:prisma`, la prueba ida y vuelta de las conversiones, `pnpm test:validaciones`, `pnpm test:reglas-espejo`, `pnpm build`. Con BD y permiso: una suite de API de corrección con los casos de alcance, venta anulada, total menor que lo pagado, TA menor que la comisión, tramo con check-in, pasajeros con check-in, revisada que se desmarca, concurrencia (409) y RLS entre empresas.
