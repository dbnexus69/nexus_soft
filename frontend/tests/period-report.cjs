/**
 * La pestaña Estadísticas (spec 053) en jsdom con la API simulada: cifras y variaciones, variación sin base,
 * periodo vacío, error con reintento y respuestas tardías descartadas al cambiar de rango. Sin servidor ni BD.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const { JSDOM } = require('jsdom');

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, Node: dom.window.Node, IS_REACT_ACT_ENVIRONMENT: true });

const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const { MemoryRouter, Routes, Route, Outlet } = require('react-router-dom');

for (const extension of ['.ts', '.tsx']) {
  require.extensions[extension] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText, file);
}

// La API se sustituye por su ruta resuelta: cada llamada queda en `calls` con su promesa controlable.
const calls = [];
const stub = {
  getPeriodReport: params => new Promise((resolve, reject) => { calls.push({ params, resolve, reject }); }),
};
const apiPath = path.resolve(__dirname, '../src/api/stats.ts');
const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  try { if (Module._resolveFilename(request, parent, isMain) === apiPath) return stub; } catch { /* carga normal */ }
  return originalLoad.apply(this, arguments);
};

const StatsView = require('../src/pages/StatsView.tsx').default;

const report = (overrides = {}) => ({
  range: { dateFrom: '2026-11-01', dateTo: '2026-11-21' },
  previousRange: { dateFrom: '2026-10-01', dateTo: '2026-10-21' },
  summary: { sales: 58, billed: 214380000, ta: 15940000, avgTicket: 3696207 },
  previous: { sales: 52, billed: 198500000, ta: 15200000, avgTicket: 3817308 },
  advisors: [{ name: 'María Ruiz', ta: 5820000, sales: 19 }, { name: 'Andrés Gómez', ta: 4310000, sales: 16 }],
  clients: [{ name: 'Familia Ospina', total: 18450000, purchases: 3 }],
  paymentMethods: [{ name: 'Transferencia', sales: 24 }, { name: 'Tarjeta de crédito', sales: 17 }, { name: 'PSE', sales: 17 }],
  ...overrides,
});

// El Dashboard entrega el rango a sus pestañas con el contexto del Outlet; aquí se puede cambiar desde fuera.
let setRange;
function Layout() {
  const [params, setParams] = React.useState({ dateFrom: '2026-11-01', dateTo: '2026-11-30' });
  setRange = setParams;
  return React.createElement(Outlet, { context: { dateRange: null, params } });
}

const container = document.createElement('div');
document.body.appendChild(container);
const root = createRoot(container);
const text = () => container.textContent.replace(/\s+/g, ' ');
const flush = async () => { for (let i = 0; i < 3; i += 1) await act(async () => { await Promise.resolve(); }); };

(async () => {
  act(() => root.render(React.createElement(MemoryRouter, { initialEntries: ['/stats'] },
    React.createElement(Routes, null, React.createElement(Route, { element: React.createElement(Layout) },
      React.createElement(Route, { path: '/stats', element: React.createElement(StatsView) }))))));

  // Pide el informe con el rango del Dashboard y, mientras llega, no pinta cifras inventadas.
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].params, { dateFrom: '2026-11-01', dateTo: '2026-11-30' });
  assert(!text().includes('58'), 'Sin datos todavía no hay cifras');

  await act(async () => calls[0].resolve(report()));
  await flush();
  const t = text();
  assert(t.includes('Ventas') && t.includes('58'), 'Cifra de ventas');
  assert(t.includes('+11,5 %'), `Variación de ventas con un decimal: ${t.slice(0, 300)}`);
  assert(t.includes('frente a 1–21 oct 2026'), 'Se dice con qué periodo se compara');
  assert(t.includes('−3,2 %'), 'El ticket promedio bajó y lo dice con signo');
  assert(/214\.380\.000/.test(t), 'Facturado en pesos');
  assert.equal(container.querySelectorAll('table').length, 2, 'Asesores y clientes');
  assert(t.includes('María Ruiz') && t.includes('Familia Ospina'));
  assert(t.includes('24 ventas · 41 %'), 'Método de pago con cantidad y porcentaje');
  assert(!t.includes('Categoría'), 'Ya no se llama categorías a los métodos de pago');

  // Cambiar el rango dos veces seguidas: si la primera respuesta llega tarde, no pisa a la segunda.
  act(() => setRange({ dateFrom: '2026-10-01', dateTo: '2026-10-31' }));
  act(() => setRange({ dateFrom: '2026-09-01', dateTo: '2026-09-30' }));
  assert.equal(calls.length, 3);
  await act(async () => calls[2].resolve(report({ summary: { sales: 7, billed: 1000, ta: 100, avgTicket: 143 } })));
  await act(async () => calls[1].resolve(report({ summary: { sales: 999, billed: 1, ta: 1, avgTicket: 1 } })));
  await flush();
  const salesValue = () => container.querySelector('.font-heading.text-2xl').textContent;
  assert.equal(salesValue(), '7', 'Se ve el último rango pedido');
  assert(!text().includes('999'), 'La respuesta tardía se descarta');

  // Periodo anterior en cero: no se inventa un porcentaje.
  act(() => setRange({ dateFrom: '2026-08-01', dateTo: '2026-08-31' }));
  await act(async () => calls[3].resolve(report({ previous: { sales: 0, billed: 0, ta: 0, avgTicket: 0 } })));
  await flush();
  assert(text().includes('Sin datos del periodo anterior'));

  // Sin ventas: estados vacíos en los rankings y sin ticket promedio.
  act(() => setRange({ dateFrom: '2026-07-01', dateTo: '2026-07-31' }));
  await act(async () => calls[4].resolve(report({ summary: { sales: 0, billed: 0, ta: 0, avgTicket: 0 }, advisors: [], clients: [], paymentMethods: [] })));
  await flush();
  assert.equal((text().match(/No hubo ventas en este periodo\./g) || []).length, 3, 'Los tres rankings lo dicen');
  assert.equal(container.querySelectorAll('table').length, 0);

  // Con «Otros métodos» los porcentajes salen del total del periodo: siete métodos de diez ventas son 14 % cada uno.
  act(() => setRange({ dateFrom: '2026-06-01', dateTo: '2026-06-30' }));
  const folded = [1, 2, 3, 4, 5].map(i => ({ name: `Método ${i}`, sales: 10 })).concat({ name: 'Otros métodos', sales: 20 });
  await act(async () => calls[5].resolve(report({ paymentMethods: folded })));
  await flush();
  assert(text().includes('Método 1') && text().includes('10 ventas · 14 %'), 'Porcentaje sobre el total del periodo');
  assert(text().includes('Otros métodos') && text().includes('20 ventas · 29 %'), 'El resto agrupado con su porcentaje');

  // Un periodo nuevo que falla con datos ya en pantalla: no quedan las cifras del anterior y se ofrece reintentar.
  assert.equal(salesValue(), '58', 'Hay un informe en pantalla');
  act(() => setRange({ dateFrom: '2026-05-01', dateTo: '2026-05-31' }));
  assert(!text().includes('Familia Ospina'), 'Mientras carga el periodo nuevo no se ven los datos del anterior');
  assert.equal(container.querySelector('[aria-busy]').getAttribute('aria-busy'), 'true');
  const silenced = console.error;
  console.error = () => {};
  await act(async () => calls[6].reject(new Error('red caída')));
  await flush();
  console.error = silenced;
  const failed = container.querySelector('[role="alert"]');
  assert.ok(failed !== null, 'El error se ve aunque antes hubiera un informe');
  assert(!text().includes('58') && !text().includes('Familia Ospina'), 'No quedan las cifras del periodo anterior');
  act(() => failed.querySelector('button').click());
  assert.equal(calls.length, 8, 'Reintentar pide el mismo periodo otra vez');
  assert.deepEqual(calls[7].params, { dateFrom: '2026-05-01', dateTo: '2026-05-31' });

  // Error sin informe previo: aviso con reintento, que vuelve a pedir.
  act(() => root.unmount());
  const second = document.createElement('div');
  document.body.appendChild(second);
  const root2 = createRoot(second);
  const before = calls.length;
  const originalError = console.error;
  console.error = () => {};
  act(() => root2.render(React.createElement(MemoryRouter, { initialEntries: ['/stats'] },
    React.createElement(Routes, null, React.createElement(Route, { element: React.createElement(Layout) },
      React.createElement(Route, { path: '/stats', element: React.createElement(StatsView) }))))));
  await act(async () => calls[before].reject(new Error('red caída')));
  await flush();
  console.error = originalError;
  const alert = second.querySelector('[role="alert"]');
  assert.ok(alert !== null, 'Se muestra el error');
  act(() => alert.querySelector('button').click());
  assert.equal(calls.length, before + 2, 'Reintentar vuelve a pedir el informe');
  act(() => root2.unmount());

  console.log('Estadísticas: cifras, variaciones, sin base, vacío, error con reintento y respuestas tardías, correctos.');
})().catch(error => { console.error(error); process.exit(1); });
