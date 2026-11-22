#!/usr/bin/env node
/**
 * Guardar los permisos de un rol por la API real, contra la base local (spec 059). `pnpm test:roles-api`
 *
 * Lo que hace la matriz: leer el rol, cambiar y guardar, y volver a leerlo. Comprueba que lo
 * guardado vuelve igual, que Editar/Eliminar/Corregir se recortan a Ver, que un cuerpo inválido
 * responde 422 sin tocar la base ni el catálogo `permisos`, y que una fila de un permiso que ya no
 * se declara no se devuelve ni impide guardar. Monta su agencia y su superadministrador
 * (`montaje.js`) y lo desmonta al terminar.
 */
const { admin, comprobar, pedir, entrar, levantarServidor, montarAgencia, montarSuperadmin, ejecutar } = require('./montaje');

const PREFIJO = 'prueba-roles059-';
const LEGADO = { modulo: 'prueba059', accion: 'view' };

async function main() {
  const A = await montarAgencia(PREFIJO, 'a');
  const correoSuper = await montarSuperadmin(A);
  await levantarServidor();
  const tok = await entrar(correoSuper);

  const leer = async (rol) => (await pedir('GET', `/roles/${rol}/permissions`, tok)).json?.data;
  const guardar = (rol, permisos) => pedir('PUT', `/roles/${rol}/permissions`, tok, { permissions: permisos });
  const filas = (rol) => admin.permisos_rol.count({ where: { roles: { nombre: rol, empresa_id: A.id } } });

  for (const rol of ['asesor', 'freelancer']) {
    console.log(`\n  ${rol}`);
    const original = await leer(rol);
    comprobar('GET devuelve el rol', original && original.sales && original.permissions, JSON.stringify(original));

    // Abrir y guardar sin tocar nada: vuelve idéntico.
    const r0 = await guardar(rol, original);
    comprobar('guardar sin cambios: 200', r0.status === 200, `HTTP ${r0.status} ${JSON.stringify(r0.json?.error || '')}`);
    comprobar('…y vuelve idéntico', JSON.stringify(await leer(rol)) === JSON.stringify(original));

    // Un cambio como los de la matriz.
    const cambiado = {
      ...original,
      sales: { ...original.sales, view: 'all', edit: 'own', delete: 'none', correct: 'own', backdate: true },
      quotes: { ...original.quotes, view: 'none', edit: 'none', delete: 'none', create: false },
      users: { ...original.users, view: true },
      dashboard: { view: 'none' },
    };
    const r1 = await guardar(rol, cambiado);
    comprobar('guardar un cambio: 200', r1.status === 200, `HTTP ${r1.status} ${JSON.stringify(r1.json?.error || '')}`);
    const leido = await leer(rol);
    comprobar('…y vuelve tal cual se guardó', JSON.stringify(leido) === JSON.stringify(cambiado),
      JSON.stringify({ sales: leido?.sales, quotes: leido?.quotes, users: leido?.users, dashboard: leido?.dashboard }));

    // Editar más amplio que Ver se guarda recortado (spec 020).
    const r2 = await guardar(rol, { ...cambiado, clients: { ...cambiado.clients, view: 'own', edit: 'all' } });
    comprobar('editar más amplio que ver: 200', r2.status === 200);
    comprobar('…y se guarda recortado a ver', (await leer(rol))?.clients?.edit === 'own');

    // Cuerpos inválidos: 422 con el campo y la base intacta.
    const antes = JSON.stringify(await leer(rol));
    const filasAntes = await filas(rol);
    const invalidos = [
      ['falta un permiso', { ...cambiado, sales: (({ correct, ...resto }) => resto)(cambiado.sales) }, 'permissions.sales.correct'],
      ['módulo inventado', { ...cambiado, prueba059: { view: true } }, 'permissions'],
      ['acción inventada', { ...cambiado, sales: { ...cambiado.sales, exportar: true } }, 'permissions.sales'],
      ['alcance desconocido', { ...cambiado, sales: { ...cambiado.sales, view: 'everything' } }, 'permissions.sales.view'],
      ['texto en un sí/no', { ...cambiado, users: { ...cambiado.users, view: 'true' } }, 'permissions.users.view'],
    ];
    for (const [desc, cuerpo, campo] of invalidos) {
      const r = await guardar(rol, cuerpo);
      comprobar(`${desc}: 422 con el campo`, r.status === 422 && r.json?.error?.details?.some(d => d.field === campo),
        `HTTP ${r.status} ${JSON.stringify(r.json?.error?.details)}`);
    }
    comprobar('…y la base no cambió', JSON.stringify(await leer(rol)) === antes && (await filas(rol)) === filasAntes);
    comprobar('…ni se creó el módulo inventado en el catálogo', (await admin.permisos.count({ where: { modulo: 'prueba059' } })) === 0);

    // Se deja el rol como estaba.
    const r3 = await guardar(rol, original);
    comprobar('restaurar el original: 200', r3.status === 200 && JSON.stringify(await leer(rol)) === JSON.stringify(original));
  }

  // Una fila de un permiso que ya no se declara (escrita a mano): no se devuelve, no impide guardar
  // y el guardado la borra.
  console.log('\n  Permiso no declarado guardado de antes');
  const rolAsesor = await admin.roles.findFirst({ where: { nombre: 'asesor', empresa_id: A.id } });
  const legado = await admin.permisos.create({ data: { ...LEGADO, descripcion: 'prueba spec 059' } });
  try {
    await admin.permisos_rol.create({ data: { rol_id: rolAsesor.id, permiso_id: legado.id, valor: 'true', empresa_id: A.id } });
    const conLegado = await leer('asesor');
    comprobar('GET no devuelve el permiso no declarado', conLegado && !('prueba059' in conLegado), JSON.stringify(Object.keys(conLegado || {})));
    const r = await guardar('asesor', conLegado);
    comprobar('guardar lo leído: 200', r.status === 200, `HTTP ${r.status} ${JSON.stringify(r.json?.error || '')}`);
    comprobar('…y la fila no declarada desaparece', (await admin.permisos_rol.count({ where: { permiso_id: legado.id } })) === 0);
  } finally {
    await admin.permisos_rol.deleteMany({ where: { permiso_id: legado.id } });
    await admin.permisos.delete({ where: { id: legado.id } });
  }
}

ejecutar('Guardar los permisos de un rol (spec 059)', PREFIJO, main);
