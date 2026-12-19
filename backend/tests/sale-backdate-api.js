#!/usr/bin/env node
/**
 * Registrar una venta con fecha anterior (spec 047), contra la base real. `pnpm test:venta-fecha-anterior`
 *
 * Solo lo que depende de PostgreSQL: que `creado_at` quede en el día elegido, que la base ponga la carga real
 * (`registrada_at`, `registeredDate`, `backdatedBy` leído con su usuario) y que la venta cuente en su día y no en
 * el de hoy en el listado. El permiso, los límites y las fechas de los abonos se prueban sin BD en
 * `sale-creation.js` y `test:validaciones`.
 *
 * Levanta su propio servidor y solo toca agencias cuyo slug empieza por `prueba-fecha047-`.
 */
const { admin, comprobar, pedir, entrar, levantarServidor, montarAgencia, ventaMinima, ejecutar, repartoMinimo } = require('./montaje');
const { fechaEnColombia } = require('../src/utils/fechas');

const PREFIJO = 'prueba-fecha047-';
const today = fechaEnColombia(new Date());
const daysAgo = (n) => fechaEnColombia(new Date(Date.now() - n * 86400000));

async function main() {
  const A = await montarAgencia(PREFIJO, 'a');
  await levantarServidor();
  const tokAdmin = await entrar(A.correo);
  const cliente = (await pedir('POST', '/clients', tokAdmin, { firstName: 'Cliente', lastName: 'Fecha', docType: 'CC', docNumber: '1047000' })).json?.data;
  const crear = (tok, extra) => pedir('POST', '/sales', tok, ventaMinima(cliente.id, extra));

  console.log('  Venta con fecha anterior');
  const saleDate = daysAgo(40);
  const r = await crear(tokAdmin, { saleDate, payments: [{ amount: 300, allocations: repartoMinimo(300) }] });
  comprobar('admin: venta con fecha anterior, 201', r.status === 201, `HTTP ${r.status} ${JSON.stringify(r.json?.error || '')}`);
  const id = r.json?.data?.id;
  const fila = await admin.ventas.findUnique({ where: { id } });
  comprobar('creado_at es el día elegido (12:00 de Bogotá)', fechaEnColombia(fila?.creado_at) === saleDate, String(fila?.creado_at));
  comprobar('registrada_at es hoy', fechaEnColombia(fila?.registrada_at) === today, String(fila?.registrada_at));
  const cabecera = (await pedir('GET', `/sales/${id}`, tokAdmin)).json?.data;
  comprobar('la cabecera dice quién la cargó con fecha anterior', Boolean(cabecera?.backdatedBy) && cabecera?.registeredDate === today && /^\d{2}:\d{2}$/.test(cabecera?.registeredTime || '') && cabecera?.date === saleDate,
    JSON.stringify({ backdatedBy: cabecera?.backdatedBy, registeredDate: cabecera?.registeredDate, registeredTime: cabecera?.registeredTime, date: cabecera?.date }));

  const enSuDia = (await pedir('GET', `/sales?dateFrom=${saleDate}&dateTo=${saleDate}`, tokAdmin)).json?.data || [];
  const hoy = (await pedir('GET', `/sales?dateFrom=${today}&dateTo=${today}`, tokAdmin)).json?.data || [];
  comprobar('cuenta en su día en el listado', enSuDia.some(v => v.id === id));
  comprobar('…y no en el de hoy', !hoy.some(v => v.id === id));
}

ejecutar('Registrar una venta con fecha anterior (spec 047)', PREFIJO, main);
