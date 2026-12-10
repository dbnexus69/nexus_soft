/**
 * Cambiar de módulo en `/config/:section` (spec 052) no arrastra una operación abierta al catálogo nuevo.
 * jsdom con la API y los contextos simulados, sin aplicación, navegador ni BD.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const { JSDOM } = require('jsdom');

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Node: dom.window.Node, IS_REACT_ACT_ENVIRONMENT: true });

const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const { MemoryRouter, Routes, Route, useNavigate } = require('react-router-dom');

for (const extension of ['.ts', '.tsx']) {
  require.extensions[extension] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText, file);
}

// La API y los contextos se sustituyen por su ruta resuelta, la importe quien la importe.
const src = file => path.resolve(__dirname, '../src', file);
const deletes = [];
const rows = { cards: [{ id: 7, name: 'Visa' }], paymentMethods: [{ id: 7, name: 'Efectivo' }] };
const stubs = {
  [src('api/config.ts')]: {
    getConfigSection: async section => ({ data: rows[section] ?? [], meta: { page: 1, perPage: 12, total: 1, totalPages: 1 } }),
    getConfigItem: async () => ({}),
    createConfigItem: async () => ({}),
    updateConfigItem: async () => ({}),
    deleteConfigItem: async (section, id) => { deletes.push([section, id]); },
  },
  // El selector de documento del paquete por proveedor (spec 065) importa `api/index.ts`, que arrastra `client.ts`
  // con `import.meta`: sin simularlo, la carga falla antes de la prueba.
  [src('api/index.ts')]: { listSupplierDocuments: async () => [], uploadSupplierDocument: async () => ({}) },
  [src('context/DataContext.tsx')]: {
    useData: () => ({ data: { config: {} }, fetchConfig: async () => {} }),
  },
  [src('context/AuthContext.tsx')]: { useAuth: () => ({ user: { role: 'admin' } }) },
  [src('context/ToastContext.tsx')]: { useToast: () => ({ success: () => {}, error: () => {}, info: () => {} }) },
  [src('context/PermissionsContext.tsx')]: { usePermissions: () => ({ canView: () => true, canCreate: () => true, canEdit: () => true, canDelete: () => true }) },
};
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  try {
    const resolved = Module._resolveFilename(request, parent, isMain);
    if (stubs[resolved]) return stubs[resolved];
  } catch { /* lo que no se resuelve aquí lo resuelve la carga normal */ }
  return originalLoad.apply(this, arguments);
};

const Config = require('../src/pages/Config.tsx').default;

let navigate;
function NavigateHandle() {
  navigate = useNavigate();
  return null;
}

const flush = async () => { for (let i = 0; i < 5; i += 1) await act(async () => { await Promise.resolve(); }); };
const byLabel = label => document.querySelector(`[aria-label="${label}"]`);
const confirmButton = () => [...document.querySelectorAll('button')].find(button => button.textContent.trim() === 'Eliminar');

(async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(React.createElement(MemoryRouter, { initialEntries: ['/config/cards'] },
    React.createElement(NavigateHandle),
    React.createElement(Routes, null, React.createElement(Route, { path: '/config/:section', element: React.createElement(Config) })))));
  await flush();

  // Se pide eliminar la tarjeta 7 y, sin confirmar, se cambia a Formas de pago (submenú o Atrás).
  assert.ok(byLabel('Eliminar Visa') !== null, 'Se pinta el catálogo de tarjetas');
  act(() => byLabel('Eliminar Visa').click());
  assert.ok(confirmButton() !== undefined, 'Se abre la confirmación');
  await act(async () => navigate('/config/payment-methods'));
  await flush();

  assert.ok(byLabel('Eliminar Efectivo') !== null, 'Se pinta el catálogo de formas de pago');
  assert.ok(confirmButton() === undefined, 'La confirmación de la tarjeta no sobrevive al cambio de módulo');
  assert.deepEqual(deletes, [], 'No se borra nada sin una confirmación nueva');

  // Una eliminación pedida en el módulo nuevo va contra ese módulo.
  act(() => byLabel('Eliminar Efectivo').click());
  await act(async () => confirmButton().click());
  await flush();
  assert.deepEqual(deletes, [['paymentMethods', 7]]);

  act(() => root.unmount());
  console.log('Configuración: cambiar de módulo descarta la operación abierta del anterior, correcto.');
})().catch(error => { console.error(error); process.exit(1); });
