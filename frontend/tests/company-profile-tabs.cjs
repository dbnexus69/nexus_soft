/**
 * Mi empresa (2026-11-27): los colores se editan en la pestaña Voucher (y sus errores llevan ahí), las cláusulas se
 * pliegan por título (una nueva se abre sola, la abierta sigue a su cláusula al moverla o al quitar otra, una sin
 * título o texto dice «Incompleta») y los avisos llevan la unidad al lado, con la etiqueta conectada al campo.
 * jsdom, sin aplicación, navegador, servidor ni BD.
 * Los nodos se comparan con `assert.ok(a === b, …)`: `assert.equal` describe el árbol entero al fallar.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const { JSDOM } = require('jsdom');

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Node: dom.window.Node, IS_REACT_ACT_ENVIRONMENT: true });
globalThis.requestAnimationFrame = cb => setTimeout(cb, 0);
globalThis.cancelAnimationFrame = id => clearTimeout(id);

const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');

for (const extension of ['.ts', '.tsx']) {
  require.extensions[extension] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText, file);
}

const { VoucherTab } = require('../src/components/companyProfile/VoucherTab.tsx');
const { NoticesTab } = require('../src/components/companyProfile/NoticesTab.tsx');
const { TAB_OF_FIELD } = require('../src/components/companyProfile/profileForm.ts');

const profile = { nombre: 'Nexus Casa', logoUrl: null, voucherEncabezadoImagenUrl: null, voucherPieImagenUrl: null, defaultTermTitles: ['Reservas'] };
const initialForm = {
  nombreComercial: 'Nexus Casa', nit: '', direccion: '', telefono: '', emailContacto: '', sitioWeb: '', voucherPie: '',
  colores: { primario: '#2b2d42', acento: '#0f7b8a', realce: '#c2410c' },
  terminos: [{ titulo: 'Reservas', texto: 'Texto 1' }, { titulo: 'Cancelaciones', texto: 'Texto 2' }],
  imageHasCompanyData: false, checkinNoticeHours: '48', creditNoticeDays: '3',
};

let form;
function Harness({ Tab, errors = {} }) {
  const [state, setState] = React.useState(initialForm);
  form = state;
  const set = (field, value) => setState(f => ({ ...f, [field]: value }));
  return React.createElement(Tab, {
    profile, form: state, errors, set, uploading: null, removing: null, onUpload() {}, onRemove() {},
    pdfUrl: null, pdfStale: false, generatingPdf: false, onGeneratePdf() {},
  });
}

function mount(Tab, errors) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(React.createElement(Harness, { Tab, errors })));
  return { container, unmount: () => { act(() => root.unmount()); container.remove(); } };
}
function type(input, value) {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}
const click = el => act(() => { el.click(); });
const button = (scope, name) => [...scope.querySelectorAll('button')].find(b => (b.getAttribute('aria-label') || b.textContent.trim()) === name);
const rows = c => [...c.querySelectorAll('button[aria-expanded]')];
const openTitles = c => rows(c).filter(b => b.getAttribute('aria-expanded') === 'true').map(b => b.textContent);

// Los colores, en la pestaña Voucher; sus errores llevan a ella.
let view = mount(VoucherTab, { colorPrimario: 'El color principal no es válido' });
let c = view.container;
assert.ok(c.querySelector('input[aria-label="Código del color principal"]'), 'Los colores se editan en la pestaña Voucher');
assert.ok(c.textContent.includes('El color principal no es válido'), 'El error de un color se muestra junto a los colores');
assert.ok(['colorPrimario', 'colorAcento', 'colorRealce'].every(f => TAB_OF_FIELD[f] === 'voucher'), 'Un error de color lleva a la pestaña Voucher');
type(c.querySelector('input[aria-label="Código del color acento"]'), '#123456');
assert.ok(form.colores.acento === '#123456', 'Cambiar un color lo guarda en el formulario');
assert.ok(c.textContent.includes('2550 × 450 px') && c.textContent.includes('2550 × 250 px'), 'Las medidas recomendadas van en los botones de imagen');

// Las cláusulas, plegadas por título; se abre una a la vez.
assert.ok(rows(c).length === 2 && openTitles(c).length === 0 && !c.querySelector('textarea'), 'Las cláusulas empiezan plegadas');
assert.ok(c.textContent.includes('2 de 15'), 'Dice cuántas hay de las 15 posibles');
click(rows(c)[0]);
assert.ok(openTitles(c).length === 1 && openTitles(c)[0].includes('Reservas') && c.querySelector('textarea').value === 'Texto 1', 'Pulsar un título la despliega');

// La abierta sigue a su cláusula al moverla.
click(button(c, 'Bajar la cláusula 1'));
assert.ok(form.terminos[1].titulo === 'Reservas' && openTitles(c).length === 1 && openTitles(c)[0].includes('2.') && openTitles(c)[0].includes('Reservas'),
  'Al bajarla, sigue abierta en su nuevo lugar');

// Añadir una la abre, vacía y marcada como incompleta.
click(button(c, 'Añadir cláusula'));
assert.ok(form.terminos.length === 3 && openTitles(c).length === 1 && openTitles(c)[0].includes('Sin título') && openTitles(c)[0].includes('Incompleta'),
  'Una cláusula nueva se abre sola y dice que está incompleta');

// Quitar una anterior deja abierta la misma cláusula.
click(rows(c)[1]);
click(rows(c)[1]);
assert.ok(openTitles(c).length === 0, 'Pulsar el título abierto la pliega');
click(rows(c)[2]);
type(c.querySelector('input[maxlength="80"]'), 'Equipaje');
click(rows(c)[0]);
click(button(c, 'Quitar la cláusula 1'));
assert.ok(form.terminos.length === 2 && form.terminos.every(t => t.titulo !== 'Cancelaciones') && openTitles(c).length === 0,
  'Quitar la abierta no deja otra abierta');
click(rows(c)[1]);
click(button(c, 'Subir la cláusula 2'));
assert.ok(openTitles(c)[0].includes('1.') && openTitles(c)[0].includes('Equipaje'), 'Al subirla, sigue abierta en su nuevo lugar');
view.unmount();

// Avisos: la unidad al lado, la etiqueta conectada y el error anunciado.
view = mount(NoticesTab, { checkinNoticeHours: 'Entre 1 y 168 horas' });
c = view.container;
const label = [...c.querySelectorAll('label')].find(l => l.textContent === 'Check-in pendiente');
const input = document.getElementById(label.htmlFor);
assert.ok(input && input.value === '48', 'La etiqueta «Check-in pendiente» está conectada a su campo');
const described = input.getAttribute('aria-describedby').split(' ').map(id => document.getElementById(id).textContent);
assert.ok(described.includes('horas antes del vuelo') && described.includes('Entre 1 y 168 horas'), 'La unidad y el error se anuncian con el campo');
type(input, '72');
assert.ok(form.checkinNoticeHours === '72', 'Cambiar las horas las guarda en el formulario');
view.unmount();

(async () => {
  const frame = () => act(async () => { await new Promise(r => setTimeout(r, 0)); });

  // El realce se ve en la vista previa: el estado de la venta, como en el PDF.
  view = mount(VoucherTab);
  c = view.container;
  type(c.querySelector('input[aria-label="Código del color realce"]'), '#aa0000');
  const sample = c.querySelector('figure');
  const status = [...sample.querySelectorAll('span')].find(el => el.textContent === 'PAGADO');
  assert.ok(sample.style.getPropertyValue('--voucher-highlight') === '#aa0000' && status && status.className.includes('--voucher-highlight'),
    'La vista previa pinta el estado de la venta con el realce, y cambia con él');

  // Mover una cláusula deja el foco en el mismo botón en su nuevo lugar, o en el otro si ese quedó desactivado.
  click(rows(c)[0]);
  const down = button(c, 'Bajar la cláusula 1');
  down.focus();
  click(down);
  await frame();
  assert.ok(document.activeElement?.getAttribute('aria-label') === 'Subir la cláusula 2',
    `Al bajarla al final, el foco pasa a «Subir» en su nuevo lugar: ${document.activeElement?.getAttribute('aria-label') || document.activeElement?.tagName}`);
  click(document.activeElement);
  await frame();
  assert.ok(document.activeElement?.getAttribute('aria-label') === 'Bajar la cláusula 1',
    `Al subirla al principio, el foco pasa a «Bajar»: ${document.activeElement?.getAttribute('aria-label') || document.activeElement?.tagName}`);
  click(button(c, 'Añadir cláusula'));
  click(rows(c)[0]);
  const down2 = button(c, 'Bajar la cláusula 1');
  down2.focus();
  click(down2);
  await frame();
  assert.ok(document.activeElement?.getAttribute('aria-label') === 'Bajar la cláusula 2', 'En medio de la lista, el foco sigue en el mismo botón');
  view.unmount();

  console.log('Mi empresa: colores en Voucher, realce en la vista previa, cláusulas plegables con el foco al moverlas y avisos con su unidad, correcto.');
})().catch(err => { console.error(err); process.exit(1); });
