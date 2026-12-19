/**
 * Imágenes de prueba: una que sirve y dos que el motor del PDF no puede usar. El PNG dañado tiene cabecera válida
 * con transparencia y datos que no son deflate: entregado al motor, revienta en un callback y se lleva el proceso.
 * No se lee el CRC.
 */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');
const WEBP = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64');
const trozoPng = (tipo, datos) => {
  const largo = Buffer.alloc(4);
  largo.writeUInt32BE(datos.length);
  return Buffer.concat([largo, Buffer.from(tipo), datos, Buffer.alloc(4)]);
};
const PNG_DANADO = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  trozoPng('IHDR', Buffer.from([0, 0, 0, 50, 0, 0, 0, 50, 8, 6, 0, 0, 0])),
  trozoPng('IDAT', Buffer.from('esto no es deflate')),
  trozoPng('IEND', Buffer.alloc(0)),
]);

module.exports = { PNG, WEBP, PNG_DANADO };
