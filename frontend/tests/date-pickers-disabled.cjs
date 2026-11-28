/**
 * `DatePicker` y `DateTimePicker` con `disabled` (2026-11-27): bloquean el campo y no dibujan la zona que abre el
 * calendario, que vive en un portal a `document.body`, fuera de cualquier `<fieldset disabled>`. Sin esto, un tramo
 * con check-in al corregir una venta (spec 045) o el formulario de un usuario mientras guarda seguían dejando cambiar
 * la fecha desde el calendario. jsdom con los componentes reales, sin aplicación, navegador, servidor ni BD.
 * Los nodos se comparan con `assert.ok(a === b, …)`: `assert.equal` describe el árbol entero al fallar.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const { JSDOM } = require('jsdom');

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
Object.assign(globalThis, {
  window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Node: dom.window.Node,
  getComputedStyle: dom.window.getComputedStyle, IS_REACT_ACT_ENVIRONMENT: true,
});

const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');

for (const extension of ['.ts', '.tsx']) {
  require.extensions[extension] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText, file);
}

// `TicketForm.tsx` (donde vive `DatePicker`) trae la API y los contextos: se sustituyen por su ruta resuelta.
const src = file => path.resolve(__dirname, '../src', file);
const stubs = {
  [src('api/index.ts')]: {},
  [src('context/DataContext.tsx')]: { useData: () => ({ data: { config: {} } }) },
  [src('context/ToastContext.tsx')]: { useOptionalToast: () => null, useToast: () => ({ success() {}, error() {} }) },
};
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  try {
    const resolved = Module._resolveFilename(request, parent, isMain);
    if (stubs[resolved]) return stubs[resolved];
  } catch { /* lo que no se resuelve aquí lo resuelve la carga normal */ }
  return originalLoad.apply(this, arguments);
};

const { DateTimePicker } = require('../src/components/sales/forms/ticket/DateTimePicker.tsx');
const { DatePicker } = require('../src/components/sales/forms/TicketForm.tsx');

function mount(element) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(element));
  return { container, unmount: () => { act(() => root.unmount()); container.remove(); } };
}

/** Las zonas que abren el calendario: van en un portal, como hijas directas de `body` con posición fija. */
const calendarZones = () => [...document.body.children].filter(el => el.style?.position === 'fixed');

const cases = [
  ['DateTimePicker', disabled => React.createElement(DateTimePicker, { date: '2027-03-01', time: '08:00', onChange() {}, min: '', fieldName: 'Salida', disabled })],
  ['DatePicker', disabled => React.createElement(DatePicker, { value: '2002-11-06', onChange() {}, fieldName: 'Nacimiento', disabled })],
];

for (const [name, render] of cases) {
  let view = mount(render(false));
  assert.ok(calendarZones().length === 1, `${name}: sin \`disabled\`, se dibuja la zona del calendario en un portal`);
  assert.ok(!view.container.querySelector('input').disabled, `${name}: sin \`disabled\`, el campo se puede escribir`);
  view.unmount();

  view = mount(render(true));
  assert.ok(calendarZones().length === 0, `${name}: con \`disabled\`, no hay zona que abra el calendario`);
  assert.ok(view.container.querySelector('input').disabled, `${name}: con \`disabled\`, el campo queda bloqueado`);
  view.unmount();
}

console.log('Calendarios: con `disabled`, DatePicker y DateTimePicker bloquean el campo y no abren el calendario, correcto.');
process.exit(0);
