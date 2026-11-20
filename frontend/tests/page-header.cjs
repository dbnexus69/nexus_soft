/** Regresión sin servidor ni navegador del encabezado compartido. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { Wallet } = require('lucide-react');

const source = path.resolve(__dirname, '../src/components/ui/PageHeader.tsx');
const compiled = ts.transpileModule(fs.readFileSync(source, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
}).outputText;
const loaded = { exports: {} };
new Function('module', 'exports', 'require', compiled)(loaded, loaded.exports, createRequire(source));
const { PageHeader } = loaded.exports;

const base = { id: 'sales-header', title: 'Gestión de ventas' };
const simple = renderToStaticMarkup(React.createElement(PageHeader, base));
assert.match(simple, /<h1[^>]*>Gestión de ventas<\/h1>/);
assert(!simple.includes('role="tablist"'));

let selected;
const props = {
  ...base,
  description: 'Consulta tus ventas.',
  icon: Wallet,
  actions: React.createElement('button', { type: 'button' }, 'Nueva venta'),
  activeTab: 'list',
  tabs: [
    { id: 'list', label: 'Listado de ventas', onSelect: () => { selected = 'list'; } },
    { id: 'credit', label: 'Crédito y cobros', onSelect: () => { selected = 'credit'; } },
  ],
};
const full = renderToStaticMarkup(React.createElement(PageHeader, props));
assert(full.includes('Consulta tus ventas.'));
assert(full.includes('Nueva venta'));
assert(full.includes('role="tablist"'));
assert.equal((full.match(/aria-selected="true"/g) || []).length, 1);
assert.equal((full.match(/aria-controls="sales-header-panel"/g) || []).length, 2);

function collectTabs(element) {
  if (!React.isValidElement(element)) return [];
  return [
    ...(element.props.role === 'tab' ? [element] : []),
    ...React.Children.toArray(element.props.children).flatMap(collectTabs),
  ];
}
const buttons = collectTabs(PageHeader(props));
assert.deepEqual(buttons.map(button => button.props.tabIndex), [0, -1]);
buttons[1].props.onClick();
assert.equal(selected, 'credit');

let focused;
const elements = props.tabs.map(tab => ({ focus: () => { focused = tab.id; } }));
for (const [index, key, expected] of [
  [0, 'ArrowRight', 'credit'], [0, 'ArrowLeft', 'credit'],
  [1, 'ArrowRight', 'list'], [1, 'Home', 'list'], [0, 'End', 'credit'],
]) {
  let prevented = false;
  buttons[index].props.onKeyDown({
    key,
    preventDefault: () => { prevented = true; },
    currentTarget: { parentElement: { querySelectorAll: () => elements } },
  });
  assert(prevented);
  assert.equal(selected, expected);
  assert.equal(focused, expected);
}
buttons[0].props.onKeyDown({ key: 'Tab', preventDefault: () => assert.fail('Tab conserva su navegación nativa') });

const credit = collectTabs(PageHeader({ ...props, activeTab: 'credit' }));
assert.deepEqual(credit.map(button => button.props.tabIndex), [-1, 0]);
assert.deepEqual(credit.map(button => button.props['aria-selected']), [false, true]);
console.log('PageHeader: presentación, acciones, selección y navegación por teclado, correctas.');
