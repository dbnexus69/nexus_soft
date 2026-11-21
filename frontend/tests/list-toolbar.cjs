/** Contratos de búsqueda y composición, sin aplicación, navegador ni BD. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

for (const extension of ['.ts', '.tsx']) {
  require.extensions[extension] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText, file);
}
const { ListToolbar } = require('../src/components/ui/ListToolbar.tsx');
const render = props => renderToStaticMarkup(React.createElement(ListToolbar, props));
const find = (element, predicate) => React.isValidElement(element)
  ? [...(predicate(element) ? [element] : []), ...React.Children.toArray(element.props.children).flatMap(child => find(child, predicate))]
  : [];

let value;
const props = {
  title: 'Lista de ventas',
  search: { value: 'Ana', onChange: text => { value = text; }, placeholder: 'Buscar ventas', label: 'Buscar ventas por cliente', maxLength: 100 },
  actions: React.createElement('button', { type: 'button' }, 'Nueva venta'),
  filters: React.createElement('select', { 'aria-label': 'Estado' }, React.createElement('option', null, 'Todos los estados')),
};
const html = render(props);
assert.match(html, /<h2[^>]*>Lista de ventas<\/h2>/);
assert(html.indexOf('role="search"') < html.indexOf('Nueva venta'), 'La búsqueda precede a la acción tanto en pantalla como en el orden del teclado');
assert(html.includes('aria-label="Buscar ventas por cliente"'));
assert.match(html, /maxLength="100"|maxlength="100"/);
assert(html.includes('Todos los estados'));
assert(html.includes('value="Ana"'));

const tree = ListToolbar(props);
const [input] = find(tree, node => node.type === 'input');
input.props.onChange({ target: { value: 'Bea' } });
assert.equal(value, 'Bea');
const [clear] = find(tree, node => node.props['aria-label'] === 'Limpiar búsqueda');
let focused = false;
const event = { currentTarget: { parentElement: { querySelector: () => ({ focus: () => { focused = true; } }) } } };
clear.props.onClick(event);
assert.equal(value, '');
assert(focused, 'Limpiar devuelve el foco a la búsqueda');

let customClear = false;
value = 'sin tocar';
const custom = ListToolbar({ ...props, search: { ...props.search, onClear: () => { customClear = true; } } });
find(custom, node => node.props['aria-label'] === 'Limpiar búsqueda')[0].props.onClick(event);
assert(customClear, 'Ventas puede conservar su limpieza de búsqueda local y remota');
assert.equal(value, 'sin tocar', 'No llamar dos manejadores cuando el módulo proporciona onClear');
assert(!render({ ...props, search: { ...props.search, value: '' } }).includes('Limpiar búsqueda'));
const noSearch = render({ title: 'Pagos realizados', actions: props.actions });
assert(!noSearch.includes('role="search"'));
assert(noSearch.includes('Nueva venta'));
assert(!render({ title: 'Comisionistas', search: props.search }).includes('Nueva venta'));
console.log('ListToolbar: composición, búsqueda, límites, limpieza y foco, correctos.');
