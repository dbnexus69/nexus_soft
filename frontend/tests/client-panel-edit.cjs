/**
 * El detalle y la edición de un cliente en su panel (2026-11-29): la ficha con lo comprado (sin las anuladas y con
 * cuántas hay aparte), el tipo de documento por su nombre, la edad y los destinos; «Editar» cambia la ficha por el
 * formulario, guarda con los datos limpios, pinta el error del servidor en su campo, pregunta antes de descartar,
 * bloquea los campos (y el calendario) mientras guarda y, desde la tabla, pregunta antes de abrir a otro cliente con
 * cambios. jsdom con la API y los contextos simulados, sin aplicación, navegador ni BD.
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
const carolina = {
  id: 5, numero: 1, name: 'Carolina Pérez', firstName: 'Carolina', lastName: 'Pérez', docTypeId: 1, docType: 'CC', docNumber: '1046101',
  phone: '3005550101', email: 'carolina@prueba.local', birthDate: '1990-03-14', status: 'active', registrationDate: '2026-11-28',
  destinations: ['Cartagena', 'San Andrés'], avatar: '', createdBy: 1, address: 'Calle 10 # 20-30, Barranquilla',
};
const diego = { ...carolina, id: 6, numero: 2, name: 'Diego Ruiz', firstName: 'Diego', lastName: 'Ruiz', docNumber: '1046102', destinations: [] };
const clients = [carolina, diego];
const sales = [
  { id: 30, numero: 9, date: '2026-11-20', status: 'abonado', total: 3632850, creditPaidAmount: 150000, servicesSummary: [{ label: 'Paquete' }, { label: 'Tiquete' }, { label: 'Tiquete' }] },
  { id: 31, numero: 2, date: '2026-10-15', status: 'anulado', total: 420000, creditPaidAmount: 0, servicesSummary: [{ label: 'Seguro' }] },
];

// La API, los contextos y lo pesado se sustituyen por su ruta resuelta, la importe quien la importe.
const src = file => path.resolve(__dirname, '../src', file);
const stubs = {
  [src('api/sales.ts')]: { listSales: async () => ({ data: sales, meta: { total: 2, totalPages: 1 } }) },
  [src('api/clients.ts')]: {
    getClient: async (id) => ({ ...clients.find(c => c.id === id), salesCount: 1, salesTotal: 3632850 }),
    suggestDestinations: async () => [],
  },
  [src('context/PermissionsContext.tsx')]: { usePermissions: () => ({ scopeOf: () => 'all' }) },
  [src('context/AuthContext.tsx')]: { useAuth: () => ({ user: { id: 1, role: 'admin' } }) },
  [src('context/DataContext.tsx')]: { useData: () => ({ data: { config: { documentTypes } } }) },
  [src('components/sales/SaleDetailContent.tsx')]: { SaleDetailContent: () => null },
  // Los saldos del cliente (spec 071) importan `api/index.ts`, que arrastra `client.ts` con `import.meta`.
  [src('components/clients/ClientBalancePanel.tsx')]: { ClientBalancePanel: () => null },
  // Como el real: el campo queda en el formulario y el calendario en un portal, fuera de su fieldset.
  [src('components/sales/forms/TicketForm.tsx')]: {
    DatePicker: ({ value, onChange, disabled }) => React.createElement(React.Fragment, null,
      React.createElement('input', { value, disabled, onChange: e => onChange(e.target.value), 'aria-label': 'Fecha de nacimiento' }),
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

const ClientDetailPanel = require('../src/components/clients/ClientDetailPanel.tsx').default;
const { RightPanelContext } = require('../src/components/layout/RightPanel.tsx');
const { useDetailPanel } = require('../src/components/layout/useDetailPanel.ts');

const flush = async () => { for (let i = 0; i < 6; i += 1) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };

// Como `Clients.tsx`: el ojo y el lápiz de cada fila, `useDetailPanel` y un panel por cliente (`key`).
const saved = [];
let pending = null;
let failNext = null;
// Cambia una fila como si la lista se hubiera vuelto a leer (la pone `Page`).
let updateRow = () => {};
function Page({ canEdit }) {
  const [slot, setSlot] = React.useState(null);
  const value = React.useMemo(() => ({ container: slot, setOpen: () => {} }), [slot]);
  const panel = useDetailPanel(true);
  const [rows, setRows] = React.useState(clients);
  updateRow = (id, changes) => setRows(prev => prev.map(r => (r.id === id ? { ...r, ...changes } : r)));
  const client = rows.find(c => c.id === panel.selectedId) ?? null;
  return React.createElement(React.Fragment, null,
    ...rows.flatMap(c => [
      React.createElement('button', { key: `ver-${c.id}`, type: 'button', onClick: () => panel.open(c) }, `ver ${c.firstName}`),
      React.createElement('button', { key: `editar-${c.id}`, type: 'button', onClick: () => panel.open(c, canEdit) }, `editar ${c.firstName}`),
    ]),
    React.createElement('aside', { ref: setSlot }),
    React.createElement(RightPanelContext.Provider, { value },
      React.createElement(ClientDetailPanel, {
        key: client?.id ?? 'none', isOpen: client != null, onClose: panel.close, client,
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
const calendar = () => document.querySelector('[data-calendar]');

(async () => {
  // La ficha.
  let view = await mount(false);
  let c = view.container;
  await click(button(c, 'ver Carolina'));
  const text = c.textContent;
  assert.ok(text.includes('Cliente · N.º 0001') && text.includes('Activo'), 'Número visible y estado');
  assert.ok(text.includes('comprado en 1 compra') && text.includes('1 anulada aparte'), `Lo comprado sin anuladas y cuántas hay aparte: ${text}`);
  assert.ok(text.includes('Cédula de Ciudadanía') && text.includes('1046101'), 'Tipo de documento por su nombre y el número aparte');
  assert.ok(/\d+ años/.test(text), 'La edad junto a la fecha de nacimiento');
  assert.ok(text.includes('Calle 10 # 20-30, Barranquilla'), 'La dirección en la ficha');
  assert.ok(text.indexOf('San Andrés') < text.indexOf('Cartagena') && text.includes('reciente'), 'Destinos del más reciente al más viejo');
  assert.ok(text.includes('Paquete · Tiquete') && text.includes('debe'), 'Cada compra con sus servicios sin repetir y lo que debe');
  assert.ok(!button(c, 'Editar') && !button(c, 'Desactivar'), 'Sin permiso no hay acciones');
  view.unmount();

  view = await mount();
  c = view.container;
  await click(button(c, 'ver Carolina'));
  await click(button(c, 'Editar'));
  assert.ok(field(c, 'Nombres').value === 'Carolina' && field(c, 'Número de documento').value === '1046101', 'El formulario abre en el mismo panel con los datos');
  assert.ok(!button(c, 'Editar'), 'Editando, la ficha se oculta');

  // Salir con cambios pregunta; descartar vuelve a la ficha.
  type(field(c, 'Nombres'), 'carolina andrea');
  await click(button(c, 'Cancelar'));
  assert.ok(c.textContent.includes('Hay cambios sin guardar.'), 'Cancelar con cambios pregunta');
  await click(button(c, 'Seguir editando'));
  assert.ok(field(c, 'Nombres').value === 'carolina andrea', '«Seguir editando» conserva lo escrito');
  await click(button(c, 'Cancelar'));
  await click(button(c, 'Descartar cambios'));
  assert.ok(button(c, 'Editar') && !c.querySelector('input'), '«Descartar cambios» vuelve a la ficha');

  // Validación de siempre y error del servidor en su campo (el tipo llega como `docTypeId`).
  await click(button(c, 'Editar'));
  type(field(c, 'Teléfono'), '123');
  await click(button(c, 'Guardar cambios'));
  assert.ok(c.textContent.includes('Debe tener entre 7 y 15 dígitos') && pending === null, 'Un teléfono mal escrito no se envía');
  type(field(c, 'Teléfono'), '300 555 0101');
  failNext = { response: { data: { error: { message: 'Datos inválidos', details: [{ field: 'docTypeId', message: 'Tipo no permitido' }] } } } };
  await click(button(c, 'Guardar cambios'));
  assert.ok(c.textContent.includes('Tipo no permitido') && field(c, 'Tipo de documento'), 'El error de `docTypeId` se pinta en el tipo');

  // Guardar: bloquea campos y calendario, envía datos limpios y vuelve a la ficha.
  type(field(c, 'Nombres'), '  carolina   andrea ');
  type(field(c, 'Correo'), '');
  type(field(c, 'Dirección'), 'x'.repeat(201));
  await click(button(c, 'Guardar cambios'));
  assert.ok(c.textContent.includes('Máximo 200 caracteres') && pending === null, 'Una dirección de más de 200 caracteres no se envía');
  type(field(c, 'Dirección'), '  Carrera 5 # 1-2  ');
  await click(button(c, 'Guardar cambios'));
  assert.ok(c.querySelector('fieldset').disabled && button(c, 'Guardando...') && !calendar(), 'Mientras guarda, campos y calendario bloqueados');
  await act(async () => { pending.resolve(); });
  await flush();
  pending = null;
  assert.ok(saved.length === 1 && saved[0].firstName === 'Carolina Andrea' && saved[0].name === 'Carolina Andrea Pérez'
    && saved[0].docTypeId === 1 && !('docType' in saved[0]) && saved[0].email === '' && saved[0].phone === '300 555 0101'
    && !('status' in saved[0]) && saved[0].address === 'Carrera 5 # 1-2' && !('avatar' in saved[0]),
    `Se guarda limpio, con el tipo por id, la dirección recortada y sin inventar avatar: ${JSON.stringify(saved[0])}`);
  assert.ok(button(c, 'Editar') && !c.querySelector('input'), 'Tras guardar vuelve a la ficha');

  // El avatar compacto: cerrado por defecto; al elegir uno se envía.
  await click(button(c, 'Editar'));
  assert.ok(button(c, 'Elegir avatar') && !c.querySelector('[aria-label="Avatares"]'), 'Sin avatar, «Elegir avatar» y la rejilla cerrada');
  await click(button(c, 'Elegir avatar'));
  await click(button(c, 'Avatar 3'));
  assert.ok(button(c, 'Avatar 3').getAttribute('aria-pressed') === 'true' && button(c, 'Cambiar avatar'), 'El elegido queda marcado y el botón pasa a «Cambiar avatar»');
  await click(button(c, 'Guardar cambios'));
  await act(async () => { pending.resolve(); });
  await flush();
  pending = null;
  assert.ok(saved.length === 2 && /dicebear/.test(saved[1].avatar || ''), `El avatar elegido se envía: ${saved[1]?.avatar}`);

  // Desde la tabla: abrir a otro con cambios pregunta; descartar abre al otro.
  await click(button(c, 'editar Carolina'));
  type(field(c, 'Apellidos'), 'Pérez Gómez');
  await click(button(c, 'ver Diego'));
  assert.ok(c.textContent.includes('Hay cambios sin guardar en Carolina Pérez.') && field(c, 'Apellidos').value === 'Pérez Gómez', 'Abrir a otro con cambios pregunta y no cambia');
  await click(button(c, 'Descartar cambios'));
  assert.ok(c.textContent.includes('Diego Ruiz') && !c.querySelector('input'), 'Descartar abre al otro cliente en su ficha');
  await click(button(c, 'Cerrar el detalle'));
  await click(button(c, 'editar Diego'));
  // El lápiz pone el foco en el primer campo, no en el título.
  assert.ok(document.activeElement === c.querySelector('aside input, aside select'), 'Al abrir con el lápiz, el foco va al primer campo y no al título');
  // La fila cambia mientras se edita (la lista se relee con lo que guardó una edición ya dejada): sin tocar nada, el
  // formulario pasa a lo nuevo; con algo escrito, no se pisa.
  await act(async () => { updateRow(diego.id, { phone: '3009998877' }); });
  await flush();
  assert.ok(field(c, 'Teléfono').value === '3009998877', `Sin tocar, la edición pasa a lo que trae la fila: ${field(c, 'Teléfono').value}`);
  type(field(c, 'Correo'), 'escrito@prueba.local');
  await act(async () => { updateRow(diego.id, { phone: '3001112233' }); });
  await flush();
  assert.ok(field(c, 'Teléfono').value === '3009998877' && field(c, 'Correo').value === 'escrito@prueba.local', 'Con algo escrito, la fila nueva no pisa la edición');
  view.unmount();

  console.log('Panel de cliente: ficha (comprado y anuladas, tipo por nombre, edad, destinos, compras con servicios y deuda), editar en el panel, validación, error por campo, descartar cambios, campos y calendario bloqueados al guardar, datos limpios y cambiar de cliente desde la tabla, correcto.');
})().catch(err => { console.error(err); process.exitCode = 1; });
