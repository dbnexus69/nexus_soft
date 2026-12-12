/**
 * Editar una agencia en su panel (2026-11-27): «Editar» cambia la ficha por el formulario en el mismo panel, guarda,
 * pinta el error del servidor en su campo, pregunta antes de descartar cambios (también al pulsar otra agencia),
 * bloquea los campos mientras guarda y separa cada edición de la anterior. jsdom con la API simulada, sin aplicación,
 * navegador, servidor ni BD. Los nodos se comparan con `assert.ok(a === b, …)`: `assert.equal` describe el árbol
 * entero al fallar.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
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

// Las agencias de la prueba y una API que deja terminar cada guardado o subida cuando la prueba quiera.
const companies = [
  { id: 1, nombre: 'Viajes Sol', slug: 'viajes-sol', estado: 'activa', limiteUsuarios: 4, nombrePlan: 'Plan Base', precioPlan: 300000, emailRemitente: null, emailNombre: null, logoUrl: null },
  { id: 2, nombre: 'Mundo Tours', slug: 'mundo-tours', estado: 'activa', limiteUsuarios: null, nombrePlan: null, precioPlan: null, emailRemitente: null, emailNombre: null, logoUrl: null },
];
const pending = [];
const deferred = (kind, payload) => new Promise((resolve, reject) => pending.push({ kind, payload, resolve, reject }));
const src = file => path.resolve(__dirname, '../src', file);
const stubs = {
  [src('api/index.ts')]: {
    getCompany: async id => ({ ...companies.find(c => c.id === id), uso: { usuariosActivos: 3, clientes: 10, ventas: 5 } }),
    updateCompany: (id, data) => deferred('save', { id, data }),
    uploadCompanyLogo: id => deferred('logo', { id }),
  },
};
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  try {
    const resolved = Module._resolveFilename(request, parent, isMain);
    if (stubs[resolved]) return stubs[resolved];
  } catch { /* lo que no se resuelve aquí lo resuelve la carga normal */ }
  return originalLoad.apply(this, arguments);
};

const { CompanyPanel } = require('../src/components/companies/CompanyPanel.tsx');
const { useCompanySelection } = require('../src/components/companies/useCompanySelection.ts');

let changes = 0;
const backgroundErrors = [];

// Como `Companies.tsx`: una fila por agencia, `useCompanySelection` y un panel por agencia (`key`).
// Vuelve a pedir la ficha de la agencia abierta, como tras un cambio en el servidor (la pone `Page`).
let reloadCompany = () => {};
function Page() {
  const selection = useCompanySelection();
  const [refreshKey, setRefreshKey] = React.useState(0);
  reloadCompany = () => setRefreshKey(k => k + 1);
  const selected = selection.selected;
  return React.createElement(React.Fragment, null,
    ...companies.map(c => React.createElement('button', { key: `fila-${c.id}`, type: 'button', onClick: () => selection.select(c) }, `fila ${c.nombre}`)),
    selected && React.createElement(CompanyPanel, {
      key: `panel-${selected.id}`, company: selected, refreshKey, isOwn: false, onClose: selection.close,
      onChanged: () => { changes += 1; }, onBackgroundSaveError: m => backgroundErrors.push(m),
      onImpersonate() {}, onSuspend() {}, onReactivate() {}, ...selection.panelProps,
    }));
}

const flush = async () => { for (let i = 0; i < 5; i += 1) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
const button = (scope, name) => [...scope.querySelectorAll('button')].find(b => (b.getAttribute('aria-label') || b.textContent.trim()) === name);
function field(scope, text) {
  const label = [...scope.querySelectorAll('label')].find(l => l.textContent.replace('*', '').trim() === text);
  assert.ok(label, `Hay una etiqueta «${text}»`);
  const control = document.getElementById(label.htmlFor);
  assert.ok(control, `La etiqueta «${text}» está conectada con su campo`);
  return control;
}
function type(input, value) {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
}
const click = async el => { await act(async () => { el.click(); }); await flush(); };
const escape = async el => { await act(async () => { el.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); }); await flush(); };
const heading = c => c.querySelector('h3')?.textContent;
const logoInput2 = () => document.querySelector('input[type=file]');

(async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(React.createElement(Page)));
  await flush();
  const c = container;

  await click(button(c, 'fila Viajes Sol'));
  assert.ok(heading(c) === 'Viajes Sol' && button(c, 'Editar') && button(c, 'Suspender'), 'La ficha se abre con «Editar» y sus acciones');
  await click(button(c, 'Editar'));
  assert.ok(field(c, 'Nombre de la agencia').value === 'Viajes Sol', 'El formulario abre en el mismo panel con los datos de la agencia');
  assert.ok(!button(c, 'Suspender') && !button(c, 'Editar'), 'Editando, la ficha y sus acciones se ocultan');

  // Salir con cambios pregunta; «Seguir editando» conserva lo escrito; Escape sin cambios sale sin preguntar.
  type(field(c, 'Nombre de la agencia'), 'Viajes Sol y Mar');
  await click(button(c, 'Cancelar'));
  assert.ok(c.textContent.includes('Hay cambios sin guardar.'), 'Cancelar con cambios pregunta antes de descartar');
  await click(button(c, 'Seguir editando'));
  assert.ok(field(c, 'Nombre de la agencia').value === 'Viajes Sol y Mar', '«Seguir editando» conserva lo escrito');
  await click(button(c, 'Cancelar'));
  await click(button(c, 'Descartar cambios'));
  assert.ok(button(c, 'Editar') && !c.querySelector('fieldset'), '«Descartar cambios» vuelve a la ficha');
  await click(button(c, 'Editar'));
  await escape(field(c, 'Nombre de la agencia'));
  assert.ok(button(c, 'Editar'), 'Escape sin cambios vuelve a la ficha');

  // La misma fila no toca el modo; otra fila con cambios pregunta, también tras pasar por la X.
  await click(button(c, 'Editar'));
  type(field(c, 'Nombre de la agencia'), 'Viajes Sol y Mar');
  await click(button(c, 'fila Viajes Sol'));
  assert.ok(field(c, 'Nombre de la agencia').value === 'Viajes Sol y Mar' && !c.textContent.includes('Hay cambios sin guardar'),
    'La fila de la agencia abierta conserva lo escrito y no pregunta');
  await click(button(c, 'fila Mundo Tours'));
  assert.ok(c.textContent.includes('Hay cambios sin guardar en Viajes Sol.'), 'Otra agencia con cambios pregunta antes');
  await click(button(c, 'Cerrar la ficha de la agencia'));
  await click(button(c, 'Seguir editando'));
  await click(button(c, 'fila Mundo Tours'));
  assert.ok(c.textContent.includes('Hay cambios sin guardar en Viajes Sol.'), 'Tras la X y «Seguir editando», otra agencia vuelve a preguntar');
  await click(button(c, 'Seguir editando'));

  // Error del servidor en su campo; con él, el formulario sigue abierto.
  await click(button(c, 'Guardar cambios'));
  assert.ok(field(c, 'Nombre de la agencia').matches(':disabled'), 'Mientras guarda, los campos están bloqueados');
  await act(async () => { pending.shift().reject({ response: { data: { error: { message: 'Datos inválidos', details: [{ field: 'nombre', message: 'Ya hay una agencia con ese nombre' }] } } } }); });
  await flush();
  assert.ok(c.textContent.includes('Ya hay una agencia con ese nombre') && button(c, 'Guardar cambios'), 'El error del servidor se pinta junto a su campo');

  // Guardar manda la ficha y vuelve a la ficha.
  type(field(c, 'Límite de usuarios'), '');
  await click(button(c, 'Guardar cambios'));
  const save = pending.shift();
  assert.ok(save.payload.id === 1 && save.payload.data.nombre === 'Viajes Sol y Mar' && save.payload.data.limiteUsuarios === null,
    `Guardar manda el nombre y el límite vacío como sin tope: ${JSON.stringify(save.payload)}`);
  const before = changes;
  await act(async () => { save.resolve({}); });
  await flush();
  assert.ok(button(c, 'Editar') && changes === before + 1, 'Tras guardar, vuelve a la ficha y la lista se relee');

  // Una edición nueva no la cierra ni la contamina el guardado de la anterior; si falla, se avisa aparte.
  await click(button(c, 'Editar'));
  type(field(c, 'Nombre de la agencia'), 'Sol');
  await click(button(c, 'Guardar cambios'));
  await escape(c.querySelector('fieldset'));
  assert.ok(button(c, 'Editar'), 'Escape mientras guarda vuelve a la ficha sin preguntar');
  await click(button(c, 'Editar'));
  assert.ok(!field(c, 'Nombre de la agencia').matches(':disabled'), 'La edición nueva no hereda el «guardando» de la anterior');
  type(field(c, 'Nombre de la agencia'), 'Sol Viajes');
  await act(async () => { pending.shift().reject({ response: { data: { error: { message: 'El servidor no respondió' } } } }); });
  await flush();
  assert.ok(field(c, 'Nombre de la agencia').value === 'Sol Viajes' && !c.textContent.includes('El servidor no respondió'),
    'El fallo del guardado anterior no cierra la edición nueva ni se pinta en ella');
  assert.ok(backgroundErrors.length === 1 && backgroundErrors[0] === 'No se guardaron los cambios de Viajes Sol. El servidor no respondió',
    `Y se avisa aparte: ${JSON.stringify(backgroundErrors)}`);

  // Un guardado anterior que termina bien tampoco cierra la edición nueva (y la lista se relee).
  await click(button(c, 'Guardar cambios'));
  await escape(c.querySelector('fieldset'));
  await click(button(c, 'Editar'));
  type(field(c, 'Nombre de la agencia'), 'Sol Viajes y Mar');
  const beforeStale = changes;
  await act(async () => { pending.shift().resolve({}); });
  await flush();
  assert.ok(field(c, 'Nombre de la agencia').value === 'Sol Viajes y Mar' && changes === beforeStale + 1,
    'El guardado anterior que termina bien no cierra la edición nueva, y la lista se relee');

  // El logo se guarda al subirlo: si termina con la edición ya dejada, la lista se relee igual.
  await click(button(c, 'Cancelar'));
  await click(button(c, 'Descartar cambios'));
  await click(button(c, 'Editar'));
  const logoInput = c.querySelector('input[type=file]');
  await act(async () => {
    Object.defineProperty(logoInput, 'files', { value: [new window.File(['x'], 'logo.png', { type: 'image/png' })], configurable: true });
    logoInput.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  await flush();
  assert.ok(field(c, 'Nombre de la agencia').matches(':disabled'), 'Mientras sube el logo, los campos están bloqueados');
  await escape(c.querySelector('fieldset'));
  const beforeLogo = changes;
  await act(async () => { pending.shift().resolve({ logoUrl: '/logos/sol.png' }); });
  await flush();
  assert.ok(button(c, 'Editar') && changes === beforeLogo + 1, 'Un logo que termina de subir tras salir de editar relee la lista');

  // Mientras sube el logo, lo escrito sigue pendiente (la subida solo guarda el logo): otra agencia pregunta.
  await click(button(c, 'Editar'));
  type(field(c, 'Nombre de la agencia'), 'Sol con logo');
  await act(async () => {
    Object.defineProperty(logoInput2(), 'files', { value: [new window.File(['x'], 'logo.png', { type: 'image/png' })], configurable: true });
    logoInput2().dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  await flush();
  await click(button(c, 'fila Mundo Tours'));
  assert.ok(c.textContent.includes('Hay cambios sin guardar en Viajes Sol.'), 'Mientras sube el logo, otra agencia con cambios pregunta antes');
  await click(button(c, 'Seguir editando'));

  // El logo que termina de subir relee la lista en el acto, aunque se siga editando.
  const beforeUpload = changes;
  await act(async () => { pending.shift().resolve({ logoUrl: '/logos/sol2.png' }); });
  await flush();
  assert.ok(changes === beforeUpload + 1 && field(c, 'Nombre de la agencia').value === 'Sol con logo',
    'Al terminar de subir el logo la lista se relee, y lo escrito sigue ahí');
  await click(button(c, 'fila Mundo Tours'));
  await click(button(c, 'Descartar cambios'));
  assert.ok(heading(c) === 'Mundo Tours' && changes === beforeUpload + 1, 'Al cambiar de agencia, el logo ya estaba en la lista');
  await click(button(c, 'fila Viajes Sol'));

  // Descartar al pulsar otra agencia abre esa agencia.
  await click(button(c, 'Editar'));
  type(field(c, 'Nombre de la agencia'), 'Otro nombre');
  await click(button(c, 'fila Mundo Tours'));
  await click(button(c, 'Descartar cambios'));
  assert.ok(heading(c) === 'Mundo Tours' && button(c, 'Editar'), '«Descartar cambios» abre la otra agencia, en su ficha');

  // La ficha se relee mientras se edita (terminó el guardado de una edición ya dejada): sin tocar nada, el formulario
  // pasa a lo nuevo; con algo escrito, no se pisa.
  await click(button(c, 'Editar'));
  companies[1].nombrePlan = 'Plan Pro';
  await act(async () => { reloadCompany(); });
  await flush();
  assert.ok(field(c, 'Nombre del plan').value === 'Plan Pro', `Sin tocar, la edición pasa a la ficha releída: ${field(c, 'Nombre del plan').value}`);
  type(field(c, 'Nombre del remitente'), 'Mundo');
  companies[1].nombrePlan = 'Plan Max';
  await act(async () => { reloadCompany(); });
  await flush();
  assert.ok(field(c, 'Nombre del plan').value === 'Plan Pro' && field(c, 'Nombre del remitente').value === 'Mundo', 'Con algo escrito, la ficha releída no pisa la edición');

  act(() => root.unmount());
  console.log('Panel de agencia: editar en el panel, guardar, error por campo, descartar cambios, otra agencia, campos bloqueados, ediciones separadas y logo, correcto.');
  process.exit(0);
})().catch(err => { console.error(err); process.exit(1); });
