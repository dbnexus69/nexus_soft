# Ventas

Documento vivo: describe cómo funciona hoy una venta, desde el asistente hasta su corrección, con sus servicios, vuelos y check-in. Cada regla cita la spec de donde sale; la historia y el detalle están en esa spec. El dinero (totales, IVA, cobros, comisiones, cartera) va en el documento de dinero e IVA; quién puede ver o tocar cada venta, en [multitenencia y permisos](multitenencia-y-permisos.md). Separación definida en la [spec 049](../specs/049-documentos-vivos/spec.md).

Fuentes: specs [002](../specs/002-estabilizacion-multi-tenant/spec.md), [004](../specs/004-vuelos-y-checkin/spec.md), [012](../specs/012-tiquete-por-pasajero/spec.md), [014](../specs/014-ajustes-del-asistente-de-venta/spec.md), [016](../specs/016-filtros-de-ventas-sin-siigo/spec.md), [039](../specs/039-revision-de-logica-y-permisos/spec.md), [042](../specs/042-cruceros/spec.md), [045](../specs/045-corregir-servicios-venta/spec.md), [047](../specs/047-venta-con-fecha-anterior/spec.md), [058](../specs/058-notificaciones/spec.md), [068](../specs/068-sale-drafts/spec.md) y [069](../specs/069-reparto-de-abonos/spec.md). Reglas de código en `backend/CLAUDE.md`.

## Crear una venta

- Una venta se crea entera en un solo `POST /sales`, que valida cada servicio con el esquema de su categoría antes de escribir nada. Un dato inválido da 422 con el campo exacto, y no se crea nada; si algo falla a mitad, la transacción no deja nada escrito (002 B15, 001 A5).
- Todo lo que pide el asistente llega a la base: los vouchers del proveedor de cada servicio, el voucher con la tarifa y único adjunto del proveedor (hasta 5 por línea; en el asistente los piden Paquete, Tours y Cruceros con el mismo campo, y otros diez servicios uno solo; se suben después del 201 con `POST /sales/:id/products/:detalleId/vouchers` y desde el detalle de la venta se agregan, bajan y quitan, specs 061 y 063), la tarjeta con la que se paga al proveedor (se guarda la tarjeta exacta, y su método sale de la tarjeta) y el tipo de hotel (002 B16, B18, T17).
- Los ids que llegan en la venta (cliente, asesor, responsable, comisionista, método de pago, tarjeta) tienen que ser de la agencia; si no, 400 y no se crea nada (002 B4, B18).
- Suplantando, hay que elegir un asesor de la agencia: el superadmin no puede quedar como asesor de la venta (002 T19).
- Un paquete puede ser «Propio» (hotel y transporte a mano) o «Por proveedor» (060): en el catálogo este lleva nombre, destino, su proveedor (se guarda aunque no haya documento), el documento que mandó el proveedor (opcional, reutilizable entre paquetes y con su proveedor) y el costo, la ganancia y el IVA de una venta, en vez de la tarifa por persona (065). Su formulario muestra el precio de venta que resulta (costo + ganancia + IVA), sumado como en el servidor. El de uno «Propio» (066) tiene el mismo aspecto; sus noches van en Alojamiento porque se guardan con el hotel (sin nombre de hotel no se guardan), y los días de asistencia médica solo se guardan con el monto. Vendido desde el catálogo, el servidor decide el tipo de la línea por el `origen` del paquete (`saleProducts.js`); el asistente precarga el costo, la ganancia y el IVA. En una venta, uno «Por proveedor» se sigue llenando a mano por completo, hotel y vuelo incluidos (decisión del usuario, 2026-11-28): su documento solo se muestra como referencia, grande si es una imagen, y nunca reemplaza un campo. Sus vouchers con la tarifa, que se adjuntan en la línea, son opcionales (063). Al enviar o bajar el voucher, una sola casilla (desmarcada) adjunta los vouchers de la reserva PDF o imagen como archivos aparte (062, 063), y el interruptor «Enviar vouchers al cliente» del asistente los envía al crear la venta.
- Una cotización se convierte en venta con `quoteId` en el mismo `POST /sales`; no hay un paso de enlace aparte (039; detalle en el documento de cotizaciones).
- Registrar una venta no abre nada de Siigo, y el módulo de Ventas no tiene enlace a Siigo: la agencia no factura desde ahí (016).

## El asistente de venta

- Tiene tres pasos: Cliente, Productos y Pago (014, 047).
- Cerrar el asistente con X o «Cancelar» no borra el borrador; solo lo borra registrar la venta. El borrador se separa por agencia, usuario y, desde la 068, por borrador del servidor (`utils/saleDraftStorage.ts`), y se guarda también en memoria para que un voucher grande que no cabe en `localStorage` no se pierda al cambiar de módulo. Si falla la escritura en `localStorage`, se borra esa clave para no restaurar una versión vieja (014). No hay botón para descartar el borrador, y se deja así (014; decisión del usuario, 2026-11-20).
- Al cerrar sesión a mano se borran los borradores; al caducar por inactividad se conservan (039 H14).
- El formulario de cada servicio tiene sus botones solo en la barra inferior (014).
- El paso de productos muestra la venta total y su composición: costo de proveedor, ganancia e IVA. El paso de pago muestra el IVA en su resumen (014).
- El selector de asesor solo sale con ver ventas en `all`; con `own`, el asesor es quien registra (025 H2).

## Borradores de venta

- «Guardar borrador» en el asistente guarda en el servidor la venta a medias, sin validar nada: en un borrador todo es opcional (068).
- Un borrador no es una venta: vive en `sale_drafts`, no tiene número y no aparece en el listado, la cartera, las estadísticas ni las comisiones. La venta nace al completarlo, en `POST /sales` con `draftId`, que borra el borrador en la misma transacción; si la venta falla, el borrador sigue, y completarlo dos veces es un 409 (068).
- Solo lo ve y lo completa quien lo creó, con el permiso de crear ventas; suplantando no se guardan. Cada usuario tiene como mucho 20 (068).
- «Guardar borrador» cierra el asistente y abre la pestaña «Borradores». Suplantando, el botón está deshabilitado con su motivo (068).
- Se ven en la pestaña «Borradores» de Ventas, con «Continuar» y «Descartar» (borrado real, con confirmación); no caducan (068).
- Al guardarlo, el asistente marca el borrador «Lista para registrar» si pasa la validación con la que deja finalizar (`is_ready`; es solo una indicación). En uno listo, «Registrar venta» crea la venta desde la pestaña, tras confirmar y volver a validar (si algo falta, abre el asistente en ese paso), y «Continuar» lo abre en «Pago». Las dos vías y el asistente arman la venta con `wizard/buildSalePayload.ts` (068).
- Los vouchers no se guardan en el borrador: se adjuntan al completar la venta. La venta es del día en que se completa (068, 047).
- Cada borrador tiene su copia local en el navegador. Al abrirlo gana esa copia si se hizo sobre la versión que el servidor sigue teniendo; si se guardó después desde otro equipo, gana la del servidor. Si dos pestañas guardan el mismo borrador, gana el último guardado (068).

## Servicios (categorías)

- Hay 16 categorías; cada una tiene su tabla `prod_*`, 1:1 con su línea de `detalle_venta`. Todas comparten proveedor, costo, ganancia (TA), IVA opcional por línea, método de pago al proveedor y observaciones. Casi todas pueden colgar de un paquete (042; `backend/CLAUDE.md`).
- SIM card y finca piden tipo de documento, con las opciones de la agencia y precargado con el del cliente (014).
- El tour pide nombre y un solo campo de fecha y hora, los dos obligatorios para pasar del paso de productos (014).
- La finca guarda ciudad y dirección (014).
- Un servicio admite hasta 60 pasajeros o huéspedes (045; `products.schema.js`).

### Tiquete

- Cada dato va en su bloque: Datos generales lleva la aerolínea principal; Trayectos, sin asiento; Pasajeros, con número de reserva, número de tiquete y un asiento por trayecto; Detalles financieros, con el proveedor (012).
- La reserva es de cada pasajero: obligatoria en el titular; los demás, si la dejan vacía, toman la del titular. La reserva del tiquete es la del titular y la calcula el servidor (012).
- Los asientos se guardan por pasajero y por tramo en `pasajeros_detalle.asientos` (JSON). Las ventas viejas siguen mostrando `tramos_vuelo.asiento`, que el código nuevo ya no escribe (012).
- Un aeropuerto o plan de equipaje que no existe se rechaza con 422; no se crean comodines como `UNK` (004).
- El tiquete nombra su plan de equipaje como «<aerolínea> - <tarifa>», así que ese par es único sin distinguir mayúsculas: el nombre de la aerolínea (`aerolineas_nombre_key`) y la tarifa dentro de cada aerolínea (`politicas_equipaje_aerolinea_tarifa_key`); en Configuración, un repetido es 422 en `fareType`. La aerolínea del plan se elige por id (`airlineId`), nunca por nombre. El vuelo aéreo de un paquete del catálogo guarda su aerolínea (`flight.airlineId`) y su plan por id (`paquete_vuelo.plan_equipaje_id`, `ON DELETE RESTRICT`); en terrestre, la empresa es texto libre: un plan que usa un paquete o un tiquete, aunque sea de otra agencia, no se borra (409 `IN_USE`); `paquete_vuelo.plan_equipaje`, el texto de antes, ya no se usa.
- Cada pieza de un plan de equipaje (artículo personal, mano, bodega) lleva su estado: incluido, con costo o no incluido (`BaggageAllowance`; `personalItemStatus`, `carryOnStatus`, `checkedBagStatus` en la API), y su texto es solo el peso y las medidas. Lo no incluido no guarda texto. Al crear, los tres estados son obligatorios (`ESQUEMAS_ALTA`, solo en el `POST`); al editar se aceptan en `null`, porque las políticas anteriores no los tienen y no se deducen del texto, y una pieza que no llega en la petición conserva el estado guardado. En Configuración, el formulario (`BaggageForm.tsx`) avisa de un plan repetido antes de guardar y la tabla muestra «Incluido · 10 kg» (067).
- La dirección ida o regreso de cada tramo se guarda en `tramos_vuelo.sentido` al escribirlo, cuando el formulario parte la vuelta (`returnLeg`/`returnStops`) o el tiquete es solo de ida (076). Si no, y en los tramos de antes, queda vacía y se deduce al leer por el mayor hueco entre tramos, que falla si una escala dura más que la estancia (004). La salida y la llegada de un tramo son opcionales: sin ellas quedan vacías (076).
- Cada tramo muestra su propia aerolínea, no la del producto (004).

### Crucero

- Slug `cruise`, tabla `prod_cruceros`, etiqueta «Crucero». Una línea es un camarote con sus pasajeros; dos camarotes son dos líneas (042).
- El itinerario es una lista ordenada de paradas `[{ port, date }]` guardada como JSON: la primera es el embarque y la última el desembarque. `date` es un día `AAAA-MM-DD` o día y hora de Bogotá sin zona (042, corregido en la 044).
- El número de camarote es opcional: vacío se muestra como pendiente (reserva «garantizada») (042).
- Límites (`EXTRAS.cruise`, 044): hasta 30 paradas, estrictas (`port`/`date`, sin claves extra); noches 0–365 (omitirlas es válido, pero `null`, vacío o solo espacios dan 422); adultos 1–20 (2 por defecto) y menores 0–20; las cantidades de texto se recortan y solo admiten dígitos. El calendario y el PDF conservan el día y la hora escritos, sin conversión de zona.
- Los cruceros salen en el calendario de Itinerarios solo para verlos, sin check-in (`GET /flights/cruises-calendar`), con el alcance `own` de `itineraries` (042).
- El calendario de vuelos vive en `itineraries/calendar/`: `useMonthFlights` carga, `calendarModel` arma el mes, `ChipMonthGrid` pinta la rejilla y `DayAgenda` el detalle del día en el `RightPanel`, que se cierra al salir de su pestaña. El permiso de check-in por vuelo se lee con `useCanEditFlight`, el mismo en la lista y en el calendario.

## Vuelos y check-in

- Filtrar vuelos por un día o un mes devuelve exactamente los de esos días de Bogotá (004).
- El estado de check-in del producto se calcula siempre desde sus tramos, también con check-ins simultáneos (004).
- Los vuelos de un paquete se cancelan con motivo, igual que los tramos de un tiquete (004 T6, que reemplaza el «no se pueden cancelar» de la spec). Se cancelan por dirección (`prod_planes.canceled_at_ida`/`_regreso`, con `reason_canceled_*`), y `recalcularProducto` bloquea la fila del producto (`FOR UPDATE`) al recalcular.
- Los vuelos de paquete se leen por lotes, sin tope que los oculte, y el panel de atención los cuenta (004 T7).
- La fila del vuelo muestra el documento de cada pasajero, no el del cliente (004).
- Hacer check-in envía el correo al cliente. «Check-in realizado» deja constancia de un check-in hecho por otro medio y no envía nada (`sinEnvio`) (004 T11; el usuario confirma que se queda, 2026-11-20).
- Si el correo de check-in sale y la transacción falla después, el tramo sigue pendiente y reintentar reenvía el correo. Se deja así: invertir el orden podría dar por hecho un check-in que el cliente no recibió (039 H20).
- Un fallo de carga se muestra como fallo, con «Reintentar», y un correo no enviado se avisa (004).
- Los vuelos de una venta con fecha anterior aparecen como pendientes (047, efecto aceptado).
- «Crítico» es un check-in pendiente cuya salida cae entre ahora y la ventana de la agencia (`empresas.aviso_checkin_horas`, 48 h por defecto, de 1 a 168), no 48 h fijas. La misma ventana usan el filtro «crítico» de Itinerarios (que la devuelve en `meta.criticalHours`), el panel «Requiere atención» del Dashboard y la campana de avisos; se lee con `utils/noticeWindows.js` (058, supuesto S3).
- La campana de avisos (`GET /notifications`) lista los check-ins críticos con la misma consulta que el filtro «crítico», con el alcance de ver `itineraries`. Un check-in hecho, cancelado, de una venta anulada o cuyo vuelo ya salió no se avisa. El aviso no se guarda: desaparece al hacer el check-in (058).
- `/flights?tab=checkin&status=critico` abre la pestaña Check-in con el filtro «crítico» y sin búsqueda, también al volver a pulsar el mismo enlace (058).

## Listado y filtros

- Un filtro inválido (estado fuera de la lista, búsqueda de más de 100 caracteres, rango al revés, fecha inválida, id no numérico, orden fuera de lista) da 422 con el campo (016).
- Las fechas del filtro son días de Bogotá, los dos extremos incluidos (016).
- La búsqueda espera 350 ms después de la última tecla y no pasa de 100 caracteres; la pantalla no deja elegir un rango al revés y explica por qué (016).
- Cada agencia numera sus ventas desde 1, y la búsqueda del listado busca ese número (001; ver multitenencia).

## Venta con fecha anterior

- Con el permiso sí/no `sales.backdate` (admin y superadmin; asesor y freelancer no, por defecto), el asistente muestra «Fecha de la venta» en el paso Cliente, como cuarto campo. Solo se elige al crear la venta, nunca después (047).
- Se admiten días pasados o el de hoy en Bogotá, sin límite hacia atrás. Sin el permiso, una fecha anterior da 403; una fecha futura, 422 (047).
- La fecha elegida va a `ventas.creado_at`, a las 12:00 de Bogotá, así que listado, filtros, dashboard, ventas recientes y cartera la siguen sin cambiar consultas. `registrada_at` guarda el momento real de la carga y `fecha_ajustada_por_id` quién la ajustó (nulo suplantando). El número de venta sigue el orden de carga (047).
- Cada abono del alta va repartido entre los servicios de la venta, igual que al cobrar después (ver [dinero e IVA](dinero-e-iva.md) › «Reparto de abonos»). Como las líneas aún no tienen id, cada parte nombra su servicio por su lista y posición en el cuerpo (`lineRef: { field: 'ticketData', index: 0 }`) y el servidor lo traduce a la línea recién escrita (069). Por eso, al quitar un servicio en el asistente, los abonos repartidos a él se vacían (hay que rehacerlos, con un aviso) y en los demás se renumeran las posiciones de esa lista (`paymentsWithoutLine`).
- Cada abono toma por defecto la fecha de la venta y se puede cambiar dentro de [fecha de la venta, hoy]; fuera de ese rango, o con fechas en una venta de hoy, da 422 (047).
- Solo con el permiso y una fecha anterior a hoy se quita el mínimo «hoy» de las fechas de los servicios (hotel, paquete, check-in, SIM, auto, finca, convención, restaurante, tiquete y tour); el orden entre las fechas de un servicio se mantiene. Seis campos conservan su mínimo siempre: vencimiento del pasaporte y fecha de viaje en visa, vencimiento del pasaporte en migración, fecha de viaje en pasaporte y en mascota, y fecha límite del crédito (047).
- El detalle muestra «Cargada con fecha anterior» cuando el día de carga y el de la venta difieren en Bogotá, con «por <nombre>» si se conoce (047).
- Un borrador con fechas anteriores abierto sin el permiso avisa en el paso Cliente y ofrece «Quitar las fechas anteriores»; no se cambia nada sin que el usuario lo pida (047).

## Corregir los servicios de una venta

- No se agregan ni se quitan servicios de una venta ya creada; sus servicios se corrigen uno por uno desde el detalle, con «Corregir» (002 T8, reemplazada por la 045).
- Corregir exige `sales.correct`, con alcance `all`/`own`/`none` y nunca más amplio que ver. Admin y superadmin lo tienen siempre; asesor y freelancer, `none` por defecto. Tener `sales.edit` no basta (045).
- Se corrige con el mismo código que crea la venta: el mismo esquema por categoría y la misma conversión a filas. Una venta antigua a la que le falte algo que hoy se exige se abre, pero no se guarda hasta completarlo (045).
- Se puede corregir una venta en crédito, abonada o pagada; nunca una anulada (045).
- Los totales y el estado de cobro se recalculan. Se rechaza si el total queda por debajo de lo pagado (no hay devoluciones) o si la TA queda por debajo de la comisión bruta (045).
- Corregir una venta revisada le quita la marca; es la única forma de quitarla (045).
- Un tramo con check-in realizado o cancelado no se corrige, y mientras haya uno así no se agregan ni quitan pasajeros ni se cambian sus asientos. Para corregirlo, primero se devuelve el tramo a pendiente. Los tramos conservan su id, check-in y documentos; los asientos siguen a su tramo por id (045). En el formulario, el bloque de un tramo bloqueado va en un `<fieldset disabled>` y sus calendarios reciben además `disabled`: abren desde un portal fuera del fieldset y, hasta el 2026-11-27, dejaban cambiar la fecha de un tramo bloqueado.
- Cambiar un pasajero apunta el servicio a la persona de ese documento, o a una nueva; el nombre de una persona existente no se cambia desde la venta (045).
- Cada guardado deja una entrada en «Historial de correcciones» (quién, cuándo, qué servicio, si estaba revisada y los cambios campo por campo), visible para quien ve la venta (045).
- Si la venta cambió desde que se abrió el formulario, el guardado da 409 y pide recargar. La versión (`ventas.version`) la sube un disparador en cada escritura de la venta (045).
- Si la venta tiene vouchers enviados, se avisa de que conviene reenviarlo; no se reenvía solo (045).

## Catálogo de paquetes y proveedores

- `paquetes.origen` (`own`/`supplier`) decide el formulario del catálogo. Uno «Por proveedor» no llena hotel, vuelo, itinerario ni incluido/no incluido: eso vive en su documento (`documentos_proveedor`, con RLS, reutilizable entre paquetes y ligado a un proveedor existente). El documento es opcional (060).
- Borrar un paquete borra su documento, de la base y del bucket `adjuntos`, solo si ningún otro paquete lo usa (`config.service.js::_releasePackageDocument`); editar el paquete no lo toca. Un documento en uso no se puede borrar (`ON DELETE RESTRICT` en `paquetes.documento_proveedor_id`), y borrarlo directamente (`borrarDocumentoProveedor`) también borra el archivo (2026-11-28).
- El bloque financiero es el mismo de una línea de venta para los dos orígenes (`paquete_tarifas.costo_proveedor`/`ta`/`incluye_iva`); `tarifa_adulto`/`tarifa_menor` quedaron sin uso (2026-11-28).
- El formulario del catálogo se valida entero en `config.schema.js` › `packages` (422 con la ruta del campo, p. ej. `flight.legs.0.origin`): las noches exigen hotel y los días de asistencia exigen monto, porque viven en esas filas; los tramos aéreos se comprueban contra `aeropuertos`; en terrestre la empresa es texto libre y no se guarda equipaje; un hotel sin tipo o régimen los deja en `null`.
- La lista de Paquetes se filtra por proveedor con `filtro.libre` en `getSection` (con `campo` hacia una relación, `documentos_proveedor.proveedor_id`); en el frontend, `CatalogDefinition.filtro.opciones` puede ser una función `(config) => opciones[]`.
- Los documentos se listan y suben con `GET/POST /config/packages/documents` y se ven con `GET /config/packages/documents/:id/url` (URL firmada).
- `proveedores` es por agencia, nunca un catálogo global: el contacto es la relación de cada agencia y hay proveedores privados. `companies.service.js::PROVEEDORES_INICIALES` siembra una copia en cada agencia nueva; `pnpm db:seed:proveedores` la cargó en las existentes, idempotente por nombre. Tipo y número de documento son opcionales y van juntos (CHECK), únicos por agencia (030, 037).

## Preguntas abiertas

- El tipo de paquete en el asistente: existe un mecanismo anterior sin terminar (`PlanData.packageType: 'own'|'supplier'`, con su rama en `validateStep.ts`, sin interfaz en `PlanForm.tsx`) que nunca se activa. Falta decidir si se quita o se usa (060).
