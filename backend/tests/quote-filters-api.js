/**
 * Filtros del listado de cotizaciones por la API real (spec 051). `pnpm test:quote-filters-api`
 *
 * Solo lo que depende de PostgreSQL y de la RLS: que la búsqueda no distinga mayúsculas de verdad, que el
 * vencimiento guardado entre en el rango de su día y que otra agencia no aparezca ni buscando su número o su id.
 * El `where`, la validación y el alcance del asesor se prueban sin BD en `quote-filters.js`.
 */
const { comprobar, pedir, entrar, uniqueDoc, CLAVE, levantarServidor, montarAgencia, ejecutar } = require('./montaje');

const PREFIJO = 'prueba-coti-filtros-';
const hotel = () => ({ hotelData: [{ hotelName: 'Hotel Test', destination: 'Cartagena', supplierCost: 0, ta: 100000 }] });

async function main() {
  console.log('  Montando dos agencias y arrancando el servidor…');
  const A = await montarAgencia(PREFIJO, 'a');
  const B = await montarAgencia(PREFIJO, 'b');
  await levantarServidor();
  const tokA = await entrar(A.correo);
  const tokB = await entrar(B.correo);

  const correoAsesor = `${A.slug}-asesor@prueba.local`;
  const asesor = await pedir('POST', '/users', tokA, { firstName: 'Asesor', lastName: 'Filtros', email: correoAsesor, password: CLAVE, role: 'asesor', ...uniqueDoc() });
  comprobar('el admin de A crea un asesor', asesor.status === 201, `HTTP ${asesor.status}`);
  const tokAsesor = await entrar(correoAsesor);
  const cliente = await pedir('POST', '/clients', tokA, { firstName: 'Valentina', lastName: 'Ríos', docType: 'CC', docNumber: '905100101' });
  comprobar('el admin de A crea un cliente', cliente.status === 201, `HTTP ${cliente.status}`);

  const crear = async (token, cuerpo) => {
    const r = await pedir('POST', '/quotes', token, { ...hotel(), ...cuerpo });
    if (r.status !== 201) throw new Error(`crear cotización: HTTP ${r.status} ${JSON.stringify(r.json?.error)}`);
    return r.json.data;
  };
  const conCliente = await crear(tokA, { name: 'Cartagena plan para 2', clientId: cliente.json.data.id, fechaVencimiento: '2026-12-10' });
  const navidad = await crear(tokA, { name: 'Bogotá fin de año', fechaVencimiento: '2026-12-24' });
  const sinFecha = await crear(tokA, { name: 'Sin vencimiento' });
  const delAsesor = await crear(tokAsesor, { name: 'Cartagena del asesor', fechaVencimiento: '2026-12-10' });
  const deB = await crear(tokB, { name: 'Cartagena de B', fechaVencimiento: '2026-12-10' });

  const listar = async (token, query) => {
    const r = await pedir('GET', `/quotes?${new URLSearchParams({ perPage: '100', ...query })}`, token);
    return { status: r.status, ids: (r.json?.data || []).map(q => q.id).sort((x, y) => x - y), total: r.json?.meta?.total, campo: r.json?.error?.details?.[0]?.field };
  };
  const mismos = (ids, esperadas) => JSON.stringify(ids) === JSON.stringify(esperadas.map(q => q.id).sort((x, y) => x - y));

  // ── 1. Búsqueda
  console.log('\n  Búsqueda');
  let r = await listar(tokA, { search: 'cartagena' });
  comprobar('por nombre de la cotización, sin mayúsculas: las dos de A, no la de B', mismos(r.ids, [conCliente, delAsesor]), JSON.stringify(r.ids));
  comprobar('el total de la paginación coincide con las filas', r.total === r.ids.length, `total ${r.total}`);
  r = await listar(tokA, { search: 'valentina' });
  comprobar('por nombre del cliente', mismos(r.ids, [conCliente]), JSON.stringify(r.ids));
  r = await listar(tokA, { search: `#${navidad.numero}` });
  comprobar('por número visible con #', r.ids.includes(navidad.id) && !r.ids.includes(deB.id), JSON.stringify(r.ids));
  r = await listar(tokA, { search: String(navidad.numero) });
  comprobar('por número visible sin #', r.ids.includes(navidad.id), JSON.stringify(r.ids));
  r = await listar(tokA, { search: String(deB.id) });
  comprobar('el id global de otra agencia no la muestra', !r.ids.includes(deB.id), JSON.stringify(r.ids));

  // ── 2. Vencimiento
  console.log('\n  Vencimiento');
  r = await listar(tokA, { expiresFrom: '2026-12-10', expiresTo: '2026-12-10' });
  comprobar('un solo día, incluido: las que vencen el 10', mismos(r.ids, [conCliente, delAsesor]), JSON.stringify(r.ids));
  r = await listar(tokA, { expiresFrom: '2026-12-11' });
  comprobar('desde el 11: solo la del 24, sin la que no tiene vencimiento', mismos(r.ids, [navidad]), JSON.stringify(r.ids));
  r = await listar(tokA, { expiresTo: '2026-12-24' });
  comprobar('hasta el 24, incluido: las tres con vencimiento', mismos(r.ids, [conCliente, navidad, delAsesor]), JSON.stringify(r.ids));
  comprobar('sin rango aparece la que no tiene vencimiento', (await listar(tokA, {})).ids.includes(sinFecha.id));
  r = await listar(tokA, { search: 'cartagena', expiresFrom: '2026-12-10', expiresTo: '2026-12-10', status: 'borrador' });
  comprobar('búsqueda, vencimiento y estado juntos', mismos(r.ids, [conCliente, delAsesor]) && r.total === 2, JSON.stringify(r.ids));

  // ── 3. Otra agencia
  console.log('\n  Otra agencia');
  r = await listar(tokB, { search: 'cartagena' });
  comprobar('B solo encuentra la suya', mismos(r.ids, [deB]), JSON.stringify(r.ids));
  r = await listar(tokB, { search: `#${conCliente.numero}` });
  comprobar('B buscando el número de una de A no la ve', ![conCliente, navidad, sinFecha, delAsesor].some(q => r.ids.includes(q.id)), JSON.stringify(r.ids));
}

ejecutar('Filtros del listado de cotizaciones', PREFIJO, main);
