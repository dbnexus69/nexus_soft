/** Navegación del sidebar (spec 052) en un DOM simulado (jsdom), sin aplicación, navegador ni BD. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { JSDOM } = require('jsdom');

// El DOM debe existir antes de cargar react-dom/client.
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Node: dom.window.Node, IS_REACT_ACT_ENVIRONMENT: true });

const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const { MemoryRouter } = require('react-router-dom');

for (const extension of ['.ts', '.tsx']) {
  require.extensions[extension] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText, file);
}
const { getVisibleLinks, getPageTitle, isLinkActive, getLinkIcon, MAIN_LINKS, ADMIN_LINKS, CONFIG_SECTIONS } = require('../src/components/layout/navigation.ts');
const { CATALOGS } = require('../src/components/config/catalogs.tsx');
const { SidebarLink } = require('../src/components/layout/SidebarLink.tsx');
const { SidebarUserProfile } = require('../src/components/layout/SidebarUserProfile.tsx');
const { SidebarSubmenu } = require('../src/components/layout/SidebarSubmenu.tsx');

// --- Quién ve qué: las mismas guardas que las rutas de App.tsx ---------------------------------------
const labels = links => links.map(link => link.label);
const all = () => true;
const none = () => false;

const admin = getVisibleLinks({ canView: all, canEdit: all, isSuperadmin: false, isImpersonating: false });
assert.deepEqual(labels(admin.main), labels(MAIN_LINKS));
assert.deepEqual(labels(admin.admin), ['Usuarios', 'Deudores', 'Configuración'], 'Agencias es solo del superadministrador');

const advisor = getVisibleLinks({ canView: m => ['dashboard', 'sales', 'quotes', 'clients', 'config'].includes(m), canEdit: none, isSuperadmin: false, isImpersonating: false });
assert.deepEqual(labels(advisor.main), ['Dashboard', 'Ventas', 'Cotizaciones', 'Clientes']);
assert.deepEqual(labels(advisor.admin), [], 'Ver config (para leer catálogos) no basta: Configuración pide editar');

const superadmin = getVisibleLinks({ canView: all, canEdit: all, isSuperadmin: true, isImpersonating: false });
assert.deepEqual(labels(superadmin.admin), labels(ADMIN_LINKS));
const impersonating = getVisibleLinks({ canView: all, canEdit: all, isSuperadmin: true, isImpersonating: true });
assert(!labels(impersonating.admin).includes('Agencias'), 'Suplantando no se ofrece Agencias');

// --- Títulos: cada pantalla de App.tsx tiene el suyo ---------------------------------------------------
const app = fs.readFileSync(path.resolve(__dirname, '../src/App.tsx'), 'utf8');
const screens = [...app.matchAll(/<Route path="([a-z]+)" element=\{<(?!Navigate)/g)].map(match => `/${match[1]}`);
assert(screens.length >= 10, 'Se leyeron las rutas de App.tsx');
for (const screen of ['/', ...screens]) assert.notEqual(getPageTitle(screen), 'Nexus', `Falta el título de ${screen}`);
assert.equal(getPageTitle('/no-existe'), 'Nexus');
for (const link of [...MAIN_LINKS, ...ADMIN_LINKS]) assert.ok(getLinkIcon(link.to) === link.icon, `El encabezado de ${link.label} usa el icono del sidebar`);
assert.throws(() => getLinkIcon('/no-existe'), /No navigation link/);
assert.equal(getPageTitle('/config/airlines'), 'Configuración', 'Un módulo de Configuración lleva el título de la pantalla');

// --- Submenú de Configuración: un enlace por catálogo, con la URL de su sección --------------------------
assert.equal(CONFIG_SECTIONS.length, CATALOGS.length);
assert.deepEqual(CONFIG_SECTIONS.map(section => section.label), CATALOGS.map(catalog => catalog.etiqueta));
assert(CONFIG_SECTIONS.every(section => /^\/config\/[a-z-]+$/.test(section.to)));
assert.ok(ADMIN_LINKS.find(link => link.to === '/config').children === CONFIG_SECTIONS);
assert(isLinkActive('/config', '/config/airlines'), 'Un módulo marca Configuración como activo');

assert(isLinkActive('/', '/') && isLinkActive('/', '/stats'), 'Estadísticas marca Dashboard');
assert(!isLinkActive('/', '/sales'));
assert(isLinkActive('/sales', '/sales') && !isLinkActive('/sales', '/salesman'));

// --- Montaje en jsdom ---------------------------------------------------------------------------------
// Los nodos de jsdom se comparan con `===` dentro de `assert.ok`: si `assert.equal` falla con un nodo, el
// mensaje intenta describir el árbol de jsdom entero y puede agotar la memoria del equipo.
function mount(element, route = '/') {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(React.createElement(MemoryRouter, { initialEntries: [route] }, element)));
  return { container, unmount: () => act(() => { root.unmount(); container.remove(); }) };
}

const dashboard = MAIN_LINKS[0];
const sales = MAIN_LINKS[1];
for (const isCollapsed of [false, true]) {
  const view = mount(React.createElement('div', null,
    React.createElement(SidebarLink, { link: dashboard, isCollapsed }),
    React.createElement(SidebarLink, { link: sales, isCollapsed })), '/stats');
  const [first, second] = view.container.querySelectorAll('a');
  assert.equal(first.getAttribute('aria-current'), 'page', 'En /stats el activo es Dashboard');
  assert.equal(second.getAttribute('aria-current'), null);
  assert.equal(first.textContent, 'Dashboard', `Nombre accesible ${isCollapsed ? 'contraído' : 'expandido'}`);
  view.unmount();
}

// Expandido: la lista se despliega bajo el botón y arranca abierta dentro de un módulo.
const config = ADMIN_LINKS.find(link => link.to === '/config');
const airlines = CONFIG_SECTIONS.find(section => section.to === '/config/airlines');
const inside = mount(React.createElement(SidebarSubmenu, { link: config, isCollapsed: false }), airlines.to);
const insideButton = inside.container.querySelector('button[aria-controls]');
assert.equal(insideButton.getAttribute('aria-expanded'), 'true', 'Dentro de un módulo el submenú arranca desplegado');
const list = () => document.getElementById(insideButton.getAttribute('aria-controls'));
assert.equal(list().querySelectorAll('a').length, CONFIG_SECTIONS.length);
assert.equal(list().querySelector('a[aria-current="page"]').textContent, airlines.label);
act(() => insideButton.click());
assert.equal(insideButton.getAttribute('aria-expanded'), 'false');
assert.ok(list() === null, 'El botón pliega la lista');
inside.unmount();

const outside = mount(React.createElement(SidebarSubmenu, { link: config, isCollapsed: false }), '/sales');
assert.equal(outside.container.querySelector('button[aria-controls]').getAttribute('aria-expanded'), 'false', 'Fuera de Configuración arranca plegado');
outside.unmount();

// Riel: el submenú es un panel flotante en un portal, con el foco dentro y Escape para salir.
const rail = mount(React.createElement(SidebarSubmenu, { link: config, isCollapsed: true }), '/sales');
const railButton = rail.container.querySelector('button[aria-controls]');
assert.equal(railButton.textContent, 'Configuración', 'Nombre accesible en el riel');
act(() => railButton.click());
assert.equal(railButton.getAttribute('aria-expanded'), 'true');
const flyout = () => document.getElementById(railButton.getAttribute('aria-controls'));
assert.ok(flyout() !== null && !rail.container.contains(flyout()), 'El panel va en un portal, fuera del sidebar');
assert.ok(document.activeElement === flyout().querySelector('a'), 'El foco entra en el panel');
act(() => document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' })));
assert.ok(flyout() === null, 'Escape cierra el panel');
assert.ok(document.activeElement === railButton, 'Escape devuelve el foco al botón');
act(() => railButton.click());
act(() => flyout().querySelector('a').click());
assert.ok(flyout() === null, 'Elegir un módulo cierra el panel');
rail.unmount();

// Ventana baja (un móvil en horizontal): el panel no se sale; limita su altura a la ventana y se desplaza.
Object.defineProperty(window, 'innerHeight', { value: 360, configurable: true });
const low = mount(React.createElement(SidebarSubmenu, { link: config, isCollapsed: true }), '/sales');
act(() => low.container.querySelector('button[aria-controls]').click());
const lowPanel = document.getElementById(low.container.querySelector('button[aria-controls]').getAttribute('aria-controls')).parentElement;
const top = parseFloat(lowPanel.style.top);
const maxHeight = parseFloat(lowPanel.style.maxHeight);
assert(top >= 12 && top + maxHeight <= 360 - 12, `El panel cabe en la ventana (top ${top}, alto máximo ${maxHeight})`);
assert(lowPanel.className.includes('overflow-y-auto'), 'Lo que no cabe se desplaza dentro del panel');

// Con el panel abierto, la ventana se reduce: sus límites ya no valen, así que se cierra y el foco vuelve al botón.
const lowButton = low.container.querySelector('button[aria-controls]');
assert.ok(document.activeElement !== null && lowPanel.contains(document.activeElement), 'El foco estaba dentro del panel');
Object.defineProperty(window, 'innerHeight', { value: 240, configurable: true });
act(() => window.dispatchEvent(new window.Event('resize')));
assert.ok(document.getElementById(lowButton.getAttribute('aria-controls')) === null, 'Redimensionar cierra el panel');
assert.equal(lowButton.getAttribute('aria-expanded'), 'false');
assert.ok(document.activeElement === lowButton, 'El foco vuelve al botón');
low.unmount();

let logouts = 0;
const profile = { nombre: 'María Fernanda Ruiz Gómez', avatar: null, rol: 'admin', detalle: null, suplantando: false };
const menu = mount(React.createElement(SidebarUserProfile, { profile, isCollapsed: false, onLogoutClick: () => { logouts += 1; } }));
const trigger = menu.container.querySelector('button[aria-controls]');
const panel = () => document.getElementById(trigger.getAttribute('aria-controls'));
assert.equal(trigger.getAttribute('aria-expanded'), 'false');
assert(trigger.textContent.includes('María Ruiz'), 'Nombre corto: primer nombre y primer apellido');

act(() => trigger.click());
assert.equal(trigger.getAttribute('aria-expanded'), 'true');
assert.ok(panel() !== null, 'El botón controla el panel que abre');
act(() => document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' })));
assert.equal(trigger.getAttribute('aria-expanded'), 'false', 'Escape cierra el menú');
assert.ok(panel() === null);
assert.ok(document.activeElement === trigger, 'Escape devuelve el foco al botón');

act(() => trigger.click());
act(() => document.body.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true })));
assert.ok(panel() === null, 'Un clic fuera cierra el menú');

act(() => trigger.click());
const logoutButton = [...panel().querySelectorAll('button')].find(button => button.textContent.includes('Cerrar sesión'));
act(() => logoutButton.click());
assert.equal(logouts, 1, 'Cerrar sesión pide la confirmación');
assert.ok(panel() === null);
menu.unmount();

console.log('Sidebar: permisos, títulos, activo, submenú de Configuración, nombres accesibles y menú de perfil, correctos.');
