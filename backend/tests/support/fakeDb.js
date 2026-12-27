/**
 * Base de mentira para las suites sin BD. Requerirlo sustituye `src/config/db` (el cliente de Prisma y
 * `transaccion`) antes de cargar cualquier servicio, así que hay que requerirlo PRIMERO.
 *
 * Cada consulta se anota en `log` (con `tx:` delante si va dentro de una transacción) y la contesta el
 * manejador del caso, puesto con `reset({...})`:
 * - `'<modelo>.<método>'(args)` para la API de objetos (`'clientes.findUnique'`, `'ventas.update'`...);
 * - `raw(sql, params)` para `$queryRaw`/`$queryRawUnsafe`/`$executeRaw*` (el SQL con `?` en los valores);
 * - `typed(nombre, params)` para `$queryRawTyped` (el nombre del archivo de `prisma/sql`).
 * Sin manejador, `findMany`/`groupBy` devuelven `[]`, `count` 0, `create`/`update`/`upsert` lo escrito con `id`
 * y lo demás `null`. Lo que prueba es la lógica de JS (reglas, orden, transacción); lo que hace la base (RLS,
 * funciones SQL, disparadores, concurrencia real) no: eso sigue en las suites con BD.
 */
const assert = require('node:assert/strict');
const path = require('node:path');

const log = [];
const rawCalls = [];
let handlers = {};
let nextId = 1000;

// El texto de un `$queryRaw`, con `?` en los valores y el SQL de los fragmentos `Prisma.sql`.
const esFragmento = (v) => v && typeof v === 'object' && 'strings' in v && 'values' in v;
const textoDe = (strings, values) => strings.reduce((acc, s, i) => {
  if (i >= values.length) return acc + s;
  const v = values[i];
  return acc + s + (esFragmento(v) ? v.sql : '?');
}, '');
const valoresDe = (values) => values.flatMap(v => (esFragmento(v) ? v.values : [v]));

function porDefecto(metodo, args) {
  if (metodo === 'findMany' || metodo === 'groupBy') return [];
  if (metodo === 'count') return 0;
  if (metodo === 'createMany' || metodo === 'updateMany' || metodo === 'deleteMany') return { count: 0 };
  if (metodo === 'create' || metodo === 'upsert') return { id: nextId++, ...(args?.data || args?.create || {}) };
  if (metodo === 'update') return { ...(args?.where || {}), ...(args?.data || {}) };
  if (metodo === 'aggregate') return { _sum: {}, _count: { _all: 0 } };
  return null;
}

function cliente(prefijo) {
  const raw = async (texto, params) => {
    const sql = texto.replace(/\s+/g, ' ').trim();
    log.push(`${prefijo}raw: ${sql}`);
    rawCalls.push({ sql, params, tx: Boolean(prefijo) });
    return handlers.raw ? handlers.raw(sql, params) : [];
  };
  return new Proxy({}, {
    get(_, prop) {
      if (prop === '$queryRaw' || prop === '$executeRaw') return (strings, ...values) => raw(textoDe(strings, values), valoresDe(values));
      if (prop === '$queryRawUnsafe' || prop === '$executeRawUnsafe') return (texto, ...params) => raw(texto, params);
      if (prop === '$queryRawTyped') {
        return async (consulta) => {
          const nombre = consulta?.sql ? 'sql' : (consulta?.name || consulta?.constructor?.name || 'typed');
          log.push(`${prefijo}typed: ${nombre}`);
          return handlers.typed ? handlers.typed(nombre, consulta?.values || consulta?.args || [], consulta) : [];
        };
      }
      if (prop === 'transaccion') return transaccion;
      if (prop === '$transaction') return () => { throw new Error('Este proyecto usa transaccion(fn), no $transaction'); };
      if (typeof prop !== 'string' || prop.startsWith('$') || prop === 'then') return undefined;
      return new Proxy({}, {
        get(__, metodo) {
          return async (args) => {
            const clave = `${prop}.${String(metodo)}`;
            log.push(`${prefijo}${clave}`);
            if (handlers[clave]) return handlers[clave](args, prefijo === 'tx:');
            return porDefecto(String(metodo), args);
          };
        },
      });
    },
  });
}

const db = cliente('');
const tx = cliente('tx:');
async function transaccion(fn) {
  log.push('BEGIN');
  const r = await fn(tx);
  log.push('COMMIT');
  return r;
}
const dbModule = new Proxy(db, { get: (t, p) => (p === 'transaccion' ? transaccion : t[p]) });
require.cache[require.resolve('../../src/config/db')] = {
  id: 'db', filename: path.resolve(__dirname, '../../src/config/db.js'), loaded: true, exports: dbModule,
};

/** Empieza un caso: vacía lo anotado y pone sus manejadores. */
const reset = (h = {}) => { log.length = 0; rawCalls.length = 0; handlers = h; };
/** Un valor distinto en cada llamada (el último se repite). */
const porLlamada = (...valores) => { let i = 0; return () => valores[Math.min(i++, valores.length - 1)]; };
/** La llamada falla con ese código HTTP (y, si se da, un texto en el mensaje). */
const falla = async (fn, status, texto, mensaje) => {
  await assert.rejects(fn, (e) => e.statusCode === status && (!texto || e.message.includes(texto)), mensaje);
};
const indice = (patron) => log.findIndex(l => (patron instanceof RegExp ? patron.test(l) : l === patron));
/** Las consultas aparecen en ese orden. */
const enOrden = (patrones, mensaje) => {
  const pos = patrones.map(indice);
  assert.ok(pos.every(p => p >= 0), `${mensaje}: falta alguno de ${patrones.join(' | ')}\n${log.join('\n')}`);
  assert.ok(pos.every((p, i) => i === 0 || p > pos[i - 1]), `${mensaje}: fuera de orden\n${log.join('\n')}`);
};
/** Ninguna consulta casa con el patrón. */
const nada = (patron, mensaje) => assert.equal(indice(patron), -1, `${mensaje}\n${log.join('\n')}`);
/** Los argumentos de la última llamada a `<modelo>.<método>`, si se guardaron con `captura`. */
const captura = (destino, clave, respuesta) => (args) => { destino[clave] = args; return typeof respuesta === 'function' ? respuesta(args) : respuesta; };

module.exports = { db, tx, transaccion, log, rawCalls, reset, porLlamada, falla, indice, enOrden, nada, captura };
