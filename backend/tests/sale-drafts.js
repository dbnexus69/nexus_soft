/** Borradores de venta (spec 068): resumen, reglas y casos de uso con un repositorio de mentira. Sin BD ni servidor. */
const assert = require('node:assert/strict');
const { summarizeDraft } = require('../src/services/saleDrafts/summary');
const { MAX_DRAFTS_PER_USER, assertNotImpersonating, assertUnderLimit } = require('../src/services/saleDrafts/rules');
const { createSaleDraftService } = require('../src/services/saleDrafts/service');
const { saveSaleDraftSchema, MAX_DRAFT_BYTES } = require('../src/schemas/saleDrafts.schema');

const rejects = async (fn, status, message) => {
  await assert.rejects(fn, (err) => err.statusCode === status, message);
};

(async () => {
  // ── Resumen: nada es obligatorio y nada falla ───────────────────────────────────────────────────────────────
  assert.deepEqual(summarizeDraft({}), { clientName: null, total: 0, servicesCount: 0 }, 'un borrador vacío');
  assert.deepEqual(summarizeDraft(null), { clientName: null, total: 0, servicesCount: 0 }, 'sin datos');
  assert.deepEqual(summarizeDraft([]), { clientName: null, total: 0, servicesCount: 0 }, 'una lista no es un formulario');
  assert.deepEqual(
    summarizeDraft({
      clientData: { name: '  Ana Pérez ' }, total: '1500.5',
      selectedProducts: ['ticket', 'hotel'], payments: [{ amount: 100 }],
      tickets: [{}, {}], hotels: [{}], tours: [],
    }),
    { clientName: 'Ana Pérez', total: 1500.5, servicesCount: 3 },
    'cuenta las líneas de servicio, no las categorías elegidas ni los abonos',
  );
  assert.equal(summarizeDraft({ clientData: { name: '   ' } }).clientName, null, 'un nombre en blanco es sin cliente');
  assert.equal(summarizeDraft({ total: 'abc' }).total, 0, 'un total que no es número es 0');
  assert.equal(summarizeDraft({ total: -5 }).total, 0, 'un total negativo es 0');

  // ── Reglas ──────────────────────────────────────────────────────────────────────────────────────────────────
  assert.equal(MAX_DRAFTS_PER_USER, 20);
  assert.doesNotThrow(() => assertUnderLimit(MAX_DRAFTS_PER_USER - 1), 'el borrador 20 cabe');
  assert.throws(() => assertUnderLimit(MAX_DRAFTS_PER_USER), (e) => e.statusCode === 422 && e.details?.[0]?.field === 'data', 'el 21 es un 422 con su campo');
  assert.throws(() => assertNotImpersonating({ suplantando: true }), (e) => e.statusCode === 400, 'suplantando: 400');
  assert.doesNotThrow(() => assertNotImpersonating({ suplantando: false }));

  // ── Esquema: todo opcional, pero un objeto y con tope ──────────────────────────────────────────────────────
  assert.ok(saveSaleDraftSchema.safeParse({ data: {} }).success, 'un formulario vacío vale');
  assert.ok(!saveSaleDraftSchema.safeParse({ data: [] }).success, 'una lista no');
  assert.ok(saveSaleDraftSchema.safeParse({ data: {}, isReady: true }).success, 'con la marca de listo');
  assert.ok(!saveSaleDraftSchema.safeParse({ data: {}, isReady: 'sí' }).success, 'la marca es true o false');
  assert.ok(!saveSaleDraftSchema.safeParse({}).success, 'sin data no');
  assert.ok(!saveSaleDraftSchema.safeParse({ data: {}, userId: 3 }).success, 'ni campos de más (el dueño lo pone el servidor)');
  assert.ok(!saveSaleDraftSchema.safeParse({ data: { voucher: 'x'.repeat(MAX_DRAFT_BYTES) } }).success, 'ni uno que pase del tope');

  // ── Casos de uso, con un repositorio en memoria ─────────────────────────────────────────────────────────────
  const rows = [];
  let nextId = 1;
  const calls = [];
  const repositoryFor = () => ({
    listByUser: async (userId) => rows.filter((r) => r.user_id === userId),
    findOwned: async (id, userId) => rows.find((r) => r.id === id && r.user_id === userId) || null,
    countByUser: async (userId) => rows.filter((r) => r.user_id === userId).length,
    lockUser: async (userId) => { calls.push(`lock:${userId}`); },
    insert: async ({ userId, data, summary }) => {
      calls.push('insert');
      const row = { id: nextId++, user_id: userId, data, client_name: summary.clientName, total: summary.total, services_count: summary.servicesCount, is_ready: summary.isReady, created_at: new Date(), updated_at: new Date() };
      rows.push(row);
      return { id: row.id, updated_at: row.updated_at };
    },
    updateOwned: async (id, userId, { data, summary, updatedAt }) => {
      const row = rows.find((r) => r.id === id && r.user_id === userId);
      if (!row) return 0;
      Object.assign(row, { data, client_name: summary.clientName, total: summary.total, services_count: summary.servicesCount, is_ready: summary.isReady, updated_at: updatedAt });
      return 1;
    },
    deleteOwned: async (id, userId) => {
      const i = rows.findIndex((r) => r.id === id && r.user_id === userId);
      if (i < 0) return 0;
      rows.splice(i, 1);
      return 1;
    },
  });
  let transactions = 0;
  const service = createSaleDraftService({ db: {}, transaccion: async (fn) => { transactions++; return fn({}); }, repositoryFor });
  const ana = { user: { id: 1 } };
  const beto = { user: { id: 2 } };

  const created = await service.create({ clientData: { name: 'Cliente A' }, total: '200', tickets: [{}] }, ana);
  assert.equal(created.id, 1);
  assert.ok(created.updatedDate && created.updatedTime, 'devuelve el momento en día y hora de Bogotá (spec 048)');
  assert.equal(typeof created.version, 'number', 'y la versión con la que el navegador compara su copia local');
  assert.equal(transactions, 1, 'crear va en una transacción');
  assert.deepEqual(calls, ['lock:1', 'insert'], 'primero el cerrojo, después contar e insertar');

  const list = await service.list(ana);
  assert.equal(list.length, 1);
  assert.deepEqual(
    { id: list[0].id, clientName: list[0].clientName, total: list[0].total, servicesCount: list[0].servicesCount, isReady: list[0].isReady },
    { id: 1, clientName: 'Cliente A', total: 200, servicesCount: 1, isReady: false },
    'el listado sale del resumen guardado',
  );
  assert.equal((await service.list(beto)).length, 0, 'otro usuario no ve los borradores ajenos');

  assert.deepEqual((await service.get('1', ana)).data, { clientData: { name: 'Cliente A' }, total: '200', tickets: [{}] }, 'abre el formulario tal cual');
  await rejects(() => service.get(1, beto), 404, 'el borrador de otro es un 404');
  await rejects(() => service.get('abc', ana), 404, 'un id que no es número es un 404, no un 500');
  await rejects(() => service.get(99, ana), 404, 'uno que no existe, 404');

  const before = (await service.get(1, ana)).version;
  await new Promise((r) => setTimeout(r, 5));
  const updated = await service.update(1, { total: '300' }, ana);
  assert.equal(updated.id, 1);
  assert.ok(updated.version > before, 'editar sube la versión');
  assert.equal((await service.get(1, ana)).version, updated.version, 'y abrirlo la devuelve');
  assert.deepEqual((await service.list(ana))[0].clientName, null, 'al editar, el resumen se recalcula');
  await service.update(1, { total: '300' }, ana, { isReady: true });
  assert.equal((await service.list(ana))[0].isReady, true, 'el asistente lo marca listo al guardar');
  await service.update(1, { total: '300' }, ana);
  assert.equal((await service.list(ana))[0].isReady, false, 'sin la marca, deja de estar listo');
  await rejects(() => service.update(1, {}, beto), 404, 'editar el de otro: 404');
  await rejects(() => service.update(1, {}, { ...ana, suplantando: true }), 400, 'suplantando no se edita');
  await rejects(() => service.create({}, { ...ana, suplantando: true }), 400, 'ni se crea');

  for (let i = 1; i < MAX_DRAFTS_PER_USER; i++) await service.create({}, ana);
  assert.equal((await service.list(ana)).length, MAX_DRAFTS_PER_USER, 'veinte caben');
  await rejects(() => service.create({}, ana), 422, 'el 21 no');
  assert.ok((await service.create({}, beto)).id, 'el tope es por usuario');

  await rejects(() => service.remove(1, beto), 404, 'descartar el de otro: 404');
  await service.remove(1, ana);
  await rejects(() => service.get(1, ana), 404, 'descartado ya no existe');
  await rejects(() => service.remove(1, ana), 404, 'descartarlo dos veces: 404');

  console.log('Borradores de venta: resumen, reglas, esquema y casos de uso, en orden.');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
