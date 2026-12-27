/**
 * La zona que abre el calendario de `DatePicker` y `DateTimePicker` (`usePopoverAnchor`): un solo observador del DOM
 * para todos los campos, que se suelta al desmontar el último, y que vuelve a medir la zona cuando la página cambia
 * sin `resize` ni `scroll` (un tramo que se agrega, un aviso que aparece). jsdom con los componentes reales, sin
 * aplicación, navegador, servidor ni BD. Los nodos se comparan con `assert.ok(a === b, …)`.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const { JSDOM } = require('jsdom');

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
// Cuántos observadores se crean y cuántos siguen conectados: lo que se mide aquí.
let created = 0;
let connected = 0;
class CountingObserver extends dom.window.MutationObserver {
  constructor(cb) { super(cb); created++; }
  observe(...args) { connected++; return super.observe(...args); }
  disconnect() { connected--; return super.disconnect(); }
}
Object.assign(globalThis, {
  window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Node: dom.window.Node,
  getComputedStyle: dom.window.getComputedStyle, IS_REACT_ACT_ENVIRONMENT: true, MutationObserver: CountingObserver,
});
// La posición de cada campo en la ventana, que la prueba mueve a mano (jsdom no calcula layout).
let fieldTop = 100;
let reads = 0;
dom.window.HTMLElement.prototype.getBoundingClientRect = function () {
  reads++;
  return { top: fieldTop, bottom: fieldTop + 40, left: 0, right: 200, width: 200, height: 40, x: 0, y: fieldTop };
};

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

const calendarZones = () => [...document.body.children].filter(el => el.style?.position === 'fixed');
const wait = (ms) => act(async () => { await new Promise(resolve => setTimeout(resolve, ms)); });

(async () => {
  const fields = [
    mount(React.createElement(DatePicker, { value: '', onChange() {}, fieldName: 'A' })),
    mount(React.createElement(DatePicker, { value: '', onChange() {}, fieldName: 'B', popoverDirection: 'down' })),
    mount(React.createElement(DateTimePicker, { date: '', time: '', onChange() {}, fieldName: 'C' })),
  ];
  assert.equal(created, 1, 'tres calendarios comparten un solo MutationObserver');
  assert.equal(connected, 1, 'y está conectado una sola vez');
  assert.equal(calendarZones().length, 3, 'cada calendario pinta su zona');
  assert.ok(calendarZones().every(z => z.style.top === '104px'), 'la zona queda centrada en el campo (100 + (40 - 32) / 2)');

  // El campo baja 50px sin resize ni scroll: entra un aviso en la página.
  fieldTop = 150;
  await act(async () => { document.body.appendChild(document.createElement('p')); });
  await wait(40);
  assert.ok(calendarZones().every(z => z.style.top === '154px'), 'un cambio del DOM vuelve a medir todas las zonas');

  // Un cambio de la página es UNA pasada (una lectura por campo) y la medición converge: no se realimenta.
  reads = 0;
  await act(async () => { document.body.appendChild(document.createElement('p')); });
  await wait(120);
  assert.equal(reads, 3, `un cambio del DOM es una sola pasada de medición, sin bucle (lecturas: ${reads})`);

  // Una modal tapa el campo: su zona (que vive por encima de todo) desaparece y no roba el clic; al cerrarla, vuelve.
  const modal = document.createElement('div');
  document.elementsFromPoint = () => [calendarZones()[0], modal].filter(Boolean);
  await act(async () => { document.body.appendChild(modal); });
  await wait(40);
  assert.equal(calendarZones().length, 0, 'con el campo tapado por una modal no queda zona activa encima');
  document.elementsFromPoint = () => [fields[0].container.querySelector('input')];
  await act(async () => { modal.remove(); });
  await wait(40);
  assert.ok(calendarZones().length >= 1, 'sin la modal, la zona del campo vuelve');
  delete document.elementsFromPoint;

  fields.forEach(f => f.unmount());
  assert.equal(connected, 0, 'al desmontar el último calendario el observador se desconecta');
  console.log('Calendarios: un observador compartido que vuelve a medir las zonas al cambiar la página, las quita si una modal tapa el campo y se suelta al final, correcto.');
})().catch(err => { console.error(err); process.exit(1); });
