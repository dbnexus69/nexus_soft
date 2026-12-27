/**
 * La pantalla de entrada: siempre en claro sin perder la preferencia, la sesión que no se pudo comprobar, la
 * recuperación de contraseña, los avisos y la accesibilidad de los campos. Monta la `App` real en jsdom, con la API simulada en `api/client.ts`.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { mock } = require('node:test');
const ts = require('typescript');
const { JSDOM } = require('jsdom');

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
const { window } = dom;
for (const key of ['document', 'HTMLElement', 'Element', 'Node', 'localStorage', 'sessionStorage', 'CustomEvent', 'Event', 'MutationObserver', 'history', 'location']) globalThis[key] = window[key];
Object.assign(globalThis, { window, IS_REACT_ACT_ENVIRONMENT: true });
globalThis.ResizeObserver = window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
window.matchMedia = globalThis.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
globalThis.requestAnimationFrame = cb => setTimeout(cb, 0);
globalThis.cancelAnimationFrame = id => clearTimeout(id);

for (const extension of ['.ts', '.tsx']) {
  require.extensions[extension] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8').replace(/import\.meta\.env/g, '({})'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText, file, 'commonjs');
}

const httpError = status => Object.assign(new Error(`HTTP ${status}`), { response: status ? { status, data: { error: { message: `Error ${status}` } } } : undefined });
let getMe;
let posts = [];
let postError;
const client = {
  __esModule: true,
  SESION_CADUCADA: 'nexus:sesion-caducada',
  EVENTO_AVISO: 'nexus:aviso',
  default: {
    get: async url => (url === '/auth/me' ? { data: { data: await getMe() } } : { data: { data: [], meta: {} } }),
    post: async (url, body) => {
      posts.push([url, body]);
      if (postError) throw postError;
      return { data: { data: {} } };
    },
  },
};
const src = file => path.resolve(__dirname, '../src', file);
const stubs = {
  [src('api/client.ts')]: client,
  // Dentro de la aplicación solo importa que se llegó y con qué tema.
  [src('components/layout/Layout.tsx')]: { Layout: () => React.createElement('p', null, 'Dentro') },
};
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  try {
    const resolved = Module._resolveFilename(request, parent, isMain);
    if (stubs[resolved]) return stubs[resolved];
  } catch { /* lo que no se resuelve aquí lo resuelve la carga normal */ }
  return originalLoad.apply(this, arguments);
};

const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const App = require('../src/App.tsx').default;

const flush = async () => { for (let i = 0; i < 5; i += 1) await act(async () => { await new Promise(r => setTimeout(r, 0)); }); };
const waitFor = async (check, message) => {
  for (let i = 0; i < 100; i += 1) {
    if (check()) return;
    await act(async () => { await new Promise(r => setTimeout(r, 50)); });
  }
  assert.fail(message);
};
const isDark = () => document.documentElement.classList.contains('dark');
const text = () => document.body.textContent;
const button = label => [...document.querySelectorAll('button')].find(b => b.textContent.includes(label));
const click = async label => { assert.ok(button(label), `existe el botón «${label}»`); await act(async () => button(label).click()); await flush(); };
const type = async (selector, value) => {
  const input = document.querySelector(selector);
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
};

const alertText = () => document.querySelector('[role=alert]')?.textContent ?? '';
const statusText = () => document.querySelector('[role=status]')?.textContent ?? '';
const field = label => [...document.querySelectorAll('label')].find(l => l.textContent === label)?.control;
const assertLabels = (view, count) => {
  const labels = [...document.querySelectorAll('label')];
  assert.equal(labels.length, count, `etiquetas en ${view}`);
  for (const label of labels) assert.ok(label.control, `«${label.textContent}» está unida a su campo en ${view}`);
};
const assertAutocomplete = (label, value) => assert.equal(field(label)?.getAttribute('autocomplete'), value, `autocomplete de «${label}»`);
const tick = async ms => { await act(async () => mock.timers.tick(ms)); await flush(); };
const user = { id: 1, name: 'Ana Ruiz', email: 'ana@agencia.co', role: 'asesor', empresaId: 3, empresaSlug: 'agencia' };
let root;
async function open(url, { dark, session = false, me = async () => user } = {}) {
  if (root) await act(async () => root.unmount());
  document.body.innerHTML = '<div id="root"></div>';
  document.documentElement.className = '';
  localStorage.clear();
  if (dark !== undefined) localStorage.setItem('nexus_dark_mode', String(dark));
  if (session) localStorage.setItem('nexus_sesion', '3_1');
  getMe = me;
  posts = [];
  postError = undefined;
  window.history.replaceState(null, '', url);
  root = createRoot(document.getElementById('root'));
  await act(async () => root.render(React.createElement(React.StrictMode, null, React.createElement(App))));
  await flush();
}

(async () => {
  // ── Tema ─────────────────────────────────────────────────────────────────────────────────────
  for (const url of ['/login', '/login/', '/', '/sales']) {
    await open(url, { dark: true });
    assert.ok(document.querySelector('input[type=password]'), `desde ${url} se llega al login`);
    assert.ok(!isDark(), `el login sale en claro entrando por ${url}`);
    assert.equal(localStorage.getItem('nexus_dark_mode'), 'true', 'la preferencia guardada no se toca');
  }
  await open('/', { dark: true, session: true });
  assert.ok(text().includes('Dentro') && isDark(), 'dentro de la aplicación vale la preferencia');
  await act(async () => window.dispatchEvent(new window.CustomEvent('nexus:sesion-caducada', { detail: {} })));
  await flush();
  assert.ok(document.querySelector('input[type=password]') && !isDark(), 'al caducar la sesión, el login sale en claro');

  // ── Comprobar la sesión ──────────────────────────────────────────────────────────────────────
  for (const status of [502, 429, 0]) {
    let fails = true;
    await open('/', { session: true, me: async () => { if (fails) throw httpError(status); return user; } });
    assert.ok(text().includes('No pudimos conectar'), `con ${status || 'la red caída'} no manda al login`);
    assert.ok(localStorage.getItem('nexus_sesion'), 'y conserva la marca de sesión');
    fails = false;
    await click('Reintentar');
    assert.ok(text().includes('Dentro'), 'al reintentar, entra sin pedir la contraseña');
  }
  await open('/', { session: true, me: async () => { throw httpError(502); } });
  await click('Cerrar sesión');
  assert.ok(document.querySelector('input[type=password]'), 'desde el aviso se puede salir al login');
  await open('/', { session: true, me: async () => { throw httpError(502); } });
  localStorage.removeItem('nexus_sesion');
  await click('Reintentar');
  assert.ok(document.querySelector('input[type=password]'), 'si se salió en otra pestaña, reintentar lleva al login');
  await open('/', { session: true, me: async () => { throw httpError(401); } });
  assert.ok(document.querySelector('input[type=password]') && !localStorage.getItem('nexus_sesion'), 'un 401 sí termina la sesión');

  // ── Entrar con la sesión aún sin comprobar ───────────────────────────────────────────────────
  let resolveMe;
  await open('/login', { session: true, me: () => new Promise(resolve => { resolveMe = resolve; }) });
  assert.ok(!document.querySelector('form') && document.querySelector('.animate-spin'), 'mientras se comprueba, no sale el formulario');
  await act(async () => resolveMe(user));
  await flush();
  await waitFor(() => text().includes('Dentro'), 'con usuario, redirige');
  await open('/login', { session: true, me: async () => { throw httpError(502); } });
  assert.ok(document.querySelector('input[type=password]'), 'si la comprobación falla, muestra el login');

  // ── Avisos ───────────────────────────────────────────────────────────────────────────────────
  await open('/', { session: true });
  await act(async () => window.dispatchEvent(new window.CustomEvent('nexus:sesion-caducada', { detail: { mensaje: 'Sesión caducada.' } })));
  await flush();
  assert.ok(statusText().includes('Sesión caducada.') && alertText() === '', 'la sesión caducada se informa, no es un error');

  await open('/login');
  const alertRegion = document.querySelector('[role=alert]');
  assert.ok(alertRegion && document.querySelector('[role=status]') && alertText() === '', 'las regiones vivas existen vacías');
  await type('input[type=email]', user.email);
  await type('input[type=password]', 'mala');
  postError = httpError(401);
  mock.timers.enable({ apis: ['setInterval', 'Date'] });
  await click('Ingresar a la plataforma');
  assert.ok(alertText().includes('Error 401') && alertRegion === document.querySelector('[role=alert]'), 'el error entra en la región que ya estaba');
  await tick(30_000);
  assert.ok(alertText().includes('Error 401'), 'el error no se va solo');
  let resolvePost;
  const post = client.default.post;
  client.default.post = () => new Promise(resolve => { resolvePost = resolve; });
  await act(async () => button('Ingresar a la plataforma').click());
  assert.ok(alertText() === '', 'al reenviar, el error desaparece');
  await act(async () => resolvePost({ data: { data: { user } } }));
  await flush();
  client.default.post = post;
  mock.timers.reset();

  await open('/login');
  await click('¿Olvidaste tu contraseña?');
  await type('input[type=email]', user.email);
  postError = httpError(0);
  await click('Enviar código');
  assert.ok(alertText().includes('Error al enviar el código') && !text().includes('HTTP 0'), 'sin respuesta, texto propio en español');
  await click('Volver al inicio de sesión');
  assert.ok(alertText() === '', 'al cambiar de vista, el aviso se quita');

  // ── Recuperar la contraseña ──────────────────────────────────────────────────────────────────
  mock.timers.enable({ apis: ['setInterval', 'Date'] });
  await open('/login');
  assertLabels('el login', 3);
  assertAutocomplete('Correo electrónico', 'email');
  assertAutocomplete('Contraseña', 'current-password');
  const toggle = document.querySelector('[aria-label="Mostrar contraseña"]');
  assert.ok(toggle && toggle.tabIndex === 0, 'el botón de la contraseña se alcanza con teclado');
  await act(async () => toggle.click());
  assert.ok(toggle.getAttribute('aria-label') === 'Ocultar contraseña' && field('Contraseña').type === 'text');

  await click('¿Olvidaste tu contraseña?');
  assertLabels('recuperar', 1);
  assertAutocomplete('Correo electrónico', 'email');
  const longEmail = 'nombre.apellido.muy.largo@agencia-de-viajes.com.co';
  assert.ok(longEmail.length > 40);
  await type('input[type=email]', longEmail);
  assert.ok(!button('Enviar código').disabled, 'un correo de más de 40 caracteres puede pedir el código');
  await click('Enviar código');
  assert.deepEqual(posts.at(-1), ['/auth/forgot-password', { email: longEmail }]);
  // Sin esperar: el cambio de vista es inmediato.
  assert.ok(field('Código de recuperación'), 'pasa a pedir el código al instante');
  assert.ok(statusText().includes('Si el correo está registrado, te enviamos un código. Vence en 15 minutos.'));
  assertLabels('verificar', 1);
  assertAutocomplete('Código de recuperación', 'one-time-code');
  assert.equal(field('Código de recuperación').getAttribute('inputmode'), 'numeric');

  assert.ok(button('Reenviar código (60 s)').disabled, 'la cuenta atrás empieza en 60 s');
  await tick(1000);
  assert.ok(button('Reenviar código (59 s)'), 'y se ve bajar');

  await click('Volver a solicitar código');
  assert.ok(button('Enviar código').disabled, 'con el mismo correo hay que esperar');
  await click('Ya tengo un código');
  assert.ok(field('Código de recuperación'), 'durante la espera se puede volver a escribir el código recibido');
  await click('Volver a solicitar código');
  await type('input[type=email]', 'otro@agencia.co');
  assert.ok(!button('Enviar código').disabled && !button('Ya tengo un código'), 'otro correo se puede pedir ya');
  await type('input[type=email]', longEmail);
  assert.ok(button('Enviar código (59 s)').disabled);
  await tick(59_000);
  assert.ok(!button('Enviar código').disabled, 'pasada la espera se puede pedir de nuevo');
  await click('Enviar código');

  await type('input[placeholder="123456"]', '111111');
  await tick(60_000);
  await click('Reenviar código');
  assert.deepEqual(posts.at(-1), ['/auth/forgot-password', { email: longEmail }]);
  assert.ok(field('Código de recuperación').value === '' && button('Reenviar código (60 s)').disabled, 'reenviar vacía el código y vuelve a contar');

  await type('input[placeholder="123456"]', '123456');
  await click('Verificar código');
  assert.ok(button('Guardar contraseña'), 'pasa a la contraseña nueva al instante');
  assert.ok(statusText().includes('Código verificado'), 'el éxito se ve en la vista nueva');
  assertLabels('contraseña nueva', 2);
  assertAutocomplete('Nueva contraseña', 'new-password');
  assertAutocomplete('Confirmar nueva contraseña', 'new-password');

  await click('Solicitar un código nuevo');
  assert.ok(button('Enviar código') && document.querySelector('input[type=email]').value === longEmail, 'vuelve a pedir el código con el mismo correo');
  assert.ok(statusText() === '');

  await tick(60_000);
  await click('Enviar código');
  await type('input[placeholder="123456"]', '123456');
  await click('Verificar código');
  await type('input[placeholder="Escribe tu nueva contraseña"]', 'Segura123!');
  await type('input[placeholder="Repite la contraseña"]', 'Segura123!');
  postError = httpError(400);
  await click('Guardar contraseña');
  assert.ok(alertText().includes('Error 400') && field('Confirmar nueva contraseña').value === 'Segura123!', 'si falla el guardado, no hay que reescribir la contraseña');
  postError = undefined;
  await click('Guardar contraseña');
  assert.ok(button('Ingresar a la plataforma') && statusText().includes('Contraseña restablecida'), 'vuelve al login al instante con el aviso');
  mock.timers.reset();

  await act(async () => root.unmount());
  console.log('login: todo en verde');
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
