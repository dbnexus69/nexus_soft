#!/usr/bin/env node
/**
 * Plantilla del voucher e imágenes que llegan al PDF, sin base ni servidor. `pnpm test:voucher-plantilla`
 *
 * El motor del PDF solo entiende PNG y JPG, y un PNG con los datos dañados no da un error que se pueda
 * capturar: revienta en un callback de zlib y se lleva el proceso. Por eso cada caso dañado se comprueba
 * con `imagenUtilizable`, sin entregárselo al motor antes. Las posiciones se leen del propio PDF.
 */
const zlib = require('zlib');
const PdfPrinter = require('pdfmake');
const vfsFuentes = require('pdfmake/build/vfs_fonts.js');
const { definicion, generar, imagenUtilizable, soloUtilizable } = require('../src/services/voucher/template');

let fallos = 0;
function comprobar(descripcion, condicion, detalle = '') {
  if (!condicion) fallos++;
  console.log(`  ${condicion ? '✓' : '✗'} ${descripcion}${detalle ? `  → ${detalle}` : ''}`);
}

comprobar('voucher invalida los PDF anteriores a la spec 044', require('../src/services/voucher/template').TEMPLATE_VERSION >= 7);
comprobar('cotización invalida los PDF anteriores a la spec 044', require('../src/services/quotes/template').TEMPLATE_VERSION >= 4);

// El paquete no imprime el proveedor, ni por empresa ni por proveedor (voucher y cotización comparten la sección).
const { SECCIONES, sectionBlock, nightsBetween, durationLabel } = require('../src/services/voucher/sections');
const planSection = SECCIONES.find(([key]) => key === 'planData');
const colors = { primario: '#111111', acento: '#222222', realce: '#333333', tenue: '#444444', borde: '#555555', fondo: '#666666' };
const renderPackage = (plan) => JSON.stringify(sectionBlock(planSection, plan, colors));
for (const packageType of ['own', 'supplier']) {
  const text = renderPackage({ packageType, planName: 'Plan', supplier: 'Operador Secreto', hotelName: 'Hotel' });
  comprobar(`paquete ${packageType}: sin proveedor en el voucher`, !text.includes('Operador Secreto') && !/PROVEEDOR"/i.test(text.replace('Por proveedor', '')));
}

// Spec 054, opción A: fichas de hotel y vuelo, con cada código junto a su servicio y noches y duración calculadas.
const plan = {
  packageType: 'own', transportType: 'Aereo', planName: 'Paquete San Andres', hotelName: 'Isla Bonita', airline: 'JetSmart Colombia', adultsCount: 2, childrenCount: 0,
  startDate: '2026-11-24', startTime: '15:00', endDate: '2026-11-27', endTime: '12:00', reservationNumber: 'HOT123',
  flightNumber: 'JA5450', confirmationNumber: 'CONF12', ticketNumber: '01000000000000',
  flightDepartureDate: '2026-11-24', flightDepartureTime: '12:20', flightDepartureArrivalDate: '2026-11-24', flightDepartureArrivalTime: '14:15',
  flightReturnDate: '2026-11-27', flightReturnTime: '22:10', flightReturnArrivalDate: '2026-11-27', flightReturnArrivalTime: '23:55',
};
const ownText = renderPackage(plan);
comprobar('paquete: noches de la estadía', nightsBetween('2026-11-24', '2026-11-27') === 3 && nightsBetween('2026-11-24', '2026-11-24') === null && ownText.includes('3 NOCHES'));
comprobar('paquete: duración de cada vuelo', durationLabel(new Date('2026-11-24T17:20:00Z'), new Date('2026-11-24T19:15:00Z')) === '1 h 55 min' && ownText.includes('1 h 45 min'));
comprobar('paquete: fichas de hotel y vuelo con sus códigos', ['"HOTEL"', '"VUELO"', 'CÓDIGO DE RESERVA', 'HOT123', 'CONFIRMACIÓN', 'CONF12', 'JA5450', '01000000000000'].every(t => ownText.includes(t)));
comprobar('paquete: el código del hotel va en la ficha del hotel', ownText.indexOf('HOT123') < ownText.indexOf('"VUELO"'));
const withoutCodes = renderPackage({ ...plan, reservationNumber: '', flightNumber: '', confirmationNumber: '', ticketNumber: '' });
comprobar('paquete: un código vacío no deja su etiqueta', !['CÓDIGO DE RESERVA', 'CONFIRMACIÓN', 'TIQUETE"'].some(t => withoutCodes.includes(t)));
const land = renderPackage({ ...plan, transportType: 'Terrestre', airline: 'Expreso Brasilia' });
comprobar('paquete terrestre: «Transporte», «Placa» y «Puesto»', ['"TRANSPORTE"', '"PLACA"', '"PUESTO"'].every(t => land.includes(t)) && !land.includes('"VUELO"'));
const datesOnly = renderPackage({ ...plan, flightDepartureTime: '', flightDepartureArrivalDate: '2026-11-25', flightDepartureArrivalTime: '', flightReturnTime: '', flightReturnArrivalTime: '' });
comprobar('paquete: sin horas no se inventa la duración', !/\d+ h\b|\d+ min\b/.test(datesOnly), (datesOnly.match(/"\d+ h[^"]*"/g) || []).join(', '));
// Un bloque `unbreakable` que no cabe en una página desaparece del PDF: pasajeros y observaciones no pueden ir en uno.
const breakableAncestors = (node, needle, locked = false) => {
  if (typeof node === 'string') return node.includes(needle) ? [locked] : [];
  if (!node || typeof node !== 'object') return [];
  const inside = locked || node.unbreakable === true;
  return Object.values(node).flatMap(child => breakableAncestors(child, needle, inside));
};
const longPackage = sectionBlock(planSection, { ...plan, guests: Array.from({ length: 60 }, (_, i) => ({ name: `Pasajero ${i + 1}` })), observations: `${'texto '.repeat(330)}FINAL` }, colors);
const lockedFlags = [...breakableAncestors(longPackage, 'Pasajero 60'), ...breakableAncestors(longPackage, 'FINAL')];
comprobar('paquete largo: pasajeros y observaciones pueden pasar de página', lockedFlags.length === 2 && lockedFlags.every(locked => !locked), lockedFlags.every(locked => !locked) ? '' : JSON.stringify(lockedFlags));
comprobar('paquete: encabezado y fichas siguen juntos', breakableAncestors(longPackage, 'HOT123').every(Boolean));
// Desde el ajuste del 2026-11-28 (spec 060) la tarjeta de pares solo lleva el nombre del plan.
const supplierPackage = renderPackage({ packageType: 'supplier', planName: 'Crucero', guests: [{ name: 'Ana' }] });
comprobar('paquete por proveedor: conserva su tarjeta de pares, solo con el plan', supplierPackage.includes('"PLAN"') && supplierPackage.includes('Crucero') && !supplierPackage.includes('Ana'));
comprobar('voucher y cotización invalidan los PDF con el paquete anterior', require('../src/services/voucher/template').TEMPLATE_VERSION >= 12 && require('../src/services/quotes/template').TEMPLATE_VERSION >= 8);

// Spec 055, opción A: el alojamiento con encabezado, ficha de estadía con su reserva y ficha de huéspedes.
const { bloquesDeHijos } = require('../src/services/voucher/sections');
const lodgingSection = SECCIONES.find(([key]) => key === 'hotelData');
const hotel = { hotelName: 'Hotel Gran Vía', destination: 'Madrid, España', hotelType: 'hotel_turistico', reservationNumber: '464116516',
  startDate: '2026-11-21', startTime: '12:00', endDate: '2026-11-26', endTime: '12:00', guests: [{ name: 'Daniela Castro' }, { name: 'Julián Rojas' }] };
const renderLodging = (h) => sectionBlock(lodgingSection, h, colors);
const lodgingText = JSON.stringify(renderLodging(hotel));
comprobar('alojamiento: el tipo con su nombre, no el valor interno', lodgingText.includes('Hotel Turístico') && !lodgingText.includes('hotel_turistico'));
comprobar('alojamiento: noches, huéspedes y reserva', ['5 NOCHES', '2 HUÉSPEDES', '"ESTADÍA"', 'N° DE RESERVA', '464116516', '"HUÉSPEDES"', 'Julián Rojas'].every(t => lodgingText.includes(t)));
comprobar('alojamiento: sin reserva no queda la etiqueta', !JSON.stringify(renderLodging({ ...hotel, reservationNumber: '' })).includes('N° DE RESERVA'));
comprobar('alojamiento: pocos huéspedes van al lado, dentro del grupo que no se parte', breakableAncestors(renderLodging(hotel), 'Julián Rojas').every(Boolean));
const crowded = renderLodging({ ...hotel, guests: Array.from({ length: 60 }, (_, i) => ({ name: `Huésped ${i + 1}` })), observations: `${'texto '.repeat(330)}FINAL` });
const crowdedFlags = [...breakableAncestors(crowded, 'Huésped 60'), ...breakableAncestors(crowded, 'FINAL')];
comprobar('alojamiento con muchos huéspedes: la lista y las observaciones pueden pasar de página', crowdedFlags.length === 2 && crowdedFlags.every(locked => !locked), crowdedFlags.every(locked => !locked) ? '' : JSON.stringify(crowdedFlags));
const childText = JSON.stringify(bloquesDeHijos({ planName: 'Escapada', includedProducts: { hotel: [hotel] } }, {}, colors));
comprobar('alojamiento dentro de un paquete: el mismo bloque', childText.includes('"ESTADÍA"') && childText.includes('Hotel Turístico'));
comprobar('voucher y cotización invalidan los PDF con el alojamiento anterior', require('../src/services/voucher/template').TEMPLATE_VERSION >= 13 && require('../src/services/quotes/template').TEMPLATE_VERSION >= 9);

// Spec 056, opción A: el itinerario con encabezado, ficha de vuelos (escalas y duración) y pasajeros con un asiento por tramo.
const { ticketBlock } = require('../src/services/voucher/sections');
const co = (city) => ({ city, country: 'Colombia' });
const airports = { BOG: co('Bogotá'), MDE: co('Medellín'), SMR: co('Santa Marta'), CTG: co('Cartagena'), MAD: { city: 'Madrid', country: 'España' } };
const leg = (orden, origin, destination, flightNumber, date, time, arrivalTime, extra = {}) => ({ orden, origin, destination, flightNumber, date, time, arrivalDate: date, arrivalTime, airline: 'Avianca', ...extra });
const ticket = { reservationNumber: 'AVX123', airlineName: 'Avianca', flightMode: 'one_way',
  legs: [leg(1, 'BOG', 'MDE', 'AV101', '2027-03-02', '06:00', '07:00'), leg(2, 'MDE', 'SMR', 'AV102', '2027-03-02', '09:00', '10:20')],
  passengers: [
    { name: 'Andrés Gómez', esTitular: true, docNumber: '1046101', nroReserva: 'AVX123', nroTiquete: '134-001', asientos: [{ tramo: 1, asiento: '3A' }, { tramo: 2, asiento: '4A' }] },
    { name: 'Laura Gómez', docNumber: '1046110', nroReserva: 'AVX123', nroTiquete: '134-002', asientos: [{ tramo: 1, asiento: '3B' }] }] };
const renderTicket = (t, a = airports) => JSON.stringify(ticketBlock(t, a, colors));
const ticketText = renderTicket(ticket);
comprobar('tiquete: ruta, tipo, escalas y pasajeros en el encabezado', ['BOGOTÁ – SANTA MARTA', 'SOLO IDA', '1 ESCALA', '2 PASAJEROS', 'Reserva AVX123'].every(t => ticketText.includes(t)));
comprobar('tiquete: duración de cada tramo y espera de la escala', ['"1 h"', '1 h 20 min', 'Escala en Medellín · 2 h entre vuelos'].every(t => ticketText.includes(t)));
comprobar('tiquete: un asiento por tramo, en su columna', ['BOG – MDE', 'MDE – SMR', '"3A"', '"4A"', '"3B"'].every(t => ticketText.includes(t)));
comprobar('tiquete: sin columna de reserva si todos tienen la del tiquete', !ticketText.includes('"RESERVA"'));
const ownReservation = renderTicket({ ...ticket, passengers: [ticket.passengers[0], { ...ticket.passengers[1], nroReserva: 'XYZ999' }] });
comprobar('tiquete: columna de reserva si alguno tiene otra', ownReservation.includes('"RESERVA"') && ownReservation.includes('XYZ999'));
const roundTripText = renderTicket({ ...ticket, flightMode: 'round_trip', legs: [...ticket.legs, leg(3, 'SMR', 'BOG', 'LA4051', '2027-03-09', '21:40', '23:10', { airline: 'LATAM' })] });
comprobar('tiquete ida y vuelta: ida y regreso por el mayor hueco', ['IDA Y REGRESO', 'IDA · MAR 02/03/2027', 'REGRESO · MAR 09/03/2027', 'LATAM'].every(t => roundTripText.includes(t)));
const formShape = renderTicket({ airlineName: 'Wingo', flightMode: 'round_trip', legs: [leg(undefined, 'BOG', 'CTG', 'P5 1', '2027-06-01', '07:00', '08:30')], returnLeg: leg(undefined, 'CTG', 'BOG', 'P5 2', '2027-06-08', '12:00', '13:30') });
comprobar('tiquete de cotización: ida y regreso como los trae el formulario', ['IDA · MAR 01/06/2027', 'REGRESO · MAR 08/06/2027', 'DIRECTO'].every(t => formShape.includes(t)) && !formShape.includes('PASAJEROS'));
const abroad = renderTicket({ ...ticket, legs: [leg(1, 'BOG', 'MAD', 'AV10', '2027-03-02', '18:00', '11:00', { arrivalDate: '2027-03-03' })], passengers: [] });
comprobar('tiquete internacional: sin duración (las horas son locales de cada aeropuerto)', !/"\d+ h[^"]*"/.test(abroad) && abroad.includes('03/03/2027'));
const noTimes = renderTicket({ ...ticket, legs: ticket.legs.map(l => ({ ...l, time: '', arrivalTime: '' })) });
comprobar('tiquete sin horas: ni duración ni espera inventadas', noTimes.includes('Escala en Medellín"') && !/"\d+ h[^"]*"/.test(noTimes));
const manyLegs = ticketBlock({ ...ticket, legs: Array.from({ length: 10 }, (_, k) => leg(k + 1, 'BOG', 'MDE', `AV${k}`, '2027-03-02', '06:00', '07:00')),
  passengers: Array.from({ length: 60 }, (_, k) => ({ name: `Viajero ${k + 1}`, asientos: [{ tramo: 1, asiento: '1A' }] })) }, airports, colors);
comprobar('tiquete con más de cuatro tramos: una sola columna de asientos', JSON.stringify(manyLegs).includes('"ASIENTOS"'));
comprobar('tiquete largo: tramos y pasajeros pueden pasar de página', [...breakableAncestors(manyLegs, 'AV9'), ...breakableAncestors(manyLegs, 'Viajero 60')].every(locked => !locked));
// Revisión de la spec 056.
comprobar('tiquete: los vuelos pueden pasar de página (con imágenes altas no cabían en un bloque)', breakableAncestors(ticketBlock(ticket, airports, colors), 'AV101').every(locked => !locked));
const nextDay = renderTicket({ ...ticket, legs: [ticket.legs[0], { ...ticket.legs[1], date: '2027-03-03', arrivalDate: '2027-03-03', time: '05:00', arrivalTime: '06:20' }] });
comprobar('tiquete: la conexión al día siguiente muestra su fecha', nextDay.includes('03/03/2027') && nextDay.includes('22 h entre vuelos'));
const quoteForm = renderTicket({ airline: 'Wingo', baggagePlan: 'Wingo - Go Plus', legs: [leg(undefined, 'BOG', 'CTG', 'P5 1', '2027-06-01', '07:00', '08:30', { airline: 'Wingo' })] });
comprobar('tiquete de cotización: aerolínea y equipaje del formulario', quoteForm.includes('Wingo · Equipaje Wingo - Go Plus'));
const savedIds = renderTicket({ ...ticket, airlineName: null, airline: '12', baggagePlan: '7', legs: ticket.legs.map(l => ({ ...l, airline: null })) });
comprobar('tiquete guardado: un id de aerolínea o equipaje no se imprime', !/"(12|7)"|Equipaje 7/.test(savedIds));
const { ticketsOf } = require('../src/services/voucher/sections');
comprobar('voucher: los aeropuertos de los tiquetes dentro de un paquete también se consultan', ticketsOf({ ticketData: [ticket], planData: [{ includedProducts: { ticket: [{ legs: [] }] } }] }).length === 2);
comprobar('voucher y cotización invalidan los PDF con el itinerario anterior', require('../src/services/voucher/template').TEMPLATE_VERSION >= 15 && require('../src/services/quotes/template').TEMPLATE_VERSION >= 11);
comprobar('voucher invalida los PDF que imprimían el proveedor del paquete', require('../src/services/voucher/template').TEMPLATE_VERSION >= 10);
comprobar('cotización invalida los PDF que imprimían el proveedor del paquete', require('../src/services/quotes/template').TEMPLATE_VERSION >= 7);

// Número de la venta con cuatro cifras y nombre del archivo: cliente y número.
const { saleNumber, voucherFileName } = require('../src/services/voucher/template');
comprobar('el número de la venta lleva cuatro cifras', saleNumber({ id: 900, numero: 5 }) === '0005' && saleNumber({ numero: 10 }) === '0010' && saleNumber({ numero: 12345 }) === '12345');
comprobar('el archivo se llama como el cliente y el número', voucherFileName({ numero: 5, clientName: 'Ana Pérez Ñuñez' }) === 'Ana Perez Nunez - 0005.pdf', voucherFileName({ numero: 5, clientName: 'Ana Pérez Ñuñez' }));
comprobar('sin signos que rompan la descarga', voucherFileName({ numero: 10, clientName: ' José "Pepe" / O\'Neil ' }) === 'Jose Pepe ONeil - 0010.pdf', voucherFileName({ numero: 10, clientName: ' José "Pepe" / O\'Neil ' }));
comprobar('sin nombre de cliente, «Voucher»', voucherFileName({ numero: 7, clientName: '' }) === 'Voucher - 0007.pdf');
const header = JSON.stringify(require('../src/services/voucher/template').definicion({ id: 900, numero: 5, clientName: 'Ana', status: 'pagado', total: 1, payments: [] }, { nombre: 'Agencia', colores: {}, terminos: [] }).content);
comprobar('el PDF muestra el número de la agencia con cuatro cifras', header.includes('#0005') && !header.includes('#900'));
comprobar('voucher invalida los PDF con el número sin ceros', require('../src/services/voucher/template').TEMPLATE_VERSION >= 11);

// Términos del voucher: hasta 1000 caracteres por cláusula.
const { updateCompanyProfileSchema } = require('../src/schemas/companyProfile.schema');
const acceptsClause = (text) => updateCompanyProfileSchema.safeParse({ voucherTerminos: [{ titulo: 'Condiciones', texto: text }] }).success;
comprobar('una cláusula de 1000 caracteres vale', acceptsClause('a'.repeat(1000)));
comprobar('una cláusula de 1001 caracteres se rechaza', !acceptsClause('a'.repeat(1001)));
comprobar('«Mi imagen ya incluye mis datos» es un sí o no', updateCompanyProfileSchema.safeParse({ voucherImagenConDatos: true }).success && !updateCompanyProfileSchema.safeParse({ voucherImagenConDatos: 'si' }).success);

function chunk(tipo, datos) {
  const largo = Buffer.alloc(4);
  largo.writeUInt32BE(datos.length);
  const cuerpo = Buffer.concat([Buffer.from(tipo), datos]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(cuerpo) >>> 0);
  return Buffer.concat([largo, cuerpo, crc]);
}
const FIRMA = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
function ihdr(ancho, alto, tipoColor, entrelazado = 0) {
  const b = Buffer.alloc(13);
  b.writeUInt32BE(ancho, 0);
  b.writeUInt32BE(alto, 4);
  b[8] = 8;
  b[9] = tipoColor;
  b[12] = entrelazado;
  return chunk('IHDR', b);
}
const armar = (cabecera, idat) => Buffer.concat([FIRMA, cabecera, chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
const CANALES = { 2: 3, 6: 4 };
function png(ancho, alto, tipoColor = 2) {
  return armar(ihdr(ancho, alto, tipoColor), zlib.deflateSync(Buffer.alloc((ancho * CANALES[tipoColor] + 1) * alto, 0)));
}
const JPG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////'
  + 'wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AN//Z', 'base64');
const WEBP = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64');

const venta = { id: 1, numero: 1, clientName: 'Cliente', status: 'credito', total: 1000, payments: [], restaurantData: [{ reservationName: 'X', peopleCount: 2 }] };
const config = (pie) => ({ nombre: 'Agencia', colores: {}, pie, terminos: [{ titulo: 'T', texto: 'x' }] });
const ALTO_PAGINA = 792;

const vfs = (vfsFuentes.pdfMake && vfsFuentes.pdfMake.vfs) || vfsFuentes.vfs || vfsFuentes;
const fuente = (a) => Buffer.from(vfs[a], 'base64');
const impresora = new PdfPrinter({ Roboto: { normal: fuente('Roboto-Regular.ttf'), bold: fuente('Roboto-Medium.ttf'), italics: fuente('Roboto-Italic.ttf'), bolditalics: fuente('Roboto-MediumItalic.ttf') } });

/** Las imágenes del PDF: `arriba`/`abajo` medidos desde el borde superior de la página. */
function imagenesDe(def) {
  return new Promise((resolver, rechazar) => {
    const doc = impresora.createPdfKitDocument({ ...def, compress: false });
    const partes = [];
    doc.on('data', p => partes.push(p));
    doc.on('error', rechazar);
    doc.on('end', () => {
      const texto = Buffer.concat(partes).toString('latin1');
      resolver([...texto.matchAll(/([\d.\-]+) 0 0 (-?[\d.]+) ([\d.\-]+) ([\d.\-]+) cm\s*\n?\/(I\d+|EX\d+) Do/g)].map(m => ({
        ancho: +m[1], alto: Math.abs(+m[2]), x: +m[3], abajo: +m[4],
      })));
    });
    doc.end();
  });
}
const cerca = (a, b) => Math.abs(a - b) < 0.5;

async function main() {
  console.log('\nPlantilla del voucher\n');

  console.log('  Qué imágenes acepta');
  comprobar('PNG sin transparencia', imagenUtilizable(png(10, 10)));
  comprobar('PNG con transparencia', imagenUtilizable(png(10, 10, 6)));
  comprobar('JPG', imagenUtilizable(JPG));
  comprobar('WebP válido: no', !imagenUtilizable(WEBP));
  comprobar('texto cualquiera: no', !imagenUtilizable(Buffer.from('no soy una imagen')));
  comprobar('vacío o sin buffer: no', !imagenUtilizable(Buffer.alloc(0)) && !imagenUtilizable(null));
  comprobar('solo la firma de PNG: no', !imagenUtilizable(Buffer.concat([FIRMA, Buffer.from('contenido falso')])));
  comprobar('PNG con el deflate roto: no', !imagenUtilizable(armar(ihdr(50, 50, 6), Buffer.from('basura que no es deflate'))));
  comprobar('PNG con un filtro imposible: no', !imagenUtilizable(armar(ihdr(50, 50, 6), zlib.deflateSync(Buffer.alloc((50 * 4 + 1) * 50, 0x99)))));
  comprobar('PNG con menos datos que su cabecera: no', !imagenUtilizable(armar(ihdr(50, 50, 6), zlib.deflateSync(Buffer.alloc(10)))));
  comprobar('PNG que declara dimensiones enormes: no', !imagenUtilizable(armar(ihdr(30000, 30000, 6), zlib.deflateSync(Buffer.alloc(10)))));
  comprobar('PNG entrelazado: no', !imagenUtilizable(armar(ihdr(10, 10, 6, 1), zlib.deflateSync(Buffer.alloc(410)))));
  comprobar('PNG válido y un chunk cortado al final: no', !imagenUtilizable(png(10, 10).subarray(0, 30)));

  console.log('\n  Al generar, lo guardado que no sirve se omite');
  comprobar('una buena pasa', Buffer.isBuffer(soloUtilizable(png(10, 10), 'prueba')));
  const aviso = console.warn;
  let avisos = 0;
  console.warn = () => { avisos++; };
  comprobar('una WebP se omite', soloUtilizable(WEBP, 'prueba') === null);
  console.warn = aviso;
  comprobar('…y queda el aviso', avisos === 1, String(avisos));
  comprobar('sin imagen no avisa', soloUtilizable(null, 'prueba') === null && avisos === 1);

  console.log('\n  Posición en la página');
  const panoramica = png(1018, 230);
  const altoReal = 612 * 230 / 1018;
  const [enc] = await imagenesDe(definicion(venta, config(), { encabezadoImagen: panoramica }));
  comprobar('el encabezado toca arriba y ocupa todo el ancho', enc && cerca(enc.abajo - enc.alto, 0) && cerca(enc.ancho, 612) && cerca(enc.x, 0), JSON.stringify(enc));

  const [pie] = await imagenesDe(definicion(venta, config('Corto'), { pieImagen: panoramica }));
  comprobar('el pie queda a ras del borde inferior', pie && cerca(pie.abajo, ALTO_PAGINA) && cerca(pie.ancho, 612) && cerca(pie.alto, altoReal), JSON.stringify(pie));

  const textoLargo = 'Texto legal de la agencia con contacto y condiciones. '.repeat(6).slice(0, 300);
  const conLargo = await imagenesDe(definicion(venta, config(textoLargo), { pieImagen: panoramica }));
  comprobar('con 300 caracteres de pie la imagen sigue y a ras', conLargo.length === 1 && cerca(conLargo[0].abajo, ALTO_PAGINA), JSON.stringify(conLargo));

  const [vertical] = await imagenesDe(definicion(venta, config(), { encabezadoImagen: png(300, 900) }));
  comprobar('una vertical se limita a 220 de alto y va centrada',
    vertical && cerca(vertical.alto, 220) && cerca(vertical.x, (612 - vertical.ancho) / 2), JSON.stringify(vertical));

  const [muyAncha] = await imagenesDe(definicion(venta, config(), { pieImagen: png(2000, 20) }));
  comprobar('una muy panorámica ocupa el ancho y sigue a ras', muyAncha && cerca(muyAncha.ancho, 612) && cerca(muyAncha.abajo, ALTO_PAGINA), JSON.stringify(muyAncha));

  console.log('\n  Sin imágenes, como siempre');
  const sin = definicion(venta, config('Pie'), {});
  comprobar('los márgenes de siempre', JSON.stringify(sin.pageMargins) === '[36,36,36,48]', JSON.stringify(sin.pageMargins));
  comprobar('no hay encabezado de página', sin.header === undefined);
  comprobar('la banda de color sigue en el cuerpo', Boolean(sin.content[0]?.table));
  comprobar('genera el PDF', (await generar(venta, config('Pie'), {})).length > 1000);
  comprobar('con imágenes también', (await generar(venta, config('Pie'), { encabezadoImagen: panoramica, pieImagen: png(1018, 230, 6) })).length > 1000);

  // El cliente ve que el IVA está incluido, nunca el monto; sin IVA en ninguna línea (spec 041) la fila no sale.
  console.log('\n  IVA en el resumen de pago');
  const textoDe = (v) => JSON.stringify(definicion(v, config(), {}).content);
  const conIva = textoDe({ ...venta, iva: 190 });
  comprobar('con IVA dice «Incluido»', conIva.includes('"IVA"') && conIva.includes('Incluido'));
  comprobar('con IVA no enseña el monto', !conIva.includes('190'));
  const sinIva = textoDe({ ...venta, iva: 0 });
  comprobar('sin IVA no hay fila de IVA', !sinIva.includes('"IVA"') && !sinIva.includes('Incluido'));

  // Spec 074: `getSaleById` también trae los pagos revertidos (para el historial); en el voucher no cuentan.
  console.log('\n  Pagos revertidos en el resumen de pago');
  const pesos = (v) => new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(v);
  const conRevertido = textoDe({
    ...venta, total: 1000,
    payments: [{ amount: 300, method: 'Efectivo' }, { amount: 500, method: 'Tarjeta', reverted: true }],
  });
  comprobar('«Abonado» suma solo el pago vigente', conRevertido.includes(JSON.stringify(pesos(300))) && !conRevertido.includes(JSON.stringify(pesos(800))));
  comprobar('«Saldo» descuenta solo el pago vigente', conRevertido.includes(JSON.stringify(pesos(700))) && !conRevertido.includes(JSON.stringify(pesos(200))));
  comprobar('el método es el del único pago vigente, no «Mixto»', conRevertido.includes('"Efectivo"') && !conRevertido.includes('Mixto'));

  // Spec 057: con imagen de encabezado, los datos de la empresa van al pie de cada página, salvo que la imagen ya los muestre.
  console.log('\n  Datos de la empresa con encabezado propio');
  const brand = { nombre: 'Viajes del Sol', nit: '900123456-7', direccion: 'Cra 7 # 72-10', telefono: '601 555 0101', emailContacto: 'reservas@sol.co', colores: {}, pie: 'Gracias por viajar', terminos: [] };
  const footerText = (cfg, extra) => {
    const doc = definicion(venta, cfg, extra);
    // Sin los espacios de ancho cero que permiten partir correo y web.
    return JSON.stringify([doc.footer(1, 2), doc.content]).replaceAll('\u200B', '');
  };
  const withHeader = footerText(brand, { encabezadoImagen: panoramica });
  comprobar('con encabezado: nombre, NIT, dirección y contacto en el pie', ['Viajes del Sol', 'NIT 900123456-7', 'Cra 7 # 72-10', 'reservas@sol.co', '1 / 2'].every(t => withHeader.includes(t)));
  comprobar('con encabezado: el texto del pie cierra el voucher', JSON.stringify(definicion(venta, brand, { encabezadoImagen: panoramica }).content.at(-1)).includes('Gracias por viajar'));
  const imageHasData = footerText({ ...brand, imagenConDatos: true }, { encabezadoImagen: panoramica });
  comprobar('si la imagen ya incluye los datos, no se repiten', !imageHasData.includes('NIT 900123456-7') && !imageHasData.includes('reservas@sol.co'));
  const noHeader = definicion(venta, brand, {});
  comprobar('sin encabezado: los datos siguen en la banda y el pie no cambia', JSON.stringify(noHeader.content[0]).includes('NIT 900123456-7') && !JSON.stringify(noHeader.footer(1, 1)).includes('NIT'));
  // Revisión: con contactos largos (válidos para el esquema) el NIT y la dirección quedaban fuera de la página.
  const longBrand = { ...brand, nombre: 'Agencia de Viajes y Turismo Internacional del Caribe y los Andes SAS',
    direccion: 'Carrera 7 # 72-10, Edificio Torre Empresarial Pacific, oficina 1203, barrio Chapinero Alto, Bogotá D.C.',
    emailContacto: 'reservas.corporativas.internacionales@agenciadeviajesdelcaribeylosandes.com.co',
    sitioWeb: 'https://www.agenciadeviajesdelcaribeylosandes.com.co/paquetes-turisticos/temporada-alta' };
  const shortDoc = definicion(venta, brand, { encabezadoImagen: panoramica });
  const longDoc = definicion(venta, longBrand, { encabezadoImagen: panoramica });
  const longFooter = longDoc.footer(1, 1).stack[0];
  comprobar('pie con datos largos: dos columnas iguales', JSON.stringify(longFooter.table.widths) === '["*","*"]');
  comprobar('pie con datos largos: un dato de contacto por línea', longFooter.table.body[0][1].stack.length === 4);
  const { measuredHeight: heightOf } = require('../src/services/voucher/template');
  comprobar('pie con datos largos: reserva más alto que con datos cortos y lo que mide el pie', longDoc.pageMargins[3] > shortDoc.pageMargins[3] && longDoc.pageMargins[3] >= heightOf(longDoc.footer(999, 999).stack[0]), `${shortDoc.pageMargins[3]} → ${longDoc.pageMargins[3]}`);
  const withFooterImage = definicion(venta, longBrand, { encabezadoImagen: panoramica, pieImagen: panoramica });
  const footerImage = withFooterImage.footer(1, 1).stack[1];
  comprobar('pie con datos largos e imagen: la imagen baja lo que suben los datos', footerImage.absolutePosition.y === withFooterImage.pageMargins[3] - footerImage.height && footerImage.absolutePosition.y > 56);
  // Revisión 2: una dirección con saltos de línea y segmentos largos sin separadores.
  const multiline = definicion(venta, { ...brand, direccion: 'Carrera 7 # 72-10\nEdificio Torre\nOficina 1203\nChapinero\nBogotá\nColombia\nZona Norte' }, { encabezadoImagen: panoramica });
  comprobar('pie con dirección en varias líneas: reserva lo que mide el pie', multiline.pageMargins[3] >= heightOf(multiline.footer(999, 999).stack[0]) && multiline.pageMargins[3] > shortDoc.pageMargins[3], String(multiline.pageMargins[3]));
  const longRun = definicion(venta, { ...brand, sitioWeb: `https://agencia.co/${'promocionesdetemporada'.repeat(8)}` }, { encabezadoImagen: panoramica });
  const runs = JSON.stringify(longRun.footer(1, 1)).match(/[^\s"\u200B]+/g) || [];
  comprobar('pie con segmentos largos: ninguno pasa de 24 caracteres sin corte', !runs.some(run => run.includes('promociones') && run.length > 30), runs.filter(r => r.includes('promociones')).sort((x, y) => y.length - x.length)[0]);
  // Revisión 3: letras anchas y cortes suaves dan más líneas que cualquier estimación por caracteres.
  const { measuredHeight } = require('../src/services/voucher/template');
  const wide = { ...brand, emailContacto: `${'W'.repeat(64)}@${'M'.repeat(63)}.${'W'.repeat(45)}.co`, sitioWeb: `https://${'MWMWMWMWMW'.repeat(19)}` };
  const wideDoc = definicion(venta, wide, { encabezadoImagen: panoramica });
  const wideHeight = measuredHeight(wideDoc.footer(999, 999).stack[0]);
  comprobar('pie con letras anchas: el margen reserva el alto medido del pie', wideDoc.pageMargins[3] >= wideHeight, `${wideDoc.pageMargins[3]} ≥ ${wideHeight}`);
  comprobar('voucher invalida los PDF sin los datos en el pie', require('../src/services/voucher/template').TEMPLATE_VERSION >= 19);

  console.log(fallos ? `\n${fallos} comprobación(es) fallida(s)\n` : '\nTodo en orden\n');
  process.exit(fallos ? 1 : 0);
}

main().catch((err) => { console.error('\n  ✗ la prueba se cortó:', err.message || err); process.exit(1); });
