#!/usr/bin/env node
/**
 * El informe de Estadísticas por la API real (spec 053). `pnpm test:estadisticas-api`
 *
 * Dos agencias y un asesor en la base local: totales y rankings del periodo, el periodo con el que se compara,
 * ventas anuladas fuera, alcance `own` del asesor, aislamiento entre agencias y 422 por fecha inválida. Los
 * importes esperados se leen de la base (no se suponen los que calcula el servidor al crear la venta).
 *
 * Levanta su propio servidor y solo toca agencias cuyo slug empieza por `prueba-informe053-`.
 */
const { admin, CLAVE, comprobar, pedir, entrar, uniqueDoc, levantarServidor, montarAgencia, ventaMinima, ejecutar } = require('./montaje');
const { fechaEnColombia, previousPeriod } = require('../src/utils/fechas');

const PREFIJO = 'prueba-informe053-';
const today = fechaEnColombia(new Date());
const daysAgo = (n) => fechaEnColombia(new Date(Date.now() - n * 86400000));
const restaurante = (ta) => [{ reservationName: 'Informe', peopleCount: 2, supplierCost: 1000, ta }];

async function main() {
  const A = await montarAgencia(PREFIJO, 'a');
  const B = await montarAgencia(PREFIJO, 'b');
  await levantarServidor();
  const tokA = await entrar(A.correo);
  const tokB = await entrar(B.correo);

  const correoAsesor = `${A.slug}-asesor@prueba.local`;
  const alta = await pedir('POST', '/users', tokA, { firstName: 'Asesora', lastName: 'Informe', email: correoAsesor, password: CLAVE, role: 'asesor', ...uniqueDoc() });
  if (alta.status !== 201) throw new Error(`alta del asesor: ${alta.status} ${JSON.stringify(alta.json?.error)}`);
  const tokAsesor = await entrar(correoAsesor);

  const clienteDe = async (token, nombre, doc) => {
    const r = await pedir('POST', '/clients', token, { firstName: nombre, lastName: 'Informe', docType: 'CC', docNumber: doc });
    if (r.status !== 201) throw new Error(`cliente: ${r.status} ${JSON.stringify(r.json?.error)}`);
    return r.json.data.id;
  };
  const ana = await clienteDe(tokA, 'Ana', '1053001');
  const beto = await clienteDe(tokA, 'Beto', '1053002');
  const deB = await clienteDe(tokB, 'Carla', '1053003');
  const [metodoA] = await admin.metodos_pago.findMany({ where: { empresa_id: A.id }, orderBy: { nombre: 'asc' }, take: 1 });
  const [metodoB] = await admin.metodos_pago.findMany({ where: { empresa_id: B.id }, orderBy: { nombre: 'asc' }, take: 1 });

  const vender = async (token, cliente, extra) => {
    const r = await pedir('POST', '/sales', token, ventaMinima(cliente, extra));
    if (r.status !== 201) throw new Error(`venta: ${r.status} ${JSON.stringify(r.json?.error)}`);
    return r.json.data.id;
  };

  // El periodo: los últimos 7 días sin hoy (no empieza el día 1 salvo casualidad; la regla la decide el servidor).
  const range = { dateFrom: daysAgo(7), dateTo: daysAgo(1) };
  const expectedPeriods = previousPeriod(range.dateFrom, range.dateTo, today);

  // Ventas de A: dos en el periodo (Ana dos veces), una para Beto en el periodo anterior, una anulada en el
  // periodo y una del asesor hoy (fuera del periodo). Y una de B en el periodo, que A no debe ver.
  const enPeriodo1 = await vender(tokA, ana, { saleDate: daysAgo(2), restaurantData: restaurante(800), paymentMethod: metodoA?.nombre });
  const enPeriodo2 = await vender(tokA, ana, { saleDate: daysAgo(5), restaurantData: restaurante(300), paymentMethod: metodoA?.nombre });
  const enAnterior = await vender(tokA, beto, { saleDate: daysAgo(10), restaurantData: restaurante(400) });
  const anulada = await vender(tokA, beto, { saleDate: daysAgo(3), restaurantData: restaurante(9000) });
  const anular = await pedir('POST', `/sales/${anulada}/cancellation`, tokA, { reason: 'Prueba del informe' });
  comprobar('se anula una venta del periodo', anular.status === 200 || anular.status === 204, `HTTP ${anular.status}`);
  const delAsesor = await vender(tokAsesor, beto, { restaurantData: restaurante(200) });
  await vender(tokB, deB, { saleDate: daysAgo(2), restaurantData: restaurante(7000), paymentMethod: metodoB?.nombre });

  const filas = await admin.ventas.findMany({ where: { id: { in: [enPeriodo1, enPeriodo2, enAnterior, anulada, delAsesor] } } });
  const fila = (id) => filas.find(f => f.id === id);
  const dentro = (id, r) => { const d = fechaEnColombia(fila(id).creado_at); return r && d >= r.dateFrom && d <= r.dateTo; };
  const sumar = (ids, campo) => ids.reduce((s, id) => s + Number(fila(id)[campo]), 0);
  const vivas = [enPeriodo1, enPeriodo2, enAnterior, delAsesor];
  const delPeriodo = vivas.filter(id => dentro(id, expectedPeriods.current));
  const delAnterior = vivas.filter(id => dentro(id, expectedPeriods.previous));

  const informe = async (token, query) => {
    const r = await pedir('GET', `/stats/report?${new URLSearchParams(query)}`, token);
    return { status: r.status, data: r.json?.data, field: r.json?.error?.details?.[0]?.field };
  };
  const cerca = (a, b) => Math.abs(Number(a) - Number(b)) < 0.01;

  console.log('  Cifras del periodo y del anterior');
  let r = await informe(tokA, range);
  comprobar('200 con el rango', r.status === 200, `HTTP ${r.status}`);
  comprobar('devuelve el periodo recortado y el anterior de previousPeriod',
    JSON.stringify(r.data?.range) === JSON.stringify(expectedPeriods.current) && JSON.stringify(r.data?.previousRange) === JSON.stringify(expectedPeriods.previous),
    JSON.stringify({ range: r.data?.range, previousRange: r.data?.previousRange }));
  comprobar('ventas del periodo, sin la anulada ni la de B', r.data?.summary?.sales === delPeriodo.length, `${r.data?.summary?.sales} ≠ ${delPeriodo.length}`);
  comprobar('facturado y TA del periodo', cerca(r.data?.summary?.billed, sumar(delPeriodo, 'monto_total')) && cerca(r.data?.summary?.ta, sumar(delPeriodo, 'ta_total')),
    JSON.stringify(r.data?.summary));
  comprobar('ticket promedio = facturado ÷ ventas', r.data?.summary?.avgTicket === Math.round(r.data?.summary?.billed / r.data?.summary?.sales));
  comprobar('cifras del periodo anterior', r.data?.previous?.sales === delAnterior.length && cerca(r.data?.previous?.billed, sumar(delAnterior, 'monto_total')),
    JSON.stringify(r.data?.previous));

  console.log('\n  Rankings');
  comprobar('clientes: Ana con sus dos compras del periodo, sin Beto (solo compró fuera o anulado)',
    r.data?.clients?.length === 1 && r.data.clients[0].purchases === 2 && cerca(r.data.clients[0].total, sumar([enPeriodo1, enPeriodo2], 'monto_total')),
    JSON.stringify(r.data?.clients));
  comprobar('asesores: solo el admin de A vendió en el periodo', r.data?.advisors?.length === 1 && r.data.advisors[0].sales === 2, JSON.stringify(r.data?.advisors));
  comprobar('métodos de pago: el de A con sus dos ventas', r.data?.paymentMethods?.length === 1 && r.data.paymentMethods[0].sales === 2 && r.data.paymentMethods[0].name === metodoA?.nombre,
    JSON.stringify(r.data?.paymentMethods));
  comprobar('nada de la agencia B', !JSON.stringify(r.data).includes('Carla'));

  console.log('\n  Alcance del asesor');
  const hoy = { dateFrom: today, dateTo: today };
  const delAdminHoy = await informe(tokA, hoy);
  const propio = await informe(tokAsesor, hoy);
  comprobar('el asesor ve solo su venta de hoy', propio.status === 200 && propio.data?.summary?.sales === 1 && propio.data?.advisors?.length === 1,
    JSON.stringify(propio.data?.summary));
  comprobar('el admin ve también la del asesor', (delAdminHoy.data?.summary?.sales ?? 0) >= 1);
  // La venta del asesor no tiene método principal: cuenta en el total, en su propia fila.
  const sinMetodo = delAdminHoy.data?.paymentMethods?.find(m => m.name === 'Sin método registrado');
  const totalMetodos = (delAdminHoy.data?.paymentMethods || []).reduce((s, m) => s + m.sales, 0);
  comprobar('las ventas sin método cuentan como «Sin método registrado»', sinMetodo?.sales >= 1 && totalMetodos === delAdminHoy.data?.summary?.sales,
    JSON.stringify(delAdminHoy.data?.paymentMethods));
  const asesorPeriodo = await informe(tokAsesor, range);
  comprobar('el asesor no ve las ventas del admin en el periodo', asesorPeriodo.data?.summary?.sales === 0 && asesorPeriodo.data?.clients?.length === 0,
    JSON.stringify(asesorPeriodo.data?.summary));

  console.log('\n  Validación y rango');
  r = await informe(tokA, { dateFrom: '2026-02-31', dateTo: '2026-03-05' });
  comprobar('día que no existe: 422 en dateFrom', r.status === 422 && r.field === 'dateFrom', `HTTP ${r.status} ${r.field}`);
  r = await informe(tokA, { dateFrom: daysAgo(1), dateTo: daysAgo(5) });
  comprobar('inicio posterior al fin: 422 en dateFrom', r.status === 422 && r.field === 'dateFrom', `HTTP ${r.status} ${r.field}`);
  r = await informe(tokA, {});
  comprobar('sin rango: toda la historia y sin comparación', r.status === 200 && r.data?.previousRange === null && r.data?.previous === null && r.data?.summary?.sales === vivas.length,
    JSON.stringify(r.data?.summary));
  r = await informe(tokB, range);
  comprobar('B ve solo su venta', r.data?.summary?.sales === 1 && r.data?.clients?.[0]?.name?.startsWith('Carla'), JSON.stringify(r.data?.clients));
}

ejecutar('Informe del periodo (spec 053)', PREFIJO, main);
