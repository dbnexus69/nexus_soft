---
paths:
  - "backend/**"
  - "frontend/**"
  - ".github/workflows/**"
---

# Pruebas y verificación

- No ejecutes pruebas por rutina: elige la comprobación más pequeña que cubra el cambio, no repitas una ya hecha sin motivo y no afirmes resultados que no observaste. Cambios solo de documentación, comentarios o textos sin lógica no llevan pruebas.
- Ejecuta desde `backend/` o `frontend/`, nunca desde la raíz. Qué cubre cada suite: `backend/tests/README.md` y `frontend/tests/README.md`.
- **Sin permiso** (no tocan BD ni levantan servicios): `pnpm build` y todas las `test:*` del frontend (jsdom); en el backend, `check:prisma`, `test:validaciones`, `test:reglas-espejo`, `test:voucher-plantilla`, `test:correccion-venta`, `test:sale-wizard`, `test:sale-drafts`, `test:deactivation-guards`, `test:password-recovery`, `test:origin-guard`, `test:auth-throttle`, `test:commission-agents`, `test:client-destinations`, `test:sale-creation`, `test:baggage-catalog`, `test:quote-images`, `test:company-profile`, `test:sale-correction-flow`, `test:payment-allocations`, `test:quote-filters`, `test:roles-schema`, `test:previous-period`, `test:ranking` y `test:local-setup`.
- **Pruebas nuevas, sin BD.** Al modificar un módulo cuyas pruebas corren contra la BD, la lógica que tocas pasa a probarse con datos de mentira, en una suite que no necesita permiso: se sustituye `config/db` por la base de mentira compartida de `tests/support/fakeDb.js`, que anota las consultas y responde lo que pide cada caso (Storage, el inquilino y los middlewares se simulan igual, con `tests/support/`). Las pruebas de ese módulo que ya cubra la suite nueva se quitan de la suite con BD. En la BD queda solo lo que una base de mentira no puede probar: RLS y aislamiento entre agencias, funciones SQL y disparadores, migraciones, restricciones y la concurrencia real entre transacciones.
- **Con permiso expreso**: el resto de suites del backend (BD local en Docker, spec 038; se niegan si la base o Storage no son locales), `db:seed:*`, `db:generate`, `prisma migrate status/deploy`, Prisma Studio, levantar servidores o abrir el navegador.

## Qué correr según el cambio

| Si tocas… | Sin BD | Con permiso |
|---|---|---|
| Consultas Prisma | `check:prisma` | |
| Reglas de datos de persona (`datosPersona`) | `test:validaciones`, `test:reglas-espejo` | |
| Multitenencia, RLS, autenticación o permisos | | `test:aislamiento`, `test:aislamiento-api` |
| Alta de agencia, suplantación, paquetes o convertir cotización (revisión 039) | `test:sale-creation` (comisión, método de pago, convertir cotización) | `test:revision-039` |
| Recuperar la contraseña (código, intentos, cambio) | `test:password-recovery` | `test:aislamiento-api` (peticiones a la vez) |
| Límites de acceso (077): login, `authThrottle`, `authLimits`, limitadores por IP, cambiar la contraseña de otro | `test:auth-throttle`, `test:password-recovery` | `test:aislamiento-api` |
| Cabecera de origen (077): `originGuard`, `ORIGIN_SECRET`, `/api/health` | `test:origin-guard` | |
| Login, tema claro/oscuro o comprobar la sesión al cargar (`Login.tsx`, `ThemeContext`, `AuthContext`) | `test:login` | |
| Módulos/acciones de permisos o guardar un rol | `test:roles-schema` | |
| Voucher o PDF (plantillas, secciones, imágenes) | `test:voucher-plantilla` | `test:voucher` |
| Perfil de la empresa, logo o imágenes del voucher | `test:company-profile` | `test:voucher` |
| Corregir servicios de una venta (045) | `test:correccion-venta`, `test:sale-correction-flow` | `test:correccion-venta-api` |
| Validación del asistente de venta | `test:sale-wizard` | |
| Crear una venta (`createSale`): IVA por línea (041), fecha anterior (047), comisión | `test:sale-creation` | `test:venta-fecha-anterior` (fecha anterior) |
| Borradores de venta (068): servicio, rutas o `draftId` en `createSale` | `test:sale-drafts`, `test:sale-creation` | `test:sale-drafts-api` |
| Reparto de abonos (069): reglas, cobro, alta o corrección | `test:payment-allocations`; frontend `test:payment-allocation-rules` | `test:revision-039`, `test:correccion-venta-api`, `test:aislamiento-api` |
| Saldos, préstamos entre ventas y devoluciones (071): las funciones de la migración, el servicio o la API | | `test:balances` (las funciones, directo contra la base, sin servidor), `test:prestamos-api`, `test:revision-039`, `test:correccion-venta-api`, `test:aislamiento`, `test:aislamiento-api` |
| Corregir un abono ya aplicado (074): revertir una aplicación, o `GET /sales/:id`/`/payments` | | `test:correccion-abonos-api`, `test:prestamos-api`, `test:revision-039`, `test:correccion-venta-api` |
| Desactivar cliente o deudor, dar de baja un comisionista, borrar una cotización, o el cliente/comisionista de una venta (075) | `test:deactivation-guards` | |
| Copia local del asistente de venta (`saleDraftStorage.ts`) | `test:sale-draft-storage` | |
| Filtros de ventas o cartera | | `test:ventas-filtros` |
| Catálogo de Equipaje, aerolínea o plan de equipaje de un paquete, o borrar un catálogo de Configuración | `test:baggage-catalog` | `test:baggage-api` |
| Vuelos y check-in | | `test:vuelos-api`; con la ventana «crítico» o avisos, `test:notificaciones` |
| Comisionistas (listado, liquidaciones, panel) | `test:commission-agents`; frontend `test:agent-panel-edit` | `test:comisionistas-api` |
| Destinos de clientes | `test:client-destinations` | `test:clientes-destinos` |
| Límite de usuarios | | `test:limite-usuarios` |
| Imágenes de cotización | `test:quote-images` | `test:cotizacion-imagenes` |
| Filtros de cotizaciones | `test:quote-filters`; frontend `test:quotes-hook` | `test:quote-filters-api` |
| «Por cobrar» del dashboard (070) | | `test:credit-breakdown-api` |
| Informe de Estadísticas (053) | `test:previous-period`, `test:ranking`; frontend `test:period-report` | `test:estadisticas-api` |
| `localOnly` o preparación de buckets | `test:local-setup` | |
| Cualquier cambio del frontend | `pnpm build` | |
| `ListToolbar`, `DataTable`, `PageHeader` | `test:list-toolbar`, `test:data-table`, `test:page-header` | |
| Navegación o Configuración (también la modal de eliminar de `Config.tsx`) | `test:sidebar`, `test:config-sections` | |
| Medios de pago de la agencia: `PaymentSourceDetailPanel`, `PaymentSourceForm` | `test:payment-source-panel-edit`, `test:config-sections` | |
| Formulario de una política de equipaje (`BaggageForm`, 067) | `test:baggage-form` | `test:baggage-api` |
| `DatePicker`/`DateTimePicker`, su zona de calendario (`usePopoverAnchor`) o bloqueos de tramos | `test:date-pickers-disabled`, `test:popover-anchor` | |
| Mi empresa / `BrandColorPicker` | `test:company-profile-tabs` / `test:brand-color-picker` | |
| Paneles: agencia, usuario, deudor, cliente, comisionista | `test:company-panel-edit`, `test:user-panel-edit`, `test:debtor-panel-edit`, `test:client-panel-edit`, `test:agent-panel-edit` | |
| `useDetailPanel` | `test:user-panel-edit`, `test:debtor-panel-edit`, `test:agent-panel-edit`, `test:client-panel-edit`, `test:payment-source-panel-edit` | |
| Documento del paquete en una cotización | `test:package-document` | |
