#!/usr/bin/env node
/**
 * Que las dos copias de las reglas de un tiquete no se separen. `pnpm test:ticket-rules-mirror`
 *
 * Las reglas viven dos veces, a mano: `backend/src/utils/ticketRules.js` (manda) y
 * `frontend/src/utils/ticketRules.ts` (avisa mientras se escribe). Esta prueba compila la copia del
 * frontend y compara el VEREDICTO de cada función sobre un conjunto amplio de entradas (spec 076).
 *
 * No toca la base ni levanta el servidor. Necesita las dependencias del frontend instaladas (usa su
 * `typescript` para compilar el archivo).
 */
const fs = require('fs');
const path = require('path');
const Module = require('module');

const back = require('../src/utils/ticketRules');

const RAIZ_FRONT = path.join(__dirname, '../../frontend');
const FUENTE = path.join(RAIZ_FRONT, 'src/utils/ticketRules.ts');

let ts;
try { ts = require(path.join(RAIZ_FRONT, 'node_modules/typescript')); }
catch {
  console.error('\n  ✗ no encuentro `typescript` en frontend/node_modules: instala las dependencias del frontend (pnpm install).\n');
  process.exit(1);
}

function cargarFrontend() {
  const js = ts.transpileModule(fs.readFileSync(FUENTE, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const m = new Module(FUENTE);
  m.filename = FUENTE;
  m.paths = [];
  const requerir = (id) => { throw new Error(`ticketRules.ts importa algo nuevo: "${id}". Revisa cargarFrontend().`); };
  new Function('exports', 'require', 'module', '__filename', '__dirname', js)(m.exports, requerir, m, FUENTE, path.dirname(FUENTE));
  return m.exports;
}
const front = cargarFrontend();

let fallos = 0;
let total = 0;
function igual(descripcion, a, b) {
  total++;
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    fallos++;
    console.log(`  ✗ ${descripcion} → servidor: ${JSON.stringify(a)}, formulario: ${JSON.stringify(b)}`);
  }
}

console.log('\nReglas de tiquete: servidor y formulario\n');

// Textos: formatos de reserva, tiquete, vuelo, asiento y los casos raros (vacío, espacios, minúsculas, Unicode).
const TEXTOS = [
  '', ' ', 'ABC', 'abc', 'AB', 'ABCDEFGH', 'ABCDEFGHI', 'ABC12', 'A1B2C3', 'ABC 123', 'ABC-123', 'ÁBC123',
  '12345', '123456', '1234567', '12345678', '1234567890123456', '12345678901234567', 'AB1234567890', 'AB12 34',
  'AV123', 'AV1234', 'AV12345', 'AV1234567', 'av123', 'A', '1', '12A', '12a', '1234', '12345', ' AV12 ', '１２３', 'AB\n', 'ZZZ999',
];
for (const v of TEXTOS) {
  igual(`esReserva(${JSON.stringify(v)})`, back.esReserva(v), front.esReserva(v));
  igual(`esTiquete(${JSON.stringify(v)})`, back.esTiquete(v), front.esTiquete(v));
  igual(`esVuelo(${JSON.stringify(v)})`, back.esVuelo(v), front.esVuelo(v));
  igual(`esAsiento(${JSON.stringify(v)})`, back.esAsiento(v), front.esAsiento(v));
}
for (const v of [null, undefined, 123, {}, []]) {
  igual(`esTiquete(${String(v)}) no texto`, back.esTiquete(v), front.esTiquete(v));
  igual(`esReserva(${String(v)}) no texto`, back.esReserva(v), front.esReserva(v));
}

// Fechas: reales, imposibles, bisiestos, con hora, con otro separador, vacías.
const FECHAS = [
  '2026-01-01', '2026-12-31', '2026-02-28', '2026-02-29', '2028-02-29', '2027-02-29', '2026-02-30', '2026-04-31',
  '2026-13-01', '2026-00-01', '2026-01-00', '2026-1-01', '2026-01-1', '26-01-01', '2026/01/01', '2026-01-01T00:00:00',
  '2026-01-01 ', ' 2026-01-01', '', 'hoy', '0001-01-01', '9999-12-31', null, undefined, 20260101,
];
for (const v of FECHAS) igual(`esFechaReal(${JSON.stringify(v)})`, back.esFechaReal(v), front.esFechaReal(v));

// Importes: colombianos y JSON, con decimales, miles, ceros y todo lo mal escrito.
const IMPORTES = [
  '0', '0,0', '0,5', '0,50', '0,500', '1', '9', '10', '99', '100', '999', '1000', '1500', '1.000', '1.500', '1.500,5',
  '1.500,75', '1.500,755', '1.5', '1,5', '1,234', '1.234.567', '1.234.567,89', '12.34', '01', '01.500', '00', '-1', '-0,5',
  ' 1500', '1500 ', '1 500', '1500,', ',5', '.5', '1.', 'abc', '1e3', '1,5.000', '1.500.00', '1.5000', '0,', '999.999.999,99', '',
  0, 1, 1500, 1500.5, 1500.75, 1500.755, 0.1, 0.01, 0.001, -0, -1, -1500.5, NaN, Infinity, -Infinity, 1e12, null, undefined, true, '  ',
];
for (const v of IMPORTES) {
  const a = back.parseImporte(v);
  const b = front.parseImporte(v);
  igual(`parseImporte(${JSON.stringify(v)}).ok`, a.ok, b.ok);
  if (a.ok && b.ok) igual(`parseImporte(${JSON.stringify(v)}).value`, a.value, b.value);
  // El motivo del rechazo puede redactarse distinto; los dos lados deben coincidir en el tipo de error.
  if (!a.ok && !b.ok) igual(`parseImporte(${JSON.stringify(v)}).motivo`, a.motivo, b.motivo);
}

// Ids de catálogo: enteros positivos como número o como texto de dígitos.
const IDS = [1, 2, 99, 0, -1, 1.5, NaN, '1', '01', '0', '-1', '1.5', 'abc', '', ' 2', '2 ', null, undefined, true, '99999999999'];
for (const v of IDS) igual(`esIdPositivo(${JSON.stringify(v)})`, back.esIdPositivo(v), front.esIdPositivo(v));

// Las expresiones regulares de formato son las mismas, carácter a carácter.
for (const nombre of ['RESERVA', 'TIQUETE', 'VUELO', 'ASIENTO', 'FECHA', 'IMPORTE_TEXTO']) {
  igual(`${nombre} es la misma expresión`, back[nombre].source, front[nombre].source);
}
igual('MENSAJES coinciden', back.MENSAJES, front.MENSAJES);

console.log(`\n  ${total - fallos}/${total} comparaciones iguales`);
if (fallos) {
  console.log(`\n  ✗ ${fallos} diferencias entre servidor y formulario.\n`);
  process.exit(1);
}
console.log('\n  ✓ las reglas de tiquete coinciden.\n');
