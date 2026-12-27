# Pruebas del frontend

Cada suite es un script de Node (`tests/*.cjs`) que se corre desde `frontend/` con `pnpm test:<nombre>`. Montan los componentes reales en jsdom, con la API simulada cuando hace falta: no necesitan BD, servidor ni navegador. Qué suite corresponde a cada cambio: `.claude/rules/testing.md`. La otra comprobación del paquete es `pnpm build` (`tsc && vite build`).

En estas pruebas, los nodos se comparan con `assert.ok(a === b, mensaje)`, nunca con `assert.equal`: al fallar, este intenta describir el árbol de jsdom entero y puede agotar la memoria del equipo.

- `test:list-toolbar` — `ListToolbar`: escritura, límite, limpieza, retorno del foco y vistas sin buscador.
- `test:data-table` — `DataTable` (spec 050): contratos comunes y permisos de los envoltorios.
- `test:page-header` — `PageHeader`: presentación, acciones y teclado de las pestañas.
- `test:login` — la `App` real hasta el login: siempre en claro sin perder la preferencia guardada, un fallo al comprobar la sesión ofrece reintentar (solo un 401 la termina) los avisos dentro del formulario, las etiquetas y el autocompletado, y la recuperación de contraseña con su espera para reenviar el código.
- `test:sidebar` — navegación (spec 052): permisos, títulos, enlace activo y menú de perfil.
- `test:config-sections` — que cada módulo de Configuración se monte con `key={section}` y una operación abierta no pase al siguiente.
- `test:baggage-form` — `BaggageForm` (067): estado por pieza, «No incluido» vacía y bloquea el detalle, vista previa del nombre, aviso de repetido, política anterior sin estado y errores por campo conectados a su control.
- `test:quotes-hook` — `useQuotes` (spec 051): recarga con los últimos parámetros, respuestas tardías descartadas y apertura desde la cotización completa.
- `test:payment-allocation-rules` — reparto de abonos (spec 069): cuándo un abono va sin repartir (venta antigua sin desglose) y cómo quedan los abonos del asistente al quitar un servicio (`paymentsWithoutLine`). Funciones puras, sin jsdom.
- `test:sale-draft-storage` — la copia local de los borradores de venta (spec 068, `utils/saleDraftStorage.ts`): una clave por venta en curso, qué copia gana al abrir un borrador, quitar los vouchers antes de guardarlo y olvidar las de un usuario al cerrar sesión.
- `test:period-report` — `usePeriodReport` (spec 053) con la API simulada.
- `test:package-document` — `PackageDocument`: imagen grande que abre el documento, PDF solo con el enlace, nada para un paquete «Propio», sin documento o borrado, y aviso si no se pudo firmar.
- `test:date-pickers-disabled` — `DatePicker` y `DateTimePicker` con `disabled`: campo bloqueado y sin zona de calendario (spec 045).
- `test:popover-anchor` — la zona que abre el calendario (`usePopoverAnchor`): un solo observador para todos los campos, que vuelve a medir al cambiar la página sin bucle y se suelta al desmontar el último.
- `test:company-profile-tabs` — pestañas de Mi empresa: colores en Voucher y adónde llevan sus errores, el realce en la vista previa, cláusulas plegables con el foco al moverlas y avisos con su unidad.
- `test:brand-color-picker` — `BrandColorPicker`: código con y sin `#`, código a medias, vuelta al último válido, selector del sistema y muestra del voucher.
- `test:company-panel-edit` — panel de una agencia: editar, guardar, error por campo, descartar, otra agencia, campos bloqueados, ediciones separadas, lo escrito pendiente mientras sube el logo y la lista releída al terminar. También la edición sin tocar que pasa a la ficha releída, sin pisar lo escrito.
- `test:user-panel-edit` — panel de un usuario: editar, guardar, error por campo, descartar, cuenta protegida y, desde la tabla con `useUserPanel`, mismo usuario, otro usuario, guardado tardío, campos y calendario bloqueados, ediciones aisladas y la solicitud de cambio que no queda colgada. También el foco en el primer campo al abrir con el lápiz y la edición sin tocar que pasa a lo recién guardado.
- `test:payment-source-panel-edit` — panel de un medio de pago de la agencia en Configuración: la ficha (tipo y terminación, estado, descripción y uso), editar en el panel, guardar, error por campo, descartar cambios y, desde la tabla con `useDetailPanel`, cambiar de medio, campos bloqueados al guardar y el guardado tardío que se avisa aparte. También el foco en el primer campo al abrir con el lápiz y la edición sin tocar que pasa a lo recién guardado.
- `test:debtor-panel-edit` — panel de un deudor: editar, validación, error por campo, descartar, campos bloqueados, datos limpios y cambiar de deudor desde la tabla. También el foco en el primer campo al abrir con el lápiz y la edición sin tocar que pasa a la fila releída, sin pisar lo escrito.
- `test:agent-panel-edit` — panel de un comisionista: editar, «Agregar cuenta», validación, errores por campo y general, descartar con Cancelar, Escape y la X, campos bloqueados, solo sus campos, guardado tardío que avisa aparte y cambiar de comisionista desde las tarjetas. También el foco en el primer campo al abrir con el lápiz y la edición sin tocar que pasa a la fila releída, sin pisar lo escrito.
- `test:client-panel-edit` — panel de un cliente: la ficha (lo comprado, anuladas aparte, tipo por nombre, edad, destinos, compras con servicios y deuda) y editar, validación, error por campo, descartar, campos y calendario bloqueados, datos limpios y cambiar de cliente. También el foco en el primer campo al abrir con el lápiz y la edición sin tocar que pasa a la fila releída, sin pisar lo escrito.
