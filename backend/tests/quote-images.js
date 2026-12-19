/**
 * Imágenes en los servicios de una cotización (specs 021 y 023), sin BD ni Storage. Base de mentira
 * (`support/fakeDb.js`) y un almacenamiento de mentira que guarda los archivos en memoria; el servicio,
 * el filtro de subida y la validación de la imagen son los reales.
 *
 * Solo PNG o JPG legibles, hasta 5 por línea, no en una cotización cerrada ni en una línea ajena, borrar por
 * índice, guardar solo conserva las fotos que ya eran suyas, duplicar copia los archivos y guardar sin una foto
 * la borra del bucket. Que otra agencia no la alcance (RLS), la URL firmada real y el PDF con la foto siguen en
 * `test:cotizacion-imagenes`.
 */
const assert = require('node:assert/strict');
const { reset, falla, nada } = require('./support/fakeDb');
const { PNG, WEBP, PNG_DANADO } = require('./support/images');
const almacenamiento = require('../src/utils/almacenamiento');

// El bucket, en memoria.
const bucket = new Map();
almacenamiento.subir = async (_b, nombre, contenido) => { bucket.set(nombre, contenido); };
almacenamiento.borrar = async (_b, nombres) => { for (const n of [].concat(nombres)) bucket.delete(n); };
almacenamiento.copiar = async (_b, desde, hacia) => { bucket.set(hacia, bucket.get(desde)); };
almacenamiento.firmar = async (_b, nombre) => `https://storage.local/firmada/${nombre}?token=x`;

const quotesService = require('../src/services/quotes.service');
const { uploadQuoteImage } = require('../src/middleware/uploadQuoteImage');

// Una cotización con una línea de hotel; `estado` y las fotos de la línea se pueden cambiar por caso.
function cotizacion({ estado = 'borrador', imagenes = [], usuario = 1 } = {}) {
  const linea = { id: 'l1', cotizacion_id: 5, categoria: 'hotel', detalle: { hotelName: 'Hotel', destination: 'Cartagena', supplierCost: 0, ta: 100000, images: [...imagenes] } };
  const estadoCaso = { linea, escrituras: [] };
  reset({
    'cotizaciones.findFirst': () => ({ id: 5, estado, usuario_id: usuario, creado_at: new Date(), fecha_vencimiento: null }),
    'detalle_cotizacion.findFirst': ({ where }) => (where.id === 'l1' && where.cotizacion_id === 5 ? linea : null),
    'detalle_cotizacion.findMany': () => [linea],
    'detalle_cotizacion.update': ({ where, data }) => { estadoCaso.escrituras.push({ where, data }); if (where.id === 'l1') linea.detalle = data.detalle; return {}; },
    'detalle_cotizacion.createMany': ({ data }) => { estadoCaso.creadas = data; return { count: data.length }; },
    'cotizaciones.create': ({ data }) => ({ id: 6, ...data }),
  });
  return estadoCaso;
}
const alcance = { user: { id: 1 }, permissionScope: 'all' };
const foto = (buffer = PNG, mimetype = 'image/png') => ({ buffer, mimetype, originalname: 'foto' });
quotesService.getQuoteById = async () => ({ id: 5 });

// El filtro de subida: solo PNG o JPG.
// `fileFilter` vive en las opciones del middleware: se prueba con un formulario simulado.
const pasaFiltro = (mimetype) => new Promise((resolve) => {
  const boundary = 'x';
  const cuerpo = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="f"\r\nContent-Type: ${mimetype}\r\n\r\n`),
    PNG, Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const { Readable } = require('node:stream');
  const req = Object.assign(Readable.from([cuerpo]), {
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}`, 'content-length': String(cuerpo.length) },
  });
  uploadQuoteImage.single('image')(req, {}, (err) => resolve(err ? err.statusCode : 'ok'));
});

(async () => {
  // ── Tipos y contenido ─────────────────────────────────────────────────────────────────────────
  assert.equal(await pasaFiltro('image/png'), 'ok', 'un PNG pasa el filtro de subida');
  assert.equal(await pasaFiltro('image/jpeg'), 'ok', 'un JPG también');
  assert.equal(await pasaFiltro('image/gif'), 422, 'un GIF: 422');
  assert.equal(await pasaFiltro('image/webp'), 422, 'un WebP: 422');

  let caso = cotizacion();
  await quotesService.addLineImage(5, 'l1', foto(), alcance);
  assert.equal(caso.linea.detalle.images.length, 1, 'sube la primera imagen');
  assert.match(caso.linea.detalle.images[0], /^5\/l1\/[0-9a-f-]+\.png$/, 'se guarda la ruta del bucket, no base64 ni una URL');
  assert.ok(bucket.has(caso.linea.detalle.images[0]), 'y el archivo está en el bucket');
  await falla(() => quotesService.addLineImage(5, 'l1', foto(WEBP, 'image/png'), alcance), 422, null, 'una WebP con tipo PNG: 422 por su contenido');
  await falla(() => quotesService.addLineImage(5, 'l1', foto(PNG_DANADO), alcance), 422, null, 'una foto dañada: 422');
  await falla(() => quotesService.addLineImage(5, 'l1', foto(PNG, 'image/gif'), alcance), 400, null, 'un tipo que no es PNG ni JPG: 400');
  await falla(() => quotesService.addLineImage(5, 'l1', { buffer: Buffer.alloc(0), mimetype: 'image/png' }, alcance), 400, null, 'sin archivo: 400');
  assert.equal(caso.linea.detalle.images.length, 1, 'lo rechazado no se añadió');

  // ── Tope, línea ajena, cotización cerrada y de otro asesor ────────────────────────────────────
  caso = cotizacion({ imagenes: ['5/l1/a.png', '5/l1/b.png', '5/l1/c.png', '5/l1/d.png', '5/l1/e.png'] });
  const antes = bucket.size;
  await falla(() => quotesService.addLineImage(5, 'l1', foto(), alcance), 400, 'máximo de 5', 'una sexta: 400');
  assert.equal(bucket.size, antes, 'y no sube el archivo');
  cotizacion();
  await falla(() => quotesService.addLineImage(5, 'otra', foto(), alcance), 404, null, 'una línea que no es de esta cotización: 404');
  cotizacion({ estado: 'aceptada' });
  await falla(() => quotesService.addLineImage(5, 'l1', foto(), alcance), 400, null, 'una cotización aceptada no admite imágenes nuevas: 400');
  await falla(() => quotesService.removeLineImage(5, 'l1', 0, alcance), 400, null, 'ni borrar las suyas');
  cotizacion({ usuario: 2 });
  await falla(() => quotesService.addLineImage(5, 'l1', foto(), { user: { id: 1 }, permissionScope: 'own' }), 403, null, 'la de otro asesor: 403');

  // Si escribir la línea falla, el archivo recién subido se borra.
  caso = cotizacion();
  const tamano = bucket.size;
  reset({
    'cotizaciones.findFirst': () => ({ id: 5, estado: 'borrador', usuario_id: 1 }),
    'detalle_cotizacion.findFirst': () => caso.linea,
    'detalle_cotizacion.update': () => { throw new Error('fallo al escribir'); },
  });
  await assert.rejects(() => quotesService.addLineImage(5, 'l1', foto(), alcance));
  assert.equal(bucket.size, tamano, 'si falla la línea, el archivo no queda huérfano');

  // ── Borrar por índice ─────────────────────────────────────────────────────────────────────────
  bucket.set('5/l1/a.png', PNG); bucket.set('5/l1/b.png', PNG);
  caso = cotizacion({ imagenes: ['5/l1/a.png', '5/l1/b.png'] });
  await quotesService.removeLineImage(5, 'l1', 0, alcance);
  assert.deepEqual(caso.linea.detalle.images, ['5/l1/b.png'], 'borra la primera: queda 1');
  assert.ok(!bucket.has('5/l1/a.png'), 'y sale del bucket');
  await falla(() => quotesService.removeLineImage(5, 'l1', 3, alcance), 400, null, 'un índice que no existe: 400');
  await falla(() => quotesService.removeLineImage(5, 'l1', 'x', alcance), 400, null, 'uno que no es número: 400');

  // ── Guardar: solo las fotos que ya eran suyas; las que se quitan salen del bucket ─────────────
  bucket.set('5/l1/b.png', PNG);
  caso = cotizacion({ imagenes: ['5/l1/b.png'] });
  const firmada = 'https://storage.local/firmada/5/l1/b.png?token=x';
  await quotesService.updateQuote(5, { hotelData: [{ ...caso.linea.detalle, images: [firmada, 'otra-cotizacion/inventada.png'] }] }, alcance);
  assert.deepEqual(caso.creadas[0].detalle.images, ['5/l1/b.png'], 'conserva la suya (también firmada) y descarta la inventada');
  assert.ok(bucket.has('5/l1/b.png'), 'sin borrar la que se queda');
  caso = cotizacion({ imagenes: ['5/l1/b.png'] });
  await quotesService.updateQuote(5, { hotelData: [{ ...caso.linea.detalle, images: [] }] }, alcance);
  assert.ok(!bucket.has('5/l1/b.png'), 'guardar sin la foto la borra del bucket');

  // ── Duplicar: la copia tiene sus propios archivos ─────────────────────────────────────────────
  bucket.set('5/l1/b.png', PNG);
  caso = cotizacion({ imagenes: ['5/l1/b.png'] });
  await quotesService.duplicateQuote(5, alcance);
  assert.ok(!('images' in caso.creadas[0].detalle), 'la línea nueva nace sin fotos');
  const copia = caso.escrituras.find(e => e.where.id !== 'l1');
  assert.equal(copia.data.detalle.images.length, 1, 'y luego recibe la copia de la suya');
  assert.match(copia.data.detalle.images[0], /^6\//, 'bajo la carpeta de la copia');
  assert.ok(bucket.has(copia.data.detalle.images[0]) && bucket.has('5/l1/b.png'), 'con su propio archivo, sin tocar el original');
  nada('detalle_cotizacion.deleteMany', 'duplicar no toca las líneas del original');

  console.log('quote-images: todo en verde');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
