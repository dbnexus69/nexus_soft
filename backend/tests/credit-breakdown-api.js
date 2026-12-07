/**
 * «Por cobrar» del dashboard con el reparto real de los abonos (spec 070), contra la API y la BD local.
 *
 * Tres ventas mínimas (un restaurante: costo 1000, TA 500, IVA 95, total 1595) en una agencia nueva:
 *   - sin abonos: falta todo, 1000 al proveedor y 595 a la agencia;
 *   - con 1000 repartidos al proveedor: solo falta la agencia;
 *   - con 319 de un abono antiguo sin repartir: se descuenta en proporción (falta el 80 % de cada parte).
 */
const { admin, comprobar, pedir, entrar, uniqueDoc, levantarServidor, montarAgencia, ventaMinima, ejecutar, repartoMinimo } = require('./montaje');

const PREFIJO = 'prueba-cobrar070-';

async function main() {
  const A = await montarAgencia(PREFIJO, 'a');
  const B = await montarAgencia(PREFIJO, 'b');
  await levantarServidor();
  const tokA = await entrar(A.correo);
  const tokB = await entrar(B.correo);

  const cliente = (await pedir('POST', '/clients', tokA, { firstName: 'Cliente', lastName: 'Cobrar', ...uniqueDoc() })).json?.data;
  const vender = async (extra) => {
    const r = await pedir('POST', '/sales', tokA, ventaMinima(cliente.id, extra));
    if (r.status !== 201) throw new Error(`venta: ${r.status} ${JSON.stringify(r.json?.error)}`);
    return r.json.data.id;
  };

  await vender();
  await vender({ payments: [{ amount: 1000, allocations: repartoMinimo(1000) }] });
  const antigua = await vender();
  // Un abono como los de antes de la spec 069: sin reparto. Se escribe directo, como lo dejó la historia.
  await admin.pagos_venta.create({ data: { id: `${A.slug}-antiguo`, empresa_id: A.id, venta_id: antigua, monto: 319 } });
  await admin.ventas.update({ where: { id: antigua }, data: { monto_pagado_credito: 319, status: 'abonado' } });

  console.log('  Reparto de lo pendiente');
  const r = await pedir('GET', '/stats/credit-breakdown', tokA);
  const d = r.json?.data;
  comprobar('200', r.status === 200, `HTTP ${r.status} ${JSON.stringify(r.json?.error || '')}`);
  comprobar('pendiente: 1595 + 595 + 1276', d?.pending === 3466, String(d?.pending));
  comprobar('para proveedores: 1000 + 0 + 800 (lo repartido cuenta, lo antiguo en proporción)', d?.composition?.supplier === 1800, JSON.stringify(d?.composition));
  comprobar('para la agencia, con su IVA: 595 + 595 + 476', d?.composition?.agency === 1666, JSON.stringify(d?.composition));
  comprobar('el IVA ya no cae en «sin desglosar»', d?.composition?.unclassified === 0 && d?.salesWithoutBreakdown === 0, JSON.stringify(d));
  comprobar('las tres partes suman el pendiente', d && d.composition.supplier + d.composition.agency + d.composition.unclassified === d.pending);

  console.log('\n  Por proveedor');
  const sin = (d?.suppliers || []).find(p => p.id === null);
  comprobar('las líneas sin proveedor: falta 1800 y cobrado 1200 en 3 ventas', sin?.pending === 1800 && sin?.collected === 1200 && sin?.salesCount === 3, JSON.stringify(sin));
  comprobar('cuenta un proveedor', d?.suppliersCount === 1, String(d?.suppliersCount));

  console.log('\n  Quién debe (mismas ventas que el total)');
  const debtor = (d?.clients || [])[0];
  comprobar('un cliente con todo el pendiente en 3 créditos', d?.clientsCount === 1 && debtor?.id === cliente.id && debtor?.pending === 3466 && debtor?.activeCredits === 3, JSON.stringify(d?.clients));
  comprobar('sin vencimiento no hay mora', debtor?.overdue === 0, String(debtor?.overdue));
  const future = (await pedir('GET', '/stats/credit-breakdown?dateFrom=2099-01-01&dateTo=2099-12-31', tokA)).json?.data;
  comprobar('un rango sin ventas no trae clientes', future?.clientsCount === 0 && (future?.clients || []).length === 0, JSON.stringify(future?.clients));

  console.log('\n  Otra agencia');
  const b = (await pedir('GET', '/stats/credit-breakdown', tokB)).json?.data;
  comprobar('B no ve nada de A', b?.pending === 0 && (b?.suppliers || []).length === 0 && (b?.clients || []).length === 0, JSON.stringify(b));
}

ejecutar('Por cobrar con el reparto real (spec 070)', PREFIJO, main);
