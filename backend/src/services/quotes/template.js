const PdfPrinter = require('pdfmake');
const vfsFuentes = require('pdfmake/build/vfs_fonts.js');
const { META } = require('../../catalog/products');
const { fecha, dinero, SECCIONES, titulo, sectionBlock, ticketBlock, bloquesDeHijos } = require('../voucher/sections');

/**
 * El PDF de una cotización (spec 007): cotización + configuración de la agencia → definición de
 * `pdfmake` → Buffer. Mismo mecanismo que el voucher de una venta (spec 011), y a partir de T13
 * las mismas secciones por categoría (`../voucher/sections.js`): cada línea de la cotización
 * guarda el mismo objeto por categoría que una venta (`TicketData`/`HotelData`...), así que se
 * describe con el mismo detalle completo — destino, fechas, aerolínea, hotel, tipo de trámite...—
 * nunca solo el resumen de una línea. Lo único que SIGUE sin mostrarse es lo que no se le enseña
 * al cliente en ningún documento: costo de proveedor, ganancia, método de pago al proveedor
 * (ninguna sección los incluye). La tabla de precios por servicio sí es propia de la cotización
 * (un voucher de venta no la tiene). Subir `TEMPLATE_VERSION` invalida la caché.
 */
// Etiquetas de alojamiento en lenguaje natural: entrada y salida.
const TEMPLATE_VERSION = 16;

const vfs = (vfsFuentes.pdfMake && vfsFuentes.pdfMake.vfs) || vfsFuentes.vfs || vfsFuentes;
const fuente = (archivo) => Buffer.from(vfs[archivo], 'base64');
const impresora = new PdfPrinter({
  Roboto: {
    normal: fuente('Roboto-Regular.ttf'), bold: fuente('Roboto-Medium.ttf'),
    italics: fuente('Roboto-Italic.ttf'), bolditalics: fuente('Roboto-MediumItalic.ttf'),
  },
});

const ESTADO_LABEL = { borrador: 'Borrador', enviada: 'Enviada', aceptada: 'Aceptada', rechazada: 'Rechazada', vencida: 'Vencida' };

const cabecera = (texto, c) => ({ text: texto, style: 'cabecera', fillColor: c.fondo });

/** Las líneas con detalle, agrupadas por categoría — el mismo array que usaría `ticketData`/`hotelData`... de una venta. */
function porCategoria(lineas) {
  const grupos = {};
  for (const l of lineas) {
    if (!l.detalle) continue; // Líneas de antes de T2 (sin `detalle`): solo queda la descripción corta.
    (grupos[l.categoria] ??= []).push(l.detalle);
  }
  return grupos;
}

/**
 * Las fotos de un servicio (spec 021), una fila de miniaturas debajo de su bloque de detalle.
 * `rutas` son las que trae `detalle.images`; `porRuta` es el mapa ruta→Buffer que ya descargó
 * `services/quotes/index.js` (pdfmake necesita los bytes, no una URL). Una ruta sin Buffer
 * (falló la descarga) simplemente no se pinta, no rompe el documento.
 */
// Las fotos van en una cuadrícula de 3 por fila, del ancho útil de la página (carta, 540 pt entre
// márgenes): una sola fila con las 5 se salía por la derecha. Cada foto se encaja en su celda sin
// deformarse, centrada; la última fila se completa con celdas vacías para que no se estiren.
const FOTOS_POR_FILA = 3;
const SEPARACION_FOTOS = 8;
const CELDA_FOTO = [(540 - SEPARACION_FOTOS * (FOTOS_POR_FILA - 1)) / FOTOS_POR_FILA, 120];

function bloqueImagenes(rutas, porRuta) {
  if (!Array.isArray(rutas) || !rutas.length) return [];
  const fotos = rutas.map(r => porRuta[r]).filter(Boolean);
  const filas = [];
  for (let i = 0; i < fotos.length; i += FOTOS_POR_FILA) {
    const fila = fotos.slice(i, i + FOTOS_POR_FILA)
      .map(buffer => ({ width: CELDA_FOTO[0], stack: [{ image: buffer, fit: CELDA_FOTO, alignment: 'center' }] }));
    while (fila.length < FOTOS_POR_FILA) fila.push({ width: CELDA_FOTO[0], text: '' });
    filas.push({ columns: fila, columnGap: SEPARACION_FOTOS, margin: [0, 0, 0, SEPARACION_FOTOS], unbreakable: true });
  }
  return filas.length ? [{ stack: filas, margin: [0, 2, 0, 6] }] : [];
}

/**
 * El documento de un paquete "Por proveedor" (spec 060, ajuste 2026-11-28): a diferencia de las fotos
 * de cotización (varias, en cuadrícula pequeña), este es el único documento del servicio y trae toda
 * su información — itinerario, precios, condiciones —, así que va grande, para que se lea sin
 * problema. `fit` conserva la proporción, nunca la deforma. El alto se deja corto a propósito (no el
 * máximo de la página): como "PAQUETES" va de primero y antes solo hay encabezado y cabecera de
 * cliente, con este tamaño alcanza casi siempre a quedar completo en la primera página — pdfmake no
 * parte una imagen a la mitad, así que si no cupiera pasaría entera a la siguiente, nunca cortada.
 */
function bloqueDocumentoPaquete(buffer) {
  if (!buffer) return [];
  return [{ image: buffer, fit: [540, 480], alignment: 'center', margin: [0, 4, 0, 10] }];
}

/**
 * La definición del documento.
 * @param cotizacion  como la devuelve `quotes.service.js` (`mapCotizacion`): { numero, name,
 *                    clientName, estado, fechaVencimiento, observations, creadoAt, lines:
 *                    [{categoria, descripcion, detalle, precio}], totals: { total } }
 * @param config      { nombre, nit, direccion, telefono, emailContacto, sitioWeb, colores, pie }
 * @param extra       { logo: Buffer|null, aeropuertos: { BOG: { city: 'Bogotá', country: 'Colombia' } }, imagenes: { ruta: Buffer },
 *                      documentosPaquete: { imagenes: { packageId: Buffer }, nombres: { packageId: string }, porProveedorIds: Set<string> }, hoy: Date }
 */
function definicion(cotizacion, config, { logo = null, aeropuertos = {}, imagenes = {}, documentosPaquete = { imagenes: {}, nombres: {}, porProveedorIds: new Set() }, hoy = new Date() } = {}) {
  const c = {
    primario: config.colores?.primario || '#1e293b',
    acento: config.colores?.acento || '#2563eb',
    realce: config.colores?.realce || '#f59e0b',
    tenue: '#64748b', borde: '#e2e8f0', fondo: '#f1f5f9',
  };
  const agencia = config.nombre || 'Agencia';
  const contacto = [config.nit && `NIT ${config.nit}`, config.direccion, config.telefono, config.emailContacto, config.sitioWeb]
    .filter(Boolean).join('  ·  ');

  // El detalle completo de cada servicio, una sección por categoría — igual que el voucher de
  // una venta. Los tiquetes van primero y aparte (itinerario con tramos), como allá.
  const grupos = porCategoria(cotizacion.lines);
  const cuerpo = [];

  // Un servicio adicional enlazado a un paquete (`linkedToPlanIndex`, la posición del paquete entre
  // las líneas `plan` al momento de guardar) se cuelga de él en vez de ir en su propia sección —
  // igual que ya se ve una venta real (`bloquesDeHijos`). El orden de lectura tiene que coincidir con
  // el de guardado para que el índice siga apuntando al paquete correcto: `quotes.service.js::
  // lineasDe` les da a las líneas un `creado_at` propio y estrictamente creciente, así que no empatan
  // entre sí dentro del mismo guardado (ajuste 2026-11-28).
  const planes = grupos.plan || [];
  const hijosPorPlan = planes.map(() => ({}));
  const esHijo = new Set();
  for (const slug of Object.keys(META)) {
    if (slug === 'plan') continue;
    for (const item of grupos[slug] || []) {
      const idx = item.linkedToPlanIndex;
      if (!Number.isInteger(idx) || idx < 0 || idx >= planes.length) continue;
      (hijosPorPlan[idx][slug] ??= []).push(item);
      esHijo.add(item);
    }
  }

  const ticketsSueltos = (grupos.ticket || []).filter(t => !esHijo.has(t));
  if (ticketsSueltos.length) {
    cuerpo.push(titulo('ITINERARIO DE VUELO', c));
    for (const t of ticketsSueltos) {
      cuerpo.push(ticketBlock(t, aeropuertos, c), ...bloqueImagenes(t.images, imagenes));
    }
  }
  for (const section of SECCIONES) {
    const [clave, nombreSeccion] = section;
    const slug = Object.keys(META).find(s => META[s].responseKey === clave);
    const itemsDeCategoria = (grupos[slug] || []).filter(item => !esHijo.has(item));
    if (!itemsDeCategoria.length) continue;
    cuerpo.push(titulo(nombreSeccion, c));
    for (const xOriginal of itemsDeCategoria) {
      // Spec 060 (ajuste 2026-11-28): la línea cotizada nunca trae `packageType` (el formulario de
      // cotizar no lo pide ni pide pasajeros para un paquete "Por proveedor"), así que acá se marca
      // fresco, por `packageId`, para que el `ownBlock` de `planData` use la ficha simple (sin
      // "2 adultos" de un valor por defecto que nunca se llenó) en vez de `packageBlock`.
      const esPorProveedor = clave === 'planData' && xOriginal.packageId != null
        && documentosPaquete.porProveedorIds?.has(String(xOriginal.packageId));
      const x = esPorProveedor ? { ...xOriginal, packageType: 'supplier' } : xOriginal;
      const bloque = sectionBlock(section, x, c);
      if (bloque) cuerpo.push(bloque);
      cuerpo.push(...bloqueImagenes(x.images, imagenes));
      // El documento del paquete "Por proveedor", si es una imagen, se embebe igual que una foto de
      // cotización; si no, al menos su nombre.
      if (clave === 'planData' && x.packageId != null) {
        const idPaquete = String(x.packageId);
        cuerpo.push(...bloqueDocumentoPaquete(documentosPaquete.imagenes[idPaquete]));
        if (!documentosPaquete.imagenes[idPaquete] && documentosPaquete.nombres[idPaquete]) {
          cuerpo.push({ text: `Documento del proveedor: ${documentosPaquete.nombres[idPaquete]}`, fontSize: 8, color: c.tenue, margin: [0, 0, 0, 6] });
        }
      }
      // Los servicios adicionales enlazados a este paquete (tours, tiquetes…), colgados debajo —
      // nunca en su propia sección, ya quedaron fuera de `itemsDeCategoria` más arriba.
      if (clave === 'planData') {
        const idxPlan = planes.indexOf(xOriginal);
        if (idxPlan !== -1) cuerpo.push(...bloquesDeHijos({ ...x, includedProducts: hijosPorPlan[idxPlan] }, aeropuertos, c));
      }
    }
  }

  // La tabla de precios por servicio: la ve el cliente en una cotización (no en un voucher de
  // venta), con el mismo resumen corto que la lista de la pantalla.
  const filas = cotizacion.lines.map(l => [
    META[l.categoria]?.label || l.categoria,
    l.descripcion,
    { text: dinero(l.precio), alignment: 'right' },
  ]);

  const infoCabecera = [
    { stack: [{ text: 'CLIENTE', style: 'etiqueta', color: c.tenue }, { text: cotizacion.clientName || '—', bold: true }] },
    { stack: [{ text: 'FECHA DE EMISIÓN', style: 'etiqueta', color: c.tenue }, { text: fecha(cotizacion.creadoAt) }] },
    { stack: [{ text: 'COTIZACIÓN', style: 'etiqueta', color: c.tenue },
      { text: [{ text: `#${cotizacion.numero ?? cotizacion.id}  `, bold: true, color: c.acento },
        { text: ESTADO_LABEL[cotizacion.estado] || cotizacion.estado, color: c.realce, bold: true, fontSize: 8 }] }] },
  ];
  if (cotizacion.fechaVencimiento) {
    infoCabecera.push({ stack: [{ text: 'VÁLIDA HASTA', style: 'etiqueta', color: c.tenue }, { text: fecha(cotizacion.fechaVencimiento) }] });
  }

  return {
    pageSize: 'LETTER',
    pageMargins: [36, 36, 36, 48],
    info: { title: `Cotización ${cotizacion.numero ?? cotizacion.id}${cotizacion.name ? ` - ${cotizacion.name}` : ''} - ${agencia}`, author: agencia },
    defaultStyle: { font: 'Roboto', fontSize: 9, color: '#0f172a' },
    styles: {
      seccion: { fontSize: 10, bold: true, characterSpacing: 0.5 },
      etiqueta: { fontSize: 7, bold: true },
      valor: { fontSize: 9 },
      cabecera: { fontSize: 7, bold: true, color: '#334155' },
    },
    footer: (pagina, total) => ({
      columns: [
        { text: config.pie || `© ${hoy.getFullYear()} ${agencia}. Documento generado electrónicamente.`, fontSize: 7, color: c.tenue },
        { text: `${pagina} / ${total}`, alignment: 'right', fontSize: 7, color: c.tenue },
      ],
      margin: [36, 16, 36, 0],
    }),
    content: [
      {
        table: { widths: [logo ? 90 : 0, '*'], body: [[
          logo ? { image: logo, fit: [80, 50], margin: [6, 6, 0, 6] } : { text: '' },
          { stack: [
            { text: agencia.toUpperCase(), fontSize: 16, bold: true, color: '#ffffff' },
            { text: 'COTIZACIÓN', fontSize: 8, color: '#ffffff', characterSpacing: 1 },
            ...(cotizacion.name ? [{ text: cotizacion.name, fontSize: 11, bold: true, color: '#ffffff', margin: [0, 2, 0, 0] }] : []),
            ...(contacto ? [{ text: contacto, fontSize: 7, color: '#ffffff', margin: [0, 4, 0, 0] }] : []),
          ], margin: [8, 8, 8, 8] },
        ]] },
        layout: { fillColor: () => c.primario, hLineWidth: () => 0, vLineWidth: () => 0 },
      },
      { columns: infoCabecera, margin: [0, 10, 0, 10] },
      ...cuerpo,
      titulo('DETALLE Y PRECIOS', c),
      {
        table: {
          headerRows: 1,
          widths: ['auto', '*', 'auto'],
          body: [[cabecera('Servicio', c), cabecera('Descripción', c), { ...cabecera('Precio', c), alignment: 'right' }], ...filas],
        },
        layout: 'lightHorizontalLines',
        margin: [0, 0, 0, 6],
      },
      {
        columns: [
          { width: '*', text: '' },
          {
            width: 'auto',
            table: { body: [[{ text: 'TOTAL', bold: true }, { text: dinero(cotizacion.totals.total), bold: true, alignment: 'right' }]] },
            layout: 'noBorders',
          },
        ],
      },
      ...(cotizacion.observations ? [
        { text: 'OBSERVACIONES', style: 'etiqueta', color: c.tenue, margin: [0, 14, 0, 2] },
        { text: cotizacion.observations, fontSize: 8 },
      ] : []),
    ],
  };
}

/** El PDF como Buffer. */
function generar(cotizacion, config, extra) {
  return new Promise((resolver, rechazar) => {
    const doc = impresora.createPdfKitDocument(definicion(cotizacion, config, extra));
    const partes = [];
    doc.on('data', p => partes.push(p));
    doc.on('end', () => resolver(Buffer.concat(partes)));
    doc.on('error', rechazar);
    doc.end();
  });
}

module.exports = { TEMPLATE_VERSION, definicion, generar };
