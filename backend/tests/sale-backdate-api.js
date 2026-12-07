#!/usr/bin/env node
/**
 * Registrar una venta con fecha anterior (spec 047), por la API real. `pnpm test:venta-fecha-anterior`
 *
 * El permiso `sales.backdate`, la fecha de la venta y la de sus abonos, sus límites (futuro, abono antes de la
 * venta, abono con fecha en una venta de hoy), que la venta cuente en su mes en el listado y el registro de la
 * carga real (`registeredDate`, `backdatedBy`).
 *
 * Levanta su propio servidor y solo toca agencias cuyo slug empieza por `prueba-fecha047-`.
 */
const { admin, CLAVE, comprobar, pedir, entrar, levantarServidor, montarAgencia, ventaMinima, ejecutar, repartoMinimo } = require('./montaje');
const { fechaEnColombia } = require('../src/utils/fechas');

const PREFIJO = 'prueba-fecha047-';
const today = fechaEnColombia(new Date());
const daysAgo = (n) => fechaEnColombia(new Date(Date.now() - n * 86400000));
const tomorrow = fechaEnColombia(new Date(Date.now() + 86400000));

async function main() {
  const A = await montarAgencia(PREFIJO, 'a');
  await levantarServidor();
  const tokAdmin = await entrar(A.correo);
  const correoAsesor = `${A.slug}-asesor@prueba.local`;
  const alta = await pedir('POST', '/users', tokAdmin, {
    firstName: 'Asesor', lastName: 'Prueba', email: correoAsesor, password: CLAVE, role: 'asesor', docType: 'CC', docNumber: '1047001',
  });
  if (alta.status !== 201) throw new Error(`alta del asesor: ${alta.status} ${JSON.stringify(alta.json?.error)}`);
  const tokAsesor = await entrar(correoAsesor);
  const cliente = (await pedir('POST', '/clients', tokAdmin, { firstName: 'Cliente', lastName: 'Fecha', docType: 'CC', docNumber: '1047000' })).json?.data;
  const crear = (tok, extra) => pedir('POST', '/sales', tok, ventaMinima(cliente.id, extra));

  console.log('  Venta con fecha anterior y sus abonos');
  const saleDate = daysAgo(40);
  const payDate = daysAgo(20);
  const r = await crear(tokAdmin, { saleDate, payments: [{ amount: 300, allocations: repartoMinimo(300) }, { amount: 200, date: payDate, allocations: repartoMinimo(200) }] });
  comprobar('admin: venta con fecha anterior, 201', r.status === 201, `HTTP ${r.status} ${JSON.stringify(r.json?.error || '')}`);
  const id = r.json?.data?.id;
  const fila = await admin.ventas.findUnique({ where: { id } });
  comprobar('creado_at es el día elegido (12:00 de Bogotá)', fechaEnColombia(fila?.creado_at) === saleDate, String(fila?.creado_at));
  comprobar('registrada_at es hoy', fechaEnColombia(fila?.registrada_at) === today, String(fila?.registrada_at));
  const pagos = await admin.pagos_venta.findMany({ where: { venta_id: id }, orderBy: { monto: 'desc' } });
  comprobar('el abono sin fecha toma la de la venta', fechaEnColombia(pagos[0]?.fecha_pago) === saleDate);
  comprobar('el abono con fecha la conserva', fechaEnColombia(pagos[1]?.fecha_pago) === payDate);

  const cabecera = (await pedir('GET', `/sales/${id}`, tokAdmin)).json?.data;
  comprobar('la cabecera dice quién la cargó con fecha anterior', Boolean(cabecera?.backdatedBy) && cabecera?.registeredDate === today && /^\d{2}:\d{2}$/.test(cabecera?.registeredTime || '') && cabecera?.date === saleDate,
    JSON.stringify({ backdatedBy: cabecera?.backdatedBy, registeredDate: cabecera?.registeredDate, registeredTime: cabecera?.registeredTime, date: cabecera?.date }));

  const enSuDia = (await pedir('GET', `/sales?dateFrom=${saleDate}&dateTo=${saleDate}`, tokAdmin)).json?.data || [];
  const hoy = (await pedir('GET', `/sales?dateFrom=${today}&dateTo=${today}`, tokAdmin)).json?.data || [];
  comprobar('cuenta en su día en el listado', enSuDia.some(v => v.id === id));
  comprobar('…y no en el de hoy', !hoy.some(v => v.id === id));

  console.log('\n  Límites');
  comprobar('asesor sin el permiso: 403', (await crear(tokAsesor, { saleDate })).status === 403);
  const futura = await crear(tokAdmin, { saleDate: tomorrow });
  comprobar('fecha futura: 422 en saleDate', futura.status === 422 && futura.json?.error?.details?.[0]?.field === 'saleDate', `HTTP ${futura.status}`);
  const inexistente = await crear(tokAdmin, { saleDate: '2026-02-31' });
  comprobar('fecha que no existe: 422', inexistente.status === 422, `HTTP ${inexistente.status}`);
  const antes = await crear(tokAdmin, { saleDate, payments: [{ amount: 100, date: daysAgo(41) }] });
  comprobar('abono antes de la venta: 422 en payments.0.date', antes.status === 422 && antes.json?.error?.details?.[0]?.field === 'payments.0.date', `HTTP ${antes.status}`);
  const abonoFuturo = await crear(tokAdmin, { saleDate, payments: [{ amount: 100, date: tomorrow }] });
  comprobar('abono futuro: 422', abonoFuturo.status === 422, `HTTP ${abonoFuturo.status}`);
  const deHoy = await crear(tokAdmin, { payments: [{ amount: 100, date: daysAgo(1) }] });
  comprobar('abono con fecha en una venta de hoy: 422', deHoy.status === 422, `HTTP ${deHoy.status}`);

  console.log('\n  Sin fecha anterior, todo igual que antes');
  const normal = await crear(tokAsesor, { payments: [{ amount: 100, allocations: repartoMinimo(100) }] });
  comprobar('asesor sin saleDate: 201', normal.status === 201, `HTTP ${normal.status} ${JSON.stringify(normal.json?.error || '')}`);
  const filaNormal = await admin.ventas.findUnique({ where: { id: normal.json?.data?.id } });
  comprobar('…con fecha de hoy y sin ajuste', fechaEnColombia(filaNormal?.creado_at) === today && filaNormal?.fecha_ajustada_por_id === null);
  const conHoy = await crear(tokAsesor, { saleDate: today });
  comprobar('saleDate de hoy sin el permiso: 201 (no es fecha anterior)', conHoy.status === 201, `HTTP ${conHoy.status}`);
}

ejecutar('Registrar una venta con fecha anterior (spec 047)', PREFIJO, main);
