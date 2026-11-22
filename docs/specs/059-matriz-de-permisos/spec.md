# Spec 059 — Matriz de permisos por rol

**Estado:** completada (2026-11-22): build del frontend, `test:roles-schema` y `test:roles-api` (con BD local) correctos; confirmada en el navegador por el usuario · **Rama:** `feat-bayrol` · **Relacionadas:** [020](../020-alcance-de-editar-y-borrar/spec.md), [045](../045-correccion-de-servicios/spec.md), [052](../052-sidebar-de-navegacion/spec.md)

Qué tiene que pasar y cómo se comprueba. El *cómo* está en `plan.md`; lo hecho y lo pendiente, en `tasks.md`.

## Problema

La matriz de Usuarios › Permisos (`PermissionsGrid.tsx`) es una tabla ancha y plana con unos treinta controles del mismo peso. La opción de alcance elegida se pinta en teal sólido sea «Todas» o «Ninguna», así que «Ninguna» parece concedido, y cuesta leer qué tiene el rol de un vistazo. Las etiquetas no elegidas usan `accent` (#8d99ae), con contraste por debajo de 4.5:1 en claro.

## Decisión del usuario (2026-11-22)

Se elige la propuesta A de [`propuestas/permisos.html`](propuestas/permisos.html): la misma tabla, ordenada y con el alcance teñido según su amplitud. Se descartaron la lista con resumen (B) y las tarjetas por módulo (C) porque comparar el mismo permiso entre módulos es lo más frecuente en esta pantalla.

## Reglas

- La opción de alcance elegida se pinta según lo que concede: «Todas» en teal sólido, «Propias» con contorno teal, «Ninguna» neutra. Cada opción lleva icono además del texto; el color nunca va solo. La etiqueta completa del esquema («Solo las propias») queda en el `title`. En modo oscuro «Todas» lleva texto oscuro (`slate-950`) sobre el teal: con blanco, el teal de ese tema (#3FB8C7) solo da 2,4:1.
- Las acciones sí/no son interruptores (`role="switch"`).
- Los módulos se agrupan en «Operación» (Panel, Ventas, Cotizaciones, Clientes, Deudores, Vuelos) y «Administración» (Comisionistas, Usuarios, Configuración, Permisos de rol). Un módulo del esquema que no esté en ninguno cae en «Otros»; los grupos son solo de presentación y no cambian la API.
- Cada módulo lleva el icono que tiene en el sidebar (Permisos de rol, que no está en él, un escudo); el icono se tiñe si el rol tiene algo concedido en ese módulo.
- Una acción que el módulo no tiene deja la celda en blanco (con «No aplica» solo para lectores de pantalla).
- Las acciones propias de un módulo (`extraActions`) siguen como subfilas sangradas, con su control en la columna Ver.
- **El Panel no ofrece «Todas».** Para los roles que se editan aquí (Asesor y Freelancer), el servidor guarda `all` pero lo lee y lo autoriza como `own` (`roles.service.js::parseValor`, `authorize.js`): elegirlo volvía como «Propias» al recargar. `GET /roles/schema` declara ahora `maxScope: 'own'` en `dashboard.view` y la matriz desactiva las opciones más amplias con el aviso «Solo los administradores pueden tener este alcance». Es un campo nuevo y opcional del esquema; la regla sigue viviendo en el servidor.
- **El guardado solo acepta la lista declarada.** `PUT /roles/:rol/permissions` valida el cuerpo con Zod (`schemas/roles.schema.js`), armado desde `MODULE_ACTIONS` y el mismo tipo por acción que `GET /roles/schema`: todos los permisos, cada uno con su tipo (alcance `all`/`own`/`none` o booleano), y ningún módulo ni acción más; si no, 422 con el campo. Antes se validaba a mano: Ver y las acciones sí/no guardaban cualquier texto, y una clave inventada creaba su fila en el catálogo `permisos`, que no tiene `empresa_id` y comparten todas las agencias. Para que la pantalla no reenvíe claves que ya no existen, `GET /roles/:rol/permissions` deja de devolver filas de permisos no declarados; no daban acceso a nada, y el siguiente guardado las borra.
- Se conservan sin cambios: el tope de Ver con el aviso «No puede ser más amplio que Ver» (spec 020), la bajada en cascada al bajar Ver, el modo de solo lectura y el resto del esquema de `GET /roles/schema`.

## Criterios de aceptación

1. Con el rol Asesor en modo oscuro y claro, se distingue sin leer etiquetas qué celdas conceden todo, solo lo propio o nada.
2. Bajar Ver a «Ninguna» en Ventas baja Editar, Eliminar y Corregir servicios, y deja desactivadas las opciones más amplias con su aviso.
3. Sin `permissions.edit` la matriz se ve pero ningún control responde.
4. En Panel, «Todas» aparece desactivada con su aviso para Asesor y Freelancer.
5. Un `PUT` con un permiso de menos, un módulo o acción inventados, o un valor de otro tipo responde 422 con el campo y no toca la base (`pnpm test:roles-schema`).
6. `pnpm build` en `frontend/` termina sin errores.
