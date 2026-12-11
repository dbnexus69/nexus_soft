/**
 * El panel de un medio de pago de la agencia en Configuración: la ficha (qué es, estado, descripción y uso) y editar en
 * el mismo panel, como el de un usuario. Guarda, pinta el error del servidor en su campo, pregunta antes de descartar
 * cambios, cambia de medio desde la tabla con `useDetailPanel` y aísla cada edición de un guardado tardío.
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

const src = file => path.resolve(__dirname, '../src', file);
// Los usos que devuelve `GET /config/cards/:id`, por id. `itemRequests` cuenta las peticiones de cada uno.
const usageById = {};
const itemRequests = [];
const stubs = {
  [src('api/config.ts')]: {
    getConfigItem: async (section, id) => { itemRequests.push([section, id]); return { id, usage: usageById[id] ?? [] }; },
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

const { PaymentSourceDetailPanel } = require('../src/components/config/PaymentSourceDetailPanel.tsx');
const { RightPanelContext } = require('../src/components/layout/RightPanel.tsx');
const { useDetailPanel } = require('../src/components/layout/useDetailPanel.ts');

const flush = async () => { for (let i = 0; i < 5; i += 1) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };

// Como `Config.tsx`: el ojo y el lápiz de cada fila, `useDetailPanel` y un panel por medio (`key`). Guardar combina lo
// enviado con la fila. `saveMode` decide si el guardado termina en el acto, falla o queda en `pendingSaves`.
let saveMode = 'immediate';
let saveError = null;
const saved = [];
const pendingSaves = [];
const backgroundErrors = [];
function Page({ initialRows, canEdit }) {
  const [slot, setSlot] = React.useState(null);
  const [rows, setRows] = React.useState(initialRows);
  const value = React.useMemo(() => ({ container: slot, setOpen: () => {} }), [slot]);
  const panel = useDetailPanel(canEdit);
  const row = rows.find(r => r.id === panel.selectedId) ?? null;
  const save = async changes => {
    if (saveMode === 'error') throw saveError;
    if (saveMode === 'pending') await new Promise((resolve, reject) => pendingSaves.push({ resolve, reject }));
    saved.push(changes);
    setRows(prev => prev.map(r => (r.id === changes.id ? { ...r, ...changes } : r)));
  };
  return React.createElement(React.Fragment, null,
    ...rows.flatMap(r => [
      React.createElement('button', { key: `view-${r.id}`, type: 'button', onClick: () => panel.open(r) }, `ver ${r.name}`),
      React.createElement('button', { key: `edit-${r.id}`, type: 'button', onClick: () => panel.open(r, true) }, `editar ${r.name}`),
    ]),
    React.createElement('aside', { ref: setSlot }),
    React.createElement(RightPanelContext.Provider, { value },
      React.createElement(PaymentSourceDetailPanel, {
        key: row?.id ?? 'none', isOpen: row != null, onClose: panel.close, item: row,
        onSave: canEdit ? save : undefined,
        onBackgroundSaveError: message => backgroundErrors.push(message),
        ...panel.panelProps,
      })));
}

async function mount(rows, canEdit = true) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(React.createElement(Page, { initialRows: rows, canEdit })));
  await flush();
  return { container, unmount: () => { act(() => root.unmount()); container.remove(); } };
}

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
const escape = async el => {
  await act(async () => { el.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
  await flush();
};
const panelOf = scope => scope.querySelector('aside');

const visa = { id: 7, numero: 3, name: 'Visa empresarial', type: 'credit_card', lastFourDigits: '1234', description: 'Pagos a mayoristas', status: 'Activo' };
const caja = { id: 8, numero: 4, name: 'Caja oficina', type: 'cash', lastFourDigits: null, description: null, status: 'Inactivo' };
usageById[7] = [{ etiqueta: 'servicios de venta', count: 12 }, { etiqueta: 'liquidaciones de comisión', count: 1 }];

(async () => {
  // Sin permiso de editar: la ficha, sin «Editar».
  let view = await mount([visa, caja], false);
  await click(button(view.container, 'ver Visa empresarial'));
  assert.ok(panelOf(view.container).textContent.includes('Visa empresarial'), 'El ojo abre el panel del medio');
  assert.ok(!button(panelOf(view.container), 'Editar'), 'Sin `onSave`, el panel no ofrece «Editar»');
  view.unmount();

  view = await mount([visa, caja]);
  const c = view.container;

  // La ficha: qué es en una frase, qué implica su estado, la descripción y el uso con sus cifras (singular con uno).
  await click(button(c, 'ver Visa empresarial'));
  let panel = panelOf(c);
  assert.ok(panel.querySelector('h3')?.textContent === 'Visa empresarial#3', `El título lleva el nombre y su número: ${panel.querySelector('h3')?.textContent}`);
  assert.ok(panel.textContent.includes('Tarjeta de crédito terminada en 1234'), 'El tipo y la terminación se leen como una frase');
  assert.ok(panel.textContent.includes('Activo: se ofrece al registrar pagos'), 'El estado dice lo que implica');
  assert.ok(panel.textContent.includes('Pagos a mayoristas'), 'La descripción se muestra');
  assert.ok(panel.textContent.includes('12 servicios de venta y 1 liquidación de comisión'), `El uso se resume en una frase: ${panel.textContent}`);
  assert.ok(panel.textContent.includes('Desactivarlo no cambia esos pagos'), 'Con usos, avisa de que desactivarlo conserva lo pagado');

  // Otro medio: sin dígitos, sin descripción, inactivo y sin usos.
  await click(button(c, 'ver Caja oficina'));
  panel = panelOf(c);
  assert.ok(panel.textContent.includes('Efectivo') && !panel.textContent.includes('terminada'), 'Sin dígitos, solo el tipo');
  assert.ok(panel.textContent.includes('Inactivo: no se ofrece al registrar pagos nuevos'), 'Inactivo dice que no se ofrece');
  assert.ok(panel.textContent.includes('Sin descripción.'), 'Sin descripción lo dice');
  assert.ok(panel.textContent.includes('Todavía no se ha pagado nada con él'), 'Sin usos dice que no se ha pagado nada con él');

  // Escape cierra el panel.
  await escape(panel.querySelector('h3'));
  assert.ok(!panelOf(c).textContent, 'Escape en la ficha cierra el panel');

  // El lápiz abre el panel ya editando, con los datos del medio y sin la explicación del alta.
  await click(button(c, 'editar Visa empresarial'));
  panel = panelOf(c);
  assert.ok(field(panel, 'Nombre').value === 'Visa empresarial', 'El lápiz abre el formulario en el panel con los datos del medio');
  assert.ok(!button(panel, 'Editar'), 'Editando, el botón «Editar» se oculta');
  assert.ok(document.activeElement === field(panel, 'Nombre'), 'Al abrir con el lápiz, el foco va al primer campo y no al título');
  assert.ok(!panel.textContent.includes('De dónde sale el dinero'), 'En el panel, el formulario va sin la explicación del alta');

  // Salir con cambios pregunta; «Seguir editando» conserva lo escrito y «Descartar cambios» vuelve a la ficha.
  type(field(panel, 'Nombre'), 'Visa corporativa');
  await click(button(panel, 'Cancelar'));
  assert.ok(panel.textContent.includes('Hay cambios sin guardar.'), 'Cancelar con cambios pregunta antes de descartar');
  await click(button(panel, 'Seguir editando'));
  assert.ok(field(panel, 'Nombre').value === 'Visa corporativa', '«Seguir editando» conserva lo escrito');
  await click(button(panel, 'Cancelar'));
  await click(button(panel, 'Descartar cambios'));
  assert.ok(button(panel, 'Editar') && !panel.querySelector('input'), '«Descartar cambios» vuelve a la ficha');

  // Escape sin cambios sale de editar sin preguntar.
  await click(button(panel, 'Editar'));
  await escape(field(panel, 'Nombre'));
  assert.ok(button(panel, 'Editar'), 'Escape sin cambios vuelve a la ficha');

  // Un error del servidor queda en su campo y el formulario sigue abierto; uno sin campo, en el aviso de arriba.
  await click(button(panel, 'Editar'));
  saveMode = 'error';
  saveError = { response: { data: { error: { message: 'Datos inválidos', details: [{ field: 'name', message: 'El nombre es obligatorio' }] } } } };
  await click(button(panel, 'Guardar cambios'));
  assert.ok(panel.textContent.includes('El nombre es obligatorio') && button(panel, 'Guardar cambios'),
    'El error del servidor se pinta junto a su campo y el formulario sigue abierto');
  saveError = { response: { data: { error: { message: 'El servidor no respondió' } } } };
  await click(button(panel, 'Guardar cambios'));
  assert.ok(panel.querySelector('[role="alert"]')?.textContent === 'El servidor no respondió', 'Un error sin campo va en el aviso del formulario');

  // Guardar manda lo editado, vuelve a la ficha con la fila nueva y relee los usos.
  saveMode = 'immediate';
  type(field(panel, 'Nombre'), 'Visa corporativa');
  const requestsBefore = itemRequests.length;
  await click(button(panel, 'Guardar cambios'));
  assert.ok(saved.length === 1 && saved[0].id === 7 && saved[0].name === 'Visa corporativa' && saved[0].lastFourDigits === '1234',
    `Guardar manda el medio editado: ${JSON.stringify(saved[0])}`);
  assert.ok(button(panel, 'Editar') && panel.querySelector('h3')?.textContent.startsWith('Visa corporativa'), 'Tras guardar, la ficha muestra lo guardado');
  assert.ok(itemRequests.length > requestsBefore, 'Tras guardar se vuelven a pedir los usos');

  // Cambiar a efectivo borra los dígitos, que ya no se ven.
  await click(button(panel, 'Editar'));
  await act(async () => { [...panel.querySelectorAll('input[type="radio"]')].find(r => r.value === 'cash').click(); });
  await click(button(panel, 'Guardar cambios'));
  assert.ok(saved[1].type === 'cash' && saved[1].lastFourDigits === '', `En efectivo no se guardan dígitos: ${JSON.stringify(saved[1])}`);
  await click(button(c, 'editar Visa corporativa'));
  await act(async () => { [...panel.querySelectorAll('input[type="radio"]')].find(r => r.value === 'credit_card').click(); });
  type(field(panel, 'Últimos 4 dígitos'), '1234');
  await click(button(panel, 'Guardar cambios'));

  // Otro medio con cambios sin guardar: pregunta, y «Descartar cambios» abre el otro.
  await click(button(c, 'editar Visa corporativa'));
  type(field(panel, 'Nombre'), 'Visa nueva');
  await click(button(c, 'ver Caja oficina'));
  assert.ok(panel.textContent.includes('Hay cambios sin guardar en Visa corporativa.'), 'Abrir otro con cambios pregunta antes');
  await click(button(panel, 'Seguir editando'));
  assert.ok(field(panel, 'Nombre').value === 'Visa nueva', '«Seguir editando» se queda con el borrador');
  await click(button(c, 'ver Caja oficina'));
  await click(button(panelOf(c), 'Descartar cambios'));
  panel = panelOf(c);
  assert.ok(panel.querySelector('h3')?.textContent.startsWith('Caja oficina') && button(panel, 'Editar'), '«Descartar cambios» abre el otro medio, en su ficha');

  // Un guardado que termina tarde no cierra la edición del siguiente medio, y su fallo se avisa aparte.
  saveMode = 'pending';
  await click(button(c, 'editar Visa corporativa'));
  panel = panelOf(c);
  type(field(panel, 'Nombre'), 'Visa tardía');
  await click(button(panel, 'Guardar cambios'));
  assert.ok(pendingSaves.length === 1, 'El guardado de la Visa está en curso');
  assert.ok(field(panel, 'Nombre').matches(':disabled'), 'Mientras guarda, los campos están bloqueados');
  await click(button(c, 'editar Caja oficina'));
  panel = panelOf(c);
  assert.ok(field(panel, 'Nombre').value === 'Caja oficina', 'Mientras guarda, abrir otro no pregunta y lo abre editando');
  type(field(panel, 'Nombre'), 'Caja principal');
  await act(async () => { pendingSaves[0].reject({ response: { data: { error: { message: 'El servidor no respondió' } } } }); });
  await flush();
  assert.ok(field(panel, 'Nombre').value === 'Caja principal' && !panel.textContent.includes('El servidor no respondió'),
    'El fallo del guardado anterior no se pinta en la edición nueva ni la cierra');
  assert.ok(backgroundErrors.length === 1 && backgroundErrors[0] === 'No se guardaron los cambios de Visa corporativa. El servidor no respondió',
    `Y se avisa aparte: ${JSON.stringify(backgroundErrors)}`);

  // Salir de editar mientras guarda y volver a entrar: cuando el guardado termina, el formulario sin tocar pasa a lo
  // guardado. Si no, enseñaría los datos viejos y guardarlo pisaría lo que se acaba de guardar.
  pendingSaves.length = 0;
  await click(button(c, 'ver Visa corporativa'));
  await click(button(panelOf(c), 'Descartar cambios'));
  await click(button(c, 'editar Visa corporativa'));
  panel = panelOf(c);
  type(field(panel, 'Nombre'), 'Visa recién guardada');
  await click(button(panel, 'Guardar cambios'));
  await escape(field(panel, 'Nombre'));
  assert.ok(button(panel, 'Editar'), 'Escape mientras guarda vuelve a la ficha sin preguntar');
  await click(button(panel, 'Editar'));
  await act(async () => { pendingSaves[0].resolve(); });
  await flush();
  assert.ok(field(panel, 'Nombre').value === 'Visa recién guardada', `La edición sin tocar pasa a lo guardado: ${field(panel, 'Nombre').value}`);
  type(field(panel, 'Nombre'), 'Visa con borrador');
  view.unmount();

  console.log('Panel de medio de pago: ficha (frase, estado, descripción y uso), editar en el panel, guardar, error por campo, descartar cambios, cambiar de medio desde la tabla, campos bloqueados al guardar y guardado tardío aislado, correcto.');
  process.exit(0);
})().catch(err => { console.error(err); process.exit(1); });
