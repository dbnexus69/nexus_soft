/**
 * Formulario del paquete «Propio» del catálogo (spec 066): números sin `NaN`, quitar un tramo con el teclado,
 * marcas de obligatorio y errores del servidor en su campo. jsdom, sin aplicación, navegador, servidor ni BD.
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

const { OwnPackageForm, toWholeNumber, describeBaggage } = require('../src/components/config/OwnPackageForm.tsx');

const config = {
  airlines: [{ id: 1, name: 'Avianca' }],
  airports: [{ id: 1, abbreviation: 'BOG', name: 'El Dorado' }, { id: 2, abbreviation: 'CUN', name: 'Cancún' }],
  baggage: [{ id: 1, airlineName: 'Avianca', fareType: 'Classic', carryOn: '10 kg', checkedBag: '23 kg' }],
  suppliers: [{ id: 1, name: 'Mayorista' }],
};

let state;
function Harness({ initial, errors }) {
  const [formData, setFormData] = React.useState(initial);
  state = formData;
  return React.createElement(OwnPackageForm, { formData, setFormData, errors, config });
}

function mount(initial, errors = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(React.createElement(Harness, { initial, errors })));
  return { container, unmount: () => { act(() => root.unmount()); container.remove(); } };
}

/** El control de la primera etiqueta con ese texto (sin el asterisco) dentro de `scope`. */
function field(scope, text) {
  const label = [...scope.querySelectorAll('label')].find(l => l.textContent.replace('*', '').trim() === text);
  assert.ok(label, `Hay una etiqueta «${text}»`);
  const control = document.getElementById(label.htmlFor);
  assert.ok(control, `La etiqueta «${text}» está conectada con su campo`);
  return control;
}

/** Escribe como el usuario: React escucha el evento `input` con el valor nativo ya cambiado. */
function type(input, value) {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}

const button = (scope, name) => [...scope.querySelectorAll('button')].find(b => (b.getAttribute('aria-label') || b.textContent.trim()) === name);
const hasNaN = value => (typeof value === 'number' ? Number.isNaN(value)
  : value && typeof value === 'object' ? Object.values(value).some(hasNaN) : false);

// La conversión: solo dígitos, vacío es null.
assert.equal(toWholeNumber(''), null);
assert.equal(toWholeNumber('-'), null);
assert.equal(toWholeNumber('12'), 12);
assert.equal(toWholeNumber('12-'), 12);
assert.equal(toWholeNumber('3,5'), 35, 'Sin decimales: la coma no cuenta');

// El equipaje del detalle se lee del catálogo: el paquete guarda solo el nombre del plan.
assert.equal(describeBaggage('Avianca - Classic', config.baggage), 'Avianca - Classic: 10 kg / 23 kg');
assert.equal(describeBaggage('Avianca - Retirado', config.baggage), 'Avianca - Retirado', 'Un plan que ya no está: solo el nombre');
assert.equal(describeBaggage(undefined, config.baggage), '-');

{
  const { container, unmount } = mount({ origin: 'own' });

  // Obligatorios.
  assert.equal(field(container, 'Nombre').getAttribute('aria-required'), 'true', 'Nombre es obligatorio');
  assert.equal(field(container, 'Destino').getAttribute('aria-required'), 'true', 'Destino es obligatorio');
  assert.equal(field(container, 'Hotel').getAttribute('aria-required'), null, 'Lo opcional no se marca');

  // Enteros: vaciar deja null, nunca NaN; letras o «-» no cambian el valor.
  const nights = field(container, 'Noches');
  assert.notEqual(nights.getAttribute('type'), 'number', 'Noches no es type="number"');
  type(nights, '12');
  assert.equal(state.nights, 12);
  type(nights, '12-');
  assert.equal(state.nights, 12, 'El «-» no cambia el valor');
  type(nights, '12e');
  assert.equal(state.nights, 12, 'Una letra no cambia el valor');
  type(nights, '');
  assert.equal(state.nights, null, 'Vaciar noches deja null');

  for (const [label, read] of [['Cobertura (USD)', s => s.medicalAssistance.amountUsd], ['Días de cobertura', s => s.medicalAssistance.coverageDays]]) {
    const input = field(container, label);
    type(input, '50');
    assert.equal(read(state), 50, `${label} guarda el número`);
    type(input, '');
    assert.equal(read(state), null, `Vaciar ${label} deja null`);
  }

  // Tarifas en pesos con `CurrencyInput`: vacío es null.
  const adult = field(container, 'Tarifa adulto');
  type(adult, '3500000');
  assert.equal(state.rates.adult, 3500000);
  type(adult, '');
  assert.equal(state.rates.adult, null, 'Vaciar la tarifa deja null');
  type(field(container, 'Tarifa menor'), '2800000');
  assert.equal(state.rates.child, 2800000);

  // El plan de equipaje guarda solo su nombre: el servidor no guarda cabina ni bodega.
  const baggage = field(container, 'Plan de equipaje');
  act(() => {
    baggage.value = 'Avianca - Classic';
    baggage.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  assert.deepEqual(state.flight, { baggagePlan: 'Avianca - Classic' }, 'Solo el nombre del plan');

  // Aéreo/Terrestre es un grupo de radios y cambia los rótulos.
  const ground = [...container.querySelectorAll('[role="radio"]')].find(r => r.textContent === 'Terrestre');
  act(() => ground.click());
  assert.equal(state.flight.transportType, 'Terrestre');
  assert.equal(ground.getAttribute('aria-checked'), 'true');
  assert.ok(field(container, 'Empresa de transporte'), 'Con terrestre se pide la empresa de transporte');

  // Tramos: el primero no se quita; los demás tienen un botón con nombre, siempre en el orden del teclado.
  const add = button(container, 'Agregar tramo');
  assert.ok(button(container, 'Quitar tramo 1') === undefined, 'El primer tramo no se quita');
  act(() => add.click());
  assert.equal(state.flight.legs.length, 2, 'El primer «Agregar tramo» añade un segundo tramo');
  act(() => add.click());
  type(field(container.querySelector('[aria-label="Tramo 2"]'), 'Placa / vehículo'), 'ABC10');
  type(field(container.querySelector('[aria-label="Tramo 3"]'), 'Placa / vehículo'), 'ABC20');

  const remove = button(container, 'Quitar tramo 2');
  assert.ok(remove && remove.tagName === 'BUTTON', '«Quitar tramo 2» es un botón con nombre');
  assert.ok(remove.tabIndex >= 0 && !remove.className.includes('opacity-0'), 'Se alcanza y se ve sin el puntero');
  act(() => { remove.focus(); remove.click(); });
  assert.deepEqual(state.flight.legs.map(l => l.flightNumber), ['', 'ABC20'], 'Se quita el tramo 2 y no otro');
  assert.ok(document.activeElement === add, 'El foco pasa a «Agregar tramo»');
  assert.equal(state.flight.flightMode, 'round_trip');

  assert.ok(!hasNaN(state), 'Ningún NaN en el formulario');
  assert.ok(!JSON.stringify(state).includes('NaN'));
  unmount();
}

{
  // Los errores del servidor llegan a su campo (`details[].field` de Zod e `idPorNombre`).
  const errors = {
    'rates.adult': 'No puede ser negativo',
    'rates.child': 'Debe ser un número',
    'flight.airline': 'La aerolínea no existe',
    'accommodation.supplier': 'El proveedor no existe',
  };
  const { container, unmount } = mount({ origin: 'own' }, errors);
  for (const [label, message] of [['Tarifa adulto', errors['rates.adult']], ['Tarifa menor', errors['rates.child']], ['Aerolínea', errors['flight.airline']], ['Proveedor', errors['accommodation.supplier']]]) {
    const control = field(container, label);
    assert.equal(control.getAttribute('aria-invalid'), 'true', `${label} se marca con error`);
    assert.equal(document.getElementById(control.getAttribute('aria-describedby')).textContent, message, `${label} anuncia su error`);
  }
  unmount();
}

console.log('Paquete propio: números sin NaN, tramos con teclado, obligatorios y errores por campo, correcto.');
