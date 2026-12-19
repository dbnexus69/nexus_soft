#!/usr/bin/env node
/**
 * Lo que acepta `PUT /roles/:role/permissions` (spec 059). `pnpm test:roles-schema`
 *
 * Sin base ni servidor: prueba `updateRolePermissionsSchema`, que el middleware `validate`
 * responda 422 con el campo y, con una base de mentira (`support/fakeDb.js`), que guardar y volver a
 * leer un rol lo devuelva igual, recortado a Ver y sin los permisos que ya no se declaran. Que cada
 * agencia vea solo sus roles es de la RLS: sigue en `test:aislamiento-api`.
 */
const { reset, log } = require('./support/fakeDb');
const { updateRolePermissionsSchema } = require('../src/schemas/roles.schema');
const { validate } = require('../src/middleware/validate');
const rolesService = require('../src/services/roles.service');
const { MODULE_ACTIONS, tipoDeAccion, getSchema } = rolesService;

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

// Guardar y volver a leer, con una base de mentira que guarda las filas del rol.
(async () => {
  console.log('\nGuardar y leer un rol\n');
  const catalogo = new Map();
  let filasDelRol = [];
  const LEGADO = { modulo: 'prueba059', accion: 'view' };
  reset({
    'roles.findFirst': ({ where }) => ({ id: 3, nombre: where.nombre }),
    'permisos.findFirst': ({ where }) => catalogo.get(`${where.modulo}.${where.accion}`) || null,
    'permisos.create': ({ data }) => { const f = { id: catalogo.size + 1, ...data }; catalogo.set(`${data.modulo}.${data.accion}`, f); return f; },
    'permisos_rol.deleteMany': () => { filasDelRol = []; return { count: 0 }; },
    'permisos_rol.createMany': ({ data }) => { filasDelRol = data; return { count: data.length }; },
    'permisos_rol.findMany': () => filasDelRol.map(f => ({ ...f, permisos: [...catalogo.values()].find(c => c.id === f.permiso_id) })),
  });
  const guardarYLeer = async (permisos) => {
    await rolesService.updatePermissions('asesor', permisos);
    return rolesService.getPermissions('asesor');
  };

  const cambiado = con(p => {
    Object.assign(p.sales, { view: 'all', edit: 'own', delete: 'none', correct: 'own', backdate: true });
    Object.assign(p.quotes, { view: 'none', edit: 'none', delete: 'none', create: false });
    p.users.view = true;
  }).permissions;
  comprobar('lo guardado vuelve tal cual', JSON.stringify(await guardarYLeer(cambiado)) === JSON.stringify(cambiado));
  comprobar('borra y escribe el rol en una transacción',
    log.indexOf('BEGIN') < log.indexOf('tx:permisos_rol.deleteMany') && log.indexOf('tx:permisos_rol.createMany') < log.indexOf('COMMIT'));
  const recortado = await guardarYLeer(con(p => { p.clients.view = 'own'; p.clients.edit = 'all'; }).permissions);
  comprobar('editar más amplio que ver se guarda recortado a ver', recortado.clients.edit === 'own', recortado.clients.edit);

  // Una fila de un permiso que ya no se declara: no se devuelve y guardar lo leído la borra.
  catalogo.set('prueba059.view', { id: 999, ...LEGADO });
  filasDelRol.push({ rol_id: 3, permiso_id: 999, valor: 'true' });
  const conLegado = await rolesService.getPermissions('asesor');
  comprobar('no devuelve el permiso no declarado', !('prueba059' in conLegado));
  await rolesService.updatePermissions('asesor', conLegado);
  comprobar('guardar lo leído borra la fila no declarada', !filasDelRol.some(f => f.permiso_id === 999));

  let rechazo = null;
  try { await rolesService.updatePermissions('admin', completo()); } catch (e) { rechazo = e; }
  comprobar('un rol fijo no se edita: 400', rechazo?.statusCode === 400, String(rechazo?.statusCode));

  console.log(`\n${total - fallos}/${total} comprobaciones correctas`);
  process.exit(fallos ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
