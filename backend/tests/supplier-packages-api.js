/**
 * Paquetes por proveedor (spec 060) y sus vouchers (specs 061 a 063) por la API real. `pnpm test:paquetes-proveedor`
 *
 * Dos agencias en la base local: el paquete por proveedor del catálogo (nombre, destino y proveedor, sin documento
 * desde la spec 063), el filtro por origen, la venta que deriva el tipo del paquete y descarta hotel y vuelo, el
 * origen bloqueado al venderse, el voucher con y sin los vouchers de la reserva (solo PDF e imágenes, y solo las
 * líneas pedidas) y el aislamiento entre agencias. El correo es simulado (`EMAIL_SIMULADO=1`). Se desmonta al terminar.
 */
const { admin, comprobar, pedir, entrar, levantarServidor, montarAgencia, ejecutar } = require('./montaje');

const PREFIJO = 'prueba-paq-prov-';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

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

  // ── 1. Paquetes del catálogo
  console.log('\n  Paquetes');
  const paquete = (cuerpo) => pedir('POST', '/config/packages', tokA, { destination: 'Cartagena', ...cuerpo });
  const p1 = await paquete({ name: 'Cartagena proveedor', origin: 'supplier', supplierId: prov1.id });
  comprobar('crear un paquete por proveedor con su proveedor: 201', p1.status === 201, `HTTP ${p1.status} ${JSON.stringify(p1.json?.error)}`);
  const p2 = await paquete({ name: 'Cartagena sin ventas', origin: 'supplier', supplierId: prov2.id });
  comprobar('un segundo paquete por proveedor: 201', p2.status === 201, `HTTP ${p2.status}`);
  const sinNada = await paquete({ name: 'Sin proveedor', origin: 'supplier' });
  comprobar('por proveedor sin proveedor: 201', sinNada.status === 201, `HTTP ${sinNada.status}`);
  const provAjeno = await paquete({ name: 'Proveedor ajeno', origin: 'supplier', supplierId: provB.id });
  comprobar('con el proveedor de otra agencia: 422', provAjeno.status === 422, `HTTP ${provAjeno.status}`);

  const detalle = (await pedir('GET', `/config/packages/${p1.json.data.id}`, tokA)).json?.data;
  comprobar('el detalle trae origen y proveedor, sin documento',
    detalle?.origin === 'supplier' && detalle.supplierId === prov1.id && detalle.accommodation?.supplier === prov1.name && !('supplierDocument' in detalle),
    JSON.stringify({ origin: detalle?.origin, supplierId: detalle?.supplierId, supplier: detalle?.accommodation?.supplier }));
  const filtro = await pedir('GET', '/config/packages?origin=supplier&perPage=100', tokA);
  comprobar('el filtro por origen trae los tres por proveedor', filtro.json?.data?.length === 3 && filtro.json.data.every(p => p.origin === 'supplier'),
    `${filtro.json?.data?.length}`);
  const filtroMalo = await pedir('GET', '/config/packages?origin=otro', tokA);
  comprobar('un origen desconocido: 422', filtroMalo.status === 422, `HTTP ${filtroMalo.status}`);
  // Spec 063: la ruta de documentos del catálogo ya no existe (cae en `/:section`, que no la conoce).
  comprobar('los documentos del catálogo ya no existen: 404',
    (await pedir('GET', `/config/supplier-documents?supplierId=${prov1.id}`, tokA)).status === 404);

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
}

ejecutar('Paquetes por proveedor y sus vouchers', PREFIJO, main);
