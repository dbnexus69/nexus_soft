/**
 * Reglas de formato de un tiquete (spec 076). Lo que decide si un valor vale vive aquí; los esquemas
 * (`schemas/products.schema.js`) y el asistente las usan, y su réplica a mano en el frontend
 * (`frontend/src/utils/ticketRules.ts`) se compara con `pnpm test:ticket-rules-mirror`.
 *
 * Solo formato. Que un id exista y esté activo, o que un plan sea de la aerolínea, lo comprueba
 * `services/productValidation.js` contra la base.
 */

const RESERVA = /^[A-Z0-9]{3,8}$/;
const TIQUETE = /^[A-Z0-9]{6,16}$/;
const VUELO = /^[A-Z0-9]{3,6}$/;
const ASIENTO = /^[A-Z0-9]{1,4}$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
// Formato colombiano en texto: el punto separa miles en grupos de tres, la coma separa decimales (hasta 2).
// «0» y «0,5» valen; «01», «1.5», «1,234», «1.500,755», «-1» y espacios no.
const IMPORTE_TEXTO = /^(0|[1-9]\d{0,2}(\.\d{3})+|[1-9]\d*)(,\d{1,2})?$/;

const MENSAJES = {
  reserva: 'de 3 a 8 letras mayúsculas o números',
  tiquete: 'de 6 a 16 letras mayúsculas o números',
  vuelo: 'de 3 a 6 letras mayúsculas o números',
  asiento: 'de 1 a 4 letras mayúsculas o números',
  importe: 'número mayor o igual a 0, con hasta 2 decimales (ej. 1.500,75)',
  fecha: 'fecha real en formato AAAA-MM-DD',
  id: 'id de un registro existente',
};

const vacio = (v) => v === undefined || v === null || (typeof v === 'string' && v === '');

/** La fecha `AAAA-MM-DD` de un día real del calendario (`2026-02-30` no vale). */
function esFechaReal(texto) {
  if (typeof texto !== 'string' || !FECHA.test(texto)) return false;
  const [anio, mes, dia] = texto.split('-').map(Number);
  const d = new Date(Date.UTC(anio, mes - 1, dia));
  return d.getUTCFullYear() === anio && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia;
}

/** Un importe: `{ ok, value }` con el número, o `{ ok: false, motivo }`. Acepta número JSON (hasta 2 decimales) o texto colombiano. */
function parseImporte(valor) {
  if (vacio(valor)) return { ok: false, motivo: 'vacio' };
  if (typeof valor === 'number') {
    if (!Number.isFinite(valor) || valor < 0) return { ok: false, motivo: 'rango' };
    if (Math.abs(valor * 100 - Math.round(valor * 100)) > 1e-9) return { ok: false, motivo: 'decimales' };
    return { ok: true, value: valor };
  }
  if (typeof valor !== 'string' || !IMPORTE_TEXTO.test(valor)) return { ok: false, motivo: 'formato' };
  return { ok: true, value: Number(valor.replace(/\./g, '').replace(',', '.')) };
}

/** Un id de catálogo: entero positivo, como número o como texto de dígitos. */
function esIdPositivo(valor) {
  if (typeof valor === 'number') return Number.isInteger(valor) && valor > 0;
  return typeof valor === 'string' && /^[1-9]\d*$/.test(valor);
}

const cumple = (regex) => (valor) => typeof valor === 'string' && regex.test(valor);

module.exports = {
  RESERVA, TIQUETE, VUELO, ASIENTO, FECHA, IMPORTE_TEXTO, MENSAJES,
  esReserva: cumple(RESERVA),
  esTiquete: cumple(TIQUETE),
  esVuelo: cumple(VUELO),
  esAsiento: cumple(ASIENTO),
  esFechaReal,
  parseImporte,
  esIdPositivo,
};
