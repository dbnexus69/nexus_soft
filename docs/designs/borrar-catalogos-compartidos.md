# Borrar un catálogo compartido que usan otras agencias

Estado: pendiente. Sale de la revisión de [medios de pago de la agencia](medios-de-pago-de-la-agencia.md) (2026-11-24); se hace en un cambio aparte.

## Problema

`config.service.js::deleteItem` no borra un elemento de Configuración que algo usa: cuenta sus `usos` y responde 409 `IN_USE`. El conteo pasa por la RLS, así que solo ve los usos de la agencia de quien borra. En los catálogos propios de cada agencia eso basta; en los compartidos (aerolíneas, equipaje, tipos de documento), que solo edita el superadministrador desde su agencia, no.

Varias claves ajenas hacia esos catálogos son `ON DELETE SET NULL` (comprobado en la base local, `pg_constraint`):

| Tabla y columna | Apunta a |
|---|---|
| `prod_tiqueteria.aerolineaId` | `aerolineas` |
| `tramos_vuelo.aerolinea_id` | `aerolineas` |
| `prod_planes.aerolineaId` | `aerolineas` |
| `paquete_vuelo.aerolinea_id` | `aerolineas` |
| `prod_tiqueteria.planEquipajeId` | `politicas_equipaje` |
| `tramos_vuelo.plan_equipaje_id` | `politicas_equipaje` |
| `personas.tipo_documento_id` | `tipos_documento` |

Si el superadministrador borra una aerolínea que solo usan otras agencias, el guardián no ve esos usos y la base deja sus tiquetes, tramos y planes sin aerolínea, sin aviso. Pasaba igual antes del guardián. Ya son `RESTRICT` `politicas_equipaje.aerolinea_id`, los aeropuertos de `tramos_vuelo` y `proveedores.tipo_documento_id`.

## Objetivo

Un elemento de un catálogo compartido que use cualquier agencia no se borra, y quien lo intenta recibe un 409 claro.

## Diseño

- Migración que pasa las siete claves de la tabla a `ON DELETE RESTRICT`. La comprobación de una clave ajena se salta la RLS, así que la base ve los usos de todas las agencias. Los nombres de las restricciones se toman de `pg_constraint`; sin `GRANT` (no se crea ninguna tabla).
- `deleteItem` traduce el rechazo de la base (Prisma `P2003`) a 409 `IN_USE` («Lo usan otras agencias. Si ya no se usa, márcalo como inactivo»). Hoy `errorHandler.js` lo convertiría en un 400 `FOREIGN_KEY_ERROR` que no dice nada útil.
- El conteo propio de `deleteItem` se queda: da el mensaje con qué lo usa en la agencia de quien borra.

## Descartado

- Contar con `sinEmpresa`: sin empresa la RLS no deja ver ninguna fila, así que el conteo daría siempre 0.
- Una función `SECURITY DEFINER` que cuente en todas las agencias: más código y SQL dinámico para lo que la clave ajena ya hace sola.

## Riesgos

- La ventana de detalle de un catálogo compartido seguirá diciendo «Nada lo referencia» cuando solo lo usan otras agencias: su conteo también pasa por la RLS. Borrar dará el 409, pero el aviso previo no lo anticipa.
- Con `RESTRICT`, un tipo de documento usado por cualquier persona deja de poder borrarse. Es lo buscado.

## Plan

1. Migración con las siete claves en `RESTRICT`. Verificable con permiso en la base local.
2. `deleteItem`: `P2003` → 409 `IN_USE`. Verificable con `check:prisma` y, con permiso, un caso en `test:aislamiento-api`: el superadministrador borra una aerolínea que solo usa la agencia B → 409, y el tiquete de B la conserva.
3. Documentación: `dinero-e-iva.md` y [medios de pago de la agencia](medios-de-pago-de-la-agencia.md) dejan de citarlo como límite.
