#!/usr/bin/env node
/**
 * Tarea 2 de la spec 071 (quedó sin escribir cuando se implementó el resto; se cierra ahora): las
 * funciones de saldo de la migración `20261212120000_saldos_prestamos` —`app_saldos_venta`,
 * `app_saldos_cliente`, `app_validar_*`, `app_es_devolucion_mas_reciente`— probadas DIRECTO contra
 * la base, sembrando filas a mano, sin servidor ni API. Mismo estilo que `tests/aislamiento.js` (el
 * primer test del repo): usa `admin` (rol `postgres`, bypassa RLS) para sembrar y `conEmpresa` +
 * `prisma` (rol `app_nexus`, con RLS) para llamar las funciones, como las llama la aplicación de
 * verdad. `pnpm test:balances`
 *
 * El plan pedía escribirla con `node:assert/strict`; ningún archivo de la suite usa `assert` —todos
 * usan el `comprobar` de abajo—, así que se sigue esa convención real en vez de la del plan (como
 * pide `AGENTS.md` cuando un documento no coincide con el código).
 *
 * La mayoría de los escenarios del plan ya quedaron cubiertos por `tests/prestamos-api.js`, que
 * ejercita las mismas funciones mirándolas desde la API. Esta prueba aporta dos casos que esa no
 * puede cubrir —son del motor de la base, no de la aplicación— y, de paso, aísla el resto en su capa
 * propia: si algo falla aquí pero no en `prestamos-api.js`, el problema está en la función misma, no
 * en el servicio que la envuelve.
 */
require('dotenv').config();
require('../scripts/localOnly').assertLocal(); // crea y borra una agencia: nunca contra producción (spec 038)
const { PrismaClient } = require('@prisma/client');
const { randomUUID } = require('crypto');
const prisma = require('../src/config/db');
const { conEmpresa } = require('../src/config/tenant');

// El escenario se monta con el rol que administra, igual que `aislamiento.js`: sembrar filas a mano
// es justo lo que la aplicación no debe poder hacer sola.
const admin = new PrismaClient({
  datasourceUrl: (process.env.DIRECT_URL || process.env.DATABASE_URL || '').split('?')[0],
});

const SLUG = 'prueba-balances-automatica';
let fallos = 0;

function comprobar(descripcion, condicion, detalle = '') {
  const ok = Boolean(condicion);
  if (!ok) fallos++;
  console.log(`  ${ok ? '✓' : '✗'} ${descripcion}${detalle ? `  → ${detalle}` : ''}`);
}

/** El SQLSTATE que una función `RAISE EXCEPTION ... USING ERRCODE = 'SAxxx'` deja en el error de Prisma. */
const codigoDe = (err) => err?.meta?.code;

/** `null` si la promesa no lanzó, o el código del error si lanzó uno. */
async function esperarError(promesa) {
  try {
    await promesa;
    return null;
  } catch (err) {
    return codigoDe(err) || `error sin código: ${err.message}`;
  }
}

/** `true` si la promesa no lanzó (la validación pasó). */
async function pasa(promesa) {
  try {
    await promesa;
    return true;
  } catch {
    return false;
  }
}

/** Deja la base como estaba, pase lo que pase. Orden por las FK: primero quien referencia, al final quien es referenciado. */
async function desmontar() {
  const e = await admin.empresas.findFirst({ where: { slug: SLUG } });
  if (!e) return;
  await admin.pagos_venta.deleteMany({ where: { empresa_id: e.id } });
  await admin.cash_receipts.deleteMany({ where: { empresa_id: e.id } });
  await admin.balance_loans.deleteMany({ where: { empresa_id: e.id } });
  await admin.ventas.deleteMany({ where: { empresa_id: e.id } });
  await admin.clientes.deleteMany({ where: { empresa_id: e.id } });
  await admin.usuarios.deleteMany({ where: { empresa_id: e.id } });
  await admin.roles.deleteMany({ where: { empresa_id: e.id } });
  await admin.personas.deleteMany({ where: { empresa_id: e.id } });
  await admin.empresas.delete({ where: { id: e.id } });
}

async function main() {
  console.log('\nFunciones de saldo, préstamos y devoluciones (spec 071), directo contra la base\n');

  const [rol] = await prisma.$queryRawUnsafe(
    `SELECT current_user AS usuario, (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) AS salta`,
  );
  comprobar('el rol de la app (el que usan las llamadas de abajo) no se salta las políticas', rol.salta === false, `rol "${rol.usuario}"`);
  // `admin` SÍ usa un rol que se las salta, a propósito (como en `aislamiento.js`): es el que siembra
  // los datos. Las llamadas a las funciones de saldo van todas por `prisma`, con el rol de la app.

  await desmontar();

  const empresa = await admin.empresas.create({ data: { slug: SLUG, nombre: 'Agencia de Prueba — Saldos' } });
  const eid = empresa.id;
  const rolAsesor = await admin.roles.create({ data: { empresa_id: eid, nombre: 'asesor' } });
  const perU = await admin.personas.create({ data: { empresa_id: eid, nombres: 'Asesora', apellidos: 'De Prueba', documento: `bal-${eid}-u`, status: 'active' } });
  const usr = await admin.usuarios.create({ data: { empresa_id: eid, persona_id: perU.id, email: `bal-${eid}@prueba.local`, password_hash: 'x', rol_id: rolAsesor.id } });

  let numCliente = 0;
  const crearCliente = async () => {
    numCliente += 1;
    const per = await admin.personas.create({
      data: { empresa_id: eid, nombres: 'Cliente', apellidos: `Prueba ${numCliente}`, documento: `bal-${eid}-c${numCliente}`, status: 'active' },
    });
    return admin.clientes.create({ data: { empresa_id: eid, persona_id: per.id, creado_por_id: usr.id } });
  };

  let numVenta = 0;
  const crearVenta = async (clienteId, montoTotal) => {
    numVenta += 1;
    return admin.ventas.create({ data: { empresa_id: eid, cliente_id: clienteId, usuario_id: usr.id, numero: numVenta, monto_total: montoTotal } });
  };
  /** Un ingreso (`cash_receipts`, tipo `abono`): dinero que entró para una venta, sin aplicar todavía. */
  const crearIngreso = (ventaId, clienteId, monto) =>
    admin.cash_receipts.create({ data: { id: randomUUID(), empresa_id: eid, venta_id: ventaId, cliente_id: clienteId, tipo: 'abono', monto } });
  /** Una aplicación (`pagos_venta`): con `ingreso_id` es de un ingreso propio; sin ninguno de los dos, un pago legado (de antes de esta spec). */
  const crearAplicacion = (ventaId, monto, extra = {}) =>
    admin.pagos_venta.create({ data: { id: randomUUID(), empresa_id: eid, venta_id: ventaId, monto, ...extra } });
  /** Un préstamo con su aplicación en destino, igual que crea `balanceLoans.js::prestarSaldo`. */
  const crearPrestamo = async (origenId, destinoId, monto) => {
    const pago = await crearAplicacion(destinoId, monto);
    const prestamo = await admin.balance_loans.create({ data: { empresa_id: eid, venta_origen_id: origenId, venta_destino_id: destinoId, monto, pago_id: pago.id } });
    await admin.pagos_venta.update({ where: { id: pago.id }, data: { prestamo_id: prestamo.id } });
    return prestamo;
  };
  /** Una devolución en efectivo, igual que crea `cashReceipts.js::registrarDevolucion`: va al sin aplicar de la venta de ORIGEN del préstamo. */
  const crearDevolucion = (prestamo, clienteQueDevuelve, monto) =>
    admin.cash_receipts.create({
      data: {
        id: randomUUID(), empresa_id: eid, venta_id: prestamo.venta_origen_id, cliente_id: clienteQueDevuelve,
        tipo: 'devolucion_prestamo', prestamo_id: prestamo.id, monto,
      },
    });

  const saldosVenta = (ventaId) => conEmpresa(eid, () => prisma.$queryRaw`SELECT * FROM app_saldos_venta(${ventaId}::integer)`).then(([f]) => f);
  const saldosCliente = (clienteId) => conEmpresa(eid, () => prisma.$queryRaw`SELECT * FROM app_saldos_cliente(${clienteId}::integer)`).then(([f]) => f);
  const validarTope = (ventaId) => conEmpresa(eid, () => prisma.$queryRaw`SELECT app_validar_tope_venta(${ventaId}::integer)`);
  const validarPrestamo = (origenId, destinoId, monto) =>
    conEmpresa(eid, () => prisma.$queryRaw`SELECT app_validar_prestamo(${origenId}::integer, ${destinoId}::integer, ${monto}::numeric)`);
  const validarDevolucion = (prestamoId, monto) =>
    conEmpresa(eid, () => prisma.$queryRaw`SELECT app_validar_devolucion(${prestamoId}::integer, ${monto}::numeric)`);
  const esDevolucionMasReciente = (devolucionId) =>
    conEmpresa(eid, () => prisma.$queryRaw`SELECT app_es_devolucion_mas_reciente(${devolucionId}::text) AS reciente`).then(([f]) => f.reciente);

  console.log('\n  Escenario 1 · ingreso parcialmente aplicado');
  const clienteE1 = await crearCliente();
  const ventaE1 = await crearVenta(clienteE1.id, 1100000);
  const ingresoE1 = await crearIngreso(ventaE1.id, clienteE1.id, 800000);
  await admin.pagos_venta.create({ data: { id: randomUUID(), empresa_id: eid, venta_id: ventaE1.id, monto: 500000, ingreso_id: ingresoE1.id } });
  const sE1 = await saldosVenta(ventaE1.id);
  comprobar('ingreso de 800.000 con aplicación de 500.000: sin_aplicar = 300.000', Number(sE1.sin_aplicar) === 300000, String(sE1.sin_aplicar));
  comprobar('…pendiente = 600.000 (de los 1.100.000 totales)', Number(sE1.pendiente) === 600000, String(sE1.pendiente));

  console.log('\n  Escenario 2 · prestar saldo entre dos ventas de clientes distintos');
  const clienteA = await crearCliente();
  const clienteB = await crearCliente();
  const ventaA = await crearVenta(clienteA.id, 1000000);
  const ventaB = await crearVenta(clienteB.id, 500000);
  await crearIngreso(ventaA.id, clienteA.id, 800000);
  const prestamoAB = await crearPrestamo(ventaA.id, ventaB.id, 500000);
  const sA2 = await saldosVenta(ventaA.id);
  comprobar('A: sin_aplicar baja a 300.000 tras prestar 500.000 de 800.000 recibidos', Number(sA2.sin_aplicar) === 300000, String(sA2.sin_aplicar));
  comprobar('A: prestado_pendiente = 500.000', Number(sA2.prestado_pendiente) === 500000, String(sA2.prestado_pendiente));
  const sB2 = await saldosVenta(ventaB.id);
  comprobar('B: aplicado = 500.000 (lo financió el préstamo, no un ingreso propio)', Number(sB2.aplicado) === 500000, String(sB2.aplicado));

  console.log('\n  Escenario 3 · una devolución parcial');
  await crearDevolucion(prestamoAB, clienteB.id, 200000);
  const sA3 = await saldosVenta(ventaA.id);
  comprobar('A: prestado_pendiente baja a 300.000 tras devolver 200.000', Number(sA3.prestado_pendiente) === 300000, String(sA3.prestado_pendiente));
  comprobar('A: sin_aplicar sube a 500.000 (la devolución vuelve a su sin aplicar)', Number(sA3.sin_aplicar) === 500000, String(sA3.sin_aplicar));

  console.log('\n  Escenario 4 · devoluciones hasta completar el préstamo');
  await crearDevolucion(prestamoAB, clienteB.id, 300000);
  const sA4 = await saldosVenta(ventaA.id);
  comprobar('A: prestado_pendiente = 0 (préstamo saldado del todo)', Number(sA4.prestado_pendiente) === 0, String(sA4.prestado_pendiente));

  console.log('\n  app_saldos_cliente · suma el sin aplicar de todas las ventas del cliente');
  const ventaA2 = await crearVenta(clienteA.id, 100000);
  await crearIngreso(ventaA2.id, clienteA.id, 50000);
  const sClienteA = await saldosCliente(clienteA.id);
  const sA4Final = await saldosVenta(ventaA.id);
  comprobar('disponible = sin_aplicar de las dos ventas de A, sumado',
    Number(sClienteA.disponible) === Number(sA4Final.sin_aplicar) + 50000,
    `${sClienteA.disponible} vs ${Number(sA4Final.sin_aplicar) + 50000}`);

  console.log('\n  Escenario 6 · prestar a una venta sin pendiente');
  const clienteE6o = await crearCliente();
  const clienteE6d = await crearCliente();
  const ventaE6Origen = await crearVenta(clienteE6o.id, 1000000);
  await crearIngreso(ventaE6Origen.id, clienteE6o.id, 200000);
  const ventaE6Destino = await crearVenta(clienteE6d.id, 500000);
  await crearAplicacion(ventaE6Destino.id, 500000); // ya pagada del todo: pendiente 0
  const err6 = await esperarError(validarPrestamo(ventaE6Origen.id, ventaE6Destino.id, 50000));
  comprobar('prestar a una venta sin pendiente: SA400', err6 === 'SA400', String(err6));

  console.log('\n  Escenario 7 · prestar más del sin aplicar de origen');
  const clienteE7o = await crearCliente();
  const clienteE7d = await crearCliente();
  const ventaE7Origen = await crearVenta(clienteE7o.id, 1000000);
  await crearIngreso(ventaE7Origen.id, clienteE7o.id, 800000);
  const ventaE7Destino = await crearVenta(clienteE7d.id, 1000000); // pendiente de sobra: aquí no es lo que falla
  const err7 = await esperarError(validarPrestamo(ventaE7Origen.id, ventaE7Destino.id, 900000));
  comprobar('préstamo de 900.000 con sin aplicar de 800.000: SA400', err7 === 'SA400', String(err7));

  console.log('\n  Escenario 8 · devolución contra el pendiente del préstamo');
  const clienteE8o = await crearCliente();
  const clienteE8d = await crearCliente();
  const ventaE8Origen = await crearVenta(clienteE8o.id, 1000000);
  await crearIngreso(ventaE8Origen.id, clienteE8o.id, 300000);
  const ventaE8Destino = await crearVenta(clienteE8d.id, 500000);
  const prestamoE8 = await crearPrestamo(ventaE8Origen.id, ventaE8Destino.id, 300000);
  const err8 = await esperarError(validarDevolucion(prestamoE8.id, 400000));
  comprobar('devolver 400.000 con pendiente 300.000: SA400', err8 === 'SA400', String(err8));
  comprobar('devolver exactamente el pendiente (300.000): pasa', await pasa(validarDevolucion(prestamoE8.id, 300000)));

  console.log('\n  Review Focus 1 · el límite exacto tras varias devoluciones parciales');
  const clienteRF1o = await crearCliente();
  const clienteRF1d = await crearCliente();
  const ventaRF1Origen = await crearVenta(clienteRF1o.id, 1000000);
  await crearIngreso(ventaRF1Origen.id, clienteRF1o.id, 600000);
  const ventaRF1Destino = await crearVenta(clienteRF1d.id, 600000);
  const prestamoRF1 = await crearPrestamo(ventaRF1Origen.id, ventaRF1Destino.id, 600000);
  await crearDevolucion(prestamoRF1, clienteRF1d.id, 200000);
  await crearDevolucion(prestamoRF1, clienteRF1d.id, 100000);
  // Pendiente ahora: 600.000 − 300.000 = 300.000.
  comprobar('tras devolver 200.000 y 100.000 de 600.000, devolver el resto exacto (300.000): pasa',
    await pasa(validarDevolucion(prestamoRF1.id, 300000)));
  const errRF1 = await esperarError(validarDevolucion(prestamoRF1.id, 300001));
  comprobar('…un peso más (300.001): SA400', errRF1 === 'SA400', String(errRF1));

  console.log('\n  Review Focus 3 · cuál devolución es la más reciente');
  const clienteRF3o = await crearCliente();
  const clienteRF3d = await crearCliente();
  const ventaRF3Origen = await crearVenta(clienteRF3o.id, 1000000);
  await crearIngreso(ventaRF3Origen.id, clienteRF3o.id, 500000);
  const ventaRF3Destino = await crearVenta(clienteRF3d.id, 500000);
  const prestamoRF3 = await crearPrestamo(ventaRF3Origen.id, ventaRF3Destino.id, 500000);
  const devAntigua = await crearDevolucion(prestamoRF3, clienteRF3d.id, 200000);
  const devReciente = await crearDevolucion(prestamoRF3, clienteRF3d.id, 100000);
  comprobar('la devolución antigua NO es la más reciente (no se podría revertir sin antes revertir la otra)',
    (await esDevolucionMasReciente(devAntigua.id)) === false);
  comprobar('la devolución reciente SÍ lo es', (await esDevolucionMasReciente(devReciente.id)) === true);

  console.log('\n  Review Focus 4 · precisión numérica en la función real');
  const clienteRF4 = await crearCliente();
  const ventaRF4 = await crearVenta(clienteRF4.id, 1);
  await crearIngreso(ventaRF4.id, clienteRF4.id, 0.1);
  await crearIngreso(ventaRF4.id, clienteRF4.id, 0.2);
  const sRF4 = await saldosVenta(ventaRF4.id);
  comprobar('0,10 + 0,20 recibidos dan sin_aplicar = 0,30 exactos (NUMERIC, no 0,30000000000000004 de punto flotante)',
    Number(sRF4.sin_aplicar) === 0.3, String(sRF4.sin_aplicar));

  console.log('\n  Review Focus 5 · un pago legado (de antes de esta spec) no deja saldo fantasma');
  const clienteRF5 = await crearCliente();
  const ventaRF5 = await crearVenta(clienteRF5.id, 500000);
  await crearAplicacion(ventaRF5.id, 500000); // sin ingreso_id ni prestamo_id: como antes de esta spec
  const sRF5 = await saldosVenta(ventaRF5.id);
  comprobar('sin_aplicar = 0 (no hay ningún ingreso detrás del pago legado)', Number(sRF5.sin_aplicar) === 0, String(sRF5.sin_aplicar));
  comprobar('aplicado = 500.000 (el pago legado sigue contando como aplicado)', Number(sRF5.aplicado) === 500000, String(sRF5.aplicado));

  console.log('\n  Tope · aplicado + sin aplicar + prestado pendiente no puede superar el total');
  const clienteTopeO = await crearCliente();
  const clienteTopeD = await crearCliente();
  const ventaTope = await crearVenta(clienteTopeO.id, 700000); // el total que no alcanza
  await crearIngreso(ventaTope.id, clienteTopeO.id, 800000);
  const ventaTopeDestino = await crearVenta(clienteTopeD.id, 500000);
  await crearPrestamo(ventaTope.id, ventaTopeDestino.id, 500000);
  const sTope = await saldosVenta(ventaTope.id);
  comprobar('contexto: sin_aplicar = 300.000', Number(sTope.sin_aplicar) === 300000, String(sTope.sin_aplicar));
  comprobar('contexto: prestado_pendiente = 500.000', Number(sTope.prestado_pendiente) === 500000, String(sTope.prestado_pendiente));
  const errTope = await esperarError(validarTope(ventaTope.id));
  comprobar('0 aplicado + 300.000 sin aplicar + 500.000 prestado pendiente supera el total (700.000): SA400',
    errTope === 'SA400', String(errTope));
  // El texto llega tal cual a la pantalla (`traducirErrorDeSaldo`): en pesos y sin el `id` global de la venta.
  const msgTope = await validarTope(ventaTope.id).then(() => '', (err) => String(err?.meta?.message || err?.message || ''));
  comprobar('…y su mensaje va en pesos y sin el id de la venta',
    msgTope.includes('$700.000') && msgTope.includes('$300.000') && msgTope.includes('$500.000')
    && !/venta \d/.test(msgTope), msgTope);

  console.log('\n  Préstamo de la T.A (2026-12-15) · la agencia adelanta con cargo a la T.A de la misma venta');
  const clienteTa = await crearCliente();
  const ventaTa = await crearVenta(clienteTa.id, 600000);
  await admin.ventas.update({ where: { id: ventaTa.id }, data: { ta_total: 100000 } });
  const taDisponible = (ventaId) =>
    conEmpresa(eid, () => prisma.$queryRaw`SELECT app_ta_disponible_venta(${ventaId}::integer) AS v`).then(([f]) => Number(f.v));
  const validarPrestamoTa = (ventaId, monto) =>
    conEmpresa(eid, () => prisma.$queryRaw`SELECT app_validar_prestamo_ta(${ventaId}::integer, ${monto}::numeric)`);
  comprobar('T.A disponible = la T.A neta de la venta (100.000)', (await taDisponible(ventaTa.id)) === 100000);
  comprobar('prestar 100.000 de la T.A pasa', await pasa(validarPrestamoTa(ventaTa.id, 100000)));
  comprobar('prestar 100.000,01 de la T.A: SA400', (await esperarError(validarPrestamoTa(ventaTa.id, 100000.01))) === 'SA400');

  const pagoTa = await crearAplicacion(ventaTa.id, 70000);
  const prestamoTa = await admin.balance_loans.create({
    data: { empresa_id: eid, origen: 'ta', venta_destino_id: ventaTa.id, monto: 70000, pago_id: pagoTa.id },
  });
  await admin.pagos_venta.update({ where: { id: pagoTa.id }, data: { prestamo_id: prestamoTa.id } });
  comprobar('tras prestar 70.000, T.A disponible = 30.000', (await taDisponible(ventaTa.id)) === 30000);

  // Una venta de otro cliente, con sin aplicar: prestar desde ella es el último recurso.
  const clienteFuenteTa = await crearCliente();
  const ventaFuenteTa = await crearVenta(clienteFuenteTa.id, 200000);
  await crearIngreso(ventaFuenteTa.id, clienteFuenteTa.id, 200000);
  comprobar('prestar desde otra venta con T.A disponible en la destino: SA400',
    (await esperarError(validarPrestamo(ventaFuenteTa.id, ventaTa.id, 10000))) === 'SA400');

  // La devolución de un préstamo de la T.A lleva `venta_id` = la venta destino, pero vuelve a la agencia.
  await admin.cash_receipts.create({
    data: { id: randomUUID(), empresa_id: eid, venta_id: ventaTa.id, cliente_id: clienteTa.id, tipo: 'devolucion_prestamo', prestamo_id: prestamoTa.id, monto: 50000 },
  });
  const sTa = await saldosVenta(ventaTa.id);
  comprobar('devolver 50.000 a la T.A no crea sin aplicar en la venta', Number(sTa.sin_aplicar) === 0, String(sTa.sin_aplicar));
  comprobar('…le quedan 20.000 por reponer', Number(sTa.recibido_prestamo_pendiente) === 20000, String(sTa.recibido_prestamo_pendiente));
  comprobar('…y la T.A disponible sube a 80.000 (lo devuelto libera cupo)', (await taDisponible(ventaTa.id)) === 80000);

  await desmontar();
  const quedan = await admin.empresas.count({ where: { slug: SLUG } });
  comprobar('el escenario queda desmontado', quedan === 0);
}

main()
  .catch(async (e) => {
    fallos++;
    console.log(`\n  ✗ la prueba se cayó: ${String(e.message).split('\n')[0].slice(0, 300)}`);
    await desmontar().catch(() => {});
  })
  .finally(async () => {
    await admin.$disconnect().catch(() => {});
    console.log(fallos === 0 ? '\nTodo en orden.\n' : `\n${fallos} comprobación(es) en rojo.\n`);
    process.exit(fallos === 0 ? 0 : 1);
  });
