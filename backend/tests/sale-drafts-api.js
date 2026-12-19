#!/usr/bin/env node
/**
 * Borradores de venta (spec 068) contra la base real. `pnpm test:sale-drafts-api`
 *
 * Solo lo que depende de PostgreSQL: que otra agencia no vea un borrador (RLS), que el formulario vuelva igual
 * de JSONB y que completar uno con `POST /sales` + `draftId` lo borre en la transacción real de la venta (si la
 * venta falla se deshace y el borrador sigue). Guardar, editar, el tope, la suplantación, que otro usuario no
 * lo vea y el 409 se prueban sin BD en `sale-drafts.js` y `sale-creation.js`.
 *
 * Levanta su propio servidor y solo toca agencias cuyo slug empieza por `prueba-borradores-`.
 */
const { isDeepStrictEqual } = require('node:util');
const { admin, comprobar, pedir, entrar, levantarServidor, montarAgencia, ventaMinima, ejecutar } = require('./montaje');

const PREFIJO = 'prueba-borradores-';

async function main() {
  const A = await montarAgencia(PREFIJO, 'a');
  const B = await montarAgencia(PREFIJO, 'b');
  await levantarServidor();
  const tokA = await entrar(A.correo);
  const tokB = await entrar(B.correo);
  const cliA = (await pedir('POST', '/clients', tokA, { firstName: 'Cliente', lastName: 'Borrador', docType: 'CC', docNumber: '968000001' })).json?.data;
  const ventasDeA = () => admin.ventas.count({ where: { empresa_id: A.id } });
  const borradorEnBase = (id) => admin.sale_drafts.findUnique({ where: { id } });

  console.log('  Guardar y abrir');
  // JSONB reordena las claves al guardar: se compara el contenido, no el texto.
  const formulario = { clientData: { name: 'Cliente Borrador' }, total: '2500', selectedProducts: ['hotel'], hotels: [{ hotelName: 'Hotel' }] };
  const guardado = await pedir('POST', '/sales/drafts', tokA, { data: formulario });
  const id = guardado.json?.data?.id;
  comprobar('guardar: 201', guardado.status === 201 && id, `HTTP ${guardado.status} ${JSON.stringify(guardado.json?.error || '')}`);
  comprobar('queda en su agencia', (await borradorEnBase(id))?.empresa_id === A.id);
  comprobar('abrirlo devuelve el formulario tal cual', isDeepStrictEqual((await pedir('GET', `/sales/drafts/${id}`, tokA)).json?.data?.data, formulario));

  console.log('\n  Otra agencia');
  comprobar('no lo abre: 404', (await pedir('GET', `/sales/drafts/${id}`, tokB)).status === 404);
  comprobar('…ni lo descarta: 404', (await pedir('DELETE', `/sales/drafts/${id}`, tokB)).status === 404);
  comprobar('…y sigue intacto', isDeepStrictEqual((await borradorEnBase(id))?.data, formulario));

  console.log('\n  Completarlo');
  const ventasAntes = await ventasDeA();
  const fallida = await pedir('POST', '/sales', tokA, ventaMinima(2147483000, { draftId: id }));
  comprobar('una venta inválida no se crea…', fallida.status === 400 && (await ventasDeA()) === ventasAntes, `HTTP ${fallida.status}`);
  comprobar('…y el borrador sigue', !!(await borradorEnBase(id)));
  const completada = await pedir('POST', '/sales', tokA, ventaMinima(cliA.id, { draftId: id }));
  comprobar('completarlo crea la venta: 201', completada.status === 201, `HTTP ${completada.status} ${JSON.stringify(completada.json?.error || '')}`);
  comprobar('…y el borrador ya no está', (await borradorEnBase(id)) === null);
  const otraVez = await pedir('POST', '/sales', tokA, ventaMinima(cliA.id, { draftId: id }));
  comprobar('completarlo otra vez: 409 y sin otra venta', otraVez.status === 409 && (await ventasDeA()) === ventasAntes + 1, `HTTP ${otraVez.status}`);
}

ejecutar('Borradores de venta (spec 068)', PREFIJO, main);
