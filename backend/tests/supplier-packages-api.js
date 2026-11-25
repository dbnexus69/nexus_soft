/**
 * Paquetes armados desde un documento de proveedor (spec 060) por la API real. `pnpm test:paquetes-proveedor`
 *
 * Dos agencias en la base local: subir y listar documentos por proveedor, reutilizarlos en dos paquetes, la
 * venta que deriva tipo y documento del paquete, el documento que conserva la venta aunque el paquete cambie,
 * borrar en uso y sin uso, cambiar el origen de un paquete vendido, el voucher con y sin documentos, y el
 * aislamiento entre agencias. El correo es simulado (`EMAIL_SIMULADO=1`). Se desmonta al terminar.
 */
const { admin, comprobar, pedir, entrar, levantarServidor, montarAgencia, ejecutar } = require('./montaje');

const PREFIJO = 'prueba-paq-prov-';
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

const subir = (token, supplierId, name, { contenido = PDF, nombre = 'tarifario.pdf', tipo = 'application/pdf', enviable } = {}) => {
  const form = new FormData();
  form.append('supplierId', String(supplierId));
  form.append('name', name);
  if (enviable !== undefined) form.append('shareWithClient', String(enviable));
  form.append('file', new Blob([contenido], { type: tipo }), nombre);
  return pedir('POST', '/config/supplier-documents', token, undefined, { form });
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

  // ── 1. Documentos
  console.log('\n  Documentos');
  const doc1 = await subir(tokA, prov1.id, 'Tarifario 2027', { enviable: true });
  comprobar('subir un PDF marcado como enviable: 201 con número y enviable', doc1.status === 201 && doc1.json?.data?.numero >= 1 && doc1.json.data.sendable === true,
    `HTTP ${doc1.status} ${JSON.stringify(doc1.json?.error)}`);
  const sinMarca = await subir(tokA, prov1.id, 'Tarifas netas');
  comprobar('un PDF sin marcar no es enviable (por defecto)', sinMarca.status === 201 && sinMarca.json?.data?.sendable === false, `HTTP ${sinMarca.status}`);
  const marcar = await pedir('PATCH', `/config/supplier-documents/${sinMarca.json?.data?.id}`, tokA, { shareWithClient: true });
  comprobar('marcarlo después lo vuelve enviable', marcar.status === 200 && marcar.json?.data?.sendable === true, `HTTP ${marcar.status}`);
  const desmarcar = await pedir('PATCH', `/config/supplier-documents/${sinMarca.json?.data?.id}`, tokA, { shareWithClient: false });
  comprobar('y desmarcarlo, no', desmarcar.status === 200 && desmarcar.json?.data?.sendable === false, `HTTP ${desmarcar.status}`);
  const wordEnviable = await subir(tokA, prov1.id, 'Word enviable', { nombre: 'x.docx', tipo: DOCX_MIME, enviable: true });
  comprobar('un Word marcado como enviable: 422', wordEnviable.status === 422, `HTTP ${wordEnviable.status}`);
  const word = await subir(tokA, prov1.id, 'Condiciones', { nombre: 'condiciones.docx', tipo: DOCX_MIME });
  comprobar('subir un Word: 201 y no enviable', word.status === 201 && word.json?.data?.sendable === false, `HTTP ${word.status}`);
  comprobar('marcar un Word como enviable: 422', (await pedir('PATCH', `/config/supplier-documents/${word.json?.data?.id}`, tokA, { shareWithClient: true })).status === 422);
  comprobar('B no marca un documento de A: 404', (await pedir('PATCH', `/config/supplier-documents/${doc1.json?.data?.id}`, tokB, { shareWithClient: false })).status === 404);
  const exe = await subir(tokA, prov1.id, 'Malo', { nombre: 'malo.exe', tipo: 'application/octet-stream' });
  comprobar('un tipo no permitido: 400', exe.status === 400, `HTTP ${exe.status}`);
  const sinNombre = await subir(tokA, prov1.id, '');
  comprobar('sin nombre: 422 en name', sinNombre.status === 422 && sinNombre.json?.error?.details?.[0]?.field === 'name', `HTTP ${sinNombre.status}`);
  const deOtro = await subir(tokA, provB.id, 'Ajeno');
  comprobar('el proveedor de otra agencia: 404', deOtro.status === 404, `HTTP ${deOtro.status}`);

  let lista = await pedir('GET', `/config/supplier-documents?supplierId=${prov1.id}`, tokA);
  comprobar('el listado del proveedor trae los tres', lista.json?.data?.length === 3, JSON.stringify(lista.json?.data?.map(d => d.name)));
  lista = await pedir('GET', `/config/supplier-documents?supplierId=${prov2.id}`, tokA);
  comprobar('otro proveedor no los ve', lista.json?.data?.length === 0, `${lista.json?.data?.length}`);
  lista = await pedir('GET', '/config/supplier-documents', tokA);
  comprobar('sin supplierId: 422', lista.status === 422, `HTTP ${lista.status}`);
  const url = await pedir('GET', `/config/supplier-documents/${doc1.json.data.id}/download`, tokA);
  comprobar('descargar da una URL firmada', url.status === 200 && /^https?:\/\//.test(url.json?.data?.url || ''), `HTTP ${url.status}`);
  const ajeno = await pedir('GET', `/config/supplier-documents/${doc1.json.data.id}/download`, tokB);
  comprobar('B no descarga el documento de A: 404', ajeno.status === 404, `HTTP ${ajeno.status}`);
  lista = await pedir('GET', `/config/supplier-documents?supplierId=${prov1.id}`, tokB);
  comprobar('B no lista los documentos de A', lista.json?.data?.length === 0, `${lista.json?.data?.length}`);

  // ── 2. Paquetes del catálogo
  console.log('\n  Paquetes');
  const paquete = (cuerpo) => pedir('POST', '/config/packages', tokA, { destination: 'Cartagena', ...cuerpo });
  const p1 = await paquete({ name: 'Cartagena proveedor', origin: 'supplier', supplierDocumentId: doc1.json.data.id });
  comprobar('crear un paquete por proveedor: 201', p1.status === 201, `HTTP ${p1.status} ${JSON.stringify(p1.json?.error)}`);
  const p2 = await paquete({ name: 'Cartagena reutiliza', origin: 'supplier', supplierDocumentId: doc1.json.data.id });
  comprobar('el mismo documento sirve a un segundo paquete', p2.status === 201, `HTTP ${p2.status}`);
  // El documento y el proveedor son opcionales (decisión del usuario, 2026-11-25).
  const sinDoc = await paquete({ name: 'Sin documento', origin: 'supplier', supplierId: prov2.id });
  comprobar('por proveedor sin documento: 201', sinDoc.status === 201, `HTTP ${sinDoc.status} ${JSON.stringify(sinDoc.json?.error)}`);
  const sinDocDetalle = (await pedir('GET', `/config/packages/${sinDoc.json?.data?.id}`, tokA)).json?.data;
  comprobar('…sin documento, con el proveedor elegido', !sinDocDetalle?.supplierDocument && sinDocDetalle?.supplierId === prov2.id && sinDocDetalle?.origin === 'supplier',
    JSON.stringify({ doc: sinDocDetalle?.supplierDocument, supplierId: sinDocDetalle?.supplierId }));
  const sinNada = await paquete({ name: 'Sin proveedor', origin: 'supplier' });
  comprobar('por proveedor sin documento ni proveedor: 201', sinNada.status === 201, `HTTP ${sinNada.status}`);
  const provAjeno = await paquete({ name: 'Proveedor ajeno', origin: 'supplier', supplierId: provB.id });
  comprobar('con el proveedor de otra agencia: 422', provAjeno.status === 422, `HTTP ${provAjeno.status}`);
  const propioConDoc = await paquete({ name: 'Propio con documento', origin: 'own', supplierDocumentId: doc1.json.data.id });
  comprobar('propio con documento: 422', propioConDoc.status === 422, `HTTP ${propioConDoc.status}`);
  const docDeB = (await subir(tokB, provB.id, 'De B')).json?.data;
  const cruzado = await paquete({ name: 'Cruzado', origin: 'supplier', supplierDocumentId: docDeB?.id });
  comprobar('con el documento de otra agencia: 422', cruzado.status === 422, `HTTP ${cruzado.status}`);

  const detalle = (await pedir('GET', `/config/packages/${p1.json.data.id}`, tokA)).json?.data;
  comprobar('el detalle trae origen, documento y proveedor',
    detalle?.origin === 'supplier' && detalle.supplierDocument?.id === doc1.json.data.id && detalle.accommodation?.supplier === prov1.name,
    JSON.stringify({ origin: detalle?.origin, doc: detalle?.supplierDocument?.id, supplier: detalle?.accommodation?.supplier }));
  const filtro = await pedir('GET', '/config/packages?origin=supplier&perPage=100', tokA);
  comprobar('el filtro por origen trae los cuatro por proveedor', filtro.json?.data?.length === 4 && filtro.json.data.every(p => p.origin === 'supplier'),
    `${filtro.json?.data?.length}`);
  const filtroMalo = await pedir('GET', '/config/packages?origin=otro', tokA);
  comprobar('un origen desconocido: 422', filtroMalo.status === 422, `HTTP ${filtroMalo.status}`);

  // ── 3. La venta
  console.log('\n  Venta');
  const cliente = await pedir('POST', '/clients', tokA, { firstName: 'Lucía', lastName: 'Mora', docType: 'CC', docNumber: '905600101', email: 'lucia@prueba.local' });
  comprobar('crear un cliente con correo', cliente.status === 201, `HTTP ${cliente.status} ${JSON.stringify(cliente.json?.error)}`);
  const venta = await pedir('POST', '/sales', tokA, {
    clientId: cliente.json.data.id, total: 1, status: 'credito', creditDueDate: '2027-12-31T00:00:00.000Z',
    planData: [{
      planName: 'Cartagena proveedor', packageId: p1.json.data.id, packageType: 'own', supplier: prov1.name,
      supplierCost: 1000, ta: 500, adultsCount: 2, childrenCount: 0,
      guests: [{ name: 'Lucía Mora', docType: 'CC', docNumber: '905600101' }],
    }],
  });
  comprobar('vender el paquete por proveedor: 201', venta.status === 201, `HTTP ${venta.status} ${JSON.stringify(venta.json?.error)}`);
  const ventaId = venta.json?.data?.id;
  const fila = await admin.prod_planes.findFirst({ where: { paqueteId: p1.json.data.id }, select: { tipo_paquete: true, documento_proveedor_id: true } });
  comprobar('la línea queda supplier aunque el navegador mandara own', fila?.tipo_paquete === 'supplier', fila?.tipo_paquete);
  comprobar('la línea copia el documento del paquete', fila?.documento_proveedor_id === doc1.json.data.id, String(fila?.documento_proveedor_id));

  // El paquete cambia de documento: la venta conserva el suyo.
  const doc2 = (await subir(tokA, prov1.id, 'Tarifario 2028')).json?.data;
  const cambio = await pedir('PUT', `/config/packages/${p1.json.data.id}`, tokA, { name: 'Cartagena proveedor', destination: 'Cartagena', origin: 'supplier', supplierDocumentId: doc2.id });
  comprobar('cambiar el documento de un paquete vendido: 200', cambio.status === 200, `HTTP ${cambio.status} ${JSON.stringify(cambio.json?.error)}`);
  const docsVenta = await pedir('GET', `/sales/${ventaId}/supplier-documents`, tokA);
  comprobar('la venta sigue con el documento con que se vendió', docsVenta.json?.data?.length === 1 && docsVenta.json.data[0].id === doc1.json.data.id,
    JSON.stringify(docsVenta.json?.data));
  const aPropio = await pedir('PUT', `/config/packages/${p1.json.data.id}`, tokA, { name: 'Cartagena proveedor', destination: 'Cartagena', origin: 'own' });
  comprobar('cambiar el origen de un paquete vendido: 409', aPropio.status === 409 && aPropio.json?.error?.code === 'PACKAGE_ORIGIN_LOCKED', `HTTP ${aPropio.status}`);
  const p2Propio = await pedir('PUT', `/config/packages/${p2.json.data.id}`, tokA, { name: 'Cartagena reutiliza', destination: 'Cartagena', origin: 'own' });
  comprobar('uno sin ventas sí cambia de origen', p2Propio.status === 200, `HTTP ${p2Propio.status} ${JSON.stringify(p2Propio.json?.error)}`);

  // ── 4. Borrar
  console.log('\n  Borrar');
  let borrar = await pedir('DELETE', `/config/supplier-documents/${doc1.json.data.id}`, tokA);
  comprobar('el documento que usa una venta: 409 IN_USE', borrar.status === 409 && borrar.json?.error?.code === 'IN_USE', `HTTP ${borrar.status}`);
  borrar = await pedir('DELETE', `/config/supplier-documents/${doc2.id}`, tokA);
  comprobar('el documento que usa un paquete: 409', borrar.status === 409, `HTTP ${borrar.status}`);
  await pedir('DELETE', `/config/supplier-documents/${sinMarca.json.data.id}`, tokA);
  borrar = await pedir('DELETE', `/config/supplier-documents/${word.json.data.id}`, tokA);
  comprobar('uno sin uso: 204', borrar.status === 204, `HTTP ${borrar.status}`);
  const borrado = await admin.documentos_proveedor.findFirst({ where: { id: word.json.data.id }, select: { deleted_at: true } });
  comprobar('el borrado es lógico', borrado?.deleted_at instanceof Date);
  lista = await pedir('GET', `/config/supplier-documents?supplierId=${prov1.id}`, tokA);
  comprobar('el borrado ya no se lista', !lista.json?.data?.some(d => d.id === word.json.data.id));
  borrar = await pedir('DELETE', `/config/supplier-documents/${doc1.json.data.id}`, tokB);
  comprobar('B no borra un documento de A: 404', borrar.status === 404, `HTTP ${borrar.status}`);

  // ── 5. Voucher
  console.log('\n  Voucher');
  let envio = await pedir('POST', `/sales/${ventaId}/send-voucher`, tokA);
  comprobar('enviar sin la bandera: 200', envio.status === 200, `HTTP ${envio.status} ${JSON.stringify(envio.json?.error)}`);
  let constancia = await admin.vouchers_venta.findFirst({ where: { venta_id: ventaId }, orderBy: { enviado_at: 'desc' } });
  comprobar('sin la bandera no constan documentos', constancia?.incluyo_documentos === false);
  envio = await pedir('POST', `/sales/${ventaId}/send-voucher`, tokA, { includeSupplierDocuments: true });
  comprobar('enviar con la bandera: 200', envio.status === 200, `HTTP ${envio.status} ${JSON.stringify(envio.json?.error)}`);
  constancia = await admin.vouchers_venta.findFirst({ where: { venta_id: ventaId }, orderBy: { enviado_at: 'desc' } });
  comprobar('con la bandera constan los documentos', constancia?.incluyo_documentos === true);
  envio = await pedir('POST', `/sales/${ventaId}/send-voucher`, tokA, { includeSupplierDocuments: 'si' });
  comprobar('una bandera que no es booleana: 422', envio.status === 422, `HTTP ${envio.status}`);
  let descarga = await pedir('GET', `/sales/${ventaId}/voucher`, tokA);
  comprobar('descargar sin la bandera: solo el voucher', descarga.status === 200 && !descarga.json?.data?.supplierDocuments, `HTTP ${descarga.status}`);
  descarga = await pedir('GET', `/sales/${ventaId}/voucher?includeSupplierDocuments=true`, tokA);
  comprobar('descargar con la bandera: el enlace del documento',
    descarga.status === 200 && descarga.json?.data?.supplierDocuments?.length === 1 && /^https?:\/\//.test(descarga.json.data.supplierDocuments[0].url),
    JSON.stringify(descarga.json?.data?.supplierDocuments));
  // Spec 062: los vouchers de la reserva de la línea, con su propia casilla.
  const lineaVenta = venta.json.data.products?.[0]?.detalleId;
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==', 'base64');
  const formVoucher = new FormData();
  formVoucher.append('file', new Blob([png], { type: 'image/png' }), 'reserva.png');
  const subidaVoucher = await pedir('POST', `/sales/${ventaId}/products/${lineaVenta}/vouchers`, tokA, undefined, { form: formVoucher });
  comprobar('adjuntar un voucher de la reserva a la línea: 201', subidaVoucher.status === 201, `HTTP ${subidaVoucher.status}`);
  envio = await pedir('POST', `/sales/${ventaId}/send-voucher`, tokA, { includeReservationVouchers: true });
  constancia = await admin.vouchers_venta.findFirst({ where: { venta_id: ventaId }, orderBy: { enviado_at: 'desc' } });
  comprobar('enviar con los vouchers de la reserva: constan, sin el documento',
    envio.status === 200 && constancia?.incluyo_vouchers_reserva === true && constancia?.incluyo_documentos === false, `HTTP ${envio.status}`);
  envio = await pedir('POST', `/sales/${ventaId}/send-voucher`, tokA, { includeReservationVouchers: true, includeSupplierDocuments: true });
  constancia = await admin.vouchers_venta.findFirst({ where: { venta_id: ventaId }, orderBy: { enviado_at: 'desc' } });
  comprobar('con las dos casillas constan los dos', envio.status === 200 && constancia?.incluyo_vouchers_reserva === true && constancia?.incluyo_documentos === true);
  // El envío al crear la venta (interruptor «Enviar Vouchers al Cliente»): solo los vouchers de las líneas indicadas.
  envio = await pedir('POST', `/sales/${ventaId}/send-voucher`, tokA, { includeReservationVouchers: true, reservationVoucherLineIds: [lineaVenta] });
  constancia = await admin.vouchers_venta.findFirst({ where: { venta_id: ventaId }, orderBy: { enviado_at: 'desc' } });
  comprobar('solo las líneas indicadas: la suya lleva su voucher', envio.status === 200 && constancia?.incluyo_vouchers_reserva === true);
  envio = await pedir('POST', `/sales/${ventaId}/send-voucher`, tokA, { includeReservationVouchers: true, reservationVoucherLineIds: ['00000000-0000-4000-8000-000000000000'] });
  constancia = await admin.vouchers_venta.findFirst({ where: { venta_id: ventaId }, orderBy: { enviado_at: 'desc' } });
  comprobar('una línea ajena a la venta no aporta vouchers', envio.status === 200 && constancia?.incluyo_vouchers_reserva === false);
  comprobar('una línea que no es uuid: 422', (await pedir('POST', `/sales/${ventaId}/send-voucher`, tokA, { includeReservationVouchers: true, reservationVoucherLineIds: ['x'] })).status === 422);
  descarga = await pedir('GET', `/sales/${ventaId}/voucher?includeReservationVouchers=true`, tokA);
  comprobar('descargar con los vouchers de la reserva: su enlace, sin el documento',
    descarga.json?.data?.reservationVouchers?.length === 1 && descarga.json.data.supplierDocuments?.length === 0, JSON.stringify(descarga.json?.data));
  const docsB = await pedir('GET', `/sales/${ventaId}/supplier-documents`, tokB);
  comprobar('B no ve los documentos de una venta de A: 404', docsB.status === 404, `HTTP ${docsB.status}`);
}

ejecutar('Paquetes armados desde un documento de proveedor', PREFIJO, main);
