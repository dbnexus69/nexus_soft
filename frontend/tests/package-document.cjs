/**
 * El documento de un paquete "Por proveedor" en la vista de solo lectura de una cotización (spec 060,
 * `components/sales/detail/PackageDocument.tsx`): imagen grande que abre el documento, solo el enlace si no es
 * imagen, nada para un paquete "Propio", sin documento o borrado, y un aviso si el documento no se pudo firmar.
 * jsdom con la API simulada, sin aplicación, navegador ni BD.
 * Los nodos se comparan con `assert.ok(a === b, …)`: `assert.equal` describe el árbol entero al fallar.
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

for (const extension of ['.ts', '.tsx']) {
  require.extensions[extension] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText, file);
}

// El catálogo simulado: id de paquete → paquete (o error), id de documento → URL firmada (o error).
const packages = {
  1: { id: 1, origin: 'supplier', document: { id: 10, name: 'folleto.jpg', mimeType: 'image/jpeg' } },
  2: { id: 2, origin: 'supplier', document: { id: 20, name: 'folleto.pdf', mimeType: 'application/pdf' } },
  3: { id: 3, origin: 'own', document: { id: 30, name: 'propio.jpg', mimeType: 'image/jpeg' } },
  4: { id: 4, origin: 'supplier' },
  6: { id: 6, origin: 'supplier', document: { id: 60, name: 'roto.jpg', mimeType: 'image/jpeg' } },
};
const signed = [];
const fakeApi = {
  getConfigItem: async (section, id) => {
    assert.equal(section, 'packages');
    if (!packages[id]) throw { response: { status: 404 } };
    return packages[id];
  },
  getSupplierDocumentUrl: async id => {
    signed.push(id);
    if (id === 60) throw { response: { status: 502 } };
    return { url: `https://x.supabase.co/firmada/${id}`, expiraEn: 300 };
  },
};
const apiPath = path.resolve(__dirname, '../src/api/index.ts');
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  try {
    if (Module._resolveFilename(request, parent, isMain) === apiPath) return fakeApi;
  } catch { /* lo que no se resuelve aquí lo resuelve la carga normal */ }
  return originalLoad.apply(this, arguments);
};

const { PackageDocument } = require('../src/components/sales/detail/PackageDocument.tsx');

async function render(packageId) {
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () => { root.render(React.createElement(PackageDocument, { packageId })); });
  await act(async () => { await new Promise(r => setTimeout(r, 0)); });
  return { container, root };
}

(async () => {
  // Imagen: grande, y tanto la imagen como el enlace abren el documento en otra pestaña.
  let { container, root } = await render(1);
  const img = container.querySelector('img');
  assert.ok(img !== null, 'Un documento imagen se muestra');
  assert.equal(img.getAttribute('src'), 'https://x.supabase.co/firmada/10');
  const links = [...container.querySelectorAll('a')];
  assert.equal(links.length, 2, 'La imagen y el enlace');
  assert.ok(links.every(a => a.getAttribute('href') === 'https://x.supabase.co/firmada/10' && a.target === '_blank'), 'Los dos abren el documento en otra pestaña');
  assert.match(container.textContent, /folleto\.jpg/);
  act(() => root.unmount());

  // PDF: sin imagen, solo el enlace.
  ({ container, root } = await render(2));
  assert.ok(container.querySelector('img') === null, 'Un PDF no se pinta como imagen');
  assert.equal(container.querySelector('a').getAttribute('href'), 'https://x.supabase.co/firmada/20');
  act(() => root.unmount());

  // "Propio", sin documento o borrado del catálogo: nada, y no se firma nada.
  for (const id of [3, 4, 5]) {
    ({ container, root } = await render(id));
    assert.equal(container.innerHTML, '', `El paquete ${id} no muestra nada`);
    act(() => root.unmount());
  }
  assert.deepEqual(signed, [10, 20], 'Solo se firman los documentos de paquetes "Por proveedor"');

  // El documento existe pero no se pudo firmar: se avisa.
  ({ container, root } = await render(6));
  assert.match(container.textContent, /No se pudo cargar el documento del paquete/);
  act(() => root.unmount());

  console.log('PackageDocument: imagen, PDF, paquetes sin nada que mostrar y documento sin firmar, correctos.');
})().catch(error => { console.error(error.message); process.exit(1); });
