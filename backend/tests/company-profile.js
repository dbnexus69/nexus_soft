/**
 * Perfil de la empresa y sus imágenes (specs 011, 040 y 057), sin BD ni Storage. Base de mentira
 * (`support/fakeDb.js`), un almacenamiento en memoria y el esquema y el servicio reales.
 *
 * Lo que se guarda y cómo se borra (vacío es null; `voucherTerminos: null` vuelve a los de por defecto), lo que
 * rechaza el esquema, y que el logo y las imágenes del voucher sean PNG o JPG legibles, con un nombre por su
 * contenido y sin dejar la anterior en el bucket. Que la agencia no toque otras columnas ni otra fila (disparador
 * y RLS), las URLs firmadas reales, el voucher en PDF y su envío siguen en `test:voucher`.
 */
const assert = require('node:assert/strict');
const { Prisma } = require('@prisma/client');
const { reset, falla, nada, captura } = require('./support/fakeDb');
const { PNG, WEBP, PNG_DANADO } = require('./support/images');
const almacenamiento = require('../src/utils/almacenamiento');
const tenant = require('../src/config/tenant');

const bucket = new Map();
almacenamiento.subir = async (_b, nombre, contenido) => { bucket.set(nombre, contenido); };
almacenamiento.borrar = async (_b, nombres) => { for (const n of [].concat(nombres)) bucket.delete(n); };
almacenamiento.firmar = async (_b, nombre) => `https://storage.local/firmada/${nombre}`;
tenant.empresaActual = () => 1;
tenant.conEmpresa = (_id, fn) => fn();

const { updateCompanyProfileSchema } = require('../src/schemas/companyProfile.schema');
const perfil = require('../src/services/companyProfile.service');

const empresa = (extra = {}) => ({ id: 1, slug: 'agencia-a', nombre: 'Agencia A', nit: '900123456-8', voucher_terminos: null, ...extra });
const campos = (r) => (r.success ? [] : r.error.issues.map(i => i.path.join('.')));

(async () => {
  // ── El esquema ────────────────────────────────────────────────────────────────────────────────
  const malo = updateCompanyProfileSchema.safeParse({
    nit: '12345', colorPrimario: 'rojo', sitioWeb: 'viajes.co',
    voucherTerminos: Array.from({ length: 16 }, (_, i) => ({ titulo: `C${i}`, texto: 'x' })),
  });
  assert.ok(['colorPrimario', 'nit', 'sitioWeb', 'voucherTerminos'].every(c => campos(malo).includes(c)),
    `NIT sin la base de 9 o 10 dígitos, color, web sin http y 16 cláusulas: 422 con cada campo (${campos(malo)})`);
  const datos = {
    nombreComercial: 'Viajes A', nit: '900123456-8', direccion: 'Calle 1 # 2-3', telefono: '+57 300 123 4567',
    emailContacto: 'hola@viajes-a.co', sitioWeb: 'https://viajes-a.co', colorPrimario: '#112233',
    voucherPie: 'Gracias por viajar con nosotros', voucherTerminos: [{ titulo: 'Equipaje', texto: 'Según la tarifa de cada aerolínea.' }],
  };
  assert.ok(updateCompanyProfileSchema.safeParse(datos).success, 'un perfil completo y válido pasa');

  // ── Guardar: cada campo a su columna; vacío borra; null vuelve a los términos por defecto ─────
  const escrito = {};
  reset({ 'empresas.findFirst': () => empresa(), 'empresas.update': captura(escrito, 'update', ({ data }) => empresa(data)) });
  const leido = await perfil.actualizar(updateCompanyProfileSchema.parse(datos));
  assert.deepEqual(escrito.update.where, { id: 1 }, 'escribe solo la fila de su agencia');
  assert.equal(escrito.update.data.nombre_comercial, 'Viajes A');
  assert.deepEqual(escrito.update.data.voucher_terminos, datos.voucherTerminos);
  assert.ok(Object.entries(datos).every(([k, v]) => JSON.stringify(leido[k]) === JSON.stringify(v)), 'y responde lo guardado');
  assert.ok(!('estado' in escrito.update.data) && !('slug' in escrito.update.data), 'nunca escribe columnas que no son del perfil');

  await perfil.actualizar(updateCompanyProfileSchema.parse({ direccion: '', voucherTerminos: null }));
  assert.deepEqual(escrito.update.data, { direccion: null, voucher_terminos: Prisma.DbNull },
    'un texto vacío borra el dato y null guarda NULL de SQL (los términos por defecto), sin tocar lo demás');
  const sinTerminos = await perfil.perfil();
  assert.ok(sinTerminos.voucherTerminos === null && sinTerminos.defaultTermTitles.length > 0, 'se leen como null, con los títulos de por defecto');

  // ── Imágenes: PNG o JPG legibles ──────────────────────────────────────────────────────────────
  const fichero = (buffer, mimetype) => ({ buffer, mimetype });
  reset({ 'empresas.findFirst': () => empresa() });
  const rechaza = async (fn, campo, mensaje) => {
    await assert.rejects(fn, (e) => e.statusCode === 422 && e.details?.[0]?.field === campo, mensaje);
  };
  await rechaza(() => perfil.guardarLogo(1, fichero(PNG, 'image/gif')), 'logo', 'un GIF: 422 en el campo logo');
  await rechaza(() => perfil.guardarLogo(1, fichero(WEBP, 'image/webp')), 'logo', 'un logo WebP: 422 en el campo logo');
  await rechaza(() => perfil.guardarImagenEncabezado(1, fichero(WEBP, 'image/webp')), 'imagen', 'un encabezado WebP: 422 en el campo imagen');
  await rechaza(() => perfil.guardarImagenPie(1, fichero(PNG_DANADO, 'image/png')), 'imagen', 'un PNG dañado: 422 en el campo imagen');
  await rechaza(() => perfil.guardarLogo(1, fichero(Buffer.alloc(0), 'image/png')), 'logo', 'sin archivo: 422');
  nada(/empresas\.update/, 'lo rechazado no se guarda');
  assert.equal(bucket.size, 0, 'ni se sube');

  // ── Un nombre por su contenido, y la anterior sale del bucket ─────────────────────────────────
  bucket.set('logo-viejo.png', PNG);
  const subida = {};
  reset({ 'empresas.findFirst': () => empresa({ logo_url: 'logo-viejo.png' }), 'empresas.update': captura(subida, 'update', {}) });
  const conLogo = await perfil.guardarLogo(1, fichero(PNG, 'image/png'));
  assert.match(conLogo.logo_url, /^logo-[0-9a-f]{16}\.png$/, 'el logo se llama por la huella de su contenido');
  assert.deepEqual(subida.update.data, { logo_url: conLogo.logo_url });
  assert.ok(bucket.has(conLogo.logo_url) && !bucket.has('logo-viejo.png'), 'sube el nuevo y borra el anterior');
  reset({ 'empresas.findFirst': () => empresa(), 'empresas.update': () => ({}) });
  const encabezado = await perfil.guardarImagenEncabezado(1, fichero(PNG, 'image/png'));
  assert.match(encabezado.voucher_encabezado_imagen, /^encabezado-/, 'el encabezado, a su columna y con su prefijo');
  const pie = await perfil.guardarImagenPie(1, fichero(PNG, 'image/png'));
  assert.match(pie.voucher_pie_imagen, /^pie-/, 'el pie, a la suya');

  // ── Quitar una imagen del voucher ─────────────────────────────────────────────────────────────
  const quitado = {};
  reset({ 'empresas.findFirst': () => empresa({ voucher_encabezado_imagen: encabezado.voucher_encabezado_imagen }), 'empresas.update': captura(quitado, 'update', {}) });
  await perfil.quitarImagenEncabezado();
  assert.deepEqual(quitado.update.data, { voucher_encabezado_imagen: null }, 'quitar el encabezado deja la columna en null');
  assert.ok(!bucket.has(encabezado.voucher_encabezado_imagen), 'y lo borra del bucket');
  reset({ 'empresas.findFirst': () => empresa() });
  await perfil.quitarImagenEncabezado();
  nada(/empresas\.update/, 'quitar otra vez no escribe ni falla');

  reset({ 'empresas.findFirst': () => null });
  await falla(() => perfil.perfil(), 404, null, 'sin empresa en el contexto: 404');

  console.log('company-profile: todo en verde');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
