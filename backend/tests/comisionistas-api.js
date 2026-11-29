#!/usr/bin/env node
/**
 * El listado de comisionistas por la API de verdad. `pnpm test:comisionistas-api`
 *
 * `GET /commissions/agents`: el acumulado y el mínimo de cada fila, `meta.summary` (de todos los
 * comisionistas, sin búsqueda ni página), `?ready=true` («Por pagar»), la búsqueda por documento,
 * la paginación, el aislamiento del resumen entre agencias y que liquidar baja el resumen.
 *
 * Lo que pide el panel del detalle de un comisionista (`AgentDetailPanel`): sus ventas
 * (`GET /sales?commissionAgentId=`, liquidadas tras pagarle) y sus pagos
 * (`GET /commissions/settlements?agentId=`), con un id no numérico como 422 y sin ver los de otra agencia.
 *
 * Y editarlo (`PUT /commissions/agents/:id`): la respuesta mínima con lo enviado ya guardado, vaciar los opcionales
 * los borra, el número de cuenta solo con dígitos y un documento de otra persona no cambia nada.
 *
 * Mismo montaje que las demás (`montaje.js`): servidor propio, agencias `prueba-com-*` y todo
 * desmontado al final.
 */
const { comprobar, pedir, entrar, levantarServidor, montarAgencia, ventaMinima, ejecutar } = require('./montaje');

const PREFIJO = 'prueba-com-';

async function main() {
  console.log('  Montando dos agencias y arrancando el servidor…');
  const A = await montarAgencia(PREFIJO, 'a');
  const B = await montarAgencia(PREFIJO, 'b');
  await levantarServidor();
  const tokA = await entrar(A.correo);
  const tokB = await entrar(B.correo);

  const cliente = async (tok, doc) => (await pedir('POST', '/clients', tok, { firstName: 'Cliente', lastName: 'Comisiones', docTypeId: 1, docNumber: doc })).json?.data;
  const agente = async (tok, datos) => {
    const r = await pedir('POST', '/commissions/agents', tok, { type: 'freelance', docType: 'CC', ...datos });
    return r.json?.data;
  };
  // Una venta con una comisión neta de `neto` (sin retención) para el comisionista.
  const venderCon = (tok, clienteId, agenteId, neto) => pedir('POST', '/sales', tok, ventaMinima(clienteId, {
    commissionAgentId: agenteId, commissionAgentAmount: neto, commissionAgentRetentionPercentage: 0, commissionAgentNetPayment: neto,
    restaurantData: [{ reservationName: 'Comisión', peopleCount: 2, supplierCost: 100000, ta: 600000 }],
  }));

  console.log('\n  Preparación');
  const cliA = await cliente(tokA, '940000001');
  const cliB = await cliente(tokB, '940000002');
  // Listo: llegó a su mínimo. Cerca: le falta. Vacío: inactivo y sin comisiones.
  const listo = await agente(tokA, { name: 'Listo Comision', docNumber: '941000001', paymentThreshold: 10000 });
  const cerca = await agente(tokA, { name: 'Cerca Comision', docNumber: '941000002', paymentThreshold: 100000 });
  const vacio = await agente(tokA, { name: 'Vacio Comision', docNumber: '941000003', status: 'Inactivo' });
  const ajeno = await agente(tokB, { name: 'Ajeno Comision', docNumber: '941000004', paymentThreshold: 1000 });
  const ventas = [
    await venderCon(tokA, cliA.id, listo?.id, 30000),
    await venderCon(tokA, cliA.id, cerca?.id, 40000),
    await venderCon(tokB, cliB.id, ajeno?.id, 20000),
  ];
  const listos = [cliA, cliB, listo, cerca, vacio, ajeno].every(x => x?.id) && ventas.every(v => v.status === 201);
  comprobar('clientes, comisionistas y ventas con comisión se crean', listos, ventas.map(v => v.status).join(','));
  if (!listos) return;

  const listar = async (tok, query = '') => (await pedir('GET', `/commissions/agents${query}`, tok)).json;

  console.log('\n  Listado y resumen');
  const todo = await listar(tokA, '?perPage=100');
  const fila = (id) => todo?.data?.find(a => a.id === id);
  comprobar('lista los tres comisionistas de A', todo?.meta?.total === 3 && todo?.data?.length === 3, `total ${todo?.meta?.total}`);
  comprobar('cada fila trae su acumulado', fila(listo.id)?.accumulated === 30000 && fila(cerca.id)?.accumulated === 40000 && fila(vacio.id)?.accumulated === 0,
    JSON.stringify(todo?.data?.map(a => [a.name, a.accumulated])));
  comprobar('y su mínimo (el propio, o 50.000 si no tiene)', fila(listo.id)?.paymentThreshold === 10000 && fila(vacio.id)?.paymentThreshold === 50000,
    JSON.stringify(todo?.data?.map(a => [a.name, a.paymentThreshold])));
  const resumen = todo?.meta?.summary;
  comprobar('el resumen: 70.000 por pagar, 1 listo y 2 activos', resumen?.totalAccumulated === 70000 && resumen?.readyCount === 1 && resumen?.activeCount === 2,
    JSON.stringify(resumen));

  console.log('\n  Por pagar (?ready=true)');
  const porPagar = await listar(tokA, '?ready=true');
  comprobar('solo el que llegó a su mínimo', porPagar?.meta?.total === 1 && porPagar?.data?.length === 1 && porPagar?.data?.[0]?.id === listo.id,
    JSON.stringify(porPagar?.data?.map(a => a.name)));
  comprobar('otro valor de ready no filtra', (await listar(tokA, '?ready=1'))?.meta?.total === 3);
  comprobar('ready con una búsqueda que no está lista: 0', (await listar(tokA, '?ready=true&search=Cerca'))?.meta?.total === 0);

  console.log('\n  Búsqueda y página');
  const porDocumento = await listar(tokA, '?search=941000002');
  comprobar('busca por documento', porDocumento?.meta?.total === 1 && porDocumento?.data?.[0]?.id === cerca.id, JSON.stringify(porDocumento?.data?.map(a => a.name)));
  comprobar('el resumen no cambia con la búsqueda', JSON.stringify(porDocumento?.meta?.summary) === JSON.stringify(resumen), JSON.stringify(porDocumento?.meta?.summary));
  const pagina2 = await listar(tokA, '?perPage=1&page=2');
  comprobar('pagina: la 2 de 3 con uno por página', pagina2?.data?.length === 1 && pagina2?.meta?.total === 3 && pagina2?.meta?.totalPages === 3,
    JSON.stringify(pagina2?.meta));

  console.log('\n  Otra agencia');
  const deB = await listar(tokB);
  comprobar('B solo ve al suyo', deB?.meta?.total === 1 && deB?.data?.[0]?.id === ajeno.id);
  comprobar('y su resumen es solo suyo', deB?.meta?.summary?.totalAccumulated === 20000 && deB?.meta?.summary?.readyCount === 1 && deB?.meta?.summary?.activeCount === 1,
    JSON.stringify(deB?.meta?.summary));

  console.log('\n  Tras liquidar');
  const medio = (await pedir('POST', '/config/cards', tokA, { name: 'Caja', type: 'cash' })).json?.data;
  const liq = await pedir('POST', '/commissions/settlements', tokA, { agentId: listo.id, paymentSourceId: medio?.id });
  const despues = await listar(tokA);
  comprobar('liquidar: 201', liq.status === 201, `HTTP ${liq.status}`);
  comprobar('el resumen baja: 40.000 por pagar y ninguno listo', despues?.meta?.summary?.totalAccumulated === 40000 && despues?.meta?.summary?.readyCount === 0,
    JSON.stringify(despues?.meta?.summary));
  comprobar('y «Por pagar» queda vacío', (await listar(tokA, '?ready=true'))?.meta?.total === 0);

  console.log('\n  Detalle de un comisionista: sus ventas y sus pagos');
  const ventasDe = async (tok, query) => pedir('GET', `/sales${query}`, tok);
  const pagosDe = async (tok, query) => pedir('GET', `/commissions/settlements${query}`, tok);

  const ventasListo = (await ventasDe(tokA, `?commissionAgentId=${listo.id}`)).json;
  comprobar('sus ventas: la suya, ya liquidada', ventasListo?.meta?.total === 1 && ventasListo?.data?.[0]?.isSettled === true
    && ventasListo?.data?.[0]?.commissionAgentNetPayment === 30000, JSON.stringify(ventasListo?.data?.map(v => [v.commissionAgentId, v.isSettled, v.commissionAgentNetPayment])));
  const ventasCerca = (await ventasDe(tokA, `?commissionAgentId=${cerca.id}`)).json;
  comprobar('las de otro siguen pendientes', ventasCerca?.meta?.total === 1 && ventasCerca?.data?.[0]?.isSettled === false,
    JSON.stringify(ventasCerca?.data?.map(v => v.isSettled)));
  const ventaIdMalo = await ventasDe(tokA, '?commissionAgentId=abc');
  comprobar('ventas con commissionAgentId no numérico: 422 con el campo', ventaIdMalo.status === 422
    && ventaIdMalo.json?.error?.details?.some(d => d.field === 'commissionAgentId'), `HTTP ${ventaIdMalo.status}`);

  const pagosListo = (await pagosDe(tokA, `?agentId=${listo.id}`)).json;
  const pago = pagosListo?.data?.[0];
  comprobar('sus pagos: el de recién, con monto, medio y venta', pagosListo?.meta?.total === 1 && pago?.agentId === listo.id
    && pago?.amount === 30000 && pago?.paymentSource === 'Caja' && pago?.salesIds?.length === 1, JSON.stringify(pagosListo?.data));
  comprobar('quien no ha cobrado no tiene pagos', (await pagosDe(tokA, `?agentId=${cerca.id}`)).json?.meta?.total === 0);
  const pagoIdMalo = await pagosDe(tokA, '?agentId=abc');
  comprobar('pagos con agentId no numérico: 422 con el campo', pagoIdMalo.status === 422
    && pagoIdMalo.json?.error?.details?.some(d => d.field === 'agentId'), `HTTP ${pagoIdMalo.status}`);
  comprobar('agentId vacío no filtra', (await pagosDe(tokA, '?agentId='))?.json?.meta?.total === 1);

  // B le paga al suyo: A, pidiendo los pagos de ese comisionista por su id, no ve nada.
  const medioB = (await pedir('POST', '/config/cards', tokB, { name: 'Caja B', type: 'cash' })).json?.data;
  const liqB = await pedir('POST', '/commissions/settlements', tokB, { agentId: ajeno.id, paymentSourceId: medioB?.id });
  comprobar('B liquida al suyo: 201', liqB.status === 201, `HTTP ${liqB.status}`);
  comprobar('A no ve los pagos del comisionista de B', (await pagosDe(tokA, `?agentId=${ajeno.id}`)).json?.meta?.total === 0);
  comprobar('ni sus ventas', (await ventasDe(tokA, `?commissionAgentId=${ajeno.id}`)).json?.meta?.total === 0);
  comprobar('B sí ve su pago', (await pagosDe(tokB, `?agentId=${ajeno.id}`)).json?.meta?.total === 1);

  console.log('\n  Editar un comisionista');
  const editar = (tok, id, cuerpo) => pedir('PUT', `/commissions/agents/${id}`, tok, cuerpo);
  const filaDe = async (id) => (await listar(tokA, '?perPage=100'))?.data?.find(a => a.id === id);

  const conCuenta = await editar(tokA, cerca.id, {
    name: 'cerca  editado', status: 'Inactivo', phone: '3001234567', email: 'cerca@prueba.local',
    banco: ' Davivienda ', tipoCuenta: 'Ahorros', numeroCuenta: '0012345678',
  });
  const r = conCuenta.json?.data || {};
  comprobar('editar: 200', conCuenta.status === 200, `HTTP ${conCuenta.status}`);
  comprobar('responde lo enviado, ya guardado y normalizado', r.id === cerca.id && r.name === 'Cerca Editado' && r.status === 'Inactivo'
    && r.banco === 'Davivienda' && r.numeroCuenta === '0012345678' && r.phone === '3001234567' && r.email === 'cerca@prueba.local', JSON.stringify(r));
  comprobar('y nada más: ni documento, ni acumulado, ni mínimo', !('docNumber' in r) && !('accumulated' in r) && !('paymentThreshold' in r) && !('message' in r),
    Object.keys(r).join(','));
  const editado = await filaDe(cerca.id);
  comprobar('el listado lo refleja', editado?.name === 'Cerca Editado' && editado?.status === 'Inactivo' && editado?.banco === 'Davivienda'
    && editado?.tipoCuenta === 'Ahorros' && editado?.numeroCuenta === '0012345678', JSON.stringify(editado));

  const vaciado = await editar(tokA, cerca.id, { phone: '', email: '', type: '', banco: '', tipoCuenta: '', numeroCuenta: '' });
  const v = vaciado.json?.data || {};
  comprobar('vaciar los opcionales: 200 y vuelven en null', vaciado.status === 200 && v.phone === null && v.email === null && v.type === null
    && v.banco === null && v.tipoCuenta === null && v.numeroCuenta === null, `HTTP ${vaciado.status} ${JSON.stringify(v)}`);
  const sinOpcionales = await filaDe(cerca.id);
  comprobar('y quedan borrados', !sinOpcionales?.phone && !sinOpcionales?.email && !sinOpcionales?.type && sinOpcionales?.banco === null
    && sinOpcionales?.numeroCuenta === null && sinOpcionales?.name === 'Cerca Editado', JSON.stringify(sinOpcionales));

  const cuentaMala = await editar(tokA, cerca.id, { numeroCuenta: '12-34' });
  comprobar('número de cuenta con guiones: 422 con el campo', cuentaMala.status === 422
    && cuentaMala.json?.error?.details?.some(d => d.field === 'numeroCuenta'), `HTTP ${cuentaMala.status}`);
  const cuentaLarga = await editar(tokA, cerca.id, { numeroCuenta: '1'.repeat(21) });
  comprobar('número de cuenta de 21 dígitos: 422', cuentaLarga.status === 422, `HTTP ${cuentaLarga.status}`);

  const docAjeno = await editar(tokA, cerca.id, { name: 'No Debe Quedar', docTypeId: 1, docNumber: '941000001' });
  comprobar('el documento de otra persona: 400 con el campo', docAjeno.status === 400
    && docAjeno.json?.error?.details?.some(d => d.field === 'docNumber'), `HTTP ${docAjeno.status}`);
  const trasRechazo = await filaDe(cerca.id);
  comprobar('y no cambia nada, tampoco el nombre', trasRechazo?.name === 'Cerca Editado' && trasRechazo?.docNumber === '941000002', JSON.stringify(trasRechazo));

  comprobar('B no edita al comisionista de A: 404', (await editar(tokB, cerca.id, { name: 'Intruso' })).status === 404);
}

ejecutar('Listado de comisionistas por la API', PREFIJO, main);
