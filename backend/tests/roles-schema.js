#!/usr/bin/env node
/**
 * Lo que acepta `PUT /roles/:role/permissions` (spec 059). `pnpm test:roles-schema`
 *
 * Sin base ni servidor: prueba `updateRolePermissionsSchema` y que el middleware `validate`
 * responda 422 con el campo. Sin marco de pruebas, como `validaciones.js`.
 */
const { updateRolePermissionsSchema } = require('../src/schemas/roles.schema');
const { validate } = require('../src/middleware/validate');
const { MODULE_ACTIONS, tipoDeAccion, getSchema } = require('../src/services/roles.service');

let fallos = 0;
let total = 0;
function comprobar(descripcion, condicion, detalle = '') {
  total++;
  if (!condicion) {
    fallos++;
    console.log(`  ✗ ${descripcion}${detalle ? `  → ${detalle}` : ''}`);
  }
}

/** Un rol completo y válido: lo que manda la matriz tras abrir la pantalla y guardar. */
function completo() {
  return Object.fromEntries(Object.entries(MODULE_ACTIONS).map(([m, acciones]) => [
    m, Object.fromEntries(acciones.map(a => [a, tipoDeAccion(m, a) === 'scope' ? 'own' : false])),
  ]));
}
const con = (cambio) => { const p = completo(); cambio(p); return { permissions: p }; };
const campos = (r) => (r.success ? [] : r.error.issues.map(i => i.path.join('.')));
const acepta = (desc, body) => {
  const r = updateRolePermissionsSchema.safeParse(body);
  comprobar(`acepta: ${desc}`, r.success, campos(r).join(', '));
};
const rechaza = (desc, body, campo) => {
  const r = updateRolePermissionsSchema.safeParse(body);
  comprobar(`rechaza: ${desc}`, !r.success && (!campo || campos(r).includes(campo)), r.success ? 'pasó' : campos(r).join(', '));
};

console.log('\nPUT /roles/:role/permissions\n');

acepta('todos los permisos declarados con su tipo', { permissions: completo() });
acepta('los tres alcances', con(p => { p.sales.view = 'all'; p.sales.edit = 'own'; p.sales.delete = 'none'; }));
acepta('sí/no en true', con(p => { p.users.view = true; p.sales.backdate = true; }));

// Lo que la pantalla pinta es lo que se acepta: mismo tipo por acción que GET /roles/schema.
for (const mod of getSchema().modules) {
  for (const a of [...mod.actions, ...mod.extraActions]) {
    comprobar(`${mod.key}.${a.key} tiene el tipo del esquema`, tipoDeAccion(mod.key, a.key) === a.type);
  }
}

rechaza('falta un permiso', con(p => { delete p.sales.correct; }), 'permissions.sales.correct');
rechaza('falta un módulo', con(p => { delete p.config; }), 'permissions.config');
rechaza('módulo inventado', con(p => { p.foo = { view: true }; }), 'permissions');
rechaza('acción inventada', con(p => { p.sales.export = true; }), 'permissions.sales');
rechaza('alcance desconocido', con(p => { p.sales.view = 'everything'; }), 'permissions.sales.view');
rechaza('booleano en una acción con alcance', con(p => { p.clients.edit = true; }), 'permissions.clients.edit');
rechaza('alcance en una acción sí/no', con(p => { p.users.view = 'all'; }), 'permissions.users.view');
rechaza('texto "true" en una acción sí/no', con(p => { p.config.edit = 'true'; }), 'permissions.config.edit');
rechaza('sin permissions', {}, 'permissions');
rechaza('permissions como lista', { permissions: [] }, 'permissions');

// El middleware: 422 con el campo, y el controller recibe solo lo validado.
{
  let estado; let cuerpo; let siguio = false;
  const res = { status(c) { estado = c; return this; }, json(b) { cuerpo = b; return this; } };
  validate(updateRolePermissionsSchema)({ body: con(p => { p.sales.view = 'x'; }) }, res, () => { siguio = true; });
  comprobar('validate responde 422', estado === 422 && !siguio, String(estado));
  comprobar('el 422 señala el campo', cuerpo?.error?.details?.some(d => d.field === 'permissions.sales.view'), JSON.stringify(cuerpo?.error?.details));

  const req = { body: { permissions: completo() } };
  validate(updateRolePermissionsSchema)(req, res, () => { siguio = true; });
  comprobar('un cuerpo válido sigue al controller', siguio && req.validatedBody?.permissions?.sales?.view === 'own');
}

console.log(`\n${total - fallos}/${total} comprobaciones correctas`);
process.exit(fallos ? 1 : 0);
