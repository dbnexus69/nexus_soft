/** `useQuotes` con una API simulada en jsdom (spec 051): respuestas tardías y filtros al recargar. Sin servidor ni BD. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { JSDOM } = require('jsdom');

const dom = new JSDOM('<!doctype html><html><body></body></html>');
Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });

const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');

for (const extension of ['.ts', '.tsx']) {
  require.extensions[extension] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText, file);
}

// La API simulada: cada listado devuelve una promesa que la prueba resuelve cuando quiere.
const calls = [];
let pendingDelete = null;
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const opens = [];
const fakeApi = {
  listQuotes: params => new Promise(resolve => calls.push({ params, resolve })),
  getQuote: id => new Promise((resolve, reject) => opens.push({ id, resolve, reject })),
  deleteQuote: () => pendingDelete ? pendingDelete.promise : Promise.resolve(),
};
const apiPath = require.resolve(path.resolve(__dirname, '../src/api/quotes.ts'));
require.cache[apiPath] = { id: apiPath, filename: apiPath, loaded: true, exports: fakeApi };
const { useQuotes } = require('../src/hooks/useQuotes.ts');

let hook;
function Harness() { hook = useQuotes(); return null; }
const root = createRoot(document.createElement('div'));
act(() => root.render(React.createElement(Harness)));

const page = (ids, pageNumber = 1) => ({ data: ids.map(id => ({ id })), meta: { page: pageNumber, perPage: 10, total: ids.length, totalPages: 1, hasNext: false, hasPrev: false } });
const ids = () => hook.quotes.map(quote => quote.id);
const settle = async (call, value) => { await act(async () => { call.resolve(value); }); };

(async () => {
  // Dos búsquedas seguidas; la primera responde la última.
  act(() => { hook.fetchQuotes({ page: 1, perPage: 10, search: 'a' }); });
  act(() => { hook.fetchQuotes({ page: 1, perPage: 10, search: 'ab' }); });
  const [first, second] = calls;
  await settle(first, page([1]));
  assert.deepEqual(ids(), [], 'Una respuesta anterior no se pinta');
  assert.equal(hook.loadingQuotes, true, 'Ni apaga la carga de la petición vigente');
  await settle(second, page([2]));
  assert.deepEqual(ids(), [2]);
  assert.equal(hook.loadingQuotes, false);

  // Con filtros activos, borrar recarga con esos filtros y la página actual.
  const filters = { search: '#12', status: 'enviada', expiresFrom: '2026-12-01', expiresTo: '2026-12-31' };
  act(() => { hook.fetchQuotes({ page: 2, perPage: 10, ...filters }); });
  await settle(calls[2], page([12], 2));
  let deleting;
  act(() => { deleting = hook.handleDeleteQuote(12); });
  await act(async () => { await Promise.resolve(); });
  assert.deepEqual(calls[3].params, { ...filters, page: 2, perPage: 10 }, 'La recarga conserva búsqueda, estado y vencimiento');
  await settle(calls[3], page([], 2));
  await act(async () => { await deleting; });

  // Una acción que termina después de cambiar filtros y página recarga con lo vigente, no con lo del inicio.
  pendingDelete = deferred();
  act(() => { hook.fetchQuotes({ page: 2, perPage: 10, ...filters }); });
  await settle(calls[4], page([12], 2));
  let slowDelete;
  act(() => { slowDelete = hook.handleDeleteQuote(12); });
  const newFilters = { search: 'Ana', status: 'borrador' };
  act(() => { hook.fetchQuotes({ page: 1, perPage: 10, ...newFilters }); });
  await settle(calls[5], page([30]));
  await act(async () => { pendingDelete.resolve(); await Promise.resolve(); });
  assert.deepEqual(calls[6].params, { ...newFilters, page: 1, perPage: 10 }, 'La recarga toma la página y los filtros vigentes al terminar');
  await settle(calls[6], page([30]));
  await act(async () => { await slowDelete; });
  pendingDelete = null;

  // Abrir una cotización la pide entera (las fotos llegan firmadas, no como la ruta cruda de la fila);
  // si se abre otra antes de que llegue, la respuesta o el error de la primera dan `null`.
  const openA = hook.openQuote(7);
  const openB = hook.openQuote(8);
  assert.deepEqual(opens.map(o => o.id), [7, 8], 'Abrir pide GET /quotes/:id, no usa la fila del listado');
  opens[1].resolve({ id: 8, lines: [{ detalle: { images: ['https://x.supabase.co/firmada'] } }] });
  opens[0].resolve({ id: 7 });
  assert.equal(await openA, null, 'Una apertura que llega tarde se descarta');
  assert.equal((await openB).lines[0].detalle.images[0], 'https://x.supabase.co/firmada');
  const failedLate = hook.openQuote(9);
  const openC = hook.openQuote(10);
  opens[2].reject(new Error('404'));
  opens[3].resolve({ id: 10 });
  assert.equal(await failedLate, null, 'El error de una apertura anterior no se muestra');
  assert.equal((await openC).id, 10);
  const failing = hook.openQuote(11);
  const error = { response: { data: { error: { message: 'No encontrada' } } } };
  opens[4].reject(error);
  await assert.rejects(failing, e => e === error, 'El error de la apertura vigente llega tal cual');

  act(() => root.unmount());
  console.log('useQuotes: respuestas tardías descartadas, filtros y página vigentes al recargar, apertura con la cotización completa, correctos.');
})().catch(error => { console.error(error.message); process.exit(1); });
