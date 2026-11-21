/** Contratos de búsqueda y composición en un DOM simulado (jsdom), sin aplicación, navegador ni BD. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const { JSDOM } = require('jsdom');

// El DOM debe existir antes de cargar react-dom/client.
const dom = new JSDOM('<!doctype html><html><body></body></html>');
Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true });

const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const { renderToStaticMarkup } = require('react-dom/server');

for (const extension of ['.ts', '.tsx']) {
  require.extensions[extension] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText, file);
}
const { ListToolbar } = require('../src/components/ui/ListToolbar.tsx');
const render = props => renderToStaticMarkup(React.createElement(ListToolbar, props));

const search = { value: 'Ana', onChange: () => {}, placeholder: 'Buscar ventas', label: 'Buscar ventas por cliente', maxLength: 100 };
const props = {
  title: 'Lista de ventas',
  search,
  actions: React.createElement('button', { type: 'button' }, 'Nueva venta'),
  filters: React.createElement('select', { 'aria-label': 'Estado' }, React.createElement('option', null, 'Todos los estados')),
};
const html = render(props);
assert.match(html, /<h2[^>]*>Lista de ventas<\/h2>/);
assert(html.indexOf('role="search"') < html.indexOf('Nueva venta'), 'La búsqueda precede a la acción tanto en pantalla como en el orden del teclado');
assert(html.includes('aria-label="Buscar ventas por cliente"'));
assert.match(html, /maxLength="100"|maxlength="100"/);
assert(html.includes('Todos los estados'));
assert(html.includes('value="Ana"'));
assert(!render({ ...props, search: { ...search, value: '' } }).includes('Limpiar búsqueda'));
const noSearch = render({ title: 'Pagos realizados', actions: props.actions });
assert(!noSearch.includes('role="search"'));
assert(noSearch.includes('Nueva venta'));
assert(!render({ title: 'Comisionistas', search }).includes('Nueva venta'));

// Los nodos de jsdom se comparan con `===` dentro de `assert.ok`: si `assert.equal` falla con un nodo, el
// mensaje intenta describir el árbol de jsdom entero y puede agotar la memoria del equipo.

/** Monta la barra con el texto en estado, como la usa cada módulo, y devuelve sus controles reales. */
function mount({ onClear } = {}) {
  const calls = [];
  function Harness() {
    const [value, setValue] = React.useState('Ana');
    const onChange = text => { calls.push(text); setValue(text); };
    return React.createElement(ListToolbar, { title: 'Lista de ventas', search: { ...search, value, onChange, onClear: onClear && (() => { onClear(); setValue(''); }) } });
  }
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(React.createElement(Harness)));
  const input = () => container.querySelector('input[type="search"]');
  const clear = () => container.querySelector('button[aria-label="Limpiar búsqueda"]');
  return { calls, input, clear, unmount: () => act(() => root.unmount()) };
}

function type(input, text) {
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, text);
  act(() => input.dispatchEvent(new window.Event('input', { bubbles: true })));
}

const plain = mount();
type(plain.input(), 'Bea');
assert.deepEqual(plain.calls, ['Bea']);
assert.equal(plain.input().value, 'Bea');
act(() => plain.clear().click());
assert.equal(plain.input().value, '');
assert.ok(document.activeElement === plain.input(), 'Limpiar devuelve el foco a la búsqueda');
assert.ok(plain.clear() === null, 'Sin texto no queda botón de limpiar');
plain.unmount();

let customClear = 0;
const custom = mount({ onClear: () => { customClear += 1; } });
act(() => custom.clear().click());
assert.equal(customClear, 1, 'Ventas puede conservar su limpieza de búsqueda local y remota');
assert.deepEqual(custom.calls, [], 'No llamar dos manejadores cuando el módulo proporciona onClear');
assert.ok(document.activeElement === custom.input(), 'La limpieza propia también devuelve el foco');
custom.unmount();

console.log('ListToolbar: composición, búsqueda, límites, limpieza y foco, correctos.');
