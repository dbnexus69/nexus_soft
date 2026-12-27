/**
 * Reglas de formato de un tiquete (spec 076). Réplica a mano de `backend/src/utils/ticketRules.js`, que manda:
 * `pnpm test:ticket-rules-mirror` compara las dos copias sobre un conjunto de entradas. Si cambia una regla,
 * cambian las dos a la vez.
 *
 * Solo formato. Que un id exista y esté activo lo decide el servidor contra la base; el asistente solo deja
 * elegir de la lista de catálogos activos.
 */

export const RESERVA = /^[A-Z0-9]{3,8}$/;
export const TIQUETE = /^[A-Z0-9]{6,16}$/;
export const VUELO = /^[A-Z0-9]{3,6}$/;
export const ASIENTO = /^[A-Z0-9]{1,4}$/;
export const FECHA = /^\d{4}-\d{2}-\d{2}$/;
// Formato colombiano en texto: el punto separa miles en grupos de tres, la coma separa decimales (hasta 2).
export const IMPORTE_TEXTO = /^(0|[1-9]\d{0,2}(\.\d{3})+|[1-9]\d*)(,\d{1,2})?$/;

export const MENSAJES = {
  reserva: 'de 3 a 8 letras mayúsculas o números',
  tiquete: 'de 6 a 16 letras mayúsculas o números',
  vuelo: 'de 3 a 6 letras mayúsculas o números',
  asiento: 'de 1 a 4 letras mayúsculas o números',
  importe: 'número mayor o igual a 0, con hasta 2 decimales (ej. 1.500,75)',
  fecha: 'fecha real en formato AAAA-MM-DD',
  id: 'id de un registro existente',
} as const;

export type ResultadoImporte =
  | { ok: true; value: number }
  | { ok: false; motivo: 'vacio' | 'rango' | 'decimales' | 'formato' };

const vacio = (v: unknown): boolean => v === undefined || v === null || (typeof v === 'string' && v === '');

/** La fecha `AAAA-MM-DD` de un día real del calendario (`2026-02-30` no vale). */
export function esFechaReal(texto: unknown): boolean {
  if (typeof texto !== 'string' || !FECHA.test(texto)) return false;
  const [anio, mes, dia] = texto.split('-').map(Number);
  const d = new Date(Date.UTC(anio, mes - 1, dia));
  return d.getUTCFullYear() === anio && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia;
}

/** Un importe: número JSON (hasta 2 decimales) o texto colombiano. */
export function parseImporte(valor: unknown): ResultadoImporte {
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
export function esIdPositivo(valor: unknown): boolean {
  if (typeof valor === 'number') return Number.isInteger(valor) && valor > 0;
  return typeof valor === 'string' && /^[1-9]\d*$/.test(valor);
}

const cumple = (regex: RegExp) => (valor: unknown): boolean => typeof valor === 'string' && regex.test(valor);

export const esReserva = cumple(RESERVA);
export const esTiquete = cumple(TIQUETE);
export const esVuelo = cumple(VUELO);
export const esAsiento = cumple(ASIENTO);
