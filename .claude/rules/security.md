---
paths:
  - "backend/src/**"
  - "frontend/src/**"
---

# Seguridad, autenticación y autorización

- Trata todos los datos de agencias como datos aislados por `empresa`. Nunca confíes en un `empresaId` recibido desde URL, body o query; el contexto de la empresa autenticada debe venir de la sesión/token y del mecanismo de tenencia del backend.
- No agregues rutas protegidas solo con `auth` si deben respetar permisos por módulo/acción: deben ejecutar `authorize(...)` después de `auth`. `auth` por sí solo no establece `req.permissionScope`.
- Las mutaciones y listados deben respetar el alcance `all`/`own`/`none`. No basta con ocultar botones en el frontend.
- Los permisos persistidos están en PostgreSQL, tabla `permisos_rol`; la BD es la fuente de verdad. No inventes una tabla `permisos_usuario`: los overrides por usuario fueron retirados.
- Si agregas un módulo o acción, revisa los puntos sincronizados: `backend/src/services/roles.service.js` (`MODULE_ACTIONS`, `DEFAULT_ROLE_VALUES`, que es lo que muestra el panel, `ETIQUETAS_ACCION` y, si corresponde, `SCOPED_VIEW_MODULES`), `backend/src/middleware/authorize.js` (`ADMIN_PERMISSIONS` y `ROLE_DEFAULT_PERMISSIONS`) y `frontend/src/types/index.tsx` (`RolePermissions` y constantes fallback). Una acción con alcance también debe incorporarse en `SCOPED_ACTIONS` en ambos lados; ningún test compara las dos listas (`test:reglas-espejo` solo compara `datosPersona`). Una acción que existe en un solo módulo (`sales.correct`, spec 045) no entra en `ORDEN_ACCIONES`: `getSchema()` la da en `extraActions` y la matriz la pinta como subfila bajo su módulo.
- `superadmin` y `admin` son roles fijos; no los hagas editables. Durante la suplantación, `req.empresaOrigen`/`req.user.empresa_id` identifica la empresa original y `req.empresaId` puede representar la empresa suplantada. Operaciones sobre la sesión o fila propia del usuario deben usar la empresa de origen.
- Durante una suplantación, no escribas `req.user.id` en una FK compuesta `(x_id, empresa_id) → usuarios(id, empresa_id)` de la empresa suplantada. Usa la conducta definida en la especificación correspondiente: `null` si el campo es nullable o error 400 claro si es obligatorio.
- Las comprobaciones de propiedad que dependan de RLS deben hacerse con la configuración correcta de tenencia. No asumas que una consulta `findFirst` demuestra pertenencia si el rol de BD puede saltarse RLS.
- CORS debe mantener allowlist explícita; nunca usar wildcard como solución rápida. Conserva Helmet y los límites de solicitudes existentes.
- No devuelvas contraseñas, `empresa_id`, datos bancarios ni campos personales que el cliente no solicitó. Sigue el contrato de respuesta mínima del backend.
- No debilites validación, permisos, RLS, claves foráneas compuestas ni controles de almacenamiento para hacer pasar una prueba.

## Permisos: detalles que no se pueden perder
- **Un valor de permiso guardado se lee en UN solo sitio:** `leerValor` en `backend/src/utils/alcancePermisos.js` (`'true'` es `'all'`; `'false'` o cualquier valor desconocido es `'none'`). Lo usan `authorize.js` para decidir y `roles.service.js` para mostrar el panel. No reintroduzcas una segunda lectura. En el frontend, el equivalente es `scopeOf` en `PermissionsContext.tsx`: `canView/canCreate/canEdit/canDelete` son envoltorios de una línea sobre él.
- La pantalla de cada rol toma sus permisos de `GET /auth/me/permissions` (lo que aplica `authorize`), no de `GET /roles/:rol/permissions`, que es el panel de edición y requiere `permissions.view` (spec 027).
- Una escritura con alcance nunca es más amplia que ver: `authorize` pone la más estrecha de las dos en `req.permissionScope` (403 con `none`), `PUT /roles/:rol/permissions` la guarda recortada, y un `true`/`false` guardado se lee como `all`/`none`.
- Comprobación de propiedad: se lee con `viewScope` (404) y se escribe con `alcanceDeEscritura` (403) — `ventasAlcance.js`, `quotesAlcance.js`, `clients.service.js`, `flights.service.js`, `responsables.service.js`, `products.controller.js`.
- `PUT /roles/:rol/permissions` **reemplaza** el conjunto entero del rol, no lo mezcla. Su cuerpo lo valida `schemas/roles.schema.js`, armado desde `MODULE_ACTIONS` y `tipoDeAccion` (lo mismo que `GET /roles/schema`): todos los permisos declarados, cada uno con su tipo, y nada más (422). Un módulo o acción nueva entra sola en la validación al declararla (spec 059).
- Un rechazo que vuelve como 404/422 en lugar de 403 delata que `authorize` no corrió en esa ruta.

## Superadministrador, ficheros y la tabla `empresas`
- El superadministrador es una fila normal de `usuarios` de alguna agencia real (`usuarios.empresa_id` es `NOT NULL` para todos), con rol `superadmin`. Administra agencias y puede suplantar una (`suplantaciones`, auditada y con caducidad). La RLS no le hace excepciones en las tablas de negocio. `req.suplantacion` (verdadero mientras suplanta) es la señal para el caso de las FKs compuestas.
- Los ficheros subidos (bucket privado `adjuntos`; la fila guarda `/uploads/<fichero>`, spec 031) se bajan con una URL firmada de 5 minutos que da un endpoint bajo `/api/v1` con su propio permiso: los vouchers del proveedor con `GET /sales/:id/product-vouchers/:voucherId/download` (alcance de ver la venta, spec 061). Los documentos de proveedor del catálogo de Paquetes (spec 065) se ven con `GET /config/packages/documents/:id/url` (permiso de ver `config`; la RLS los limita a la agencia). `GET /uploads/:fichero` se retiró en la spec 061: vivía fuera de `/api` y ninguna pantalla lo alcanzaba. Los documentos de check-in no tienen descarga por ahora.
- `empresas` no es tabla de negocio: una agencia lee y actualiza solo su fila, y el trigger `app_empresa_solo_perfil` lo limita a columnas de perfil y marca (slug, razón social, estado, remitente, plan y fechas son solo del superadministrador).
- Sesiones: `middleware/auth.js` comprueba la fila de `sesiones` (cerrar sesión o cambiar la contraseña la revocan; caché en `authCache.js`). Cada fallo de caché la renueva con la ventana de su token (`idleWindowMs`): 30 min sin uso, 7 días con "recordarme" (claim `remember` del JWT); `GREATEST` nunca la acorta. El tope es la caducidad del JWT (12 h / 30 días, `tokenUtils.js`), que no se reemite. Los tokens anteriores a la multitenencia se rechazan con `SESSION_SIN_EMPRESA`.
