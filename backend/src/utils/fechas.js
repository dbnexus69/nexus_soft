/**
 * Fechas en hora de Colombia, sin depender de la zona del servidor.
 *
 * El problema: `new Date('2027-07-15T06:40:00')` —una cadena de fecha y hora
 * SIN designador de zona— se interpreta como hora **local del proceso**. Así que
 * el instante que se guarda depende de dónde corra el servidor:
 *
 *   servidor en Bogotá  ->  2027-07-15T11:40:00Z  ->  se muestra 06:40  ✓
 *   servidor en UTC     ->  2027-07-15T06:40:00Z  ->  se muestra 01:40  ✗
 *   servidor en Madrid  ->  2027-07-15T04:40:00Z  ->  se muestra 14/07 23:40  ✗
 *
 * En una máquina de desarrollo colombiana sale bien y nadie lo nota; al
 * desplegar en un servidor UTC —lo normal— todos los vuelos se corren cinco
 * horas y los nocturnos cambian de día. La lectura sí era explícita
 * (`flights.service.js` formatea con `timeZone: 'America/Bogota'`), así que la
 * escritura era la mitad que faltaba.
 *
 * Colombia es UTC-5 todo el año, sin horario de verano, así que la conversión es
 * una resta fija y no hace falta librería. Verificado con Intl en enero, abril,
 * julio y octubre: GMT-05:00 en los cuatro.
 */

/** Colombia no cambia de hora: el desfase es constante. */
const OFFSET_COLOMBIA_H = 5;

/**
 * Interpreta una fecha y una hora como hora de Colombia y devuelve el instante.
 *
 * @param {string} fecha  'YYYY-MM-DD', o un ISO completo con zona (se respeta)
 * @param {string} [hora] 'HH:mm'; se ignora si `fecha` ya trae la hora
 * @returns {Date|null} null si la fecha no es utilizable
 */
function enHoraColombia(fecha, hora) {
  if (!fecha) return null;

  const texto = String(fecha).trim();

  // Si ya viene con zona (el DateTimePicker del frontend emite '...-05:00'),
  // el instante está definido sin ambigüedad: se respeta tal cual.
  if (/T/.test(texto) && /(Z|[+-]\d{2}:?\d{2})$/.test(texto)) {
    const d = new Date(texto);
    return isNaN(d.getTime()) ? null : d;
  }

  // Un ISO con hora pero SIN zona es el caso ambiguo: se toma como Colombia.
  const [parteFecha, parteHora] = texto.includes('T') ? texto.split('T') : [texto, null];
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(parteFecha);
  if (!m) {
    const d = new Date(texto);
    return isNaN(d.getTime()) ? null : d;
  }

  const [, a, mes, dia] = m.map(Number);
  const reloj = (parteHora || hora || '00:00').slice(0, 5);
  const hm = /^(\d{1,2}):(\d{2})$/.exec(reloj);
  const hh = hm ? Number(hm[1]) : 0;
  const mm = hm ? Number(hm[2]) : 0;

  // Sumar el desfase convierte la hora local de Colombia al instante UTC.
  const d = new Date(Date.UTC(a, mes - 1, dia, hh + OFFSET_COLOMBIA_H, mm, 0));
  return isNaN(d.getTime()) ? null : d;
}

/**
 * El día de calendario de un instante, en Colombia: 'YYYY-MM-DD'.
 *
 * La mitad de lectura de `enHoraColombia`. Formatear con `getDate()` usa la
 * zona del proceso: una liquidación del 25 guardada como medianoche UTC salía
 * el 24 en un servidor en Bogotá. `en-CA` da el formato ISO sin montarlo a mano.
 *
 * @param {Date|null} instante
 * @returns {string|null}
 */
function fechaEnColombia(instante) {
  if (!instante || isNaN(new Date(instante).getTime())) return null;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(instante));
}

/** El día de Colombia ('AAAA-MM-DD') de un día ya escrito así o de un instante. */
function diaDeColombia(valor) {
  if (!valor) return null;
  const texto = String(valor).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(texto)) return texto;
  // Con hora y sin zona (el formato anterior del filtro, `…T23:59:59`) vale su día escrito: `new Date` la leía
  // en la zona del servidor, y `T00:30:00` daba el día anterior en un servidor UTC y el escrito en uno de Bogotá.
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?$/.test(texto)) return texto.slice(0, 10);
  return fechaEnColombia(new Date(texto));
}

/**
 * Un filtro "desde / hasta" por días de Colombia, los dos incluidos: `[desde, hasta)` en instantes, con
 * `hasta` en la medianoche del día siguiente. Lo usan los vuelos y el listado de ventas; antes las ventas
 * leían `dateFrom` como medianoche UTC (las 19:00 del día anterior en Bogotá) y `dateTo` en la zona del
 * servidor.
 */
function rangoDeDias(dateFrom, dateTo) {
  const primero = diaDeColombia(dateFrom);
  const ultimo = diaDeColombia(dateTo);
  const [a, m, d] = ultimo ? ultimo.split('-').map(Number) : [];
  return {
    desde: primero ? enHoraColombia(primero, '00:00') : null,
    hasta: ultimo ? enHoraColombia(new Date(Date.UTC(a, m - 1, d + 1)).toISOString().slice(0, 10), '00:00') : null,
  };
}

// ── Periodo anterior del informe (spec 053) ─────────────────────────────────────────────────────────────────

const toUtcDay = (day) => { const [y, m, d] = day.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const fromUtcDay = (date) => date.toISOString().slice(0, 10);
const addDays = (day, n) => { const date = toUtcDay(day); date.setUTCDate(date.getUTCDate() + n); return fromUtcDay(date); };

/**
 * El periodo con el que se compara un rango de días de Bogotá (ambos incluidos), con la regla que eligió el
 * usuario: «los mismos días». El rango se recorta a `today`. Si empieza el día 1 de un mes y no se sale de ese
 * mes, se compara con los mismos días del mes anterior, recortados a su último día (1–21 nov contra 1–21 oct,
 * 1–31 mar contra 1–28 feb). Si no, con el mismo número de días justo antes (los últimos 7 contra los 7
 * anteriores). Sin las dos fechas, o con un rango que aún no ha empezado, no hay comparación (`previous: null`).
 */
function previousPeriod(dateFrom, dateTo, today = fechaEnColombia(new Date())) {
  const from = diaDeColombia(dateFrom);
  const to = diaDeColombia(dateTo);
  if (!from || !to) return { current: { dateFrom: from, dateTo: to }, previous: null };
  const end = to > today ? today : to;
  if (end < from) return { current: { dateFrom: from, dateTo: to }, previous: null };

  const current = { dateFrom: from, dateTo: end };
  if (from.endsWith('-01') && from.slice(0, 7) === end.slice(0, 7)) {
    const start = toUtcDay(from);
    const prevStart = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() - 1, 1));
    const prevLastDay = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 0)).getUTCDate();
    const day = Math.min(Number(end.slice(8, 10)), prevLastDay);
    const prevEnd = new Date(Date.UTC(prevStart.getUTCFullYear(), prevStart.getUTCMonth(), day));
    return { current, previous: { dateFrom: fromUtcDay(prevStart), dateTo: fromUtcDay(prevEnd) } };
  }
  const days = Math.round((toUtcDay(end) - toUtcDay(from)) / 86400000) + 1;
  return { current, previous: { dateFrom: addDays(from, -days), dateTo: addDays(from, -1) } };
}

/** Día real y hora local de Bogotá del itinerario, sin conversiones de zona (spec 044). */
function parseCruiseStopDate(value) {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(value);
  if (!match) return null;
  const [, year, month, day, hour, minute, second] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  // setUTCFullYear evita la interpretación especial de Date.UTC para los años 00–99.
  if (Number(year) < 100) date.setUTCFullYear(Number(year));
  if (date.getUTCFullYear() !== Number(year) || date.getUTCMonth() !== Number(month) - 1 || date.getUTCDate() !== Number(day)) return null;
  if (Number(hour || 0) > 23 || Number(minute || 0) > 59 || Number(second || 0) > 59) return null;
  return { day: value.slice(0, 10), time: hour === undefined ? null : `${hour}:${minute}` };
}

// ── Día y hora por separado (spec 048) ──────────────────────────────────────────────────────────────────────
// Un momento viaja como el día `AAAA-MM-DD` y la hora `HH:mm` de Bogotá, en dos campos; un día sin hora, solo
// como `AAAA-MM-DD`. Así el navegador no adivina ni convierte zonas: muestra lo que recibe.

// Un instante de la base. Un `timestamp` armado dentro del SQL (`json_build_object`) llega como texto sin zona
// (`2026-03-15T17:00:00`), y es UTC: con `new Date` a secas se leería en la zona del servidor.
function dbInstant(value) {
  if (!value) return null;
  const text = typeof value === 'string' && /T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(value) ? `${value}Z` : value;
  const d = new Date(text);
  return isNaN(d.getTime()) ? null : d;
}

/** La hora de Bogotá de un instante, `HH:mm` de 00 a 23 (`h23`: nunca «24:00»). */
function bogotaTime(instant) {
  const d = dbInstant(instant);
  if (!d) return null;
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Bogota', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(d);
}

/** Un momento guardado, como día y hora de Bogotá: `{ day, time }` (los dos `null` si no hay). */
function bogotaParts(instant) {
  const d = dbInstant(instant);
  return { day: d ? fechaEnColombia(d) : null, time: bogotaTime(d) };
}

/**
 * El día de un campo sin hora. Se guarda con `new Date('AAAA-MM-DD')`, a medianoche UTC: su día es el de UTC,
 * no el de Bogotá (que sería el anterior).
 */
function storedDay(value) {
  const d = dbInstant(value);
  return d ? d.toISOString().slice(0, 10) : null;
}

/**
 * Un momento en el formato anterior (un instante ISO, con o sin zona), partido en día y hora de Bogotá. Para
 * leer borradores y cotizaciones guardados antes de la spec 048. Un `AAAA-MM-DD` suelto se devuelve sin hora.
 */
function splitLegacyMoment(value) {
  if (!value) return { day: null, time: null };
  const text = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return { day: text, time: null };
  return bogotaParts(enHoraColombia(text));
}

/**
 * Un momento como los dos campos de la respuesta: el día con el nombre dado y la hora con `Date` cambiado por
 * `Time` (`startDate` → `startTime`; `date` → `time`; sin sufijo, se añade `Time`).
 */
function momentFields(dayKey, instant) {
  const timeKey = dayKey === 'date' ? 'time' : (dayKey.endsWith('Date') ? `${dayKey.slice(0, -4)}Time` : `${dayKey}Time`);
  const { day, time } = bogotaParts(instant);
  return { [dayKey]: day, [timeKey]: time };
}

/**
 * Un objeto de formulario guardado antes de la spec 048 (detalle de cotización, borrador), con cada momento
 * partido en día + hora: un campo `…Date`/`date` que trae hora (`T…`) y no tiene su `…Time` se parte, y el
 * `dateTime` del restaurante pasa a `date` + `time`. Un día sin hora nunca trae `T`, así que no se toca. También
 * los tramos de un tiquete. Devuelve una copia.
 */
function splitLegacyItem(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
  const out = { ...item };
  const timeKeyOf = (k) => (k === 'date' ? 'time' : `${k.slice(0, -4)}Time`);
  for (const [k, v] of Object.entries(item)) {
    if (!(k === 'date' || k.endsWith('Date')) || typeof v !== 'string' || !v.includes('T')) continue;
    if (out[timeKeyOf(k)]) continue;
    const { day, time } = splitLegacyMoment(v);
    out[k] = day;
    out[timeKeyOf(k)] = time;
  }
  if (typeof item.dateTime === 'string' && !item.date) {
    const { day, time } = splitLegacyMoment(item.dateTime);
    out.date = day;
    out.time = time;
    delete out.dateTime;
  }
  for (const k of ['legs', 'outboundStops', 'returnStops']) if (Array.isArray(item[k])) out[k] = item[k].map(splitLegacyItem);
  if (item.returnLeg) out.returnLeg = splitLegacyItem(item.returnLeg);
  return out;
}

module.exports = {
  parseCruiseStopDate, enHoraColombia, fechaEnColombia, diaDeColombia, rangoDeDias, OFFSET_COLOMBIA_H, previousPeriod,
  bogotaTime, bogotaParts, storedDay, splitLegacyMoment, momentFields, splitLegacyItem,
};
