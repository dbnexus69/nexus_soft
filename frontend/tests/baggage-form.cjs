/**
 * El formulario de una política de equipaje (spec 067): estado por pieza, «No incluido» sin detalle, vista
 * previa del nombre, aviso de repetido, política anterior sin estado y errores por campo.
 * jsdom con el componente real, sin aplicación, navegador ni BD. Nodos con `assert.ok(a === b)`, nunca
 * `assert.equal`: al fallar describe el árbol de jsdom entero.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const { JSDOM } = require('jsdom');

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Node: dom.window.Node, IS_REACT_ACT_ENVIRONMENT: true });

const React = require('react');
const { act, useState } = React;
const { createRoot } = require('react-dom/client');

for (const extension of ['.ts', '.tsx']) {
  require.extensions[extension] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText, file);
}

const { BaggageForm, describeAllowance, findDuplicateBaggagePlan, baggagePlanName } = require('../src/components/config/BaggageForm.tsx');

const config = {
  airlines: [{ id: 1, name: 'Avianca' }, { id: 2, name: 'LATAM' }],
  baggage: [{ id: 9, airlineId: 1, airlineName: 'Avianca', fareType: 'Classic' }],
};

// Funciones puras.
assert.equal(describeAllowance('included', ' 10 kg '), 'Incluido · 10 kg');
assert.equal(describeAllowance('not_included', null), 'No incluido');
assert.equal(describeAllowance(null, 'Incluido 23kg'), 'Incluido 23kg', 'Una política anterior se ve con su texto');
assert.equal(describeAllowance(null, ''), '');
assert.equal(baggagePlanName('Avianca', ' Light '), 'Avianca - Light');
assert.equal(findDuplicateBaggagePlan({ airlineId: '1', fareType: ' classic ' }, config.baggage), 'Classic', 'Sin distinguir mayúsculas ni espacios');
assert.equal(findDuplicateBaggagePlan({ airlineId: 2, fareType: 'Classic' }, config.baggage), null, 'Otra aerolínea no es repetido');
assert.equal(findDuplicateBaggagePlan({ airlineId: 1, fareType: 'Classic' }, config.baggage, 9), null, 'No se compara consigo mismo al editar');

let state;
let errorsState;
function Harness({ initial, initialErrors }) {
  const [formData, setFormData] = useState(initial);
  const [errors, setErrors] = useState(initialErrors || {});
  state = formData;
  errorsState = errors;
  return React.createElement(BaggageForm, { formData, setFormData, errors, setErrors, data: { config } });
}

const container = document.createElement('div');
document.body.appendChild(container);
const root = createRoot(container);
const render = (initial, initialErrors) => act(() => root.render(React.createElement(Harness, { initial, initialErrors, key: Math.random() })));
const byLabel = label => document.querySelector(`[aria-label="${label}"]`);
const radio = (group, text) => [...byLabel(group).querySelectorAll('[role="radio"]')].find(b => b.textContent === text);
const type = (input, value) => act(() => {
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value);
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
});

// Alta: las tres piezas obligatorias, ninguna marcada.
render({});
assert.ok(byLabel('Equipaje de mano: ¿va incluido?') !== null, 'Hay un selector por pieza');
assert.ok(document.querySelectorAll('[role="radio"][aria-checked="true"]').length === 0, 'Al crear no hay ninguna marcada');
assert.ok(document.body.textContent.includes('Equipaje en bodega*'), 'Al crear, cada pieza lleva la marca de obligatorio');

// Elegir un estado y escribir el detalle.
act(() => radio('Equipaje de mano: ¿va incluido?', 'Incluido').click());
assert.equal(state.carryOnStatus, 'included');
assert.ok(radio('Equipaje de mano: ¿va incluido?', 'Incluido').getAttribute('aria-checked') === 'true', 'La opción elegida queda marcada');
type(byLabel('Equipaje de mano: peso y medidas'), '10 kg');
assert.equal(state.carryOn, '10 kg');

// «No incluido» vacía y bloquea el detalle.
act(() => radio('Equipaje de mano: ¿va incluido?', 'No incluido').click());
assert.equal(state.carryOnStatus, 'not_included');
assert.equal(state.carryOn, '', 'Se vacía el detalle de lo que no va incluido');
assert.ok(byLabel('Equipaje de mano: peso y medidas').disabled === true, 'El detalle queda bloqueado');
act(() => radio('Equipaje de mano: ¿va incluido?', 'Con costo').click());
assert.ok(byLabel('Equipaje de mano: peso y medidas').disabled === false, 'Con costo se vuelve a poder escribir');

// Vista previa y repetido.
render({ airlineId: 1, airlineName: 'Avianca', fareType: 'classic' });
assert.ok(document.body.textContent.includes('Se verá como Avianca - classic'), 'Vista previa del nombre');
assert.ok(document.body.textContent.includes('Esa aerolínea ya tiene un plan con esta tarifa'), 'Aviso de repetido antes de guardar');
render({ id: 9, airlineId: 1, airlineName: 'Avianca', fareType: 'Classic' });
assert.ok(!document.body.textContent.includes('ya tiene un plan'), 'El que se edita no es repetido de sí mismo');

// Política anterior a la spec: sin estado, con su texto, sin marca de obligatorio.
render({ id: 9, airlineId: 1, airlineName: 'Avianca', fareType: 'Classic', checkedBag: 'Incluido 23kg', checkedBagStatus: null });
assert.ok(document.querySelectorAll('[role="radio"][aria-checked="true"]').length === 0, 'Una política anterior se abre sin estado');
assert.equal(byLabel('Equipaje en bodega: peso y medidas').value, 'Incluido 23kg', 'Conserva su texto en el detalle');
assert.ok(!document.body.textContent.includes('Equipaje en bodega*'), 'Al editar no se marca como obligatorio');

// Errores del servidor en su campo, y se limpian al corregir.
render({}, { checkedBagStatus: 'Elige si va incluido, con costo o no incluido', airlineId: 'Elige la aerolínea de la lista' });
assert.ok(document.body.textContent.includes('Elige si va incluido, con costo o no incluido'), 'El error del estado sale bajo su pieza');
const bodegaGroup = byLabel('Equipaje en bodega: ¿va incluido?');
const bodegaError = document.getElementById(bodegaGroup.getAttribute('aria-describedby'));
assert.ok(bodegaGroup.getAttribute('aria-invalid') === 'true', 'El selector con error se marca como inválido');
assert.ok(bodegaError !== null && bodegaError.textContent.includes('Elige si va incluido'), 'El selector apunta a su mensaje de error');
render({}, { carryOn: 'Hasta 120 caracteres' });
const manoInput = byLabel('Equipaje de mano: peso y medidas');
assert.ok(manoInput.getAttribute('aria-invalid') === 'true', 'El detalle con error se marca como inválido');
assert.ok(document.getElementById(manoInput.getAttribute('aria-describedby'))?.textContent === 'Hasta 120 caracteres', 'El detalle apunta a su mensaje de error');
render({}, { checkedBagStatus: 'Elige si va incluido, con costo o no incluido', airlineId: 'Elige la aerolínea de la lista' });
assert.ok(document.querySelector('[role="combobox"]').className.includes('border-red-500'), 'La aerolínea se marca en rojo');
act(() => radio('Equipaje en bodega: ¿va incluido?', 'Incluido').click());
assert.equal(errorsState.checkedBagStatus, '', 'Elegir el estado limpia su error');

act(() => root.unmount());
console.log('Formulario de política de equipaje: estado por pieza, detalle, repetido, política anterior y errores, correcto.');
