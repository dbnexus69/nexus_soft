/**
 * Selector de los colores de marca (2026-11-27): el código se escribe o se pega (con o sin `#`), uno a medias no se
 * aplica y al salir vuelve al último válido diciéndolo, la muestra del sistema sigue funcionando y la muestra del
 * voucher cambia en vivo. jsdom, sin aplicación, navegador, servidor ni BD.
 * Los nodos se comparan con `assert.ok(a === b, …)`: `assert.equal` describe el árbol entero al fallar.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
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

const { BrandColorPicker } = require('../src/components/empresa/BrandColorPicker.tsx');

let colors;
function Harness({ withPreview }) {
  const [value, setValue] = React.useState({ primario: '#2b2d42', acento: '#8d99ae', realce: '#0f7b8a' });
  colors = value;
  return React.createElement(BrandColorPicker, {
    colors: value,
    onChange: (key, v) => setValue(c => ({ ...c, [key]: v })),
    preview: withPreview ? { name: 'Viajes Sol' } : undefined,
  });
}

function mount(withPreview) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(React.createElement(Harness, { withPreview })));
  return { container, unmount: () => { act(() => root.unmount()); container.remove(); } };
}

function type(input, value) {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}
const blur = input => act(() => { input.dispatchEvent(new window.FocusEvent('focusout', { bubbles: true })); });
const code = (c, label) => c.querySelector(`input[aria-label="Código del color ${label}"]`);
// jsdom devuelve los colores de `style` como rgb().
const rgb = hex => `rgb(${[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;

let view = mount(true);
const c = view.container;
assert.ok(c.textContent.includes('banda del encabezado, nombre y títulos') && c.textContent.includes('estado de la venta'),
  'Cada color dice dónde se ve en el voucher');
const band = () => c.querySelector('figure > div');
assert.ok(band().style.backgroundColor === rgb('#2b2d42'), 'La muestra del voucher pinta la banda con el principal');

// Pegar el código sin `#`, como viene de un manual de marca.
type(code(c, 'principal'), 'C2410C');
assert.ok(colors.primario === '#C2410C', `El código sin # se aplica: ${colors.primario}`);
assert.ok(band().style.backgroundColor === rgb('#C2410C'), 'La muestra del voucher cambia en vivo');

// Un código a medias no se aplica y avisa; al salir vuelve al último válido y lo dice.
type(code(c, 'acento'), '#12');
assert.ok(colors.acento === '#8d99ae', 'Un código a medias no cambia el color');
assert.ok(code(c, 'acento').getAttribute('aria-invalid') === 'true' && c.textContent.includes('Escribe un color como #1A2B3C.'),
  'Un código a medias se marca y explica el formato');
blur(code(c, 'acento'));
assert.ok(code(c, 'acento').value === '#8d99ae' && c.textContent.includes('No era un color válido: se dejó #8d99ae.'),
  'Al salir, vuelve al último válido y lo dice');

// El selector del sistema sigue funcionando y actualiza el código escrito.
const swatch = c.querySelector('input[type=color]');
type(swatch, '#0f766e');
assert.ok(colors.primario === '#0f766e' && code(c, 'principal').value === '#0f766e', 'El selector del sistema cambia el color y su código');
view.unmount();

view = mount(false);
assert.ok(!view.container.querySelector('figure'), 'Sin `preview`, no hay muestra del voucher');
view.unmount();

console.log('Colores de marca: código con y sin #, código a medias, vuelta al último válido, selector del sistema y muestra del voucher, correcto.');
