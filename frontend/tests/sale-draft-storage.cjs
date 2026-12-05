/**
 * La copia local de los borradores de venta (spec 068, `utils/saleDraftStorage.ts`): una clave por venta en curso,
 * qué copia gana al abrir un borrador del servidor, quitar los vouchers antes de guardarlo y olvidar las de un
 * usuario al cerrar sesión. jsdom para `localStorage`, sin aplicación, navegador ni BD.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { JSDOM } = require('jsdom');

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
globalThis.localStorage = dom.window.localStorage;

for (const extension of ['.ts', '.tsx']) {
  require.extensions[extension] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText, file);
}

const storage = require(path.resolve(__dirname, '../src/utils/saleDraftStorage.ts'));
const { localDraftKey, readLocalDraft, writeLocalDraft, removeLocalDraft, pickDraftToOpen, withoutFiles, forgetUserDrafts } = storage;

// ── Una clave por venta en curso, con la agencia dentro ──────────────────────────────────────────────────────────
const nueva = localDraftKey(7, 3);
const delBorrador = localDraftKey(7, 3, 12);
assert.equal(nueva, 'nexus_new_sale_draft_7_3', 'la venta nueva conserva la clave de siempre');
assert.equal(delBorrador, 'nexus_new_sale_draft_7_3_d12', 'cada borrador del servidor tiene la suya');
assert.notEqual(localDraftKey(8, 3), nueva, 'otra agencia, otra clave (suplantación)');
assert.equal(localDraftKey(undefined, undefined), 'nexus_new_sale_draft_sin-empresa_unknown');

// ── Leer y escribir: memoria primero, y el formato anterior a la spec 068 se sigue leyendo ──────────────────────────
writeLocalDraft(nueva, { form: { total: '100' } });
writeLocalDraft(delBorrador, { form: { total: '200' }, serverVersion: 5 });
assert.deepEqual(readLocalDraft(nueva), { form: { total: '100' } }, 'la venta nueva');
assert.deepEqual(readLocalDraft(delBorrador), { form: { total: '200' }, serverVersion: 5 }, 'el borrador no pisa a la venta nueva');
const vieja = localDraftKey(7, 4);
localStorage.setItem(vieja, JSON.stringify({ total: '50', selectedProducts: [] }));
assert.deepEqual(readLocalDraft(vieja), { form: { total: '50', selectedProducts: [] } }, 'un formulario a secas (antes de la spec 068) se lee como venta nueva');
localStorage.setItem(localDraftKey(7, 5), '{roto');
assert.equal(readLocalDraft(localDraftKey(7, 5)), null, 'un JSON dañado es como no tener copia');
removeLocalDraft(nueva);
assert.equal(readLocalDraft(nueva), null, 'quitada de memoria y de localStorage');

// ── Qué se abre: la copia local solo si sigue sobre la versión del servidor ─────────────────────────────────────
const servidor = { id: 12, version: 5, data: { total: 'servidor' }, updatedDate: '2026-12-05', updatedTime: '10:00' };
assert.deepEqual(pickDraftToOpen(servidor, { form: { total: 'local' }, serverVersion: 5 }), { total: 'local' }, 'misma versión: los cambios locales sin guardar');
assert.deepEqual(pickDraftToOpen(servidor, { form: { total: 'local' }, serverVersion: 4 }), { total: 'servidor' }, 'otro equipo lo guardó después: el del servidor');
assert.deepEqual(pickDraftToOpen(servidor, { form: { total: 'local' } }), { total: 'servidor' }, 'una copia sin versión no gana');
assert.deepEqual(pickDraftToOpen(servidor, null), { total: 'servidor' }, 'sin copia local, el del servidor');

// ── Sin archivos para el servidor ─────────────────────────────────────────────────────────────────────────────
const conArchivos = {
  total: '10', selectedProducts: ['hotel'],
  hotels: [{ hotelName: 'A', voucher: { base64: 'data:x', name: 'v.pdf' } }, { hotelName: 'B', vouchers: [{ base64: 'data:y' }] }],
  tours: [{ name: 'T' }],
};
const limpio = withoutFiles(conArchivos);
assert.equal(limpio.removedFiles, true, 'avisa de que quitó vouchers');
assert.deepEqual(limpio.form.hotels, [{ hotelName: 'A' }, { hotelName: 'B' }], 'quita voucher y vouchers de cada línea');
assert.deepEqual(limpio.form.tours, [{ name: 'T' }], 'lo demás queda igual');
assert.deepEqual(limpio.form.selectedProducts, ['hotel']);
assert.ok(conArchivos.hotels[0].voucher, 'no toca el formulario original: el asistente conserva sus archivos');
assert.equal(withoutFiles({ hotels: [{ hotelName: 'A', voucher: undefined, vouchers: [] }] }).removedFiles, false, 'campos vacíos no son archivos');

// ── Cerrar sesión olvida las copias del usuario, también las de sus borradores ───────────────────────────────────
writeLocalDraft(localDraftKey(7, 3), { form: {} });
writeLocalDraft(localDraftKey(7, 3, 12), { form: {} });
writeLocalDraft(localDraftKey(9, 3, 40), { form: {} });
writeLocalDraft(localDraftKey(7, 33), { form: {} });
writeLocalDraft(localDraftKey(7, 13, 3), { form: {} });
forgetUserDrafts(3);
assert.equal(readLocalDraft(localDraftKey(7, 3)), null, 'su venta nueva');
assert.equal(readLocalDraft(localDraftKey(7, 3, 12)), null, 'sus borradores');
assert.equal(readLocalDraft(localDraftKey(9, 3, 40)), null, 'en cualquier agencia');
assert.ok(readLocalDraft(localDraftKey(7, 33)), 'no la del usuario 33');
assert.ok(readLocalDraft(localDraftKey(7, 13, 3)), 'ni la del borrador 3 de otro usuario');

console.log('Copia local de los borradores de venta: claves, apertura, archivos y cierre de sesión, en orden.');
