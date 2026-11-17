# Tareas — Spec 042

Leyenda: `[x]` hecho · `[~]` hecho, con algo por confirmar · `[ ]` pendiente

**Estado (2026-11-16).** Implementada, migración aplicada contra la base. Falta la prueba manual en
pantalla.

## T1 · Migración, schema y catálogo (backend) `[x]`

Enum `cruise`, tabla `prod_cruceros` (RLS, FKs simple y compuesta, grants — mismo patrón que
`prod_tours`), `PRODUCT_INCLUDES`/`PRODUCT_TRANSFORMS`/`META` en `catalog/products.js`, `CATEGORIAS` en
`ventaProductos.js`, sección "CRUCEROS" en `voucher/secciones.js`. `npx prisma validate` y
`check:prisma` en verde.

## T2 · Tipos y datos iniciales (frontend) `[x]`

`CruiseData`/`CruiseStop`, `SaleProductId`/`SALE_PRODUCTS` (+ ícono `LuShip`), `WizardFormData.cruises`,
`INITIAL_CRUISE()`.

## T3 · Formulario `CruiseForm.tsx` `[x]`

Campos propios, itinerario repetible (puerto + fecha, la primera parada es el embarque y la última el
desembarque por su posición), pasajeros del camarote, `FinancialSection` con el interruptor de IVA,
vouchers e imágenes — mismo patrón que `TourForm.tsx`.

## T4 · Enganchar el formulario al asistente `[x]`

`Step2Products.tsx` (4 `switch`), `ProductFormsModal.tsx` (`PRODUCT_ICONS`/`PRODUCT_MAP`, los 4
`switch`, el picker de "vincular a un paquete" y el render del formulario), `useSaleCalculations.ts`,
`NewSaleWizard.tsx`, `Quotes.tsx` (`CATEGORIA_A_ARRAY`).

## T5 · Vista de solo lectura y voucher `[x]`

`serviceShapes.tsx` (detalle de una venta/cotización cerrada, con el itinerario). Probado a mano (sin
BD): un crucero suelto y un crucero colgado de un paquete (`canBeChild`/`bloquesDeHijos`) generan el
voucher sin error.

## T6 · Documentación `[x]`

`backend/CLAUDE.md` (15 → 16 categorías, con la nota de por qué el itinerario es JSON y no una tabla).

## T7 · Verificación `[x]`

`node --check` de los 3 archivos de backend tocados y `pnpm check:prisma`: en verde. `pnpm build` del
frontend: en verde (incluido un error real de tipos que atrapó, corregido). Generé el voucher a mano
dos veces (crucero suelto, y crucero dentro de un paquete) sin servidor ni base. Migración aplicada
(`migrate deploy` + `db:generate`, con permiso). **Falta:** la prueba en pantalla.

## T8 · Correcciones y calendario de Itinerarios `[x]`

A pedido del usuario, tras revisar la pantalla:
- **El texto de la parada se cortaba** ("Desembarque" quedaba debajo del campo de puerto): la columna
  de la etiqueta era muy angosta para esa palabra a `text-xs`. `CruiseForm.tsx`: de `w-16` a `w-24
  whitespace-nowrap`.
- **El crucero aparece en el calendario de Itinerarios, solo para verlo** — un crucero no tiene
  check-in en el sistema (no se diseñó eso en la spec 042), así que no pasa por
  `getFlightStatus`/`predicadoEstado` ni nada de eso: es una tarjeta aparte, sin punto de estado ni
  botón. `GET /flights/cruises-calendar` (mismo archivo y mismo permiso `itineraries.view` que ya
  protege el calendario) devuelve, por cada crucero vendido, dos eventos sintéticos a partir de su
  itinerario: la primera parada como embarque ("ida"), la última como desembarque ("regreso") — mismo
  criterio que ya usa el voucher. `CalendarioVuelos.tsx` los pide aparte (en paralelo a los vuelos, sin
  tocar la lógica de check-in) y los mezcla en el mismo día/pestaña como una tarjeta distinta (ícono de
  barco, color cian). Si la llamada a cruceros falla, el calendario de vuelos se ve igual —no tumba la
  pantalla por algo aparte.

## T9 · Dos arreglos transversales, encontrados al probar cruceros en pantalla `[x]`

Ninguno de los dos es específico de cruceros — se quedan aquí porque surgieron probando esta spec en
pantalla, no porque pertenezcan a ella.

- **El calendario (date-picker) no ponía la fecha al hacer clic, solo escribiendo a mano** — pasaba en
  casi todos los formularios de servicio (`DateTimePicker.tsx`, usado por ~33 formularios). Mismo
  defecto que ya se había arreglado una vez en `DatePicker` (`TicketForm.tsx`): dentro de una modal con
  scroll, el calendario de la librería quedaba recortado y el clic en un día no llegaba a nada
  clickeable. Mismo arreglo: el calendario se saca al `document.body` con un portal, posicionado con
  `getBoundingClientRect()` sobre una "zona activa" de 32×32 fija, con un re-cálculo a los 350 ms (por
  la animación de entrada de la modal) y oyentes de `resize`/`scroll`. Confirmado por `grep` que ningún
  llamador pasaba `popoverDirection` explícito, así que ahora la dirección (arriba/abajo) siempre se
  calcula sola.
- **El cliente puesto en el Paso 1 no aparecía como viajero en los servicios que ya existían** — pasa
  cuando una cotización sin cliente se convierte en venta: las líneas de producto ya estaban creadas
  (`Quotes.tsx::convertirEnVenta` las copia tal cual del borrador) antes de que existiera un cliente que
  precargar, y el precargado de `INITIAL_X(client)` solo corre una vez, al crear la línea. Confirmado
  con una venta real (DB Nexus, id 1042): sus 3 líneas con pasajeros tenían al huésped puesto a mano
  desde el propio servicio, pero ninguna tenía al cliente de la venta. Arreglo: `wizardData.ts` suma
  `conClienteComoPrimerViajero(form, client)`, que repone al cliente como primer viajero en cualquier
  línea que todavía no tenga ninguno (nunca pisa una que ya tiene gente cargada), reusando el mismo
  `INITIAL_X` de cada categoría para no duplicar su forma de armar el viajero. Se llama desde el
  `onChange` del selector de cliente en `Step1Client.tsx`, que es el único lugar por donde pasa tanto la
  elección inicial como un cambio de cliente más adelante. Cubre las 6 categorías con lista de viajeros:
  tickets, hoteles, seguros, planes, tours y cruceros.

---

## Registro

| Fecha | Tarea | Qué pasó |
|---|---|---|
| 2026-11-16 | — | Diseño vía `/brainstorming`: un camarote por línea (no varios), itinerario de paradas como JSON (no tabla aparte), número de camarote opcional (reserva "garantizada"), puede colgar de un paquete. Investigado el patrón real de reservas de crucero (Sabre, Travelport) antes de fijar los campos. |
| 2026-11-16 | T1-T7 | Implementado tras la aprobación de la spec escrita. `tour` sirvió de plantilla en casi todos los archivos. Verificado sin BD (sintaxis, tipos, y el voucher generado a mano dos veces); falta aplicar la migración y la prueba en pantalla, las dos con permiso pendiente. |
| 2026-11-16 | T1 | Migración aplicada (`migrate deploy` + `db:generate`, con permiso). La base compartida tenía además una migración de `feat-dbmoon` (vuelos) que esta rama no conoce — decisión del usuario: dejarla, solo aplicar las de esta rama. |
| 2026-11-16 | T8 | A pedido del usuario: corregida la etiqueta "Desembarque" que se cortaba en el formulario, y agregados los cruceros al calendario de Itinerarios (solo para verlos, sin check-in — ruta nueva `GET /flights/cruises-calendar`). |
| 2026-11-16 | T9 | A pedido del usuario, dos arreglos transversales (no de cruceros): `DateTimePicker.tsx` ahora usa portal para el calendario (mismo arreglo que ya tenía `DatePicker`), y se repone al cliente como primer viajero en servicios ya creados que no tenían ninguno (`conClienteComoPrimerViajero` en `wizardData.ts`, llamado desde `Step1Client.tsx`). `pnpm build` en verde. |
| 2026-11-16 | Revisión | Auditoría del merge en `feat-bayrol`, a pedido del usuario. Tres arreglos: (1) el formulario guarda el itinerario como `[{ port, date }]` pero el calendario y el voucher leían `puerto`/`fecha`, así que el calendario no mostraba ningún crucero y el voucher imprimía «—»; se decidió que el backend lea `port`/`date` (lo que ya guarda la pantalla) en vez de cambiar el formulario — la decisión 3 y la tabla de `spec.md` siguen diciendo `{ puerto, fecha }` y quedan desactualizadas en ese nombre. (2) `GET /flights/cruises-calendar` no aplicaba el alcance `own` de `itineraries`: un asesor veía los cruceros de toda la agencia; ahora filtra por `ventas.usuario_id` como los vuelos. (3) La fecha de la parada se comparaba como `new Date('AAAA-MM-DD')` (medianoche UTC = día anterior en Bogotá) y los cruceros del día 1 desaparecían del mes; ahora se compara como día con `diaDeColombia`. `listarCrucerosDelCalendario` pasa a llamarse `listCruiseCalendar` e `itinerarioCrucero` a `cruiseItinerary`. La migración sigue sin aplicar en producción. |
| 2026-11-16 | Spec 044 | Correcciones de cruceros implementadas; detalle y verificación en `../044-correcciones-auditoria-042-043/tasks.md`. |
