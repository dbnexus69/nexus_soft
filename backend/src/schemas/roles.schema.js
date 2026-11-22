const { z } = require('zod');
const { MODULE_ACTIONS, tipoDeAccion } = require('../services/roles.service');

/**
 * Cuerpo de `PUT /roles/:role/permissions` (spec 059).
 *
 * Se arma desde `MODULE_ACTIONS` y `tipoDeAccion`, lo mismo que sirve `GET /roles/schema`:
 * lo que la pantalla pinta es exactamente lo que se acepta. Cada permiso declarado es
 * obligatorio (el PUT reemplaza el rol entero); uno con alcance solo admite
 * 'all' / 'own' / 'none' y uno sí/no, un booleano. `.strict()` rechaza módulos y acciones
 * que no existen: antes se guardaban y creaban su fila en el catálogo `permisos`, que
 * comparten todas las agencias.
 */
const scope = z.enum(['all', 'own', 'none']);

const modules = Object.fromEntries(
  Object.entries(MODULE_ACTIONS).map(([modulo, acciones]) => [
    modulo,
    z.object(Object.fromEntries(
      acciones.map(accion => [accion, tipoDeAccion(modulo, accion) === 'scope' ? scope : z.boolean()])
    )).strict(),
  ])
);

const updateRolePermissionsSchema = z.object({
  permissions: z.object(modules).strict(),
});

module.exports = { updateRolePermissionsSchema };
