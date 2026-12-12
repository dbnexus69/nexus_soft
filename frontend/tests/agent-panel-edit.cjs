/**
 * Editar un comisionista en su panel (2026-11-29, como un usuario o un deudor): «Editar» cambia la ficha por el
 * formulario en el mismo panel, guarda solo sus campos y limpios, pinta el error del servidor en su campo, pregunta
 * antes de descartar cambios, bloquea los campos mientras guarda, avisa aparte si falla un guardado de una edición ya
 * dejada y, desde las tarjetas, pregunta antes de abrir a otro comisionista con cambios sin guardar. jsdom con la API y
 * los contextos simulados, sin aplicación, navegador ni BD.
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
const ana = {
  id: 3, name: 'Ana Ruiz', type: 'Referido', docTypeId: 1, docType: 'CC', docNumber: '1046131', status: 'Activo',
  phone: '3005556677', email: 'ana@prueba.local', avatar: null, banco: null, tipoCuenta: null, numeroCuenta: null,
  accumulated: 20000, paymentThreshold: 50000,
};
const beto = { ...ana, id: 4, name: 'Beto Gil', docNumber: '1046132', email: 'beto@prueba.local', banco: 'Bancolombia', tipoCuenta: 'Ahorros', numeroCuenta: '0012345' };
const agents = [ana, beto];

// La API, los contextos y lo pesado se sustituyen por su ruta resuelta, la importe quien la importe.
const src = file => path.resolve(__dirname, '../src', file);
const empty = async () => ({ data: [], meta: { total: 0, totalPages: 0 } });
const stubs = {
  [src('api/index.ts')]: { listSales: empty, listSettlements: empty },
  // Sin alcance de ver ventas: el panel no las pide y la prueba se centra en la ficha.
  [src('context/PermissionsContext.tsx')]: { usePermissions: () => ({ scopeOf: () => 'none' }) },
  [src('context/DataContext.tsx')]: { useData: () => ({ data: { config: { documentTypes } } }) },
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

const AgentDetailPanel = require('../src/components/commissions/AgentDetailPanel.tsx').default;
const { RightPanelContext } = require('../src/components/layout/RightPanel.tsx');
const { useDetailPanel } = require('../src/components/layout/useDetailPanel.ts');

const flush = async () => { for (let i = 0; i < 5; i += 1) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };

// Como `CommissionAgents.tsx`: «Ver detalle» y «Editar» de cada tarjeta, `useDetailPanel` y un panel por comisionista
// (`key`). `pending` guarda el guardado en curso para terminarlo cuando la prueba quiera.
const saved = [];
const backgroundErrors = [];
let pending = null;
let failNext = null;
// Cambia una fila como si la lista se hubiera vuelto a leer (la pone `Page`).
let updateRow = () => {};
function Page({ canEdit }) {
  const [slot, setSlot] = React.useState(null);
  const value = React.useMemo(() => ({ container: slot, setOpen: () => {} }), [slot]);
  const panel = useDetailPanel(canEdit);
  const [rows, setRows] = React.useState(agents);
  updateRow = (id, changes) => setRows(prev => prev.map(r => (r.id === id ? { ...r, ...changes } : r)));
  const agent = rows.find(a => a.id === panel.selectedId) ?? null;
  return React.createElement(React.Fragment, null,
    ...rows.flatMap(a => [
      React.createElement('button', { key: `ver-${a.id}`, type: 'button', onClick: () => panel.open(a) }, `ver ${a.name}`),
      React.createElement('button', { key: `editar-${a.id}`, type: 'button', onClick: () => panel.open(a, true) }, `editar ${a.name}`),
    ]),
    React.createElement('aside', { ref: setSlot }),
    React.createElement(RightPanelContext.Provider, { value },
      React.createElement(AgentDetailPanel, {
        key: agent?.id ?? 'none', isOpen: agent != null, onClose: panel.close, agent, knownAgents: agents,
        onSave: canEdit ? (changes) => new Promise((resolve, reject) => {
          if (failNext) { const err = failNext; failNext = null; reject(err); return; }
          pending = { resolve: () => { saved.push(changes); resolve(); }, reject };
        }) : undefined,
        onBackgroundSaveError: message => backgroundErrors.push(message),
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
function type(control, value) {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(control), 'value').set;
  act(() => {
    setter.call(control, value);
    control.dispatchEvent(new window.Event(control.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
}
const click = async el => { await act(async () => { el.click(); }); await flush(); };
const escape = async el => { await act(async () => { el.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); }); await flush(); };

(async () => {
  // Sin permiso de editar no hay botón, y «Editar» de la tarjeta solo abre la ficha.
  let view = await mount(false);
  await click(button(view.container, 'editar Ana Ruiz'));
  assert.ok(view.container.textContent.includes('Ana Ruiz') && !button(view.container, 'Editar') && !view.container.querySelector('input'),
    'Sin `onSave` no hay «Editar» ni formulario');
  assert.ok(!button(view.container, 'Agregar cuenta'), 'Ni «Agregar cuenta»');
  view.unmount();

  view = await mount();
  const c = view.container;
  await click(button(c, 'ver Ana Ruiz'));
  // Sin cuenta, «Agregar cuenta» lleva al formulario.
  await click(button(c, 'Agregar cuenta'));
  assert.ok(field(c, 'Nombre o razón social').value === 'Ana Ruiz', '«Agregar cuenta» abre el formulario en el mismo panel');
  assert.ok(field(c, 'Tipo de documento').value === '1' && field(c, 'Número de documento').value === '1046131', 'Tipo y número precargados');
  assert.ok(field(c, 'Estado').value === 'Activo' && field(c, 'Categoría').value === 'Referido', 'Estado y categoría precargados');
  assert.ok(!button(c, 'Editar'), 'Editando, la ficha se oculta');

  // Salir con cambios pregunta; «Seguir editando» conserva lo escrito y «Descartar» vuelve a la ficha.
  type(field(c, 'Nombre o razón social'), 'ana maría');
  await click(button(c, 'Cancelar'));
  assert.ok(c.textContent.includes('Hay cambios sin guardar.'), 'Cancelar con cambios pregunta');
  await click(button(c, 'Seguir editando'));
  assert.ok(field(c, 'Nombre o razón social').value === 'ana maría', '«Seguir editando» conserva lo escrito');
  await escape(field(c, 'Nombre o razón social'));
  assert.ok(c.textContent.includes('Hay cambios sin guardar.'), 'Escape con cambios también pregunta');
  await click(button(c, 'Descartar cambios'));
  assert.ok(button(c, 'Editar') && !c.querySelector('input'), '«Descartar cambios» vuelve a la ficha');

  // Escape sin cambios vuelve a la ficha sin preguntar; cerrar con la X y cambios pregunta.
  await click(button(c, 'Editar'));
  await escape(field(c, 'Nombre o razón social'));
  assert.ok(button(c, 'Editar'), 'Escape sin cambios vuelve a la ficha');
  await click(button(c, 'Editar'));
  type(field(c, 'Teléfono'), '3001112233');
  await click(button(c, 'Cerrar el detalle'));
  assert.ok(c.textContent.includes('Hay cambios sin guardar.') && field(c, 'Teléfono'), 'Cerrar con cambios pregunta y no cierra');
  await click(button(c, 'Seguir editando'));
  type(field(c, 'Teléfono'), '3005556677');

  // La validación de siempre: un documento de otro comisionista y un teléfono mal escrito no se envían.
  type(field(c, 'Número de documento'), '1046132');
  await click(button(c, 'Guardar cambios'));
  assert.ok(c.textContent.includes('Este número de documento ya está registrado') && pending === null, 'Un documento de otro comisionista no se envía');
  type(field(c, 'Número de documento'), '1046131');
  type(field(c, 'Teléfono'), '123');
  await click(button(c, 'Guardar cambios'));
  assert.ok(c.textContent.includes('Debe tener entre 7 y 15 dígitos') && pending === null, 'Un teléfono escrito se valida con la regla del servidor');
  type(field(c, 'Teléfono'), '');

  // Un error del servidor queda en su campo y el formulario sigue abierto; uno sin campo, arriba.
  failNext = { response: { data: { error: { message: 'Datos inválidos', details: [{ field: 'docNumber', message: 'Ya hay una persona con ese documento' }] } } } };
  await click(button(c, 'Guardar cambios'));
  assert.ok(c.textContent.includes('Ya hay una persona con ese documento') && field(c, 'Número de documento'), 'El error del servidor se pinta en su campo');
  failNext = { response: { data: { error: { message: 'El servidor no responde' } } } };
  await click(button(c, 'Guardar cambios'));
  assert.ok(c.querySelector('[role="alert"]')?.textContent.includes('El servidor no responde'), 'Un error sin campo se pinta arriba del formulario');

  // Guardar: los campos se bloquean mientras guarda, se envían limpios y el panel vuelve a la ficha.
  type(field(c, 'Nombre o razón social'), '  ana   ruiz ');
  type(field(c, 'Estado'), 'Inactivo');
  type(field(c, 'Banco'), '  Davivienda ');
  type(field(c, 'Tipo de cuenta'), 'Corriente');
  type(field(c, 'Número de cuenta'), '12-34 ab56');
  assert.ok(field(c, 'Número de cuenta').value === '123456', 'El número de cuenta solo admite dígitos');
  await click(button(c, 'Guardar cambios'));
  assert.ok(c.querySelector('fieldset').disabled && button(c, 'Guardando...'), 'Mientras guarda, los campos se bloquean');
  await act(async () => { pending.resolve(); });
  await flush();
  pending = null;
  const sent = saved[0];
  assert.ok(sent && sent.name === 'Ana Ruiz' && sent.status === 'Inactivo' && sent.banco === 'Davivienda' && sent.tipoCuenta === 'Corriente'
    && sent.numeroCuenta === '123456' && sent.docTypeId === 1 && sent.docNumber === '1046131' && sent.phone === '' && sent.email === 'ana@prueba.local'
    && sent.paymentThreshold === 50000 && sent.type === 'Referido',
    `Se guarda limpio: ${JSON.stringify(sent)}`);
  assert.ok(!('id' in sent) && !('accumulated' in sent) && !('docType' in sent) && !('avatar' in sent),
    `Solo sus campos, sin la fila ni un avatar inventado: ${JSON.stringify(sent)}`);
  assert.ok(button(c, 'Editar') && !c.querySelector('input'), 'Tras guardar vuelve a la ficha');

  // Un guardado que termina tarde, cuando ya se abrió a otro comisionista, no toca al nuevo y, si falla, avisa aparte.
  await click(button(c, 'editar Ana Ruiz'));
  type(field(c, 'Nombre o razón social'), 'Ana Ruiz Gómez');
  await click(button(c, 'Guardar cambios'));
  await click(button(c, 'ver Beto Gil'));
  assert.ok(c.textContent.includes('Beto Gil') && !c.querySelector('input'), 'Mientras guarda no pregunta: abre al otro comisionista');
  await act(async () => { pending.reject({ response: { data: { error: { message: 'Sin conexión' } } } }); });
  await flush();
  pending = null;
  assert.ok(backgroundErrors.length === 1 && backgroundErrors[0].includes('No se guardaron los cambios de Ana Ruiz') && backgroundErrors[0].includes('Sin conexión'),
    `El fallo tardío se avisa aparte: ${JSON.stringify(backgroundErrors)}`);
  assert.ok(c.textContent.includes('Beto Gil') && !c.textContent.includes('Sin conexión'), 'Y no se pinta en el panel del otro');

  // Desde las tarjetas: abrir a otro con cambios sin guardar pregunta; descartar abre al otro.
  await click(button(c, 'editar Ana Ruiz'));
  type(field(c, 'Correo'), 'nuevo@prueba.local');
  await click(button(c, 'ver Beto Gil'));
  assert.ok(c.textContent.includes('Hay cambios sin guardar en Ana Ruiz.') && field(c, 'Correo').value === 'nuevo@prueba.local', 'Abrir a otro con cambios pregunta y no cambia');
  await click(button(c, 'Seguir editando'));
  assert.ok(field(c, 'Correo').value === 'nuevo@prueba.local', 'Seguir editando conserva al comisionista y lo escrito');
  await click(button(c, 'ver Beto Gil'));
  await click(button(c, 'Descartar cambios'));
  assert.ok(c.textContent.includes('Beto Gil') && c.textContent.includes('0012345') && !c.querySelector('input'), 'Descartar abre al otro en su ficha, con su cuenta');

  // «Editar» de otra tarjeta sin cambios abre directo en edición, con sus datos.
  await click(button(c, 'editar Ana Ruiz'));
  assert.ok(field(c, 'Nombre o razón social').value === 'Ana Ruiz' && field(c, 'Correo').value === 'ana@prueba.local', 'Abre al comisionista ya editando, sin lo descartado');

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

  console.log('Panel de comisionista: editar en el panel, validación, error por campo, descartar cambios, campos bloqueados al guardar, solo sus campos y limpios, guardado tardío y cambiar de comisionista, correcto.');
})().catch(err => { console.error(err); process.exitCode = 1; });
