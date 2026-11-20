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

module.exports = { parseCruiseStopDate, enHoraColombia, fechaEnColombia, diaDeColombia, rangoDeDias, OFFSET_COLOMBIA_H };
