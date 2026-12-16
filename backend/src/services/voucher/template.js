const PdfPrinter = require('pdfmake');
const vfsFuentes = require('pdfmake/build/vfs_fonts.js');
const TERMINOS_POR_DEFECTO = require('./terminosPorDefecto');
const { fecha, dinero, SECCIONES, titulo, tarjeta, rejilla, sectionBlock, ticketBlock, bloquesDeHijos } = require('./sections');
const { dimensiones } = require('./dimensionesImagen');
const { imagenSana } = require('./imagenSegura');

/**
 * El voucher en PDF (spec 011): venta + configuración de la agencia → definición de `pdfmake` → Buffer.
 *
 * Reproduce lo que mostraba `VoucherPDF.tsx` en el navegador, con la marca de la agencia (logo, colores, datos de
 * contacto, términos y pie). Cada categoría de producto es una entrada de `SECCIONES` (`./sections.js`, compartida
 * con el PDF de la cotización): título y pares etiqueta/valor; un valor vacío no se pinta. Subir
 * `TEMPLATE_VERSION` cuando cambie el diseño invalida la caché.
 */
// Etiquetas de alojamiento en lenguaje natural: entrada y salida.
const TEMPLATE_VERSION = 20;

/** El número visible de la venta con cuatro cifras (0005), el mismo que muestra la pantalla de ventas. */
const saleNumber = (sale) => String(sale.numero ?? sale.id).padStart(4, '0');

/**
 * Nombre del PDF al descargarlo o adjuntarlo: cliente y número («Ana Perez - 0005.pdf»). Sin tildes ni signos:
 * viaja en la cabecera `Content-Disposition`, donde un carácter fuera de ASCII puede romper la descarga.
 */
function voucherFileName(sale) {
  const client = String(sale.clientName || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 -]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
  return `${client || 'Voucher'} - ${saleNumber(sale)}.pdf`;
}

const vfs = (vfsFuentes.pdfMake && vfsFuentes.pdfMake.vfs) || vfsFuentes.vfs || vfsFuentes;
const fuente = (archivo) => Buffer.from(vfs[archivo], 'base64');
const impresora = new PdfPrinter({
  Roboto: {
    normal: fuente('Roboto-Regular.ttf'), bold: fuente('Roboto-Medium.ttf'),
    italics: fuente('Roboto-Italic.ttf'), bolditalics: fuente('Roboto-MediumItalic.ttf'),
  },
});

const ANCHO_PAGINA = 612; // LETTER, a 72 pt por pulgada
const SEPARACION_ENCABEZADO = 14;
// Lo que se reserva al texto del pie encima de la imagen: caben las líneas de los 300 caracteres de `voucher_pie`.
const RESERVA_TEXTO_PIE = 56;

/** ¿Puede ir esta imagen en un PDF? Primero `imagenSana`: lo que el motor no sobrevive no debe llegarle. Nunca lanza. */
function imagenUtilizable(buffer) {
  if (!imagenSana(buffer)) return false;
  try {
    impresora.createPdfKitDocument({ content: [{ image: buffer, width: 1 }] }).end();
    return true;
  } catch {
    return false;
  }
}

/**
 * La imagen guardada, o null si ya no sirve para un PDF (un WebP o un archivo dañado de antes de validar al subir).
 * Una imagen de adorno no puede impedir que salga un voucher: sin ella, sale con lo que tenga por defecto.
 */
function soloUtilizable(buffer, etiqueta) {
  if (!buffer) return null;
  if (imagenUtilizable(buffer)) return buffer;
  console.warn('[PDF_IMAGE_SKIPPED]', etiqueta);
  return null;
}

/**
 * La definición del documento.
 * @param venta   la venta como la devuelve `getSaleById` + `getSaleProducts`
 * @param config  { nombre, nit, direccion, telefono, emailContacto, sitioWeb, colores: { primario, acento, realce }, pie, terminos }
 * @param extra   { logo, encabezadoImagen, pieImagen: Buffer|null, aeropuertos: { BOG: { city: 'Bogotá', country: 'Colombia' } }, hoy: Date }
 */
function definicion(venta, config, { logo = null, encabezadoImagen = null, pieImagen = null, aeropuertos = {}, hoy = new Date() } = {}) {
  const c = {
    primario: config.colores?.primario || '#1e293b',
    acento: config.colores?.acento || '#2563eb',
    realce: config.colores?.realce || '#f59e0b',
    tenue: '#64748b', borde: '#e2e8f0', fondo: '#f1f5f9',
  };
  const agencia = config.nombre || 'Agencia';
  const contacto = [config.nit && `NIT ${config.nit}`, config.direccion, config.telefono, config.emailContacto, config.sitioWeb]
    .filter(Boolean).join('  ·  ');
  // Spec 057: con imagen de encabezado la banda de color (logo, nombre y contacto) no se pinta. Los datos van al pie
  // de cada página, salvo que la agencia diga que su imagen ya los muestra; el texto del pie pasa al final.
  const companyInFooter = Boolean(encabezadoImagen) && !config.imagenConDatos;
  // Dos columnas de igual ancho y una línea por dato de contacto, con cortes suaves (un espacio de ancho cero) tras
  // «@», «.» y «/» y cada 24 caracteres seguidos sin espacio: así un dato largo se parte dentro de su columna y no la
  // desborda ni empuja a la otra. La altura del pie se mide (abajo) y se reserva en el margen: con una altura fija o
  // estimada, el final de un dato o el número de página quedaban fuera de la página (spec 057).
  const softBreaks = (text) => String(text)
    .replace(/([@./])/g, '$1\u200B')
    .replace(/([^\s\u200B]{24})(?=[^\s\u200B])/g, '$1\u200B');
  const companyRight = [config.telefono, config.emailContacto, config.sitioWeb].filter(Boolean);
  const companyFooter = (page, total) => ({
    table: { widths: ['*', '*'], body: [[
      { stack: [
        { text: [{ text: softBreaks(agencia), bold: true, color: c.primario }, ...(config.nit ? [{ text: `  ·  NIT ${config.nit}` }] : [])] },
        ...(config.direccion ? [{ text: softBreaks(config.direccion) }] : []),
      ] },
      { stack: [
        ...companyRight.map(text => ({ text: softBreaks(text), alignment: 'right' })),
        { text: `${page} / ${total}`, alignment: 'right' },
      ] },
    ]] },
    layout: { hLineWidth: (i) => (i === 0 ? 0.6 : 0), vLineWidth: () => 0, hLineColor: () => c.borde, paddingLeft: (i) => (i === 1 ? 6 : 0), paddingRight: (i) => (i === 0 ? 6 : 0), paddingTop: () => 4, paddingBottom: () => 0 },
    fontSize: 6.5, color: c.tenue, margin: [36, 10, 36, 0],
  });
  // La altura que reserva el pie es la que ocupa de verdad: se maqueta una vez, con el número de página más ancho, y
  // se lee dónde queda una marca puesta debajo. Estimarla por caracteres fallaba con cortes suaves y letras anchas.
  const footerReserve = companyInFooter
    ? Math.max(RESERVA_TEXTO_PIE, Math.ceil(measuredHeight(companyFooter(999, 999))) + 6)
    : RESERVA_TEXTO_PIE;
  // Spec 074: `getSaleById` también lista los pagos revertidos (para el historial); en el voucher solo cuentan los vigentes.
  const pagosVigentes = (venta.payments || []).filter(p => !p.reverted);
  const pagado = pagosVigentes.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const terminos = (Array.isArray(config.terminos) ? config.terminos : TERMINOS_POR_DEFECTO)
    .map(t => ({ titulo: t.titulo, texto: String(t.texto).replaceAll('{agencia}', agencia) }));

  const cuerpo = [];
  if (venta.ticketData?.length) {
    cuerpo.push(titulo('ITINERARIO DE VUELO', c), ...venta.ticketData.map(t => ticketBlock(t, aeropuertos, c)));
  }
  for (const section of SECCIONES) {
    const [clave, nombre] = section;
    const items = (venta[clave] || []).map(x => sectionBlock(section, x, c)).filter(Boolean);
    if (items.length) cuerpo.push(titulo(nombre, c), ...items);
    // Los servicios que cuelgan de un paquete no están en su sección: salen debajo de él.
    if (clave === 'planData') {
      for (const plan of venta.planData || []) cuerpo.push(...bloquesDeHijos(plan, aeropuertos, c));
    }
  }

  // `header`/`footer` de pdfmake dibujan de borde a borde de la página (sin los márgenes de `content`): es
  // la única forma de que las imágenes propias toquen las esquinas. Su tamaño sale de la proporción REAL
  // de cada una (con un alto fijo, una imagen menos alta quedaba angosta — bug del 2026-11-07), con un alto
  // máximo para que una vertical no se coma media página: esa queda más angosta y va centrada.
  const aAnchoCompleto = (buffer, porDefecto, max) => {
    const d = dimensiones(buffer);
    if (!d) return { ancho: ANCHO_PAGINA, alto: porDefecto };
    const alto = ANCHO_PAGINA * (d.height / d.width);
    return alto <= max ? { ancho: ANCHO_PAGINA, alto } : { ancho: max * (d.width / d.height), alto: max };
  };
  const centrado = (medida) => (ANCHO_PAGINA - medida.ancho) / 2;
  const medidaEncabezado = encabezadoImagen ? aAnchoCompleto(encabezadoImagen, 130, 220) : null;
  const medidaPie = pieImagen ? aAnchoCompleto(pieImagen, 60, 150) : null;

  return {
    pageSize: 'LETTER',
    pageMargins: [
      36,
      medidaEncabezado ? medidaEncabezado.alto + SEPARACION_ENCABEZADO : 36,
      36,
      medidaPie ? footerReserve + medidaPie.alto : Math.max(48, companyInFooter ? footerReserve : 48),
    ],
    info: { title: `Voucher ${saleNumber(venta)} - ${agencia}`, author: agencia },
    defaultStyle: { font: 'Roboto', fontSize: 9, color: '#0f172a' },
    styles: {
      seccion: { fontSize: 10, bold: true, characterSpacing: 0.5 },
      etiqueta: { fontSize: 7, bold: true },
      valor: { fontSize: 9 },
      cabecera: { fontSize: 7, bold: true, color: '#334155' },
    },
    ...(venta.status === 'anulado' ? { watermark: { text: 'ANULADA', color: '#dc2626', opacity: 0.15, bold: true } } : {}),
    ...(medidaEncabezado ? {
      header: () => ({ image: encabezadoImagen, width: medidaEncabezado.ancho, height: medidaEncabezado.alto, margin: [centrado(medidaEncabezado), 0, 0, 0] }),
    } : {}),
    footer: (pagina, total) => ({
      stack: [
        companyInFooter ? companyFooter(pagina, total) : {
          columns: [
            { text: config.pie || `© ${hoy.getFullYear()} ${agencia}. Documento generado electrónicamente.`, fontSize: 7, color: c.tenue },
            { text: `${pagina} / ${total}`, alignment: 'right', fontSize: 7, color: c.tenue },
          ],
          margin: [36, 16, 36, 0],
        },
        // Fuera del flujo: `absolutePosition` aquí se mide desde el inicio del pie, así que `y` la deja a ras del
        // borde. Dentro del flujo quedaba un hueco abajo, y con un texto largo la imagen desaparecía sin aviso.
        ...(medidaPie ? [{
          image: pieImagen, width: medidaPie.ancho, height: medidaPie.alto,
          absolutePosition: { x: centrado(medidaPie), y: footerReserve },
        }] : []),
      ],
    }),
    content: [
      // Cabecera: con imagen propia la reemplaza entera y la pinta `header` arriba (decisión del
      // usuario, 2026-11-07); si no, la banda de color + logo + nombre de siempre, acá en el cuerpo.
      ...(encabezadoImagen ? [] : [{
            table: { widths: [logo ? 90 : 0, '*'], body: [[
              logo ? { image: logo, fit: [80, 50], margin: [6, 6, 0, 6] } : { text: '' },
              { stack: [
                { text: agencia.toUpperCase(), fontSize: 16, bold: true, color: '#ffffff' },
                { text: 'CONFIRMACIÓN DE SERVICIOS', fontSize: 8, color: '#ffffff', characterSpacing: 1 },
                ...(contacto ? [{ text: contacto, fontSize: 7, color: '#ffffff', margin: [0, 4, 0, 0] }] : []),
              ], margin: [8, 8, 8, 8] },
            ]] },
            layout: { fillColor: () => c.primario, hLineWidth: () => 0, vLineWidth: () => 0 },
      }]),
      {
        columns: [
          { stack: [{ text: 'PASAJERO PRINCIPAL', style: 'etiqueta', color: c.tenue }, { text: venta.clientName || '—', bold: true }] },
          { stack: [{ text: 'FECHA DE EMISIÓN', style: 'etiqueta', color: c.tenue }, { text: fecha(hoy) }] },
          { stack: [{ text: 'ORDEN', style: 'etiqueta', color: c.tenue },
            { text: [{ text: `#${saleNumber(venta)}  `, bold: true, color: c.acento },
              { text: String(venta.status || '').toUpperCase(), color: c.realce, bold: true, fontSize: 8 }] }] },
        ],
        margin: [0, 10, 0, 4],
      },
      ...cuerpo,
      titulo('RESUMEN DE PAGO', c),
      tarjeta([rejilla([
        ['Método de pago', venta.paymentMethod || (pagosVigentes.length > 1 ? 'Mixto' : pagosVigentes[0]?.method)],
        ['Emisor', agencia],
        ['Valor total', dinero(venta.total)],
        // El valor del IVA no se enseña al cliente: solo que está incluido. Si ninguna línea lleva IVA
        // (spec 041) la fila no se pinta: `rejilla` oculta los pares vacíos.
        ['IVA', Number(venta.iva) > 0 ? 'Incluido' : null],
        ['Abonado', dinero(pagado)],
        ['Saldo', dinero(Math.max(0, (Number(venta.total) || 0) - pagado))],
      ], c)], c),
      titulo('CONDICIONES DEL SERVICIO', c),
      // El título de cada cláusula va encima de su texto, no en la misma línea.
      ...terminos.map(t => ({
        stack: [
          ...(t.titulo ? [{ text: t.titulo, bold: true, fontSize: 8.5, margin: [0, 0, 0, 1] }] : []),
          { text: t.texto, fontSize: 8, lineHeight: 1.25 },
        ],
        margin: [0, 0, 0, 6],
        unbreakable: true,
      })),
      // Con los datos en el pie, el texto del pie de la agencia cierra el voucher.
      ...(companyInFooter && config.pie ? [{ text: config.pie, fontSize: 7.5, color: c.tenue, alignment: 'center', margin: [0, 10, 0, 0] }] : []),
    ],
  };
}

/**
 * Alto en puntos que ocupa un bloque maquetado a todo el ancho de la página: pdfmake anota la posición de cada nodo
 * al maquetarlo, así que se pone una marca debajo y se lee su `top`. Lo usa el pie con los datos de la empresa
 * (spec 057), cuyo alto depende del texto de cada agencia.
 */
function measuredHeight(node) {
  const marker = { text: ' ', fontSize: 1 };
  impresora.createPdfKitDocument({ pageSize: 'LETTER', pageMargins: [0, 0, 0, 0], defaultStyle: { font: 'Roboto' }, content: [node, marker] }).end();
  return marker.positions?.[0]?.top ?? 0;
}

/** El PDF como Buffer. */
function generar(venta, config, extra) {
  return new Promise((resolver, rechazar) => {
    const doc = impresora.createPdfKitDocument(definicion(venta, config, extra));
    const partes = [];
    doc.on('data', p => partes.push(p));
    doc.on('end', () => resolver(Buffer.concat(partes)));
    doc.on('error', rechazar);
    doc.end();
  });
}

module.exports = { TEMPLATE_VERSION, definicion, generar, imagenUtilizable, soloUtilizable, saleNumber, voucherFileName, measuredHeight, SECCIONES };
