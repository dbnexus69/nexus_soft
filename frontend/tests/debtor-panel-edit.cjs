/**
 * Editar un deudor en su panel (2026-11-28): «Editar» cambia la ficha por el formulario en el mismo panel, guarda con
 * los datos limpios, pinta el error del servidor en su campo, pregunta antes de descartar cambios, bloquea los campos
 * mientras guarda y, desde la tabla, pregunta antes de abrir a otro deudor con cambios sin guardar. jsdom con la API
 * y los contextos simulados, sin aplicación, navegador ni BD.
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

const documentTypes = [{ id: 1, name: 'Cédula de Ciudadanía', abbreviation: 'CC' }];
const ana = { id: 3, name: 'Ana Ruiz', firstName: 'Ana', lastName: 'Ruiz', docTypeId: 1, docType: 'CC', docNumber: '1046131', phone: '3005556677', email: 'ana@prueba.local', address: 'Calle 10 # 20-30', status: 'active', deudaTotal: 0, createdBy: 1 };
const beto = { ...ana, id: 4, name: 'Beto Gil', firstName: 'Beto', lastName: 'Gil', docNumber: '1046132', email: 'beto@prueba.local' };
const debtors = [ana, beto];

// La API, los contextos y lo pesado se sustituyen por su ruta resuelta, la importe quien la importe.
const src = file => path.resolve(__dirname, '../src', file);
const stubs = {
  [src('api/sales.ts')]: { listSales: async () => ({ data: [], meta: { total: 0, totalPages: 0 } }) },
  // Sin alcance de ver ventas: el panel no las pide y la prueba se centra en la ficha.
  [src('context/PermissionsContext.tsx')]: { usePermissions: () => ({ scopeOf: () => 'none' }) },
  [src('context/DataContext.tsx')]: { useData: () => ({ data: { config: { documentTypes }, responsables: debtors } }) },
  [src('components/sales/SaleDetailContent.tsx')]: { SaleDetailContent: () => null },
};
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  try {
    const resolved = Module._resolveFilename(request, parent, isMain);
    if (stubs[resolved]) return stubs[resolved];
  } catch { /* lo que no se resuelve aquí lo resuelve la carga normal */ }
  return originalLoad.apply(this, arguments);
};

const DebtorDetailPanel = require('../src/components/responsables/DebtorDetailPanel.tsx').default;
const { RightPanelContext } = require('../src/components/layout/RightPanel.tsx');
const { useDetailPanel } = require('../src/components/layout/useDetailPanel.ts');

const flush = async () => { for (let i = 0; i < 5; i += 1) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };

// Como `ResponsibleParties.tsx`: el ojo y el lápiz de cada fila, `useDetailPanel` y un panel por deudor (`key`).
// `pending` guarda el guardado en curso para terminarlo cuando la prueba quiera.
const saved = [];
let pending = null;
let failNext = null;
// Cambia una fila como si la lista se hubiera vuelto a leer (la pone `Page`).
let updateRow = () => {};
function Page({ canEdit }) {
  const [slot, setSlot] = React.useState(null);
  const value = React.useMemo(() => ({ container: slot, setOpen: () => {} }), [slot]);
  const panel = useDetailPanel(true);
  const [rows, setRows] = React.useState(debtors);
  updateRow = (id, changes) => setRows(prev => prev.map(r => (r.id === id ? { ...r, ...changes } : r)));
  const debtor = rows.find(d => d.id === panel.selectedId) ?? null;
  return React.createElement(React.Fragment, null,
    ...rows.flatMap(d => [
      React.createElement('button', { key: `ver-${d.id}`, type: 'button', onClick: () => panel.open(d) }, `ver ${d.firstName}`),
      React.createElement('button', { key: `editar-${d.id}`, type: 'button', onClick: () => panel.open(d, canEdit) }, `editar ${d.firstName}`),
    ]),
    React.createElement('aside', { ref: setSlot }),
    React.createElement(RightPanelContext.Provider, { value },
      React.createElement(DebtorDetailPanel, {
        key: debtor?.id ?? 'none', isOpen: debtor != null, onClose: panel.close, responsable: debtor,
        onSave: canEdit ? (changes) => new Promise((resolve, reject) => {
          if (failNext) { const err = failNext; failNext = null; reject(err); return; }
          pending = { resolve: () => { saved.push(changes); resolve(); }, reject };
        }) : undefined,
        ...panel.panelProps,
      })));
}

async function mount(canEdit = true) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(React.createElement(Page, { canEdit })));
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

(async () => {
  // Sin permiso de editar no hay botón, y el lápiz solo abre la ficha.
  let view = await mount(false);
  await click(button(view.container, 'editar Ana'));
  assert.ok(view.container.textContent.includes('Ana Ruiz') && !button(view.container, 'Editar'), 'Sin `onSave` no hay «Editar» ni formulario');
  view.unmount();

  view = await mount();
  const c = view.container;
  await click(button(c, 'ver Ana'));
  assert.ok(c.textContent.includes('Calle 10 # 20-30'), 'La dirección en la ficha del deudor');
  await click(button(c, 'Editar'));
  assert.ok(field(c, 'Nombres').value === 'Ana', 'El formulario abre en el mismo panel con los datos del deudor');
  assert.ok(field(c, 'Tipo de documento').value === '1' && field(c, 'Número de documento').value === '1046131', 'Tipo y número precargados');
  assert.ok(!button(c, 'Editar'), 'Editando, la ficha se oculta');

  // Salir con cambios pregunta; «Seguir editando» conserva lo escrito y «Descartar» vuelve a la ficha.
  type(field(c, 'Nombres'), 'ana maría');
  await click(button(c, 'Cancelar'));
  assert.ok(c.textContent.includes('Hay cambios sin guardar.'), 'Cancelar con cambios pregunta');
  await click(button(c, 'Seguir editando'));
  assert.ok(field(c, 'Nombres').value === 'ana maría', '«Seguir editando» conserva lo escrito');
  await click(button(c, 'Cancelar'));
  await click(button(c, 'Descartar cambios'));
  assert.ok(button(c, 'Editar') && !c.querySelector('input'), '«Descartar cambios» vuelve a la ficha');

  // Escape sin cambios vuelve a la ficha sin preguntar.
  await click(button(c, 'Editar'));
  await act(async () => { field(c, 'Nombres').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
  await flush();
  assert.ok(button(c, 'Editar'), 'Escape sin cambios vuelve a la ficha');

  // La validación de siempre: un documento repetido no se envía.
  await click(button(c, 'Editar'));
  type(field(c, 'Número de documento'), '1046132');
  await click(button(c, 'Guardar cambios'));
  assert.ok(c.textContent.includes('Este documento ya está registrado') && pending === null, 'Un documento de otro deudor no se envía');
  type(field(c, 'Número de documento'), '1046131');

  // Un error del servidor queda en su campo y el formulario sigue abierto.
  failNext = { response: { data: { error: { message: 'Datos inválidos', details: [{ field: 'email', message: 'Correo no permitido' }] } } } };
  await click(button(c, 'Guardar cambios'));
  assert.ok(c.textContent.includes('Correo no permitido') && field(c, 'Correo'), 'El error del servidor se pinta en su campo');

  // Correo y teléfono son opcionales (como en el servidor): vaciarlos al editar los borra. El documento, una vez
  // puesto, no se puede quitar; el tipo y el número van juntos.
  type(field(c, 'Número de documento'), '');
  await click(button(c, 'Guardar cambios'));
  assert.ok(c.textContent.includes('El documento no se puede quitar, solo cambiar') && pending === null, 'Quitar el documento no se envía');
  type(field(c, 'Número de documento'), '1046131');
  type(field(c, 'Teléfono'), '123');
  await click(button(c, 'Guardar cambios'));
  assert.ok(c.textContent.includes('Debe tener entre 7 y 15 dígitos') && pending === null, 'Un teléfono escrito se valida con la regla del servidor');
  type(field(c, 'Teléfono'), '+57 300-555 6677a');
  assert.ok(field(c, 'Teléfono').value === '+57 300-555 6677', 'El teléfono admite + , espacios y guiones, como el servidor');
  type(field(c, 'Correo'), `${'a'.repeat(50)}@prueba.local`);
  await act(async () => { field(c, 'Correo').dispatchEvent(new window.FocusEvent('focusout', { bubbles: true })); });
  assert.ok(!c.textContent.includes('Máximo 180'), 'Un correo de más de 40 caracteres es válido');
  type(field(c, 'Teléfono'), '');
  type(field(c, 'Correo'), '');

  // Guardar: los campos se bloquean mientras guarda, se envían limpios y el panel vuelve a la ficha.
  type(field(c, 'Dirección'), 'x'.repeat(201));
  await click(button(c, 'Guardar cambios'));
  assert.ok(c.textContent.includes('Máximo 200 caracteres') && pending === null, 'Una dirección de más de 200 caracteres no se envía');
  type(field(c, 'Dirección'), '  Carrera 5 # 1-2  ');
  type(field(c, 'Nombres'), '  ana   maría ');
  await click(button(c, 'Guardar cambios'));
  assert.ok(c.querySelector('fieldset').disabled && button(c, 'Guardando...'), 'Mientras guarda, los campos se bloquean');
  await act(async () => { pending.resolve(); });
  await flush();
  pending = null;
  assert.ok(saved.length === 1 && saved[0].firstName === 'Ana María' && saved[0].name === 'Ana María Ruiz' && saved[0].docNumber === '1046131'
    && saved[0].phone === '' && saved[0].email === '' && !('status' in saved[0]) && saved[0].address === 'Carrera 5 # 1-2',
    `Se guarda con el nombre limpio: ${JSON.stringify(saved[0])}`);
  assert.ok(button(c, 'Editar') && !c.querySelector('input'), 'Tras guardar vuelve a la ficha');

  // Desde la tabla: abrir a otro deudor con cambios sin guardar pregunta; descartar abre al otro.
  await click(button(c, 'editar Ana'));
  type(field(c, 'Apellidos'), 'Ruiz Gómez');
  await click(button(c, 'ver Beto'));
  assert.ok(c.textContent.includes('Hay cambios sin guardar en Ana Ruiz.') && field(c, 'Apellidos').value === 'Ruiz Gómez', 'Abrir a otro con cambios pregunta y no cambia');
  await click(button(c, 'Seguir editando'));
  assert.ok(field(c, 'Apellidos').value === 'Ruiz Gómez', 'Seguir editando conserva al deudor y lo escrito');
  await click(button(c, 'ver Beto'));
  await click(button(c, 'Descartar cambios'));
  assert.ok(c.textContent.includes('Beto Gil') && !c.querySelector('input'), 'Descartar abre al otro deudor en su ficha');

  // El lápiz de otra fila sin cambios abre directo en edición.
  await click(button(c, 'editar Ana'));
  assert.ok(field(c, 'Nombres').value === 'Ana', 'El lápiz abre al deudor ya editando');

  // El lápiz pone el foco en el primer campo, no en el título.
  assert.ok(document.activeElement === c.querySelector('aside input, aside select'), 'Al abrir con el lápiz, el foco va al primer campo y no al título');
  // La fila cambia mientras se edita (la lista se relee con lo que guardó una edición ya dejada): sin tocar nada, el
  // formulario pasa a lo nuevo; con algo escrito, no se pisa.
  await act(async () => { updateRow(ana.id, { phone: '3009998877' }); });
  await flush();
  assert.ok(field(c, 'Teléfono').value === '3009998877', `Sin tocar, la edición pasa a lo que trae la fila: ${field(c, 'Teléfono').value}`);
  type(field(c, 'Correo'), 'escrito@prueba.local');
  await act(async () => { updateRow(ana.id, { phone: '3001112233' }); });
  await flush();
  assert.ok(field(c, 'Teléfono').value === '3009998877' && field(c, 'Correo').value === 'escrito@prueba.local', 'Con algo escrito, la fila nueva no pisa la edición');
  view.unmount();

  console.log('Panel de deudor: editar en el panel, validación, error por campo, descartar cambios, campos bloqueados al guardar, datos limpios y cambiar de deudor desde la tabla, correcto.');
})().catch(err => { console.error(err); process.exitCode = 1; });
