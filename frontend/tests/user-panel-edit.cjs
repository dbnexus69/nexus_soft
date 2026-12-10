/**
 * Editar un usuario en su panel (2026-11-27): «Editar» cambia la ficha por el formulario en el mismo panel, guarda con
 * los datos limpios, pinta el error del servidor en su campo, pregunta antes de descartar cambios y respeta las
 * cuentas protegidas (spec 039). jsdom con la API y los contextos simulados, sin aplicación, navegador ni BD.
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

// La API, los contextos y lo pesado se sustituyen por su ruta resuelta, la importe quien la importe.
const src = file => path.resolve(__dirname, '../src', file);
let viewer = { id: 1, role: 'superadmin' };
const stubs = {
  [src('api/index.ts')]: { listSales: async () => ({ data: [], meta: { total: 0, totalPages: 0 } }), getUser: async () => ({}) },
  [src('context/AuthContext.tsx')]: { useAuth: () => ({ user: viewer }) },
  // Sin alcance de ver ventas: el panel no las pide y la prueba se centra en la ficha.
  [src('context/PermissionsContext.tsx')]: { usePermissions: () => ({ scopeOf: () => 'none' }) },
  [src('components/sales/SaleDetailContent.tsx')]: { SaleDetailContent: () => null },
  // Como el real: el campo de texto queda dentro del formulario y la zona que abre el calendario va en un portal a
  // `document.body`, fuera de su fieldset. Con `disabled`, ni el campo ni el calendario se usan.
  [src('components/sales/forms/TicketForm.tsx')]: {
    DatePicker: ({ value, onChange, disabled }) => React.createElement(React.Fragment, null,
      React.createElement('input', { value, disabled, onChange: e => onChange(e.target.value) }),
      !disabled && require('react-dom').createPortal(
        React.createElement('button', { type: 'button', 'data-calendar': '' }, 'Abrir calendario'), document.body)),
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

const UserDetailPanel = require('../src/components/users/UserDetailPanel.tsx').default;
const { RightPanelContext } = require('../src/components/layout/RightPanel.tsx');
const { useUserPanel } = require('../src/components/users/useUserPanel.ts');

const documentTypes = [{ id: 1, name: 'Cédula de ciudadanía', abbreviation: 'CC' }];
const baseUser = {
  id: 7, name: 'Nexus Admin', firstName: 'Nexus', lastName: 'Admin', email: 'admin@nexus.com', role: 'asesor',
  status: 'active', docTypeId: 1, docType: 'CC', docNumber: '1234166849', phone: '', birthDate: '2002-11-06',
};

const flush = async () => { for (let i = 0; i < 5; i += 1) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };

let saved = [];
let saveError = null;
function Harness({ user, canEdit }) {
  const [slot, setSlot] = React.useState(null);
  const [editing, setEditing] = React.useState(false);
  const value = React.useMemo(() => ({ container: slot, setOpen: () => {} }), [slot]);
  return React.createElement(React.Fragment, null,
    React.createElement('aside', { ref: setSlot }),
    React.createElement(RightPanelContext.Provider, { value },
      React.createElement(UserDetailPanel, {
        isOpen: true, onClose: () => {}, user, documentTypes, existingUsers: [user],
        editing, onEditingChange: setEditing,
        onSave: canEdit ? async (updates) => { if (saveError) throw saveError; saved.push(updates); } : undefined,
      })));
}

// Como `Users.tsx`: el ojo y el lápiz de cada fila, `useUserPanel` y un panel por usuario (`key`). `pendingSaves`
// guarda los guardados en curso para terminarlos cuando la prueba quiera; al terminar bien, la fila toma lo guardado,
// como hace `UsersContext`.
const pendingSaves = [];
const backgroundErrors = [];
function Page({ users: initialUsers }) {
  const [slot, setSlot] = React.useState(null);
  const [users, setUsers] = React.useState(initialUsers);
  const value = React.useMemo(() => ({ container: slot, setOpen: () => {} }), [slot]);
  const panel = useUserPanel(true);
  const user = users.find(u => u.id === panel.userId) ?? null;
  return React.createElement(React.Fragment, null,
    // Los botones se rotulan con el nombre inicial: guardar cambia el de la fila y la prueba los busca por él.
    ...users.flatMap(u => {
      const label = initialUsers.find(i => i.id === u.id).firstName;
      return [
        React.createElement('button', { key: `ver-${u.id}`, type: 'button', onClick: () => panel.open(u) }, `ver ${label}`),
        React.createElement('button', { key: `editar-${u.id}`, type: 'button', onClick: () => panel.open(u, true) }, `editar ${label}`),
      ];
    }),
    React.createElement('aside', { ref: setSlot }),
    React.createElement(RightPanelContext.Provider, { value },
      React.createElement(UserDetailPanel, {
        key: user?.id ?? 'none', isOpen: user != null, onClose: panel.close, user, documentTypes, existingUsers: users,
        onSave: updates => new Promise((resolve, reject) => pendingSaves.push({
          resolve: () => { setUsers(prev => prev.map(u => (u.id === user.id ? { ...u, ...updates } : u))); resolve(); },
          reject,
        })),
        onBackgroundSaveError: message => backgroundErrors.push(message),
        ...panel.panelProps,
      })));
}

async function mountPage(users) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(React.createElement(Page, { users })));
  await flush();
  return { container, unmount: () => { act(() => root.unmount()); container.remove(); } };
}

async function mount(user, canEdit = true) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(React.createElement(Harness, { user, canEdit })));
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
  // Sin permiso de editar no hay botón.
  let view = await mount(baseUser, false);
  assert.ok(!button(view.container, 'Editar'), 'Sin `onSave`, el panel no ofrece «Editar»');
  view.unmount();

  view = await mount(baseUser);
  const c = view.container;
  assert.ok(button(c, 'Editar'), 'Con permiso hay «Editar»');
  await click(button(c, 'Editar'));
  assert.ok(field(c, 'Nombres').value === 'Nexus', 'El formulario abre en el mismo panel con los datos del usuario');
  assert.ok(!button(c, 'Editar'), 'Editando, la ficha y su botón «Editar» se ocultan');

  // Salir con cambios pregunta; «Seguir editando» conserva lo escrito.
  type(field(c, 'Nombres'), 'nexus maria');
  await click(button(c, 'Cancelar'));
  assert.ok(c.textContent.includes('Hay cambios sin guardar.'), 'Cancelar con cambios pregunta antes de descartar');
  await click(button(c, 'Seguir editando'));
  assert.ok(field(c, 'Nombres').value === 'nexus maria', '«Seguir editando» conserva lo escrito');
  await click(button(c, 'Cancelar'));
  await click(button(c, 'Descartar cambios'));
  assert.ok(button(c, 'Editar') && !c.querySelector('input'), '«Descartar cambios» vuelve a la ficha');

  // Escape sin cambios vuelve a la ficha sin preguntar.
  await click(button(c, 'Editar'));
  await act(async () => { field(c, 'Nombres').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
  await flush();
  assert.ok(button(c, 'Editar'), 'Escape sin cambios vuelve a la ficha');

  // Un error del servidor queda en su campo y el formulario sigue abierto.
  await click(button(c, 'Editar'));
  saveError = { response: { data: { error: { message: 'Datos inválidos', details: [{ field: 'email', message: 'Ese correo ya lo usa otra persona' }] } } } };
  await click(button(c, 'Guardar cambios'));
  assert.ok(c.textContent.includes('Ese correo ya lo usa otra persona'), 'El error del servidor se pinta junto a su campo');
  assert.ok(button(c, 'Guardar cambios'), 'Con error, el formulario sigue abierto');

  // Guardar manda los datos limpios y vuelve a la ficha.
  saveError = null;
  type(field(c, 'Nombres'), 'nexus maria');
  await click(button(c, 'Guardar cambios'));
  assert.ok(saved.length === 1 && saved[0].firstName === 'Nexus Maria' && saved[0].name === 'Nexus Maria Admin' && saved[0].docTypeId === 1,
    `Guardar manda el nombre limpio y el tipo por id: ${JSON.stringify(saved[0])}`);
  assert.ok(!('password' in saved[0]), 'Sin cambiar la contraseña, no se manda');
  assert.ok(button(c, 'Editar'), 'Tras guardar, el panel vuelve a la ficha');
  view.unmount();

  // Cuenta protegida (spec 039): un admin no cambia el correo ni el rol de otro admin.
  viewer = { id: 1, role: 'admin' };
  view = await mount({ ...baseUser, role: 'admin' });
  await click(button(view.container, 'Editar'));
  assert.ok(field(view.container, 'Correo electrónico').disabled && field(view.container, 'Rol').disabled,
    'En una cuenta protegida, correo y rol quedan bloqueados');
  assert.ok(!button(view.container, 'Cambiar contraseña'), 'Y no se ofrece cambiar la contraseña');
  view.unmount();

  // Desde la tabla (`useUserPanel`).
  viewer = { id: 1, role: 'superadmin' };
  const ana = { ...baseUser, id: 21, firstName: 'Ana', lastName: 'Ruiz', name: 'Ana Ruiz', email: 'ana@nexus.com' };
  const beto = { ...baseUser, id: 22, firstName: 'Beto', lastName: 'Gil', name: 'Beto Gil', email: 'beto@nexus.com', docNumber: '1234166850' };
  view = await mountPage([ana, beto]);
  const p = view.container;

  // El ojo del mismo usuario no toca el modo: ni sale de editar ni pregunta.
  await click(button(p, 'editar Ana'));
  assert.ok(document.activeElement === field(p, 'Nombres'), 'Al abrir con el lápiz, el foco va al primer campo y no al título');
  await click(button(p, 'ver Ana'));
  assert.ok(button(p, 'Guardar cambios'), 'El ojo del usuario abierto, sin cambios, no sale de editar');
  type(field(p, 'Nombres'), 'ana maria');
  await click(button(p, 'ver Ana'));
  assert.ok(field(p, 'Nombres').value === 'ana maria' && !p.textContent.includes('Hay cambios sin guardar'),
    'El ojo del usuario abierto conserva lo escrito y no pregunta');

  // Otro usuario con cambios sin guardar: pregunta, y «Seguir editando» se queda.
  await click(button(p, 'ver Beto'));
  assert.ok(p.textContent.includes('Hay cambios sin guardar en Ana Ruiz.'), 'Abrir a otro con cambios pregunta antes');
  await click(button(p, 'Seguir editando'));
  assert.ok(field(p, 'Nombres').value === 'ana maria' && !p.textContent.includes('Hay cambios sin guardar'),
    '«Seguir editando» se queda en el usuario y su borrador');
  await click(button(p, 'ver Beto'));
  await click(button(p, 'Descartar cambios'));
  assert.ok(p.querySelector('h3')?.textContent === 'Beto Gil' && button(p, 'Editar'), '«Descartar cambios» abre al otro usuario, en su ficha');

  // Un guardado que termina tarde no cierra el formulario del siguiente usuario.
  await click(button(p, 'editar Ana'));
  type(field(p, 'Nombres'), 'ana maria');
  await click(button(p, 'Guardar cambios'));
  assert.ok(pendingSaves.length === 1, 'El guardado de Ana está en curso');
  await click(button(p, 'editar Beto'));
  assert.ok(field(p, 'Nombres').value === 'Beto', 'Mientras guarda, abrir a otro no pregunta y lo abre editando');
  type(field(p, 'Nombres'), 'beto jose');
  await act(async () => { pendingSaves[0].resolve(); });
  await flush();
  assert.ok(field(p, 'Nombres').value === 'beto jose', 'El fin del guardado de Ana no cierra el formulario de Beto');

  // Otra salida mientras se pregunta por el cambio de usuario no deja la solicitud colgada.
  await click(button(p, 'ver Ana'));
  assert.ok(p.textContent.includes('Hay cambios sin guardar en Beto Gil.'), 'Abrir a Ana con cambios en Beto pregunta');
  await click(button(p, 'Cerrar el detalle'));
  assert.ok(p.textContent.includes('Hay cambios sin guardar.') && !p.textContent.includes('en Beto Gil.'), 'Cerrar reemplaza la pregunta por la de cerrar');
  await click(button(p, 'Seguir editando'));
  await click(button(p, 'ver Ana'));
  assert.ok(p.textContent.includes('Hay cambios sin guardar en Beto Gil.'), 'Tras «Seguir editando», abrir a Ana vuelve a preguntar');
  await click(button(p, 'Seguir editando'));

  // Mientras guarda, los campos quedan bloqueados: lo que se escribiera no iría en el guardado.
  pendingSaves.length = 0;
  await click(button(p, 'Guardar cambios'));
  assert.ok(field(p, 'Nombres').matches(':disabled'), 'Mientras guarda, los campos están bloqueados (los desactiva su fieldset)');
  const usableCalendars = () => [...document.querySelectorAll('[data-calendar]')].filter(b => !b.matches(':disabled'));
  assert.ok(usableCalendars().length === 0, 'Mientras guarda, tampoco se abre el calendario, que vive fuera del fieldset');

  // Una edición nueva en el mismo panel no la cierra ni la contamina el guardado de la anterior.
  await act(async () => { field(p, 'Nombres').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
  await flush();
  assert.ok(button(p, 'Editar') && !p.textContent.includes('Hay cambios sin guardar'), 'Escape mientras guarda vuelve a la ficha sin preguntar');
  await click(button(p, 'Editar'));
  assert.ok(!field(p, 'Nombres').matches(':disabled') && !button(p, 'Guardar cambios').disabled, 'La edición nueva no hereda el «guardando» de la anterior');
  type(field(p, 'Nombres'), 'beto luis');
  await act(async () => { pendingSaves[0].resolve(); });
  await flush();
  assert.ok(field(p, 'Nombres').value === 'beto luis', 'El guardado de la edición anterior no cierra la nueva');

  await click(button(p, 'Guardar cambios'));
  await act(async () => { field(p, 'Nombres').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
  await flush();
  await click(button(p, 'Editar'));
  await act(async () => { pendingSaves[1].reject({ response: { data: { error: { message: 'El servidor no respondió' } } } }); });
  await flush();
  assert.ok(!p.textContent.includes('El servidor no respondió') && button(p, 'Guardar cambios'),
    'El fallo del guardado anterior no se pinta en la edición nueva ni la cierra');
  assert.ok(backgroundErrors.length === 1 && backgroundErrors[0] === 'No se guardaron los cambios de Beto Jose Gil. El servidor no respondió',
    `Y se avisa aparte: ${JSON.stringify(backgroundErrors)}`);

  // Salir de editar mientras guarda y volver a entrar: cuando el guardado termina, el formulario sin tocar pasa a lo
  // guardado. Si no, enseñaría los datos viejos y guardarlo pisaría lo que se acaba de guardar.
  pendingSaves.length = 0;
  await click(button(p, 'Cancelar'));
  await click(button(p, 'ver Ana'));
  await click(button(p, 'editar Ana'));
  type(field(p, 'Nombres'), 'ana sofia');
  await click(button(p, 'Guardar cambios'));
  await act(async () => { field(p, 'Nombres').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
  await flush();
  await click(button(p, 'Editar'));
  assert.ok(field(p, 'Nombres').value !== 'Ana Sofia', 'Mientras guarda, la edición nueva aún parte de la fila anterior');
  await act(async () => { pendingSaves[0].resolve(); });
  await flush();
  assert.ok(field(p, 'Nombres').value === 'Ana Sofia', `La edición sin tocar pasa a lo guardado: ${field(p, 'Nombres').value}`);
  view.unmount();

  console.log('Panel de usuario: editar en el panel, guardar, error por campo, descartar cambios, cuenta protegida, cambiar de usuario desde la tabla, guardado tardío, campos bloqueados al guardar, ediciones separadas y solicitudes de cambio que no quedan colgadas, correcto.');
  process.exit(0);
})().catch(err => { console.error(err); process.exit(1); });
