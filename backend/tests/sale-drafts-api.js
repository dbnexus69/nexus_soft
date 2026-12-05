#!/usr/bin/env node
/**
 * Borradores de venta (spec 068), por la API real. `pnpm test:sale-drafts-api`
 *
 * Guardar, abrir, editar y descartar los propios; que nadie más los vea (otro usuario, otra agencia); el tope de 20;
 * que suplantando no se guarden; y completar uno con `POST /sales` + `draftId`, que lo borra en la misma transacción
 * de la venta (si la venta falla, sigue; completarlo dos veces es un 409).
 *
 * Levanta su propio servidor y solo toca agencias cuyo slug empieza por `prueba-borradores-`.
 */
const { isDeepStrictEqual } = require('node:util');
const {
  admin, CLAVE, comprobar, pedir, entrar,
  levantarServidor, montarAgencia, montarSuperadmin, ventaMinima, ejecutar, uniqueDoc,
} = require('./montaje');

const PREFIJO = 'prueba-borradores-';
// JSONB reordena las claves al guardar: se compara el contenido, no el texto.
const mismoContenido = (a, b) => isDeepStrictEqual(a, b);

async function main() {
  const A = await montarAgencia(PREFIJO, 'a');
  const B = await montarAgencia(PREFIJO, 'b');
  const H = await montarAgencia(PREFIJO, 'casa');
  const correoSuper = await montarSuperadmin(H);
  await levantarServidor();

  const tokA = await entrar(A.correo);
  const tokB = await entrar(B.correo);
  const tokS = await entrar(correoSuper);
  await pedir('POST', '/users', tokA, {
    firstName: 'Asesor', lastName: 'Prueba', email: `${A.slug}-asesor@prueba.local`, password: CLAVE, role: 'asesor', ...uniqueDoc(),
  });
  const tokAsesor = await entrar(`${A.slug}-asesor@prueba.local`);
  const cliA = (await pedir('POST', '/clients', tokA, { firstName: 'Cliente', lastName: 'Borrador', docType: 'CC', docNumber: '968000001' })).json?.data;
  const ventasDeA = () => admin.ventas.count({ where: { empresa_id: A.id } });
  const borradorEnBase = (id) => admin.sale_drafts.findUnique({ where: { id } });

  console.log('  Guardar, abrir, editar y descartar');
  const ventasAntes = await ventasDeA();
  const vacio = await pedir('POST', '/sales/drafts', tokA, { data: {} });
  const idVacio = vacio.json?.data?.id;
  comprobar('un borrador sin ningún campo: 201', vacio.status === 201 && idVacio, `HTTP ${vacio.status} ${JSON.stringify(vacio.json?.error || '')}`);
  comprobar('…sin número visible (no es una venta)', vacio.json?.data?.numero === undefined);
  comprobar('…y no crea ninguna venta', (await ventasDeA()) === ventasAntes);
  const fila = await borradorEnBase(idVacio);
  comprobar('queda a nombre de quien lo guarda, en su agencia', fila?.empresa_id === A.id && fila?.client_name === null, `${fila?.empresa_id}/${fila?.client_name}`);

  const formulario = { clientData: { name: 'Cliente Borrador' }, total: '2500', selectedProducts: ['hotel'], hotels: [{ hotelName: 'Hotel' }] };
  const editado = await pedir('PUT', `/sales/drafts/${idVacio}`, tokA, { data: formulario });
  comprobar('editarlo: 200 con id y momento', editado.status === 200 && editado.json?.data?.id === idVacio && editado.json?.data?.updatedDate, `HTTP ${editado.status}`);
  const lista = (await pedir('GET', '/sales/drafts', tokA)).json?.data || [];
  const enLista = lista.find((d) => d.id === idVacio);
  comprobar('el listado trae el resumen recalculado', enLista?.clientName === 'Cliente Borrador' && enLista?.total === 2500 && enLista?.servicesCount === 1,
    JSON.stringify(enLista));
  comprobar('…sin la marca de listo, no está listo', enLista?.isReady === false);
  const marcado = await pedir('PUT', `/sales/drafts/${idVacio}`, tokA, { data: formulario, isReady: true });
  const listo = ((await pedir('GET', '/sales/drafts', tokA)).json?.data || []).find((d) => d.id === idVacio);
  comprobar('guardarlo marcado listo lo deja «Lista para registrar»', marcado.status === 200 && listo?.isReady === true, JSON.stringify(listo));
  comprobar('la marca es true o false: 422', (await pedir('PUT', `/sales/drafts/${idVacio}`, tokA, { data: formulario, isReady: 'sí' })).status === 422);
  // Guardarlo sin la marca la quita: el asistente la manda en cada guardado.
  const ultimo = await pedir('PUT', `/sales/drafts/${idVacio}`, tokA, { data: formulario });
  const abierto = await pedir('GET', `/sales/drafts/${idVacio}`, tokA);
  comprobar('abrirlo devuelve el formulario tal cual', mismoContenido(abierto.json?.data?.data, formulario));
  comprobar('…con la versión del último guardado', typeof ultimo.json?.data?.version === 'number' && abierto.json?.data?.version === ultimo.json?.data?.version,
    `${abierto.json?.data?.version}/${ultimo.json?.data?.version}`);
  comprobar('…y sin la marca, que se quita al guardar sin ella',
    ((await pedir('GET', '/sales/drafts', tokA)).json?.data || []).find((d) => d.id === idVacio)?.isReady === false);
  comprobar('un id que no es número: 400', (await pedir('GET', '/sales/drafts/abc', tokA)).status === 400);
  comprobar('uno que no existe: 404', (await pedir('GET', '/sales/drafts/2147483000', tokA)).status === 404);

  console.log('\n  Solo lo ve quien lo creó');
  comprobar('otro usuario de la agencia no lo abre: 404', (await pedir('GET', `/sales/drafts/${idVacio}`, tokAsesor)).status === 404);
  comprobar('…ni lo edita: 404', (await pedir('PUT', `/sales/drafts/${idVacio}`, tokAsesor, { data: {} })).status === 404);
  comprobar('…ni lo descarta: 404', (await pedir('DELETE', `/sales/drafts/${idVacio}`, tokAsesor)).status === 404);
  comprobar('…ni lo ve en su lista', ((await pedir('GET', '/sales/drafts', tokAsesor)).json?.data || []).length === 0);
  comprobar('otra agencia no lo abre: 404', (await pedir('GET', `/sales/drafts/${idVacio}`, tokB)).status === 404);
  comprobar('…y sigue intacto', mismoContenido((await borradorEnBase(idVacio))?.data, formulario));

  console.log('\n  Validación del cuerpo');
  comprobar('data tiene que ser un objeto: 422', (await pedir('POST', '/sales/drafts', tokA, { data: [] })).status === 422);
  comprobar('el dueño no lo pone el cliente: 422', (await pedir('POST', '/sales/drafts', tokA, { data: {}, userId: 1 })).status === 422);

  console.log('\n  Suplantación');
  const sup = await pedir('POST', `/companies/${A.id}/impersonations`, tokS, { motivo: 'Prueba de borradores de venta' });
  const guardadoSuplantando = await pedir('POST', '/sales/drafts', sup.token, { data: {} });
  comprobar('suplantando no se guarda un borrador: 400', guardadoSuplantando.status === 400, `HTTP ${guardadoSuplantando.status}`);
  await pedir('DELETE', `/companies/${A.id}/impersonations/${sup.json?.data?.suplantacionId}`, sup.token);

  console.log('\n  Completar un borrador');
  const idCompletar = (await pedir('POST', '/sales/drafts', tokA, { data: formulario })).json?.data?.id;
  const fallida = await pedir('POST', '/sales', tokA, ventaMinima(2147483000, { draftId: idCompletar }));
  comprobar('una venta inválida no se crea…', fallida.status === 400 && (await ventasDeA()) === ventasAntes, `HTTP ${fallida.status}`);
  comprobar('…y el borrador sigue', !!(await borradorEnBase(idCompletar)));
  const ajena = await pedir('POST', '/sales', tokAsesor, ventaMinima(cliA.id, { draftId: idCompletar }));
  comprobar('otro usuario no completa un borrador ajeno: 409', ajena.status === 409 && (await ventasDeA()) === ventasAntes, `HTTP ${ajena.status}`);
  const completada = await pedir('POST', '/sales', tokA, ventaMinima(cliA.id, { draftId: idCompletar }));
  comprobar('completarlo crea la venta: 201 con número', completada.status === 201 && completada.json?.data?.numero, `HTTP ${completada.status} ${JSON.stringify(completada.json?.error || '')}`);
  comprobar('…y el borrador ya no está', (await borradorEnBase(idCompletar)) === null);
  const otraVez = await pedir('POST', '/sales', tokA, ventaMinima(cliA.id, { draftId: idCompletar }));
  comprobar('completarlo otra vez: 409', otraVez.status === 409, `HTTP ${otraVez.status}`);
  comprobar('…sin otra venta', (await ventasDeA()) === ventasAntes + 1);
  comprobar('una venta sin borrador sigue igual: 201', (await pedir('POST', '/sales', tokA, ventaMinima(cliA.id))).status === 201);

  console.log('\n  Descartar');
  comprobar('descartar el propio: 204', (await pedir('DELETE', `/sales/drafts/${idVacio}`, tokA)).status === 204);
  comprobar('…se borra de verdad', (await borradorEnBase(idVacio)) === null);
  comprobar('descartarlo otra vez: 404', (await pedir('DELETE', `/sales/drafts/${idVacio}`, tokA)).status === 404);

  console.log('\n  Tope de 20 por usuario');
  for (let i = 0; i < 20; i++) await pedir('POST', '/sales/drafts', tokA, { data: { total: String(i) } });
  const veintiuno = await pedir('POST', '/sales/drafts', tokA, { data: {} });
  comprobar('el 21: 422 con su campo', veintiuno.status === 422 && veintiuno.json?.error?.details?.[0]?.field === 'data', `HTTP ${veintiuno.status}`);
  comprobar('…y no se guardó', (await admin.sale_drafts.count({ where: { empresa_id: A.id, usuarios: { email: A.correo } } })) === 20);
  comprobar('el tope es por usuario: otro sí guarda', (await pedir('POST', '/sales/drafts', tokAsesor, { data: {} })).status === 201);
}

ejecutar('Borradores de venta (spec 068)', PREFIJO, main);
