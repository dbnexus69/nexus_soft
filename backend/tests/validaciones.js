#!/usr/bin/env node
/**
 * Las reglas de los datos de una persona. `pnpm test:validaciones`
 *
 * No toca la base ni levanta el servidor: prueba las funciones puras y el esquema de clientes.
 * Sin marco de pruebas, como `aislamiento.js`.
 */
const {
  normalizarDocumento, mensajeDocumento, normalizarNombre, mensajeNombre, mensajeTelefono, mensajeNacimiento,
} = require('../src/utils/datosPersona');
const { createClientSchema, updateClientSchema } = require('../src/schemas/clients.schema');
const { createUserSchema, updateUserSchema } = require('../src/schemas/users.schema');

let fallos = 0;
let total = 0;
function comprobar(descripcion, condicion, detalle = '') {
  total++;
  if (!condicion) fallos++;
  if (!condicion) console.log(`  ✗ ${descripcion}${detalle ? `  → ${detalle}` : ''}`);
}

const documento = (tipo, numero) => mensajeDocumento(tipo, normalizarDocumento(numero));
const acepta = (tipo, numero) => comprobar(`${tipo} acepta "${numero}"`, documento(tipo, numero) === null, documento(tipo, numero));
const rechaza = (tipo, numero) => comprobar(`${tipo} rechaza "${numero}"`, documento(tipo, numero) !== null);

console.log('\nReglas de datos de una persona\n');

// ── Documento, según el tipo
['1234567', '123456', '1234567890'].forEach(n => acepta('CC', n));
['12345', 'ABC1234', '1.234.567', '1234 567', '12345678901', '', '123-4567', '１２３４５６７'].forEach(n => rechaza('CC', n));
['1234567890', '12345678901'].forEach(n => acepta('TI', n));
['123456789', 'A234567890', '123456789012'].forEach(n => rechaza('TI', n));
['123456', '1234567890'].forEach(n => acepta('CE', n));
['A123456', '12345'].forEach(n => rechaza('CE', n));
// NIT: basta la base (9 o 10 números); el dígito de verificación es opcional y no se comprueba.
['900123456-8', '890903938-8', '9001234568', '900123456', '1234567890', '1234567890-2', '12345678902',
 '900123456-7', '890903938-9', '1234567890-1', '12345678901'].forEach(n => acepta('NIT', n));
['12345678', 'ABC123456', '900123456-77', '900.123.456-8', '90012345-8', '900123456-', '123456789012'].forEach(n => rechaza('NIT', n));
['AB123456', 'ab123456', 'XA12345', '123456789012345'].forEach(n => acepta('PA', n));
['A123', 'AB-123456', 'AB 123456', '1234567890123456', 'AB12345!'].forEach(n => rechaza('PA', n));
acepta('cc', '1234567');
rechaza('cc', 'ABC1234');
acepta('XX', 'AB1234');
rechaza('XX', 'AB');
rechaza('XX', 'AB 1234');
comprobar('el documento se guarda en mayúsculas y sin bordes', normalizarDocumento('  ab123456 ') === 'AB123456');
comprobar('la letra minúscula de un pasaporte vale, porque se normaliza antes', documento('PA', 'ab123456') === null);

// ── Nombres y apellidos
const nombre = (v) => mensajeNombre(normalizarNombre(v));
['Juan Pablo', 'María José', "O'Brien", 'García-Márquez', 'Müller', 'Ñandú', 'Ana', 'Jean-Luc', 'D’Angelo'].forEach(v =>
  comprobar(`nombre acepta "${v}"`, nombre(v) === null, nombre(v)));
['Juan2', '123', 'Ana_', 'A', '', '   ', '-Ana', 'Ana-', "Ana'", 'Ana@Gomez', 'J0hn', 'x'.repeat(41)].forEach(v =>
  comprobar(`nombre rechaza "${v}"`, nombre(v) !== null));
comprobar('un nombre con espacios de sobra se guarda limpio', normalizarNombre('  Ana   María ') === 'Ana María');
comprobar('un número dentro del nombre nunca pasa', nombre('María2') !== null && nombre('2María') !== null && nombre('Ma2ría') !== null);

// ── Teléfono
['3001234567', '+57 300 123 4567', '300-123-4567', '', '6011234567', '1234567'].forEach(v =>
  comprobar(`teléfono acepta "${v}"`, mensajeTelefono(v) === null, mensajeTelefono(v)));
['123', 'abc1234567', '300+1234567', '1234567890123456', '300 123 45 6a', '++573001234567'].forEach(v =>
  comprobar(`teléfono rechaza "${v}"`, mensajeTelefono(v) !== null));

// ── Fecha de nacimiento
const anio = new Date().getFullYear();
['1990-05-20', `${anio - 1}-01-01`, `${anio - 119}-12-31`, ''].forEach(v =>
  comprobar(`nacimiento acepta "${v}"`, mensajeNacimiento(v) === null, mensajeNacimiento(v)));
[`${anio + 1}-01-01`, `${anio - 121}-01-01`, '2020-02-30', 'ayer', '1990-13-01'].forEach(v =>
  comprobar(`nacimiento rechaza "${v}"`, mensajeNacimiento(v) !== null));

// ── El esquema de clientes, con lo que manda el formulario
const valido = { firstName: '  juan   pablo ', lastName: 'Pérez', docType: 'CC', docNumber: '1234567', email: 'A@B.CO', phone: '300 123 4567', birthDate: '1990-05-20' };
const alta = createClientSchema.safeParse(valido);
comprobar('un alta válida pasa', alta.success, alta.success ? '' : JSON.stringify(alta.error.issues));
comprobar('y llega normalizada: nombre sin espacios de sobra y email en minúsculas',
  alta.success && alta.data.firstName === 'juan pablo' && alta.data.email === 'a@b.co');
const camposConError = (datos, esquema = createClientSchema) => {
  const r = esquema.safeParse(datos);
  return r.success ? [] : [...new Set(r.error.issues.map(i => i.path.join('.')))].sort();
};
comprobar('una cédula con letras falla en docNumber', camposConError({ ...valido, docNumber: 'ABC1234' }).join() === 'docNumber');
comprobar('un pasaporte con letras pasa', camposConError({ ...valido, docType: 'PA', docNumber: 'AB123456' }).length === 0);
comprobar('un nombre con números falla en firstName', camposConError({ ...valido, firstName: 'Juan2' }).join() === 'firstName');
comprobar('un apellido con números falla en lastName', camposConError({ ...valido, lastName: 'P3rez' }).join() === 'lastName');
comprobar('sin tipo ni número, fallan los dos', camposConError({ firstName: 'Ana', lastName: 'Gómez' }).join() === 'docNumber,docTypeId');
comprobar('sin nombre ni apellido, fallan los dos', camposConError({ docType: 'CC', docNumber: '1234567' }).join() === 'firstName,lastName');
comprobar('el email y el teléfono vacíos no estorban', camposConError({ ...valido, email: '', phone: '', birthDate: '' }).length === 0);
comprobar('un email mal formado falla', camposConError({ ...valido, email: 'no-es-email' }).join() === 'email');
comprobar('un teléfono con letras falla', camposConError({ ...valido, phone: 'abc' }).join() === 'phone');
comprobar('un nacimiento futuro falla', camposConError({ ...valido, birthDate: `${anio + 1}-01-01` }).join() === 'birthDate');
comprobar('el esquema no deja pasar campos que no conoce', alta.success && !('name' in alta.data) && !('rol' in alta.data)
  && createClientSchema.safeParse({ ...valido, rol: 'admin', name: 'x' }).data.rol === undefined);

// ── La edición, parcial
comprobar('editar solo el teléfono pasa', camposConError({ phone: '3001234567' }, updateClientSchema).length === 0);
comprobar('editar solo el nombre pasa', camposConError({ firstName: 'Ana' }, updateClientSchema).length === 0);
comprobar('editar solo el número, sin el tipo, se rechaza', camposConError({ docNumber: '1234567' }, updateClientSchema).join() === 'docTypeId');
comprobar('editar solo el tipo, sin el número, se rechaza', camposConError({ docType: 'PA' }, updateClientSchema).join() === 'docNumber');
comprobar('editar tipo y número juntos valida el número contra el tipo nuevo', camposConError({ docType: 'CC', docNumber: 'AB123456' }, updateClientSchema).join() === 'docNumber');
comprobar('editar un nombre a algo con números falla', camposConError({ lastName: 'G0mez' }, updateClientSchema).join() === 'lastName');
comprobar('editar sin campos pasa (no hay nada que validar)', camposConError({}, updateClientSchema).length === 0);

// ── Spec 046: correo y teléfono opcionales; al editar, vacío borra y ausente no toca
const editado = updateClientSchema.safeParse({ email: '', phone: '', birthDate: '' });
comprobar('editar cliente: correo, teléfono y nacimiento vacíos llegan como null (borrar)',
  editado.success && editado.data.email === null && editado.data.phone === null && editado.data.birthDate === null, JSON.stringify(editado.data));
const sinTocar = updateClientSchema.safeParse({ firstName: 'Ana' });
comprobar('editar cliente: sin el campo, no se toca (undefined)',
  sinTocar.success && !('email' in sinTocar.data && sinTocar.data.email !== undefined) && sinTocar.data.phone === undefined);
comprobar('editar cliente: un correo escrito se sigue validando', camposConError({ email: 'no-es-email' }, updateClientSchema).join() === 'email');
comprobar('editar cliente: un teléfono escrito se sigue validando', camposConError({ phone: 'abc' }, updateClientSchema).join() === 'phone');
const altaSinContacto = createClientSchema.safeParse({ firstName: 'Ana', lastName: 'Gómez', docType: 'CC', docNumber: '1234567', email: '', phone: '' });
comprobar('crear cliente sin correo ni teléfono pasa, y no los manda', altaSinContacto.success && altaSinContacto.data.email === undefined && altaSinContacto.data.phone === undefined);

const usuarioBase = { firstName: 'Ana', lastName: 'Gómez', email: 'ana@prueba.co', password: 'Prueba-api-1!', role: 'asesor' };
comprobar('crear usuario sin documento: fallan tipo y número', camposConError(usuarioBase, createUserSchema).join() === 'docNumber,docTypeId',
  camposConError(usuarioBase, createUserSchema).join());
comprobar('crear usuario con solo el número: falla el tipo', camposConError({ ...usuarioBase, docNumber: '1234567' }, createUserSchema).join() === 'docTypeId');
comprobar('crear usuario con documento pasa', camposConError({ ...usuarioBase, docType: 'CC', docNumber: '1234567' }, createUserSchema).length === 0,
  camposConError({ ...usuarioBase, docType: 'CC', docNumber: '1234567' }, createUserSchema).join());
comprobar('crear usuario sin correo: falla (es el login)', camposConError({ ...usuarioBase, email: undefined, docType: 'CC', docNumber: '1234567' }, createUserSchema).join() === 'email');
const usuarioEditado = updateUserSchema.safeParse({ phone: '', birthDate: '' });
comprobar('editar usuario: teléfono y nacimiento vacíos llegan como null (borrar)',
  usuarioEditado.success && usuarioEditado.data.phone === null && usuarioEditado.data.birthDate === null, JSON.stringify(usuarioEditado.data));
comprobar('editar usuario: el correo vacío no se acepta (no se borra el login)', camposConError({ email: '' }, updateUserSchema).join() === 'email');

// Revisión de la spec 046: un documento de solo espacios no es documento; la fecha se valida entera.
comprobar('crear usuario con documento de solo espacios: falla el número',
  camposConError({ ...usuarioBase, docTypeId: 1, docNumber: '   ' }, createUserSchema).join() === 'docNumber',
  camposConError({ ...usuarioBase, docTypeId: 1, docNumber: '   ' }, createUserSchema).join());
comprobar('crear cliente con documento de solo espacios: falla el número',
  camposConError({ firstName: 'Ana', lastName: 'Gómez', docTypeId: 1, docNumber: '   ' }).join() === 'docNumber');
comprobar('editar usuario con documento de solo espacios: falla (no se borra el documento)',
  camposConError({ docTypeId: 1, docNumber: '   ' }, updateUserSchema).join() === 'docNumber');
comprobar('editar cliente con fecha seguida de basura: falla', camposConError({ birthDate: '1990-05-20invalid' }, updateClientSchema).join() === 'birthDate');
comprobar('crear cliente con fecha seguida de basura: falla', camposConError({ ...valido, birthDate: '1990-05-20xyz' }).join() === 'birthDate');
comprobar('crear usuario con fecha seguida de basura: falla', camposConError({ ...usuarioBase, docType: 'CC', docNumber: '1234567', birthDate: '1990-05-20T99' }, createUserSchema).join() === 'birthDate');
comprobar('editar cliente con la fecha ISO completa que devuelve la API: pasa', camposConError({ birthDate: '1990-05-20T00:00:00.000Z' }, updateClientSchema).length === 0);

// ── Contraseñas: una sola política (schemas/contrasena.js)
const { contrasena } = require('../src/schemas/contrasena');
const clave = (v) => contrasena.safeParse(v).success;
comprobar('una contraseña fuerte pasa', clave('Prueba-api-1!'));
comprobar('"123456" se rechaza', !clave('123456'));
comprobar('sin mayúscula se rechaza', !clave('prueba-api-1!'));
comprobar('sin símbolo se rechaza', !clave('PruebaApi12'));
comprobar('más de 72 caracteres se rechaza (tope de bcrypt)', !clave('Aa1!' + 'x'.repeat(70)));

// ── Productos: el costo del proveedor es obligatorio en ticket, hotel, seguro y plan; puede ser 0, no negativo
const { esquemaDeCategoria } = require('../src/schemas/products.schema');
const conCosto = (slug, supplierCost) => esquemaDeCategoria(slug).safeParse({ ta: 1000, supplierCost, flightMode: 'one_way', hotelType: 'hotel', travelers: 1 });
for (const slug of ['ticket', 'hotel', 'insurance', 'plan']) {
  comprobar(`${slug} sin costo del proveedor se rechaza`, !conCosto(slug, undefined).success);
  comprobar(`${slug} con costo 0 pasa`, !(conCosto(slug, 0).error?.issues || []).some(i => i.path[0] === 'supplierCost'));
  comprobar(`${slug} con costo negativo se rechaza`, !conCosto(slug, -1).success);
  comprobar(`${slug} con costo en texto "1500" pasa`, !(conCosto(slug, '1500').error?.issues || []).some(i => i.path[0] === 'supplierCost'));
}

// ── IVA opcional por servicio (spec 041): TA 1000 y costo 5000 → con IVA 6190, sin IVA 6000
const { datosFinancieros } = require('../src/services/saleTotals');
const totalTour = (total, extra = {}) => esquemaDeCategoria('tour').safeParse({ ta: 1000, supplierCost: 5000, total, ...extra });
const falloEnTotal = (r) => (r.error?.issues || []).some(i => i.path[0] === 'total');
comprobar('IVA: sin el campo, el total con IVA cuadra', !falloEnTotal(totalTour(6190)));
comprobar('IVA: encendido, el total sin IVA se rechaza', falloEnTotal(totalTour(6000, { incluyeIva: true })));
comprobar('IVA: apagado, el total sin IVA cuadra', !falloEnTotal(totalTour(6000, { incluyeIva: false })));
comprobar('IVA: apagado, el total con IVA se rechaza', falloEnTotal(totalTour(6190, { incluyeIva: false })));
comprobar('IVA: el interruptor tiene que ser booleano', !totalTour(6190, { incluyeIva: 'no' }).success);
const conIva = datosFinancieros({ ta: 1000, supplierCost: 5000 });
const sinIva = datosFinancieros({ ta: 1000, supplierCost: 5000, incluyeIva: false });
comprobar('IVA: por defecto la línea lleva IVA', conIva.iva === 190 && conIva.incluye_iva === true && conIva.subtotal === 6190);
comprobar('IVA: apagado, la línea guarda 0 y su precio baja', sinIva.iva === 0 && sinIva.incluye_iva === false && sinIva.subtotal === 6000);

// ── Destinos de preferencia del cliente (spec 017)
const { normalizarDestinos } = require('../src/utils/destinos');
const destinos = (l) => normalizarDestinos(l).destinos;
comprobar('destinos: se recortan y colapsan espacios', destinos(['  San   Andrés ']).join() === 'San Andrés');
comprobar('destinos: un repetido queda en su última aparición', destinos(['Cartagena', 'Medellín', 'cartagena']).join() === 'Medellín,cartagena');
comprobar('destinos: 5 pasan', normalizarDestinos(['Aa', 'Bb', 'Cc', 'Dd', 'Ee']).errores.length === 0);
comprobar('destinos: un sexto se rechaza', normalizarDestinos(['Aa', 'Bb', 'Cc', 'Dd', 'Ee', 'Ff']).errores.length === 1);
comprobar('destinos: 6 con un repetido son 5 y pasan', normalizarDestinos(['Aa', 'Bb', 'Cc', 'Dd', 'Ee', 'aa']).errores.length === 0);
comprobar('destinos: 1 carácter se rechaza', normalizarDestinos(['A']).errores[0]?.field === '0');
comprobar('destinos: 61 caracteres se rechazan', normalizarDestinos(['x'.repeat(61)]).errores.length === 1);
const conDestinos = updateClientSchema.safeParse({ destinations: ['Cali', 'B'] });
comprobar('destinos: el esquema nombra el campo', !conDestinos.success && conDestinos.error.issues[0].path.join('.') === 'destinations.1');

// Avatar (spec 036): una URL del selector, con largo máximo; nada de texto suelto, otros dominios ni data URIs.
const { avatar } = require('../src/schemas/personaCampos');
const AVATAR_OK = 'https://api.dicebear.com/7.x/notionists/svg?seed=Felix&backgroundColor=transparent';
comprobar('avatar: uno del selector pasa', avatar.safeParse(AVATAR_OK).success);
comprobar('avatar: nulo pasa (sin avatar)', avatar.safeParse(null).success);
for (const [que, valor] of [['texto suelto', 'hola'], ['otro dominio', 'https://evil.co/x.png'],
  ['data URI', 'data:image/png;base64,AAAA'], ['más de 300 caracteres', AVATAR_OK + 'x'.repeat(300)]]) {
  comprobar(`avatar: ${que} se rechaza`, !avatar.safeParse(valor).success);
}
const clienteConAvatar = updateClientSchema.safeParse({ avatar: 'hola' });
comprobar('avatar: el esquema de cliente nombra el campo', !clienteConAvatar.success && clienteConAvatar.error.issues[0].path.join('.') === 'avatar');

// Proveedores con documento (spec 037, fase 0): opcionales, pero tipo y número van juntos.
const { ESQUEMAS } = require('../src/schemas/config.schema');
const prov = (d) => ESQUEMAS.suppliers.safeParse({ name: 'Avianca', ...d });
const campoDe = (r) => r.error?.issues[0]?.path.join('.');
comprobar('proveedor: sin documento es válido', prov({}).success);
comprobar('proveedor: con tipo y número es válido', prov({ docTypeId: 3, docNumber: '900123456-8' }).success);
comprobar('proveedor: tipo como texto del <select> es válido', prov({ docTypeId: '3', docNumber: '900123456' }).data?.docTypeId === 3);
comprobar('proveedor: tipo sin número → error en docNumber', campoDe(prov({ docTypeId: 3 })) === 'docNumber');
comprobar('proveedor: número sin tipo → error en docTypeId', campoDe(prov({ docNumber: '900123456' })) === 'docTypeId');
comprobar('proveedor: el número se recorta', prov({ docTypeId: 3, docNumber: ' 900123456 ' }).data?.docNumber === '900123456');
comprobar('proveedor: los dos vacíos es "sin documento"', prov({ docTypeId: '', docNumber: '' }).success);
const limpiar = prov({ docTypeId: null, docNumber: null });
comprobar('proveedor: null en los dos limpia el documento', limpiar.data?.docTypeId === null && limpiar.data?.docNumber === null);
comprobar('proveedor: null en uno solo → error', campoDe(prov({ docTypeId: null })) === 'docNumber');

// Cruceros: validación común a venta y cotización (spec 044).
const cruise = (extra, options) => esquemaDeCategoria('cruise', options).safeParse({ ta: 1000, supplierCost: 5000, ...extra });
for (const data of [{}, { itinerary: [] }, { itinerary: [{ port: 'Miami', date: '2026-12-01' }, { port: '', date: '' }, {}] }, { adultsCount: '' }, { adultsCount: 1, childrenCount: 0, nights: 0 }, { adultsCount: '2' }, { nights: 365, adultsCount: 20, childrenCount: 20 }]) {
  comprobar(`crucero acepta ${JSON.stringify(data)}`, cruise(data).success);
}
for (const date of ['2028-02-29', '2026-12-01T00:30', '2026-12-01T23:59:59']) {
  comprobar(`crucero acepta fecha ${date}`, cruise({ itinerary: [{ date }] }).success);
}
for (const [data, field] of [
  ...[0, 21, '21', 1.5].map(adultsCount => [{ adultsCount }, 'adultsCount']),
  ...[-1, 21].map(childrenCount => [{ childrenCount }, 'childrenCount']),
  ...[366, '2147483648', 'abc'].map(nights => [{ nights }, 'nights']),
  ...['2026-02-29', '2026-02-30', '2026-13-01', '2026-12-01T24:00', '2026-12-01T10:60', '2026-12-01T10:00:60', '2026-12-01T10:00Z', '2026-12-01T10:00-05:00', 'basura', 1].map(date => [{ itinerary: [{ date }] }, 'itinerary.0.date']),
  [{ itinerary: [{ port: 'x'.repeat(121) }] }, 'itinerary.0.port'],
  [{ itinerary: Array(31).fill({}) }, 'itinerary'], [{ itinerary: 'Miami' }, 'itinerary'],
]) {
  comprobar(`crucero rechaza ${JSON.stringify(data)} en ${field}`, campoDe(cruise(data)) === field);
}
for (const data of [{ adultsCount: 0 }, { itinerary: [{ date: '2026-02-30' }] }]) {
  comprobar('cotizar no relaja la corrección del crucero', !cruise(data, { relajado: true }).success);
}
comprobar('las fechas de otras categorías conservan su contrato', esquemaDeCategoria('tour').safeParse({ ta: 1000, supplierCost: 5000, startDate: '2026-12-01T10:00:00Z' }).success);
const { productArrays } = require('../src/schemas/productArrays');
const { z } = require('zod');
const cruiseBody = z.object(productArrays()).safeParse({ cruiseData: [{ itinerary: [{}, {}, { date: '2026-02-30' }] }] });
comprobar('el error de crucero conserva la ruta completa del producto', campoDe(cruiseBody) === 'cruiseData.0.itinerary.2.date');
const { cruiseRow } = require('../src/services/saleProducts');
comprobar('la fila del crucero es comprobable sin base', typeof cruiseRow === 'function');
if (typeof cruiseRow === 'function') {
  for (const data of [{}, { adultsCount: null }, { adultsCount: '' }]) {
    const row = cruiseRow(data);
    comprobar('fila: dos adultos y cero menores por defecto', row.adultos_count === 2 && row.menores_count === 0);
  }
  comprobar('fila: un adulto explícito se conserva', cruiseRow({ adultsCount: 1 }).adultos_count === 1);
  const row = cruiseRow({ adultsCount: '2', childrenCount: '3' });
  comprobar('fila: cantidades de texto se escriben como números', row.adultos_count === 2 && row.menores_count === 3);
}

// Criterios acordados: vacíos explícitos de noches y campos ajenos dan 422; cantidades con trim.
const { validate } = require('../src/middleware/validate');
for (const options of [undefined, { relajado: true }]) {
  for (const field of ['nights', 'adultsCount', 'childrenCount']) {
    for (const value of ['1e1', '2.0', '+2', '0x10', '1 0']) {
      comprobar(`crucero: ${field} rechaza texto no decimal ${JSON.stringify(value)}`, campoDe(cruise({ [field]: value }, options)) === field);
    }
    for (const value of [' 2 ', '2\n', '\t02\n']) {
      const parsed = cruise({ [field]: value }, options);
      comprobar(`crucero: ${field} recorta espacios antes de validar dígitos`, parsed.success && parsed.data[field] === value.trim());
    }
  }
  for (const nights of ['', ' ', '\t\n', null]) {
    comprobar('crucero: noches explícitamente vacías se rechazan', campoDe(cruise({ nights }, options)) === 'nights');
  }
  const omitted = cruise({}, options);
  comprobar('crucero: omitir noches sigue permitido', omitted.success && cruiseRow(omitted.data).noches === null);
  const extraStop = { itinerary: [{ port: 'Miami', date: '2026-12-01', invented: 'x'.repeat(100000) }] };
  const rejected = cruise(extraStop, options);
  comprobar('crucero: campos ajenos en una parada se rechazan', !rejected.success && rejected.error.issues.some(issue => issue.code === 'unrecognized_keys' && issue.path.join('.') === 'itinerary.0'));
  const parsed = cruise({ nights: ' 0 ', adultsCount: ' 02 ', childrenCount: '0', itinerary: [{ port: 'Miami', date: '2026-12-01' }] }, options);
  comprobar('crucero: conserva cero noches explícito y cantidades recortadas', parsed.success && cruiseRow(parsed.data).noches === 0 && cruiseRow(parsed.data).adultos_count === 2 && cruiseRow(parsed.data).menores_count === 0);
  const bodySchema = z.object(productArrays(options));
  for (const [body, field] of [[{ cruiseData: [{ nights: '' }] }, 'cruiseData.0.nights'], [{ cruiseData: [extraStop] }, 'cruiseData.0.itinerary.0']]) {
    let status, response, continued = false;
    const res = { status(code) { status = code; return this; }, json(body) { response = body; return this; } };
    validate(bodySchema)({ body }, res, () => { continued = true; });
    comprobar(`API: 422 de validación en ${field}`, status === 422 && !continued && response?.error?.code === 'VALIDATION_ERROR' && response.error.details.some(detail => detail.field === field));
  }
}
for (const value of ['', ' ', null, undefined]) {
  const row = cruiseRow({ nights: value, adultsCount: value, childrenCount: value });
  comprobar('fila: vacío conserva noches null, dos adultos y cero menores', row.noches === null && row.adultos_count === 2 && row.menores_count === 0);
}
const cruiseDateUtils = require('../src/utils/fechas');
comprobar('la fecha de crucero vive en las utilidades compartidas', typeof cruiseDateUtils.parseCruiseStopDate === 'function');
if (typeof cruiseDateUtils.parseCruiseStopDate === 'function') {
  comprobar('utilidad de fecha conserva el día y hora escritos', JSON.stringify(cruiseDateUtils.parseCruiseStopDate('2026-12-01T00:30')) === JSON.stringify({ day: '2026-12-01', time: '00:30' }));
  comprobar('utilidad de fecha rechaza días inexistentes', cruiseDateUtils.parseCruiseStopDate('2026-02-30') === null);
}

// Calendario y voucher de cruceros: días escritos, sin depender de la zona del proceso.
const { cruiseCalendarEvents } = require('../src/services/flights.service');
const { cruiseItinerary } = require('../src/services/voucher/sections');
comprobar('el calendario de cruceros es comprobable sin base', typeof cruiseCalendarEvents === 'function');
comprobar('el itinerario del voucher es comprobable sin base', typeof cruiseItinerary === 'function');
if (typeof cruiseCalendarEvents === 'function' && typeof cruiseItinerary === 'function') {
  const row = { id: 'c1', nombre_barco: 'Wonder', naviera: 'RCL', itinerario: [{ port: 'Miami', date: '2026-12-01' }, { port: 'Miami', date: '2026-12-08' }], detalle_venta: { ventas: { clientes: { personas: { nombres: 'Ana', apellidos: 'Ruiz' } } } } };
  const range = { firstDay: '2026-12-01', lastDay: '2026-12-31' };
  const events = cruiseCalendarEvents(row, range);
  comprobar('calendario: embarque y desembarque con cliente', events.length === 2 && events[0].type === 'ida' && events[0].date === '2026-12-01' && events[1].type === 'regreso' && events[1].date === '2026-12-08' && events.every(e => e.clientName === 'Ana Ruiz'));
  comprobar('calendario: el día 1 no se cuela en noviembre', cruiseCalendarEvents(row, { firstDay: '2026-11-01', lastDay: '2026-11-30' }).length === 0);
  const single = cruiseCalendarEvents({ ...row, itinerario: [row.itinerario[0]] }, range);
  comprobar('una parada produce solo un embarque', single.length === 1 && single[0].type === 'ida');
  for (const itinerary of [[], null, 'Miami', [{}], [{ date: 'basura' }], [{ date: '2026-02-30' }]]) {
    comprobar('calendario omite itinerarios o fechas inutilizables', cruiseCalendarEvents({ ...row, itinerario: itinerary }, range).length === 0);
  }
  const originalTZ = process.env.TZ;
  try {
    for (const zone of ['UTC', 'America/Bogota']) {
      process.env.TZ = zone;
      for (const [date, day, printed] of [['2026-12-01T00:30', '2026-12-01', '01/12/2026 00:30'], ['2026-11-30T23:59', '2026-11-30', '30/11/2026 23:59']]) {
        const itinerary = [{ port: 'Miami', date }];
        comprobar(`${zone}: calendario conserva ${date}`, cruiseCalendarEvents({ ...row, itinerario: itinerary }, { firstDay: null, lastDay: null })[0]?.date === day);
        comprobar(`${zone}: voucher conserva ${date}`, cruiseItinerary(itinerary) === `Miami (${printed})`);
      }
      comprobar(`${zone}: voucher muestra el día sin hora`, cruiseItinerary([{ port: 'Miami', date: '2026-12-01' }]) === 'Miami (01/12/2026)');
    }
  } finally {
    if (originalTZ === undefined) delete process.env.TZ;
    else process.env.TZ = originalTZ;
  }
}

// Cada plantilla protege todos sus campos de texto, sin transporte ni base (spec 044).
const emailTemplatesExist = require('fs').existsSync(require('path').join(__dirname, '../src/utils/emailTemplates.js'));
comprobar('las seis plantillas de correo son comprobables sin servicios', emailTemplatesExist);
if (emailTemplatesExist) {
  const templates = require('../src/utils/emailTemplates');
  const unusual = `O'Brien & Hijos <SAS> "x"`;
  const escaped = 'O&#39;Brien &amp; Hijos &lt;SAS&gt; &quot;x&quot;';
  comprobar('correo: escape de los cinco caracteres de HTML', templates.escapeHtml(unusual) === escaped);
  comprobar('correo: null y undefined producen vacío', templates.escapeHtml(null) === '' && templates.escapeHtml(undefined) === '');
  comprobar('correo: los números se convierten a texto', templates.escapeHtml(5) === '5');
  for (const [name, fields] of [
    ['voucherEmailHtml', ['agency', 'clientName']],
    ['quoteEmailHtml', ['agency', 'clientName']],
    ['welcomeEmailHtml', ['agency', 'firstName', 'email']],
    ['passwordChangedEmailHtml', ['agency', 'firstName']],
    ['resetCodeEmailHtml', ['agency', 'firstName', 'code', 'minutes']],
    ['checkinEmailHtml', ['travelerName', 'flight', 'date', 'time', 'pnr']],
  ]) {
    const params = Object.fromEntries(fields.map(field => [field, unusual]));
    const html = templates[name](params);
    comprobar(`${name}: texto escapado, sin etiquetas inyectadas`, html.includes(escaped) && !html.includes('<SAS>'));
    for (const field of fields) {
      const value = `${field} ${unusual}`;
      const individualHtml = templates[name]({ ...params, [field]: value });
      comprobar(`${name}: conserva y escapa ${field}`, individualHtml.includes(`${field} ${escaped}`));
    }
  }
  const welcome = templates.welcomeEmailHtml({ agency: 'Moon', firstName: 'Ana', email: 'ana@x.co', password: 'SECRET_PASSWORD_SENTINEL' });
  comprobar('bienvenida: correo y recuperación, nunca contraseña', welcome.includes('ana@x.co') && welcome.includes('¿Olvidaste tu contraseña?') && !welcome.includes('Contraseña:') && !welcome.includes('SECRET_PASSWORD_SENTINEL'));
  const recovery = templates.resetCodeEmailHtml({ agency: 'Moon', firstName: 'Ana', code: '123456', minutes: 15 });
  comprobar('recuperación: conserva código y vigencia', recovery.includes('123456') && recovery.includes('15 minutos'));
  const checkin = templates.checkinEmailHtml({ travelerName: 'Ana' });
  comprobar('check-in: sin vuelo ni PNR no agrega esas filas', !checkin.includes('<strong>Vuelo:</strong>') && !checkin.includes('<strong>Reserva:</strong>'));
  comprobar('check-in: anuncia los adjuntos solo cuando existen', templates.checkinEmailHtml({ hasAttachments: true }).includes('Adjuntamos tus documentos') && !checkin.includes('Adjuntamos tus documentos'));
}

// Filtro de fechas del listado de ventas: días AAAA-MM-DD que existan (hora opcional, el formato anterior).
{
  const { listSalesQuerySchema } = require('../src/schemas/sales.schema');
  const acepta = (q) => listSalesQuerySchema.safeParse(q).success;
  comprobar('ventas: acepta un rango de días', acepta({ dateFrom: '2026-11-01', dateTo: '2026-11-18' }));
  comprobar('ventas: acepta «hasta» con hora (formato anterior)', acepta({ dateFrom: '2026-10-07', dateTo: '2026-10-07T23:59:59' }));
  comprobar('ventas: acepta el 29 de febrero de un bisiesto', acepta({ dateFrom: '2028-02-29' }));
  for (const malo of ['2026-02-31', '2027-02-29', '2026-13-01', '31/02/2026', '2026', 'abc', '2026-10-07T99:00']) {
    comprobar(`ventas: rechaza la fecha ${malo}`, !acepta({ dateFrom: malo }));
  }
  comprobar('ventas: rechaza el rango al revés', !acepta({ dateFrom: '2026-11-18', dateTo: '2026-11-01' }));
  for (const malo of ['2026-10-07T24:00:00', '2026-10-07T23:60', '2026-10-07Tabc']) {
    comprobar(`ventas: rechaza el reloj ${malo}`, !acepta({ dateFrom: malo }));
  }
  comprobar('ventas: acepta una hora con zona explícita', acepta({ dateFrom: '2026-10-07T00:30:00-05:00' }));
  // Con hora y sin zona vale el día escrito, en cualquier zona del servidor (antes UTC daba el día anterior).
  const { rangoDeDias } = require('../src/utils/fechas');
  const zonaOriginal = process.env.TZ;
  for (const tz of ['UTC', 'America/Bogota', 'Asia/Tokyo']) {
    process.env.TZ = tz;
    const r = rangoDeDias('2026-10-07T00:30:00', '2026-10-07T00:30:00');
    comprobar(`ventas: T00:30 sin zona filtra el 7 con el servidor en ${tz}`,
      r.desde.toISOString() === '2026-10-07T05:00:00.000Z' && r.hasta.toISOString() === '2026-10-08T05:00:00.000Z',
      `${r.desde.toISOString()} → ${r.hasta.toISOString()}`);
  }
  process.env.TZ = zonaOriginal;
}

// Venta con fecha anterior (spec 047): el schema y la regla, sin base.
{
  const { createSaleSchema } = require('../src/schemas/sales.schema');
  const { resolveBackdate } = require('../src/services/sales.service');
  const { fechaEnColombia } = require('../src/utils/fechas');
  const sale = (extra) => createSaleSchema.safeParse({ clientId: 1, total: 1, ...extra });
  comprobar('fecha anterior: acepta saleDate AAAA-MM-DD', sale({ saleDate: '2026-03-15' }).success);
  comprobar('fecha anterior: saleDate vacía es «no puesta»', sale({ saleDate: '' }).success);
  for (const malo of ['2026-02-31', '15/03/2026', '2026-03-15T10:00', '2026']) {
    comprobar(`fecha anterior: rechaza saleDate ${malo}`, !sale({ saleDate: malo }).success);
  }
  comprobar('fecha anterior: rechaza un abono con fecha inexistente', !sale({ payments: [{ amount: 1, date: '2026-02-30' }] }).success);

  const today = fechaEnColombia(new Date());
  const yesterday = fechaEnColombia(new Date(Date.now() - 86400000));
  const tomorrow = fechaEnColombia(new Date(Date.now() + 86400000));
  const allowedScope = { canBackdate: true, user: { id: 7 } };
  const errorCode = (fn) => { try { fn(); return 'ok'; } catch (e) { return `${e.statusCode} ${e.details?.[0]?.field || ''}`.trim(); } };
  comprobar('fecha anterior: sin saleDate, venta de hoy', resolveBackdate(undefined, [], allowedScope) === null);
  comprobar('fecha anterior: saleDate de hoy es como siempre', resolveBackdate(today, [], {}) === null);
  comprobar('fecha anterior: sin permiso, 403', errorCode(() => resolveBackdate('2026-03-15', [], { user: { id: 7 } })) === '403');
  comprobar('fecha anterior: fecha futura, 422', errorCode(() => resolveBackdate(tomorrow, [], allowedScope)) === '422 saleDate');
  const r = resolveBackdate('2026-03-15', [{ amount: 1 }, { amount: 2, date: yesterday }], allowedScope);
  comprobar('fecha anterior: la venta queda a las 12:00 de Bogotá de ese día', r.createdAt.toISOString() === '2026-03-15T17:00:00.000Z');
  comprobar('fecha anterior: un abono sin fecha toma la de la venta', r.paymentDates[0].toISOString() === '2026-03-15T17:00:00.000Z');
  comprobar('fecha anterior: un abono con fecha la conserva', fechaEnColombia(r.paymentDates[1]) === yesterday);
  comprobar('fecha anterior: guarda quién la ajustó', r.backdatedById === 7);
  comprobar('fecha anterior: suplantando, quién la ajustó es nulo', resolveBackdate('2026-03-15', [], { ...allowedScope, suplantando: true }).backdatedById === null);
  comprobar('fecha anterior: abono antes de la venta, 422',
    errorCode(() => resolveBackdate('2026-03-15', [{ amount: 1, date: '2026-03-14' }], allowedScope)) === '422 payments.0.date');
  comprobar('fecha anterior: abono futuro, 422',
    errorCode(() => resolveBackdate('2026-03-15', [{ amount: 1 }, { amount: 1, date: tomorrow }], allowedScope)) === '422 payments.1.date');
  comprobar('fecha anterior: un abono con fecha en una venta de hoy, 422',
    errorCode(() => resolveBackdate(undefined, [{ amount: 1, date: yesterday }], allowedScope)) === '422 payments.0.date');
}

// Spec 048: la hora de un momento va en su propio campo, `HH:mm` de 00:00 a 23:59.
{
  const { esquemaDeCategoria } = require('../src/schemas/products.schema');
  const hotel = (extra) => esquemaDeCategoria('hotel').safeParse({ hotelName: 'H', supplierCost: 1, ta: 0, startDate: '2026-12-12', ...extra }).success;
  comprobar('hora: acepta 15:00 y 00:00 y 23:59', hotel({ startTime: '15:00' }) && hotel({ startTime: '00:00' }) && hotel({ startTime: '23:59' }));
  for (const malo of ['24:00', '23:60', '7:00', '15:00:00', 'abc']) comprobar(`hora: rechaza ${malo}`, !hotel({ startTime: malo }));
  comprobar('hora: el formato anterior (instante con zona, sin hora aparte) se sigue aceptando', hotel({ startDate: '2026-12-12T15:00:00-05:00' }));
}

// Spec 058: anticipación de los avisos en el perfil de la agencia (mismo rango que el CHECK de la base).
{
  const { updateCompanyProfileSchema } = require('../src/schemas/companyProfile.schema');
  const valido = (datos) => updateCompanyProfileSchema.safeParse(datos).success;
  const campoDelError = (datos) => updateCompanyProfileSchema.safeParse(datos).error?.issues?.[0]?.path?.join('.');
  comprobar('avisos: sin los campos no se tocan', valido({}));
  comprobar('avisos: 1 y 168 horas son válidas', valido({ checkinNoticeHours: 1 }) && valido({ checkinNoticeHours: 168 }));
  comprobar('avisos: 0 y 169 horas no', !valido({ checkinNoticeHours: 0 }) && !valido({ checkinNoticeHours: 169 }));
  comprobar('avisos: 0 y 60 días son válidos', valido({ creditNoticeDays: 0 }) && valido({ creditNoticeDays: 60 }));
  comprobar('avisos: -1 y 61 días no', !valido({ creditNoticeDays: -1 }) && !valido({ creditNoticeDays: 61 }));
  comprobar('avisos: un decimal no', !valido({ checkinNoticeHours: 12.5 }) && !valido({ creditNoticeDays: 1.5 }));
  comprobar('avisos: un texto o null no', !valido({ checkinNoticeHours: '48' }) && !valido({ creditNoticeDays: null }));
  comprobar('avisos: el error señala su campo', campoDelError({ creditNoticeDays: 61 }) === 'creditNoticeDays');
}

// Columnas del documento de un proveedor (sin tocar la base en estos casos).
const { columnasDeDocumento } = require('../src/utils/tipoDocumento');

(async () => {
  comprobar('columnas: sin documento no toca las columnas', JSON.stringify(await columnasDeDocumento({})) === '{}');
  comprobar('columnas: vacíos no tocan las columnas', JSON.stringify(await columnasDeDocumento({ docTypeId: '', docNumber: '' })) === '{}');
  const limpias = await columnasDeDocumento({ docTypeId: null, docNumber: null });
  comprobar('columnas: null en los dos las limpia', limpias.tipo_documento_id === null && limpias.documento === null);
  console.log(fallos === 0 ? `\nTodo en orden (${total} comprobaciones).\n` : `\n${fallos} de ${total} comprobación(es) en rojo.\n`);
  process.exit(fallos === 0 ? 0 : 1);
})();
