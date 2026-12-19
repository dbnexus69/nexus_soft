# Arquitectura general — Nexus Soft

## Producto y paquetes
Nexus Soft es un sistema de gestión para agencias de viaje: ventas/reservas, clientes, comisiones, itinerarios/vuelos, usuarios/roles y estadísticas. Cada agencia es una `empresa` con datos aislados.

Hay dos paquetes pnpm independientes, sin workspace compartido:
- `backend/`: Express 5 + Prisma 6, CommonJS, JavaScript y PostgreSQL en Supabase.
- `frontend/`: React 19 + Vite + TypeScript + Tailwind.

El código, comentarios, documentación y la interfaz están en español.

## Despliegue
Según la configuración documentada del proyecto (spec 032):
- Frontend en Vercel, con `frontend/` como Root Directory. El navegador llama a `/api` del propio sitio y un rewrite de `vercel.json` lo reenvía a Render; la sesión va en una cookie `httpOnly` (spec 035).
- Backend en Render, en la región Virginia, junto a Supabase us-east-1.
- Render no conserva archivos locales entre despliegues. Vouchers de proveedores y documentos de check-in se guardan en el bucket privado `adjuntos` de Supabase Storage (spec 031).
- Las migraciones no se ejecutan durante el build ni al iniciar el backend.

**Entornos (spec 038):** desarrollo y pruebas usan Postgres y la API de Storage de Supabase en Docker (`docker-compose.yml`), cada persona en su máquina. Producción sigue en Supabase, y sus variables están en `backend/.env.produ` (sin versionar); solo `pnpm db:migrate:produ` las usa. Ver «Entorno local» en el README.

## Backend
Flujo habitual: ruta → middleware (`auth`, `authorize`, `validate`) → controller → service → Prisma. `routes/index.js` monta los recursos. Las validaciones usan Zod en `schemas/*.schema.js`; las respuestas se normalizan con `utils/apiResponse.js`; los errores se procesan en `middleware/errorHandler.js`.

El frontend apunta a `/api/v1`, el único prefijo del router desde la spec 036 (`GET /api/health`, el health check de Render, se declara aparte).

## Frontend
- `src/App.tsx` anida un provider de Context por dominio (Auth → Users → Clients → Sales → Commissions → Data). `PermissionsProvider` va dentro de `ProtectedRoute` y toma los permisos de `GET /auth/me/permissions` (`DataContext.fetchMisPermisos`), los mismos que aplica el servidor; los `rolePermissions` del panel de roles se cargan solo con `permissions.view`, y usuarios, responsables y comisionistas se cargan al inicio solo para quien puede verlos (027).
- Guardas de ruta: `ProtectedRoute`; `PermisoRoute modulo=…` (por `canView`, o `canEdit` con `editar`, que usa `/config` porque todos los roles tienen `config.view` para leer catálogos) en `/users`, `/config`, `/responsables` y `/commissions`; y `SuperadminRoute` en `/companies`. La barra lateral filtra igual, nunca por `isAdmin` (025).
- `api/client.ts` es la única instancia de axios (`VITE_API_URL`, por defecto `/api/v1` en el mismo sitio: rewrite de Vercel en producción, proxy de Vite en local). El token es una cookie `httpOnly` (035); `utils/sesionLocal.ts` guarda solo quién inició sesión, para las claves de caché y para saber que un 401 cerró la sesión. `src/api/*.ts` son envoltorios finos por recurso, y `api/fetchAll.ts` es el único que recorre una colección entera (el servidor limita `perPage` a 100 y trunca en silencio).
- `src/utils/*Cache.ts` son cachés en `localStorage` con TTL y clave por empresa y usuario, que se invalidan al mutar y al cerrar sesión.
- Los catálogos de gestión interna (aerolíneas, proveedores, formas de cobro, medios de pago de la agencia…) viven solo en `DataContext` (`data.config`); `data.config.cards` son los medios de pago de la agencia, con opciones y etiquetas de `utils/paymentSources.ts`. Configuración y el asistente leen la misma copia.
- Permisos en el navegador: `scopeOf` (`PermissionsContext.tsx`) es la única lectura y acota una acción por `view` igual que `authorize`; `canView`/`canCreate`/`canEdit`/`canDelete` son envoltorios de una línea (033).
- El nombre y el logo de la agencia vienen del tenant (`GET /branding`); los colores de marca solo van al voucher.
- `components/` se organiza por dominio; `sales/` se divide en `forms/ steps/ wizard/ detail/ credit/`. Comisionistas: `pages/CommissionAgents.tsx` solo coordina pestañas, búsqueda, diálogos y avisos; cada parte vive en `components/commissions/` y las reglas en `commissionRules.ts`.

## Aislamiento multiempresa
El JWT autenticado identifica `empresaId`. El contexto de empresa se establece con `conEmpresa(...)` en `config/tenant.js`, usando AsyncLocalStorage. El cliente extendido de Prisma configura `app.empresa_id` para que las políticas RLS de PostgreSQL apliquen el aislamiento. No dupliques el aislamiento con filtros `where empresa_id` ni asignaciones manuales en `create`.

Las claves foráneas compuestas `(id, empresa_id)` evitan referencias entre empresas. Las transacciones deben usar el helper `transaccion(fn)` de `config/db.js`. Los detalles y casos límite están en `.claude/rules/database.md`, la especificación multiempresa y la decisión de arquitectura correspondiente.

## Permisos
Los permisos de asesor y freelancer viven en PostgreSQL (`permisos_rol`), y la BD es su fuente de verdad; admin y superadmin tienen los suyos fijos en `authorize.js`. Detalle en [multitenencia y permisos](multitenencia-y-permisos.md). Las rutas que requieren alcance por rol deben ejecutar `authorize(...)` después de `auth`. Los permisos de vista/escritura pueden limitarse a `all`, `own` o `none`. Consulta `.claude/rules/security.md` antes de modificar autorización.

## Documentos vivos por área
Cómo funciona hoy cada parte, con la spec de origen de cada regla (spec 049). Empieza por aquí antes de entrar a las specs, que son el historial ([índice](../specs/README.md)).
- [Multitenencia y permisos](multitenencia-y-permisos.md)
- [Ventas](ventas.md)
- [Dinero e IVA](dinero-e-iva.md)
- [Fechas](fechas.md)
- [Cotizaciones y voucher](cotizaciones-y-voucher.md)
- [Personas y clientes](personas-y-clientes.md)
- [Infraestructura y calidad](infraestructura-y-calidad.md)
- [Interfaz](interfaz.md)

## Documentación fuente
- `README.md`: convenciones técnicas y mediciones de rendimiento.
- `docs/specs/`: especificaciones, planes y tareas por funcionalidad; el historial ([índice](../specs/README.md)).
- `docs/decisions/`: decisiones de arquitectura y alternativas descartadas.
- `docs/designs/`: diseños de funcionalidades concretas.
- `backend/CLAUDE.md` y `frontend/CLAUDE.md`: reglas específicas de cada paquete.

Antes de cambiar multitenencia, permisos, paginación o listado de ventas, consulta la especificación, el registro de tareas y las decisiones relacionadas.
