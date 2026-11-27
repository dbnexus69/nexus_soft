/**
 * Paquetes por proveedor (specs 060 y 065) y sus vouchers (specs 061 a 063) por la API real. `pnpm test:paquetes-proveedor`
 *
 * Dos agencias en la base local: los documentos del proveedor y el paquete por proveedor del catálogo (nombre, destino,
 * documento opcional y costo, ganancia e IVA, spec 065), el filtro por proveedor, la venta que deriva el tipo del
 * paquete y descarta hotel y vuelo, el
 * origen bloqueado al venderse, el voucher con y sin los vouchers de la reserva (solo PDF e imágenes, y solo las
 * líneas pedidas) y el aislamiento entre agencias. El correo es simulado (`EMAIL_SIMULADO=1`). Se desmonta al terminar.
 */
const { admin, comprobar, pedir, entrar, levantarServidor, montarAgencia, ejecutar } = require('./montaje');

const PREFIJO = 'prueba-paq-prov-';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

const subirDocumento = (token, supplierId, { contenido = PNG, nombre = 'tarifario.png', tipo = 'image/png' } = {}) => {
  const form = new FormData();
  form.append('file', new Blob([contenido], { type: tipo }), nombre);
  form.append('supplierId', String(supplierId));
  return pedir('POST', '/config/packages/documents', token, undefined, { form });
};

const subirVoucher = (token, ventaId, lineaId, { contenido = PNG, nombre = 'reserva.png', tipo = 'image/png' } = {}) => {
  const form = new FormData();
  form.append('file', new Blob([contenido], { type: tipo }), nombre);
  return pedir('POST', `/sales/${ventaId}/products/${lineaId}/vouchers`, token, undefined, { form });
};

async function main() {
  console.log('  Montando dos agencias y arrancando el servidor…');
  const A = await montarAgencia(PREFIJO, 'a');
  const B = await montarAgencia(PREFIJO, 'b');
  await levantarServidor();
  const tokA = await entrar(A.correo);
  const tokB = await entrar(B.correo);

  // Cada agencia nueva trae sus proveedores iniciales (spec 030).
  const proveedores = (await pedir('GET', '/config/suppliers?perPage=100', tokA)).json?.data || [];
  const [prov1, prov2] = proveedores;
  comprobar('la agencia A tiene al menos dos proveedores', prov1 && prov2, `${proveedores.length}`);
  const provB = ((await pedir('GET', '/config/suppliers?perPage=100', tokB)).json?.data || [])[0];

  // ── 1. Documentos del proveedor y paquetes del catálogo (spec 065)
  console.log('\n  Documentos y paquetes');
  const doc1 = await subirDocumento(tokA, prov1.id);
  comprobar('subir un documento del proveedor: 201', doc1.status === 201, `HTTP ${doc1.status} ${JSON.stringify(doc1.json?.error)}`);
  const docB = await subirDocumento(tokB, provB.id);
  comprobar('B sube su propio documento: 201', docB.status === 201, `HTTP ${docB.status}`);
  const conProveedorAjeno = await subirDocumento(tokA, provB.id);
  comprobar('subir con el proveedor de otra agencia: 422 en supplierId',
    conProveedorAjeno.status === 422 && conProveedorAjeno.json?.error?.details?.[0]?.field === 'supplierId', `HTTP ${conProveedorAjeno.status}`);
  comprobar('un proveedor que no es un id: 422',
    (await pedir('GET', '/config/packages/documents?supplierId=Accor', tokA)).status === 422);
  const lista = await pedir('GET', `/config/packages/documents?supplierId=${prov1.id}`, tokA);
  comprobar('la lista del proveedor trae el documento', lista.status === 200 && lista.json?.data?.some(d => d.id === doc1.json?.data?.id),
    `HTTP ${lista.status}`);

  const paquete = (cuerpo) => pedir('POST', '/config/packages', tokA, { destination: 'Cartagena', ...cuerpo });
  const tarifas = { supplierCost: 1000, ta: 500, incluyeIva: false };
  const p1 = await paquete({ name: 'Cartagena proveedor', origin: 'supplier', documentId: doc1.json.data.id, rates: tarifas });
  comprobar('crear un paquete por proveedor con su documento: 201', p1.status === 201, `HTTP ${p1.status} ${JSON.stringify(p1.json?.error)}`);
  const p2 = await paquete({ name: 'Cartagena sin ventas', origin: 'supplier' });
  comprobar('por proveedor sin documento todavía: 201', p2.status === 201, `HTTP ${p2.status} ${JSON.stringify(p2.json?.error)}`);
  const negativo = await paquete({ name: 'Costo negativo', origin: 'supplier', rates: { supplierCost: -1, ta: 500 } });
  comprobar('un costo negativo: 422 en rates.supplierCost',
    negativo.status === 422 && negativo.json?.error?.details?.some(d => d.field === 'rates.supplierCost'), `HTTP ${negativo.status}`);
  const texto = await paquete({ name: 'Ganancia en texto', origin: 'supplier', rates: { ta: 'mucha' } });
  comprobar('una ganancia que no es un número: 422, no 500', texto.status === 422, `HTTP ${texto.status}`);
  const booleano = await paquete({ name: 'Ganancia booleana', origin: 'supplier', rates: { ta: true } });
  comprobar('un booleano como importe: 422 (no se convierte en 1)', booleano.status === 422, `HTTP ${booleano.status}`);
  const docAjeno = await paquete({ name: 'Documento ajeno', origin: 'supplier', documentId: docB.json.data.id });
  comprobar('con el documento de otra agencia: 400 y no se crea', docAjeno.status === 400, `HTTP ${docAjeno.status}`);

  const detalle = (await pedir('GET', `/config/packages/${p1.json.data.id}`, tokA)).json?.data;
  comprobar('el detalle trae origen, documento, proveedor y el bloque financiero',
    detalle?.origin === 'supplier' && detalle.document?.id === doc1.json.data.id && detalle.document?.supplierName === prov1.name
      && detalle.accommodation?.supplier === prov1.name
      && detalle.rates?.supplierCost === 1000 && detalle.rates?.ta === 500 && detalle.rates?.incluyeIva === false,
    JSON.stringify({ origin: detalle?.origin, document: detalle?.document, supplier: detalle?.accommodation?.supplier, rates: detalle?.rates }));
  const filtro = await pedir('GET', `/config/packages?supplierId=${prov1.id}&perPage=100`, tokA);
  comprobar('el filtro por proveedor trae solo el del documento', filtro.json?.data?.length === 1 && filtro.json.data[0].id === p1.json.data.id,
    `${filtro.json?.data?.length}`);
  // El proveedor se guarda aunque no haya documento (2026-11-27); con documento manda el del documento.
  const p3 = await paquete({ name: 'Sin documento con proveedor', origin: 'supplier', supplierId: prov2.id, rates: tarifas });
  const detalleP3 = (await pedir('GET', `/config/packages/${p3.json?.data?.id}`, tokA)).json?.data;
  comprobar('por proveedor sin documento guarda su proveedor',
    p3.status === 201 && detalleP3?.supplierId === prov2.id && detalleP3?.supplierName === prov2.name && !detalleP3?.document,
    `HTTP ${p3.status} ${JSON.stringify({ supplierId: detalleP3?.supplierId, supplierName: detalleP3?.supplierName })}`);
  const filtroP3 = await pedir('GET', `/config/packages?supplierId=${prov2.id}&perPage=100`, tokA);
  comprobar('el filtro por proveedor encuentra uno sin documento',
    filtroP3.json?.data?.length === 1 && filtroP3.json.data[0].id === p3.json?.data?.id && filtroP3.json.data[0].supplierName === prov2.name,
    `${filtroP3.json?.data?.length}`);
  const conAjeno = await paquete({ name: 'Proveedor ajeno', origin: 'supplier', supplierId: provB.id });
  comprobar('con el proveedor de otra agencia: 422 en supplierId',
    conAjeno.status === 422 && conAjeno.json?.error?.details?.[0]?.field === 'supplierId', `HTTP ${conAjeno.status}`);
  const p4 = await paquete({ name: 'Documento manda', origin: 'supplier', documentId: doc1.json.data.id, supplierId: prov2.id });
  const detalleP4 = (await pedir('GET', `/config/packages/${p4.json?.data?.id}`, tokA)).json?.data;
  comprobar('con documento, el proveedor es el del documento', p4.status === 201 && detalleP4?.supplierId === prov1.id,
    `HTTP ${p4.status} ${detalleP4?.supplierId}`);

  const url = await pedir('GET', `/config/packages/documents/${doc1.json.data.id}/url`, tokA);
  comprobar('la URL firmada del documento', url.status === 200 && /^https?:\/\//.test(url.json?.data?.url || ''), `HTTP ${url.status}`);
  const borrarEnUso = await pedir('DELETE', `/config/packages/documents/${doc1.json.data.id}`, tokA);
  comprobar('borrar un documento en uso: 409', borrarEnUso.status === 409, `HTTP ${borrarEnUso.status}`);

  // ── 2. La venta
  console.log('\n  Venta');
  const cliente = await pedir('POST', '/clients', tokA, { firstName: 'Lucía', lastName: 'Mora', docType: 'CC', docNumber: '905600101', email: 'lucia@prueba.local' });
  comprobar('crear un cliente con correo', cliente.status === 201, `HTTP ${cliente.status} ${JSON.stringify(cliente.json?.error)}`);
  const venta = await pedir('POST', '/sales', tokA, {
    clientId: cliente.json.data.id, total: 1, status: 'credito', creditDueDate: '2027-12-31T00:00:00.000Z',
    planData: [{
      planName: 'Cartagena proveedor', packageId: p1.json.data.id, packageType: 'own', supplier: prov1.name,
      // Lo que el formulario ocultó: el servidor lo descarta en un paquete por proveedor.
      hotelName: 'Hotel oculto', flightDepartureDate: '2027-03-01', flightDepartureTime: '08:00',
      supplierCost: 1000, ta: 500, adultsCount: 2, childrenCount: 0,
      guests: [{ name: 'Lucía Mora', docType: 'CC', docNumber: '905600101' }],
    }],
  });
  comprobar('vender el paquete por proveedor: 201', venta.status === 201, `HTTP ${venta.status} ${JSON.stringify(venta.json?.error)}`);
  const ventaId = venta.json?.data?.id;
  const lineaVenta = venta.json?.data?.products?.[0]?.detalleId;
  const fila = await admin.prod_planes.findFirst({ where: { paqueteId: p1.json.data.id }, select: { tipo_paquete: true, nombre_hotel: true, fecha_salida_vuelo: true } });
  comprobar('la línea queda supplier aunque el navegador mandara own', fila?.tipo_paquete === 'supplier', fila?.tipo_paquete);
  comprobar('…sin el hotel ni el vuelo que el formulario ocultó', !fila?.nombre_hotel && !fila?.fecha_salida_vuelo,
    JSON.stringify({ hotel: fila?.nombre_hotel, vuelo: fila?.fecha_salida_vuelo }));
  const aPropio = await pedir('PUT', `/config/packages/${p1.json.data.id}`, tokA, { name: 'Cartagena proveedor', destination: 'Cartagena', origin: 'own' });
  comprobar('cambiar el origen de un paquete vendido: 409', aPropio.status === 409 && aPropio.json?.error?.code === 'PACKAGE_ORIGIN_LOCKED', `HTTP ${aPropio.status}`);
  const p2Propio = await pedir('PUT', `/config/packages/${p2.json.data.id}`, tokA, { name: 'Cartagena sin ventas', destination: 'Cartagena', origin: 'own' });
  comprobar('uno sin ventas sí cambia de origen', p2Propio.status === 200, `HTTP ${p2Propio.status} ${JSON.stringify(p2Propio.json?.error)}`);

  // Convertir una cotización (spec 065): la línea cotizada no guarda el tipo del paquete, y el asistente lo necesita
  // para abrir el formulario correcto. Uno por proveedor trae además el proveedor de su documento.
  const cotizacion = await pedir('POST', '/quotes', tokA, {
    clientId: cliente.json.data.id,
    planData: [
      // Con el proveedor de un paquete propio elegido antes en la línea: al convertir manda el del paquete.
      { planName: 'Cartagena proveedor', packageId: p1.json.data.id, supplierCost: 1000, ta: 500, supplier: prov2.name },
      { planName: 'Cartagena sin ventas', packageId: p2.json.data.id, supplierCost: 2000, ta: 300 },
    ],
  });
  comprobar('cotizar los dos paquetes: 201', cotizacion.status === 201, `HTTP ${cotizacion.status} ${JSON.stringify(cotizacion.json?.error)}`);
  const cotizacionId = cotizacion.json?.data?.id;
  await pedir('POST', `/quotes/${cotizacionId}/send`, tokA);
  await pedir('POST', `/quotes/${cotizacionId}/respond`, tokA, { accepted: true });
  const borrador = await pedir('POST', `/quotes/${cotizacionId}/convert-to-sale`, tokA);
  const planes = borrador.json?.data?.products?.plan || [];
  const porPaquete = (id) => planes.find(p => Number(p.packageId) === id);
  comprobar('al convertir, el paquete por proveedor llega como supplier y con su proveedor',
    porPaquete(p1.json.data.id)?.packageType === 'supplier' && porPaquete(p1.json.data.id)?.supplier === prov1.name,
    JSON.stringify(porPaquete(p1.json.data.id)));
  comprobar('…y el propio, como own', porPaquete(p2.json.data.id)?.packageType === 'own', JSON.stringify(porPaquete(p2.json.data.id)));

  // ── 3. Voucher
  console.log('\n  Voucher');
  let envio = await pedir('POST', `/sales/${ventaId}/send-voucher`, tokA);
  comprobar('enviar sin la casilla: 200', envio.status === 200, `HTTP ${envio.status} ${JSON.stringify(envio.json?.error)}`);
  const ultimaConstancia = () => admin.vouchers_venta.findFirst({ where: { venta_id: ventaId }, orderBy: { enviado_at: 'desc' } });
  let constancia = await ultimaConstancia();
  comprobar('sin la casilla no constan vouchers', constancia?.incluyo_vouchers_reserva === false);
  envio = await pedir('POST', `/sales/${ventaId}/send-voucher`, tokA, { includeReservationVouchers: true });
  constancia = await ultimaConstancia();
  comprobar('con la casilla pero sin vouchers en la venta: sale el voucher solo', envio.status === 200 && constancia?.incluyo_vouchers_reserva === false,
    `HTTP ${envio.status}`);

  comprobar('adjuntar un voucher PNG a la línea: 201', (await subirVoucher(tokA, ventaId, lineaVenta)).status === 201);
  const word = await subirVoucher(tokA, ventaId, lineaVenta, { contenido: Buffer.from('PK'), nombre: 'condiciones.docx', tipo: DOCX_MIME });
  comprobar('adjuntar un voucher Word a la línea: 201', word.status === 201, `HTTP ${word.status} ${JSON.stringify(word.json?.error)}`);

  envio = await pedir('POST', `/sales/${ventaId}/send-voucher`, tokA, { includeReservationVouchers: true });
  constancia = await ultimaConstancia();
  comprobar('enviar con la casilla: constan los vouchers', envio.status === 200 && constancia?.incluyo_vouchers_reserva === true, `HTTP ${envio.status}`);
  // El envío al crear la venta (interruptor «Enviar Vouchers al Cliente»): solo los vouchers de las líneas indicadas.
  envio = await pedir('POST', `/sales/${ventaId}/send-voucher`, tokA, { includeReservationVouchers: true, reservationVoucherLineIds: [lineaVenta] });
  constancia = await ultimaConstancia();
  comprobar('solo las líneas indicadas: la suya lleva su voucher', envio.status === 200 && constancia?.incluyo_vouchers_reserva === true);
  envio = await pedir('POST', `/sales/${ventaId}/send-voucher`, tokA, { includeReservationVouchers: true, reservationVoucherLineIds: ['00000000-0000-4000-8000-000000000000'] });
  constancia = await ultimaConstancia();
  comprobar('una línea ajena a la venta no aporta vouchers', envio.status === 200 && constancia?.incluyo_vouchers_reserva === false);
  comprobar('una línea que no es uuid: 422',
    (await pedir('POST', `/sales/${ventaId}/send-voucher`, tokA, { includeReservationVouchers: true, reservationVoucherLineIds: ['x'] })).status === 422);
  comprobar('una casilla que no es booleana: 422',
    (await pedir('POST', `/sales/${ventaId}/send-voucher`, tokA, { includeReservationVouchers: 'si' })).status === 422);
  comprobar('la casilla del documento del catálogo ya no se admite: 422',
    (await pedir('POST', `/sales/${ventaId}/send-voucher`, tokA, { includeSupplierDocuments: true })).status === 422);

  let descarga = await pedir('GET', `/sales/${ventaId}/voucher`, tokA);
  comprobar('descargar sin la casilla: solo el voucher', descarga.status === 200 && !descarga.json?.data?.reservationVouchers, `HTTP ${descarga.status}`);
  descarga = await pedir('GET', `/sales/${ventaId}/voucher?includeReservationVouchers=true`, tokA);
  const enlaces = descarga.json?.data?.reservationVouchers || [];
  comprobar('descargar con la casilla: el enlace del PNG, sin el Word',
    enlaces.length === 1 && enlaces[0].fileName === 'reserva.png' && /^https?:\/\//.test(enlaces[0].url), JSON.stringify(enlaces));
  comprobar('la lista de documentos de la venta ya no existe: 404',
    (await pedir('GET', `/sales/${ventaId}/supplier-documents`, tokA)).status === 404);

  // ── 4. Aislamiento
  console.log('\n  Aislamiento');
  comprobar('B no descarga el voucher de una venta de A: 404',
    (await pedir('GET', `/sales/${ventaId}/voucher?includeReservationVouchers=true`, tokB)).status === 404);
  comprobar('B no envía el voucher de una venta de A: 404',
    (await pedir('POST', `/sales/${ventaId}/send-voucher`, tokB, { includeReservationVouchers: true })).status === 404);
  comprobar('B no ve el paquete de A: 404', (await pedir('GET', `/config/packages/${p1.json.data.id}`, tokB)).status === 404);
  comprobar('B no abre el documento de A: 404',
    (await pedir('GET', `/config/packages/documents/${doc1.json.data.id}/url`, tokB)).status === 404);
}

ejecutar('Paquetes por proveedor y sus vouchers', PREFIJO, main);
