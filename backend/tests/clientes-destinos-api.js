/**
 * Destinos de preferencia del cliente (spec 017) contra la base real. `pnpm test:clientes-destinos`
 *
 * Solo lo que depende de PostgreSQL: que la comparación sin mayúsculas (`mode: 'insensitive'`) una de verdad las
 * escrituras de la agencia al guardar, al filtrar y al sugerir. Las reglas (tope, largo, orden, reciente, el
 * `where` del filtro, el alcance del asesor) se prueban sin BD en `client-destinations.js`.
 */
const { admin, comprobar, pedir, entrar, levantarServidor, montarAgencia, ejecutar } = require('./montaje');

const PREFIJO = 'prueba-destinos-';

ejecutar('Destinos de preferencia del cliente', PREFIJO, async () => {
  const A = await montarAgencia(PREFIJO, 'a');
  await levantarServidor();
  const token = await entrar(A.correo);
  const crear = (doc, destinations) => pedir('POST', '/clients', token, {
    firstName: 'Cliente', lastName: 'Destinos', docType: 'CC', docNumber: doc, destinations,
  });
  const total = async (query) => (await pedir('GET', `/clients?${query}`, token)).json?.meta?.total;

  const c1 = await crear('920000001', ['Medellín', 'Madrid']);
  comprobar('alta con destinos: 201', c1.status === 201, `HTTP ${c1.status}`);
  const c2 = await crear('920000002', ['mADRID']);
  comprobar('otra escritura de un destino que la agencia ya tiene toma la existente',
    c2.json?.data?.recentDestination === 'Madrid', c2.json?.data?.recentDestination);

  comprobar('el filtro no distingue mayúsculas: "MADR" encuentra 2', (await total('destination=MADR')) === 2);
  comprobar('con anteriores: "medell" encuentra 1', (await total('destination=medell&destinationAll=true')) === 1);
  const sug = await pedir('GET', '/clients/destinations?search=madr', token);
  comprobar('la sugerencia sale una sola vez', JSON.stringify(sug.json?.data) === '["Madrid"]', JSON.stringify(sug.json?.data));

  const madrid = await admin.cliente_destinos.groupBy({ by: ['destino'], where: { empresa_id: A.id, destino: { equals: 'madrid', mode: 'insensitive' } } });
  comprobar('en la base, "Madrid" escrito de una sola forma', madrid.length === 1, JSON.stringify(madrid));
});
