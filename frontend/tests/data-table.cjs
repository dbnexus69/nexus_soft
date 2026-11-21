/** Contratos de la tabla compartida y permisos de sus filas, sin servidor, BD ni navegador. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

// Compilar los componentes reales del frontend dentro de este proceso de prueba.
for (const extension of ['.ts', '.tsx']) {
  require.extensions[extension] = (module, file) => {
    const compiled = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    module._compile(compiled, file);
  };
}

const { DataTable } = require('../src/components/ui/DataTable.tsx');
const { TableRow, TableCell } = require('../src/components/ui/Table.tsx');
const { ClientTable } = require('../src/components/clients/ClientTable.tsx');
const { UserTable } = require('../src/components/users/UserTable.tsx');
const SalesTable = require('../src/components/sales/SalesTable.tsx').default;
const render = (Component, props) => renderToStaticMarkup(React.createElement(Component, props));
const noop = () => {};
const columns = [{ key: 'name', label: 'Nombre', sortKey: 'name' }, { key: 'actions', label: 'Acciones', align: 'right' }];
const base = { label: 'Clientes', columns, emptyMessage: 'Sin clientes', children: null };

const empty = render(DataTable, base);
assert.match(empty, /<caption[^>]*>Clientes<\/caption>/);
assert.match(empty, /colSpan="2"|colspan="2"/);
assert(empty.includes('Sin clientes'));
assert(!empty.includes('Cargando'));

const loading = render(DataTable, { ...base, loading: true });
assert(loading.includes('aria-busy="true"'));
assert(loading.includes('Cargando clientes'));
assert(!loading.includes('Sin clientes'), 'Carga y vacío deben ser excluyentes');
assert.equal((loading.match(/colSpan="2"|colspan="2"/g) || []).length, 5);

const rows = ['Ana', 'Bea', 'Carlos'].map(name => React.createElement(TableRow, { key: name },
  React.createElement(TableCell, null, name), React.createElement(TableCell, null, 'Ver')));
const pagination = { currentPage: 2, totalPages: 5, total: 10, perPage: 2, onPageChange: noop };
const refreshing = render(DataTable, { ...base, children: rows, loading: true, pagination });
for (const name of ['Ana', 'Bea', 'Carlos']) assert(refreshing.includes(name), 'No ocultar ni recortar filas durante una recarga');
assert(!refreshing.includes('Sin clientes'));
assert(render(DataTable, { ...base, children: [null, false] }).includes('Sin clientes'), 'Las filas omitidas por una condición no cuentan como filas');
assert(render(DataTable, { ...base, minWidth: '46rem' }).includes('min-width:46rem'), 'Cada módulo conserva su ancho mínimo');
assert.match(refreshing, /<button[^>]*aria-label="Página siguiente"[^>]*disabled/);
assert(!render(DataTable, { ...base, pagination: undefined }).includes('Página siguiente'));
assert(render(DataTable, { ...base, pagination: { ...pagination, currentPage: 1, totalPages: 1, total: 1, alwaysShowRange: true } }).includes('Mostrando'));

let sorted;
function find(element, predicate) {
  if (!React.isValidElement(element)) return [];
  return [...(predicate(element) ? [element] : []), ...React.Children.toArray(element.props.children).flatMap(child => find(child, predicate))];
}
for (const [direction, expected] of [['asc', 'ascending'], ['desc', 'descending']]) {
  const props = { ...base, sort: { key: 'name', direction, onChange: key => { sorted = key; } } };
  const html = render(DataTable, props);
  assert(html.includes(`aria-sort="${expected}"`));
  const [button] = find(DataTable(props), node => node.type === 'button');
  button.props.onClick();
  assert.equal(sorted, 'name');
}
assert.equal(find(DataTable(base), node => node.type === 'button').length, 0, 'Sin ordenación no se inventan controles');
const [pager] = find(DataTable({ ...base, pagination }), node => node.props.onPageChange === pagination.onPageChange);
assert(pager, 'La paginación conserva el callback del módulo');

const client = { id: 1, numero: 9, name: 'Ana', email: 'ana@example.test', docNumber: '12345678', status: 'active' };
const clientProps = { clients: [client], sortBy: 'name', sortOrder: 'asc', onSort: noop, onViewDetail: noop, onEdit: noop, onToggleStatus: noop };
const readOnlyClient = render(ClientTable, { ...clientProps, canEdit: () => false });
assert(readOnlyClient.includes('Ver perfil'));
assert(!readOnlyClient.includes('title="Editar"'));
assert(!readOnlyClient.includes('title="Desactivar"'));
assert(render(ClientTable, { ...clientProps, canEdit: () => true }).includes('title="Editar"'));
const userProps = { users: [{ ...client, role: 'asesor' }], sortBy: 'name', sortOrder: 'asc', onSort: noop, onViewDetail: noop, onEdit: noop, onDelete: noop, canEdit: false, canDelete: false };
const readOnlyUser = render(UserTable, userProps);
assert(!readOnlyUser.includes('title="Editar"'));
assert(!readOnlyUser.includes('title="Eliminar"'));
assert(render(UserTable, { ...userProps, canEdit: true, canDelete: true }).includes('title="Eliminar"'));
const saleProps = { sales: [{ id: 1, numero: 9, clientName: 'Ana', total: 100, date: '2026-11-21', status: 'credito' }], onViewDetail: noop, onDownloadVoucher: noop, onManagePayments: noop, onDelete: noop, canManagePayments: () => false, canVoid: () => false, isAdmin: false };
const readOnlySale = render(SalesTable, saleProps);
assert(!readOnlySale.includes('title="Anular venta"'));
assert.match(readOnlySale, /<button[^>]*disabled[^>]*title="Sin abonos que gestionar"/);
assert(render(SalesTable, { ...saleProps, canVoid: () => true }).includes('title="Anular venta"'));

console.log('DataTable: carga, vacío, recarga, orden, paginación y permisos de Ventas, Clientes y Usuarios, correctos.');
