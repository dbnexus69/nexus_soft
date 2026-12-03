---
paths:
  - "backend/**"
  - "frontend/**"
  - ".github/workflows/**"
---

# Pruebas y verificación

## Regla principal
No ejecutar pruebas por rutina. Elige la comprobación más pequeña que cubra el cambio. No repitas una comprobación ya realizada sin motivo y no afirmes resultados que no observaste.

## Permisos
- Las pruebas que acceden a la BD, levantan servidores o escriben datos requieren permiso expreso del usuario. Corren contra la base local en Docker (spec 038): `pnpm local:up` y `pnpm local:preparar`, y se niegan si la base o Storage no son locales (`scripts/localOnly.js`).
- No ejecutes pruebas en navegador ni levantes servidores sin permiso.
- Sin permiso, las comprobaciones habituales que no levantan servicios ni tocan la BD son `pnpm check:prisma`, `pnpm test:validaciones`, `pnpm test:voucher-plantilla`, `pnpm test:reglas-espejo`, `pnpm test:correccion-venta`, `pnpm test:quote-filters` y `pnpm test:roles-schema` en `backend/`, y `pnpm build` en `frontend/`. Verifica el alcance real del script antes de ejecutarlo si hay dudas.

## Selección de pruebas
- Cambios de consultas Prisma: `pnpm check:prisma` en `backend/`, si está permitido.
- Cambios de reglas de datos personales: `pnpm test:validaciones`.
- Cambios en los módulos o acciones de permisos, o en el guardado de un rol: `pnpm test:roles-schema`, y `pnpm test:roles-api` con permiso.
- Cambios en las reglas espejo de datos personales entre frontend/backend: `pnpm test:reglas-espejo`.
- Cambios frontend: `pnpm build` en `frontend/` para comprobar TypeScript y build, si está permitido.
- Cambios de multitenencia, RLS, autenticación o permisos: `pnpm test:aislamiento` y/o `pnpm test:aislamiento-api`; ambas necesitan permiso por tocar la BD. La prueba API levanta su propio servidor.
- Cambios en vuelos/check-in: `pnpm test:vuelos-api` requiere permiso por usar la API y la BD. Si tocan la ventana de «crítico» o los avisos (spec 058), también `pnpm test:notificaciones`.
- Cambios en filtros de ventas: `pnpm test:ventas-filtros`, con permiso.
- Cambios en el listado o el resumen de comisionistas, en sus liquidaciones o en el panel de su detalle: `pnpm test:comisionistas-api`, con permiso.
- Cambios en destinos preferidos de clientes: `pnpm test:clientes-destinos`, con permiso.
- Cambios en perfil/logo/vouchers: `pnpm test:voucher`, con permiso.
- Cambios en límites de usuarios por empresa: `pnpm test:limite-usuarios`, con permiso.
- Cambios en imágenes de cotizaciones: `pnpm test:cotizacion-imagenes`, con permiso.
- Cambios en `DatePicker` o `DateTimePicker`, o en los bloqueos de tramos al corregir una venta (spec 045): `pnpm test:date-pickers-disabled` en `frontend/`, sin BD (jsdom con los componentes reales: con `disabled`, campo bloqueado y sin zona de calendario).
- Cambios en las pestañas de Mi empresa (`components/companyProfile/`): `pnpm test:company-profile-tabs` en `frontend/`, sin BD (jsdom: colores en Voucher y adónde llevan sus errores, el realce en la vista previa, cláusulas plegables con el foco al moverlas y avisos con su unidad).
- Cambios en el selector de colores de marca (`BrandColorPicker`, en Agencias y Mi empresa): `pnpm test:brand-color-picker` en `frontend/`, sin BD (jsdom: código con y sin `#`, código a medias, vuelta al último válido, selector del sistema y muestra del voucher).
- Cambios en el panel de una agencia o en su formulario (`CompanyPanel`, `CompanyEditForm`, `useCompanySelection`): `pnpm test:company-panel-edit` en `frontend/`, sin BD (jsdom: editar en el panel, guardar, error por campo, descartar cambios, otra agencia, campos bloqueados, ediciones separadas, lo escrito pendiente mientras sube el logo y la lista releída al terminar de subirlo).
- Cambios en el panel de un usuario o en su formulario (`UserDetailPanel`, `UserForm`): `pnpm test:user-panel-edit` en `frontend/`, sin BD (jsdom: editar en el panel, guardar, error por campo, descartar cambios, cuenta protegida y, desde la tabla con `useUserPanel`, el mismo usuario, otro usuario, un guardado que termina tarde, campos y calendario bloqueados al guardar, una edición nueva que no hereda el guardado anterior ni su error, y la solicitud de cambio que no queda colgada).
- Cambios en el panel de un deudor o en su formulario (`DebtorDetailPanel`, `DebtorForm`, `useDetailPanel`): `pnpm test:debtor-panel-edit` en `frontend/`, sin BD (jsdom: editar en el panel, validación de siempre, error por campo, descartar cambios, campos bloqueados al guardar, datos limpios y cambiar de deudor desde la tabla). `useDetailPanel` también lo usa Usuarios: corre además `pnpm test:user-panel-edit`.
- Cambios en el panel de un comisionista o en su formulario (`AgentDetailPanel`, `AgentForm`, `AgentFormModal`): `pnpm test:agent-panel-edit` en `frontend/`, sin BD (jsdom: editar en el panel, «Agregar cuenta», validación de siempre, error por campo y general, descartar cambios con Cancelar, Escape y la X, campos bloqueados al guardar, solo sus campos y limpios, un guardado tardío que avisa aparte y cambiar de comisionista desde las tarjetas). Si se toca `useDetailPanel`, corre también `pnpm test:user-panel-edit` y `pnpm test:debtor-panel-edit`.
- Cambios en el panel de un cliente o en su formulario (`ClientDetailPanel`, `ClientForm`, `ClientModal`): `pnpm test:client-panel-edit` en `frontend/`, sin BD (jsdom: la ficha con lo comprado y las anuladas aparte, tipo por nombre, edad, destinos y compras con servicios y deuda; editar en el panel, validación, error por campo, descartar cambios, campos y calendario bloqueados al guardar, datos limpios y cambiar de cliente desde la tabla).
- Cambios en el informe de Estadísticas (spec 053): `pnpm test:previous-period` y `pnpm test:ranking` sin BD y `pnpm test:estadisticas-api` con permiso, en `backend/`; `pnpm test:period-report` en `frontend/`.
- Cambios en el documento del paquete «Por proveedor» de la vista de solo lectura de una cotización (`PackageDocument`): `pnpm test:package-document` en `frontend/`, sin BD (jsdom: imagen grande que abre el documento, PDF solo con el enlace, nada para un paquete «Propio», sin documento o borrado, y aviso si no se pudo firmar).
- Cambios en los filtros del listado de cotizaciones: `pnpm test:quote-filters` sin BD y `pnpm test:quote-filters-api` con permiso.
- Cambios en el catálogo de Equipaje, en la aerolínea o el plan de equipaje de un paquete del catálogo, o en el borrado de un catálogo de Configuración: `pnpm test:baggage-api`, con permiso.
- Cambios en el formulario de una política de equipaje (`BaggageForm`, spec 067): `pnpm test:baggage-form` en `frontend/`, sin BD (jsdom: estado por pieza, «No incluido» vacía y bloquea el detalle, vista previa del nombre, aviso de repetido, política anterior sin estado y errores por campo). Si se toca la modal de eliminar de `Config.tsx`, también `pnpm test:config-sections`.
- Cambios de documentación, comentarios o textos sin lógica: no ejecutes pruebas por defecto.

## CI y scripts conocidos
La CI está en `.github/workflows/ci.yml`. Según la documentación del proyecto, ejecuta el build del frontend y `check:prisma`, `test:validaciones` y `test:reglas-espejo` en backend. Las suites con BD permanecen manuales.
- `db:seed` y `db:reset` ya no existen (spec 036): el primero estaba roto frente al schema y el segundo era un `db push --force-reset`.
- `pnpm db:seed:vuelos` y `pnpm db:seed:proveedores` escriben datos y requieren permiso expreso. `pnpm local:preparar` ya siembra los catálogos y las agencias de desarrollo (`prisma/seed-local.js`).
- `pnpm db:generate`, `prisma migrate status/deploy` y Prisma Studio requieren permiso expreso en este entorno.
- Ejecuta comandos desde `backend/` o `frontend/`, no desde la raíz.

## Qué hace cada suite
Desde `backend/`. Las que levantan servidor usan el montaje común `tests/montaje.js`: su propio servidor en `:3917` (`TEST_PORT`), agencias de prueba con prefijo propio que se desmontan al terminar, y el servidor se cierra aunque la prueba se corte.
- `test:aislamiento` — monta una 2.ª agencia y comprueba el aislamiento de la RLS; falla en el acto si el rol de `DATABASE_URL` salta la RLS.
- `test:aislamiento-api` — dos agencias y un superadministrador de prueba; aislamiento por la API real (ids, ficheros, rol asesor, liquidaciones, suplantación) y los contratos de respuesta mínima (spec 034). ~1–2 min.
- `test:vuelos-api` — vuelos y check-in por la API (spec 004): días de Bogotá, dirección, contadores, check-in, vuelos de paquete, concurrencia, documentos reemplazados y el documento de quien viaja (`passengerDocs`: el del pasajero; el del cliente solo sin pasajeros).
- `test:ventas-filtros` — listado de ventas y cartera (spec 016): días de Bogotá, 422 por campo inválido.
- `test:comisionistas-api` — listado de comisionistas por la API: acumulado y mínimo por fila, `meta.summary` de toda la agencia (sin búsqueda ni página), `?ready=true` («Por pagar»), búsqueda por documento, paginación, aislamiento del resumen entre agencias, el resumen tras liquidar y lo que pide el panel del comisionista (sus ventas con `?commissionAgentId=`, sus pagos con `?agentId=`, 422 por id no numérico y sin ver los de otra agencia) y editarlo (`PUT /commissions/agents/:id`: respuesta mínima con lo enviado ya guardado, vaciar los opcionales los borra, número de cuenta solo con dígitos y hasta 20, un documento de otra persona no cambia nada y otra agencia recibe 404); con BD.
- `test:clientes-destinos` — destinos de preferencia (spec 017): máximo 5, el reciente es el último, filtros, sugerencias.
- `test:voucher` — perfil de la empresa y logo (spec 011); sube bajo la carpeta `prueba/` de los buckets y la borra al terminar.
- `test:limite-usuarios` — límite de usuarios por plan (spec 029): plan por defecto, 422 en el tope, reactivar, altas simultáneas, sin límite.
- `test:cotizacion-imagenes` — fotos de los servicios de una cotización (specs 021, 023): dos agencias y un asesor de prueba; sube al bucket `cotizacion-imagenes` bajo `prueba/` y la borra al terminar.
- `test:revision-039` — lo corregido de la revisión de la spec 039 (alta de agencia, edición atómica, suplantación, paquetes, días del dashboard, convertir cotización); con BD, y crece al corregir el resto.
- `test:iva-opcional` — IVA opcional por servicio (spec 041): venta y cotización con líneas con y sin IVA, el IVA por línea y de cabecera, el total, el interruptor leído de vuelta y el 422 si el total no cuadra; con BD.
- `test:correccion-venta-api` — corregir los servicios de una venta (spec 045) por la API: alcance de `sales.correct`, venta anulada, total y comisión, check-in bloqueado, pasajeros y asientos por tramo, revisada que se desmarca, 409 por versión, paquetes, historial y RLS; con BD.
- `test:venta-fecha-anterior` — registrar una venta con fecha anterior (spec 047) por la API: permiso `sales.backdate`, fecha de la venta y de sus abonos, límites (futuro, abono antes de la venta, abono con fecha en una venta de hoy), que cuente en su día en el listado y el registro de la carga real; con BD.
- `test:correccion-venta` — spec 045 sin BD: el permiso `sales.correct`, la ida y vuelta formulario → filas → formulario de las 16 categorías, las reglas de bloqueo, dinero y diferencias, y que `escribirProductos` guarda lo mismo que `lineRows`.
- `test:quote-filters-api` — filtros del listado de cotizaciones (spec 051) por la API: dos agencias y un asesor; búsqueda por cliente, nombre y número visible, rango de vencimiento, 422 por campo, alcance del asesor y aislamiento entre agencias; con BD.
- `test:baggage-api` — planes de equipaje y paquetes del catálogo por la API: dos agencias y un superadministrador; nombre de aerolínea único, alta del plan con la aerolínea por id, repetidos sin distinguir mayúsculas (al crear y al editar), 403 para el admin de una agencia, aerolínea y plan del paquete por id (inexistentes o por nombre, 422 con su campo), terrestre sin aerolínea ni plan, renombrar el plan y el 409 al borrarlo mientras lo use un paquete, también de otra agencia; el estado de cada pieza (spec 067: obligatorio al crear, 422 por campo, lo no incluido pierde su detalle, y una política sin estado se lee con `null` y se edita sin él); borra sus planes del catálogo compartido; con BD.
- `test:estadisticas-api` — informe de Estadísticas (spec 053) por la API: dos agencias y un asesor; totales y rankings del periodo, periodo anterior, anuladas fuera, alcance `own`, aislamiento y 422 por fecha; con BD.
- `test:notificaciones` — avisos de la campana (spec 058) por la API: dos agencias y un asesor; ventana de check-in (47 h / 49 h, realizado, cancelado, anulada, ya salido), cambio a 72 h reflejado en la campana, en `status=critico` y en `/stats/attention`, créditos vencidos y por vencer (hoy, +3, +4, pagado, anulado), alcance `own`, asesor sin ver ventas y aislamiento; con BD.
- `test:ranking` — el agrupado en «Otros métodos» del informe (spec 053): sin cambios hasta el máximo y el total del periodo conservado; sin BD.
- `test:previous-period` — el periodo con el que se compara el informe (spec 053): mes en curso, mes completo, febrero, bisiesto, cambio de año y rangos sueltos; sin BD.
- `test:quote-filters` — filtros del listado de cotizaciones (spec 051) sin BD: el `where` de búsqueda (cliente, nombre, número visible) y vencimiento, y `listQuotesQuerySchema`.
- `test:roles-schema` — lo que acepta `PUT /roles/:rol/permissions` (spec 059): todos los permisos declarados con su tipo, 422 con el campo si falta uno, sobra un módulo o una acción, o un valor no es del tipo; y que el tipo de cada acción coincide con `GET /roles/schema`; sin BD.
- `test:roles-api` — guardar los permisos de un rol por la API (spec 059): asesor y freelancer vuelven igual tras guardar, el recorte a ver, 422 sin tocar la base ni el catálogo `permisos`, y que una fila de un permiso no declarado no se devuelve y el guardado la borra; con BD.
- `test:validaciones` — reglas de datos de personas y el cuadre de precio con y sin IVA; sin BD.
- `test:voucher-plantilla` (`tests/voucher-template.js`) — qué imágenes puede usar el PDF y dónde quedan en la página, que el paquete no imprima el proveedor, el bloque del paquete por empresa (spec 054: noches, duración, fichas con sus códigos, terrestre, códigos vacíos), el bloque de alojamiento (spec 055: tipo con su nombre, huéspedes al lado o debajo, listas largas que pasan de página, dentro de un paquete), el itinerario (spec 056: escala y duración, asientos por tramo, ida y regreso, internacional sin duración, tiquetes largos), los datos de la empresa en el pie con encabezado propio (spec 057), el número de la venta con cuatro cifras (0005), el nombre del archivo (cliente y número) y el máximo de 1000 caracteres por cláusula de los términos; sin BD.
- `test:reglas-espejo` — compila `frontend/src/utils/datosPersona.ts` y lo compara con la copia del servidor en ~800 entradas; sin BD.
- `check:prisma` — valida cada `prisma.<modelo>.<método>({...})` contra el DMMF (camelCase frente a snake_case); sale con 1 si encuentra algo.

- `test:sale-wizard` — sin BD, servidor ni navegador: compila la validación real del asistente con TypeScript del frontend; cubre los ocho servicios históricos, el permiso, ventas sin fecha/de hoy/futuras, el orden de fechas, los seis mínimos conservados por la spec 047 y que un paquete avance sin código de reserva del hotel, número de vuelo, número de tiquete ni confirmación (si se escriben, conservan su formato). Requiere las dependencias de ambos paquetes.
