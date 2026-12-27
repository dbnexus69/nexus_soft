# Índice de specs

Las specs son el **historial**: registran un cambio, por qué se hizo y cómo se decidió. Lo que el sistema hace **hoy** se describe en los documentos vivos (`docs/architecture/` y `docs/decisions/`); para saber cómo funciona algo, empieza por ahí y entra a la spec solo si necesitas el detalle o la historia. Separación definida en la [spec 049](049-documentos-vivos/spec.md).

El estado de cada spec se copia literal de la primera línea de su `spec.md`; si una spec avanza, se actualiza aquí también. El área agrupa las specs por el documento vivo que las resume.

| Spec | Título | Estado (según su `spec.md`) | Área |
|---|---|---|---|
| [001](001-multi-tenant/spec.md) | Varias agencias independientes en el mismo software | completada (2026-09-12) | Multitenencia y permisos |
| [002](002-estabilizacion-multi-tenant/spec.md) | Estabilización tras la migración a multi-tenant | completada (2026-11-20, cerrada por el usuario; desplegada en la spec 032) | Multitenencia y permisos |
| [003](003-validacion-de-datos-de-personas/spec.md) | Validación de los datos de una persona | completada (2026-10-03) | Personas y clientes |
| [004](004-vuelos-y-checkin/spec.md) | Vuelos y check-in | completada (2026-10-03) | Ventas |
| [005](005-iva-sobre-ta/spec.md) | IVA sobre la Tarifa Administrativa (TA) | completada (2026-10-03) | Dinero e IVA |
| [006](006-calendario-y-modales/spec.md) | El calendario de fecha y el diseño de tres modales | completada (2026-10-03) | Interfaz |
| [007](007-cotizaciones/spec.md) | Cotizaciones | completada (2026-11-20, cerrada por el usuario) | Cotizaciones y voucher |
| [008](008-accesibilidad-ui/spec.md) | Accesibilidad e interacción de la interfaz | completada (2026-10-21), confirmada en pantalla por el usuario (2026-10-21, spec 022 T2) | Interfaz |
| [009](009-sin-tabla-personas/spec.md) | Quitar la tabla `personas` | archivada (2026-10-21) por decisión del usuario: no se implementa | Personas y clientes |
| [010](010-calidad-y-rendimiento/spec.md) | Calidad y rendimiento (auditoría del 2026-10-03) | completada (2026-10-21, CI activada en la spec 022 T3) | Infraestructura y calidad |
| [011](011-perfil-y-voucher-de-la-empresa/spec.md) | Perfil de la empresa y voucher personalizable | completada (2026-10-21), confirmada en pantalla por el usuario (2026-10-21, spec 022 T2) | Cotizaciones y voucher |
| [012](012-tiquete-por-pasajero/spec.md) | Tiquete ordenado por pasajero: reserva y asientos | completada (T5 confirmada en pantalla el 2026-10-08) | Ventas |
| [013](013-iva-en-dashboard/spec.md) | IVA del periodo en el dashboard | completada (2026-10-30), aprobada por el usuario | Dinero e IVA |
| [014](014-ajustes-del-asistente-de-venta/spec.md) | Ajustes del asistente de venta | completada (2026-10-30), aprobada por el usuario | Ventas |
| [015](015-servicios-dentro-del-paquete/spec.md) | Servicios dentro del paquete en el voucher | completada (2026-10-30), aprobada por el usuario | Cotizaciones y voucher |
| [016](016-filtros-de-ventas-sin-siigo/spec.md) | Filtros del módulo de ventas, sin Siigo | completada (2026-11-20, cerrada por el usuario) | Ventas |
| [017](017-destinos-de-preferencia/spec.md) | Destinos de preferencia del cliente | completada (2026-10-21), confirmada en pantalla por el usuario (2026-10-21, spec 022 T2) | Personas y clientes |
| [018](018-cartera-asesor-y-contacto/spec.md) | Crédito y cobro: asesor, último abono y contacto | implementada (2026-10-17), confirmada en pantalla por el usuario | Dinero e IVA |
| [019](019-alcance-al-escribir-clientes/spec.md) | El alcance "solo los suyos" también al leer y escribir un cliente por id | implementada (2026-10-17) | Multitenencia y permisos |
| [020](020-alcance-de-editar-y-borrar/spec.md) | Editar y borrar con alcance propio (Todos · Solo los suyos · Ninguno) | completada (2026-10-21), confirmada en pantalla por el usuario (2026-10-21, spec 022 T2) | Multitenencia y permisos |
| [021](021-imagenes-en-cotizaciones/spec.md) | Imágenes en los servicios de una cotización | completada (2026-10-28): bucket, prueba de API y pantalla cerrados en la 023 | Cotizaciones y voucher |
| [022](022-cierre-de-pendientes/spec.md) | Cierre de pendientes tras el análisis del 2026-10-21 | completada (2026-10-28; T6 resuelta en la spec 024) | Transversal |
| [023](023-cerrar-imagenes-en-cotizaciones/spec.md) | Dejar funcionando las imágenes de las cotizaciones | completada (2026-10-28), confirmada en pantalla por el usuario | Cotizaciones y voucher |
| [024](024-persona-compartida-sin-sobrescribir/spec.md) | Un alta no sobrescribe a la persona que ya existe | completada (2026-10-28), probada por la API y confirmada en pantalla por el usuario (2026-10-28) | Personas y clientes |
| [025](025-auditoria-de-permisos/spec.md) | Auditoría de permisos por rol: huecos y pruebas que faltaban | completada (2026-10-28), probada por la API y confirmada en pantalla por el usuario (2026-10-28) | Multitenencia y permisos |
| [026](026-rol-freelancer/spec.md) | El rol freelancer: lo suyo, su ganancia y sus responsables | completada (2026-10-22) | Multitenencia y permisos |
| [027](027-permisos-coherentes/spec.md) | Permisos coherentes: lo que ves es lo que se aplica | completada (2026-10-22) | Multitenencia y permisos |
| [028](028-costos-de-proveedor-y-freelancer/spec.md) | El freelancer y los costos de proveedor | completada (2026-10-22): sin código nuevo; se cerró con una prueba | Multitenencia y permisos |
| [029](029-limite-de-usuarios-por-plan/spec.md) | Límite de usuarios por plan | completada (2026-10-24), migración aplicada y `test:limite-usuarios` en verde | Multitenencia y permisos |
| [030](030-proveedores-iniciales-por-agencia/spec.md) | Proveedores iniciales por agencia | implementada | Multitenencia y permisos |
| [031](031-adjuntos-en-storage/spec.md) | Adjuntos en Supabase Storage, no en el disco | completada (2026-10-28) | Infraestructura y calidad |
| [032](032-despliegue-vercel-render/spec.md) | Despliegue: frontend en Vercel, backend en Render | cerrada (2026-11-15): desplegada y comprobada | Infraestructura y calidad |
| [033](033-revision-de-la-rama/spec.md) | Correcciones de la revisión de `feat-bayrol` contra `main` | completada (2026-10-30), probada por la API y confirmada en pantalla por el usuario | Transversal |
| [034](034-respuestas-minimas/spec.md) | Respuestas mínimas: una escritura devuelve lo que se pidió | completada (2026-10-30), probada con base y confirmada en pantalla por el usuario | Infraestructura y calidad |
| [035](035-sesion-en-el-navegador/spec.md) | La sesión en el navegador: CSP ya, cookie `httpOnly` a decidir | cerrada (2026-11-15): A (CSP) y B (cookie) implementadas y probadas en local y en Vercel | Infraestructura y calidad |
| [036](036-deuda-tecnica-de-la-revision/spec.md) | Deuda técnica de la revisión del 2026-11-01 | completada (2026-11-01), probada con base y confirmada en pantalla por el usuario | Transversal |
| [037](037-facturacion-electronica/spec.md) | Facturación electrónica por agencia con su software contable | plan bloqueado (2026-11-15): fase 0 hecha, el resto sin integrar hasta nueva decisión | Dinero e IVA |
| [038](038-base-local-en-docker/spec.md) | Base de datos y Storage locales en Docker | completada (2026-11-20; repaso en pantalla confirmado por el usuario) | Infraestructura y calidad |
| [039](039-revision-de-logica-y-permisos/spec.md) | Revisión de lógica, permisos y dinero (2026-11-07) | completada (2026-11-08), probada con la base local y aprobada en pantalla por el usuario; migración de T13 aplicada en producción por el usuario | Multitenencia y permisos |
| [040](040-imagenes-de-encabezado-y-pie-del-voucher/spec.md) | Imágenes propias de encabezado y pie del voucher | completada (2026-11-07), en el commit `0a82629`; migración en producción desde el 2026-11-08 (spec 039 T20) | Cotizaciones y voucher |
| [041](041-iva-opcional-por-servicio/spec.md) | IVA opcional por servicio | cerrada (2026-11-15), migración aplicada en local y producción | Dinero e IVA |
| [042](042-cruceros/spec.md) | Cruceros, categoría de producto nueva | completada (2026-11-16); migración aplicada en local y en producción (confirmado por el usuario, 2026-11-20) | Ventas |
| [043](043-correo-transaccional/spec.md) | Correo transaccional real (Resend) y envío de cotizaciones por correo | implementada y probada en pantalla | Cotizaciones y voucher |
| [044](044-correcciones-auditoria-042-043/spec.md) | Correcciones de la auditoría de cruceros y correo (specs 042 y 043) | completada (2026-11-16: suites con BD, revisión en navegador y envío real de correo confirmados por el usuario; migración de cruceros en producción, confirmada el 2026-11-20) | Transversal |
| [045](045-corregir-servicios-venta/spec.md) | Corregir los servicios de una venta | cerrada (2026-11-18): implementada, suites con BD en verde, migraciones aplicadas en producción y revisada en navegador | Ventas |
| [046](046-campos-opcionales-de-personas/spec.md) | Campos opcionales y obligatorios de clientes y usuarios | cerrada (2026-11-18): implementada, probada por la API y revisada en pantalla | Personas y clientes |
| [047](047-venta-con-fecha-anterior/spec.md) | Registrar una venta con fecha anterior | cerrada (2026-11-20): implementada y comprobada por el usuario; la migración se aplica en producción al pasar `feat-bayrol` a `main` | Ventas |
| [048](048-fechas-dia-y-hora/spec.md) | Fechas con día y hora por separado | cerrada (2026-11-20): fases 1 y 2 implementadas y comprobadas por el usuario | Fechas |
| [049](049-documentos-vivos/spec.md) | Separar los documentos vivos del historial | completada (2026-11-20) | Transversal |
| [050](050-tablas-compartidas/spec.md) | Tablas, búsqueda y acciones compartidas | implementada (2026-11-20): pruebas y build correctos; revisión visual pendiente | Interfaz |
| [051](051-filtros-de-cotizaciones/spec.md) | Filtros del listado de cotizaciones | implementada (2026-11-20): pruebas sin BD, con API y build correctos; revisión visual pendiente | Cotizaciones |
| [052](052-sidebar-de-navegacion/spec.md) | Sidebar de navegación | completada (2026-11-21): `test:sidebar`, `tsc` y build de Vite correctos; confirmada en el navegador por el usuario | Interfaz |
| [053](053-informe-del-periodo/spec.md) | Informe del periodo | completada (2026-11-21): `test:previous-period`, `test:period-report`, `test:estadisticas-api`, `test:vuelos-api`, `check:prisma`, `tsc` y build correctos; confirmada en el navegador por el usuario | Interfaz |
| [054](054-voucher-de-paquetes/spec.md) | Sección de paquetes del voucher | completada (2026-11-21): `test:voucher-plantilla` y PDF de muestra correctos; confirmada en el navegador por el usuario | Cotizaciones y voucher |
| [055](055-voucher-de-alojamiento/spec.md) | Sección de alojamiento del voucher | completada (2026-11-21): `test:voucher-plantilla` y PDF de muestra correctos; confirmada en el navegador por el usuario | Cotizaciones y voucher |
| [056](056-voucher-de-tiquetes/spec.md) | Itinerario de vuelo del voucher | completada (2026-11-21): `test:voucher-plantilla`, `check:prisma` y PDF de muestra correctos; confirmada en el navegador por el usuario | Cotizaciones y voucher |
| [057](057-encabezado-y-datos-de-la-empresa/spec.md) | Encabezado propio y datos de la empresa | completada (2026-11-21): `test:voucher-plantilla`, `tsc` y `check:prisma` correctos; migración aplicada en local y en producción (2026-11-22); confirmada en el navegador por el usuario | Cotizaciones y voucher |
| [058](058-notificaciones/spec.md) | Notificaciones de check-in y crédito | completada (2026-11-22): `test:notificaciones`, `test:ventas-filtros`, `test:aislamiento-api`, `check:prisma` y build correctos; migración aplicada en local; confirmada en el navegador por el usuario; migración aplicada en producción el 2026-11-22 por orden del usuario | Interfaz |
| [059](059-matriz-de-permisos/spec.md) | Matriz de permisos por rol | completada (2026-11-22): build, `test:roles-schema`, `test:roles-api` y `test:aislamiento-api` correctos; confirmada en el navegador por el usuario | Interfaz |
| [060](060-paquetes-por-proveedor/spec.md) | Paquetes armados desde un documento de proveedor | completada (2026-11-27), con ajustes el 2026-11-28 tras el merge con `feat-bayrol` (T9: voucher con el documento, "Propio" con el mismo bloque financiero, limpieza al borrar) | Cotizaciones y voucher |
| [061](061-varios-vouchers-por-linea/spec.md) | Varios vouchers del proveedor por línea, con descarga | de `feat-bayrol`, no adoptada en esta rama (toca Ventas; se decidió mantener la versión de `feat-dario` para la 060) | Ventas |
| [062](062-enviar-vouchers-al-cliente/spec.md) | Enviar los vouchers del proveedor al cliente | de `feat-bayrol`, no adoptada en esta rama (ídem 061) | Ventas |
| [063](063-un-solo-campo-de-vouchers/spec.md) | Un solo campo de vouchers | de `feat-bayrol`, no adoptada en esta rama (ídem 061) | Ventas |
| [064](064-interfaz-sin-adornos/spec.md) | Interfaz sin adornos | fases 1 y 2 implementadas y confirmadas en pantalla; fases 3 a 7 pendientes | Interfaz |
| [065](065-documento-de-proveedor-en-paquetes/spec.md) | El documento del proveedor vuelve al catálogo de Paquetes | de `feat-bayrol`, no adoptada en esta rama (es su continuación de la 060; esta rama mantuvo la suya propia) | Cotizaciones y voucher |
| [066](066-formulario-de-paquete-propio/spec.md) | Formulario del paquete «Propio» | de `feat-bayrol`, no adoptada en esta rama (su `OwnPackageForm.tsx` se descartó junto con la 065; el paquete «Propio» sigue con el formulario de `ConfigForms.tsx` de la 060) | Interfaz |
| [067](067-politica-de-equipaje-estructurada/spec.md) | Política de equipaje estructurada | completada (2026-12-03): migración aplicada en local, `test:baggage-api`, `test:baggage-form`, `test:config-sections` y build correctos; confirmada en pantalla por el usuario. | Interfaz |
| [068](068-sale-drafts/spec.md) | Borradores de venta | implementada; migraciones aplicadas en local, pruebas en verde y revisada en pantalla (2026-12-05) | Ventas |
| [069](069-reparto-de-abonos/spec.md) | Reparto de abonos entre proveedor y agencia | completada (2026-12-07): migración aplicada en local, pruebas en verde y confirmada en pantalla por el usuario; pendiente la migración en producción | Ventas |
| [070](070-por-cobrar-con-reparto/spec.md) | «Por cobrar» con el reparto real de los abonos | completada (2026-12-07): `test:credit-breakdown-api`, `test:estadisticas-api`, `check:prisma` y build correctos; confirmada en pantalla por el usuario | Dashboard |
| [071](071-saldos-prestamos-y-devoluciones/spec.md) | Saldos, préstamos entre clientes y devoluciones | completada, reemplaza el diseño de saldo a favor; en producción y revisada en pantalla por el usuario (2026-12-27) | Ventas |
| [072](072-pagos-por-proveedor/spec.md) | Pagos detallados y abonos por proveedor | completada (2026-12-14): `check:prisma`, build, `test:payment-allocation-rules`, `test:prestamos-api` y `test:revision-039` correctos; en producción y revisada en pantalla por el usuario (2026-12-27) | Ventas |
| [073](073-cobro-con-reposicion-de-prestamo/spec.md) | Cobro con reposición automática de un préstamo recibido | completada (2026-12-15), revisada en pantalla el 2026-12-16 y en producción (2026-12-27) | Ventas |
| [074](074-corregir-abono-aplicado/spec.md) | Corregir un abono ya aplicado | completada (2026-12-16), con las pruebas en verde; en producción y revisada en pantalla por el usuario (2026-12-27) | Ventas |
| [075](075-revision-prelanzamiento/spec.md) | Revisión previa al lanzamiento: bloqueos faltantes antes de borrar o desactivar | implementada (Clientes, Comisionistas, Cotizaciones) y en producción (2026-12-27); falta la revisión en pantalla de esos tres bloqueos (T6) | Transversal |
| [076](076-validaciones-de-tiqueteria/spec.md) | Validaciones de tiquetería: mismas reglas en el asistente y en el servidor | completada (2026-12-26), con el estado de aerolíneas; en producción y revisada en pantalla por el usuario (2026-12-27) | Ventas |
| [077](077-proteccion-del-acceso/spec.md) | Protección del acceso: límite por cuenta y servidor solo a través de Vercel | completada (2026-12-27): las tres entregas en producción; el usuario confirmó con una cuenta de prueba la espera y que restablecer la contraseña la quita | Multitenencia y permisos |
