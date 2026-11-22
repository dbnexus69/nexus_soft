# Spec 059 — Plan

Cambia `frontend/src/components/users/PermissionsGrid.tsx` y, en el backend, `roles.service.js` (tope del Panel y validación del guardado), `schemas/roles.schema.js`, la ruta y el controller de roles. `Users.tsx` no se toca.

- `ScopePicker` (antes `Alcance`): control segmentado sobre un fondo `bg-slate-500/10`; la opción elegida toma la clase de `SCOPE_LOOK` según su valor (`highlight`, contorno `highlight` con texto `highlight-ink`, o neutro). Las no elegidas usan `text-slate-500`/`dark:text-slate-400` en lugar de `accent`.
- `Toggle` (antes `Casilla`): interruptor de 36 × 20 px.
- `Row` (antes `Fila`): icono del módulo desde `MAIN_LINKS`/`ADMIN_LINKS` de `navigation.ts`, celda vacía para lo que no aplica y subfila con conector en «L» y control en la columna Ver.
- `GROUPS`: lista fija de claves por grupo; lo que falte cae en «Otros». Se eligió la lista en el frontend frente a un campo `group` en el esquema para no cambiar la API.
- Leyenda de los tres alcances bajo la tabla.
- Identificadores renombrados al inglés al tocar el archivo (regla del `CLAUDE.md` raíz): `SchemaModule`, `PermissionsSchema`, `SCOPE_RANK`, `asScope`, `CAP_NOTICE`, etc. Ningún otro archivo importaba los tipos renombrados.
- Tope del Panel: `getSchema()` añade `maxScope: 'own'` a `dashboard.view`, junto a la regla de `parseValor` que lo explica. `ScopePicker` recibe `roleMax` (de `maxScope`) además del tope de Ver y muestra el aviso que corresponda. Se declara en el esquema y no en la pantalla para no tener una segunda lista de reglas.
- Validación del guardado: `tipoDeAccion(modulo, accion)` sale de `getSchema()` para que la usen el esquema y `schemas/roles.schema.js`. La ruta `PUT /:role/permissions` añade `validate(updateRolePermissionsSchema)` y el controller pasa `req.validatedBody`. `updatePermissions` pierde las comprobaciones a mano (objeto, vacío, incompleto), que ahora hace Zod con 422 por campo, y conserva la de roles fijos y la creación de la fila de catálogo de un permiso recién declarado. `getPermissions` salta las filas de permisos no declarados. Prueba sin BD: `tests/roles-schema.js` (`pnpm test:roles-schema`); con BD, por la API: `tests/roles-api.js` (`pnpm test:roles-api`).
