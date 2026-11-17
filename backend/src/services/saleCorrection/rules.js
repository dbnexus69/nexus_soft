// Reglas puras de la corrección de un servicio (spec 045): qué está bloqueado por el check-in,
// qué no deja el dinero y qué cambió. Sin base de datos: trabajan sobre la línea cargada y sobre
// la forma de formulario de `saleProducts.js::lineToForm`.
const { aCentimos } = require('../saleTotals');
const { normalizarDocumento } = require('../../utils/datosPersona');

/** Un tramo (o un sentido de un plan) con este check-in no se corrige: hay que devolverlo a pendiente. */
const LOCKED_CHECKIN = ['realizado', 'cancelado'];

// Los grupos de tramos del formulario de un tiquete, en el orden en que se guardan.
const GRUPOS = ['legs', 'outboundStops', 'returnLeg', 'returnStops'];
const CAMPOS_DE_TRAMO = ['origin', 'destination', 'date', 'arrivalDate', 'flightNumber', 'ticketNumber', 'airline', 'baggagePlan'];
// Los vuelos de cada sentido de un plan.
const CAMPOS_DE_SENTIDO = {
  ida: ['flightDepartureDate', 'flightDepartureArrivalDate'],
  regreso: ['flightReturnDate', 'flightReturnArrivalDate'],
};
// Dónde están las personas de cada categoría que se pueden bloquear.
const PERSONAS = { ticket: 'passengers', plan: 'guests' };
// Contabilidad de la pantalla, no datos del servicio: no cuentan como cambio.
const IGNORADAS = new Set(['lineId', 'id', 'checkinStatus', 'legId']);

/** Los tramos del formulario con la ruta de cada uno (`legs.0`, `returnLeg`…), en orden. */
function tramosDe(form) {
  const salida = [];
  for (const grupo of GRUPOS) {
    const valor = form?.[grupo];
    if (Array.isArray(valor)) valor.forEach((leg, i) => leg && salida.push({ leg, ruta: `${grupo}.${i}` }));
    else if (valor) salida.push({ leg: valor, ruta: grupo });
  }
  return salida;
}

// Un valor comparable: vacío es vacío (null, undefined, ''), y una fecha con hora es su instante,
// escrita en la zona que sea.
function normal(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') {
    const t = v.trim();
    if (/^\d{4}-\d{2}-\d{2}T/.test(t)) {
      const d = new Date(t);
      if (!Number.isNaN(d.getTime())) return `@${d.getTime()}`;
    }
    return t;
  }
  return v;
}
const igual = (a, b) => normal(a) === normal(b);

/**
 * Lo bloqueado de una línea cargada (con el include de `lineToForm`).
 * `passengersLocked`: con algo bloqueado no se agregan ni se quitan personas.
 */
function lockState(slug, loaded) {
  const legIds = slug === 'ticket'
    ? (loaded.prod_tiqueteria?.tramos_vuelo || []).filter(l => LOCKED_CHECKIN.includes(l.checkin_status)).map(l => l.id)
    : [];
  const plan = slug === 'plan' ? loaded.prod_planes || {} : {};
  const planDirections = ['ida', 'regreso'].filter(s => LOCKED_CHECKIN.includes(plan[`checkin_status_${s}`]));
  return { legIds, planDirections, passengersLocked: legIds.length > 0 || planDirections.length > 0 };
}

// La clave de una persona para saber si se agregó o se quitó: su documento, o su posición sin él.
const claveDe = (p, i) => (p?.docNumber ? `d:${normalizarDocumento(p.docNumber)}` : `p:${i}`);
const clavesDePersonas = (lista) => (lista || []).map(claveDe).sort();

// Los asientos de un pasajero por id de tramo. Un asiento sin `legId` (puesto en la pantalla sobre
// un tramo sin id) se resuelve por su posición en los tramos de ese mismo formulario.
function asientosPorTramo(pasajero, idsEnOrden) {
  const mapa = new Map();
  for (const a of pasajero?.asientos || []) {
    const id = a.legId || idsEnOrden[Number(a.tramo) - 1];
    if (id) mapa.set(id, normal(a.asiento).toString().toUpperCase());
  }
  return mapa;
}

/**
 * Lo que el formulario corregido no puede hacer con lo bloqueado: `[{ field, message }]`, con la
 * ruta del formulario corregido (el servidor la prefija con `item.` en el 422).
 */
function lockViolations(slug, before, after, lock) {
  const violaciones = [];
  const bloqueados = new Set(lock.legIds || []);

  if (slug === 'ticket') {
    const antes = tramosDe(before);
    const despues = tramosDe(after);
    const antesPorId = new Map(antes.map((t, i) => [t.leg.id, { ...t, numero: i + 1 }]));
    for (const { leg, ruta } of despues) {
      if (leg.id && !antesPorId.has(leg.id)) violaciones.push({ field: `${ruta}.id`, message: 'Ese tramo no pertenece a este tiquete' });
    }
    for (const id of bloqueados) {
      const previo = antesPorId.get(id);
      if (!previo) continue;
      const aviso = `El tramo ${previo.numero} tiene el check-in ${previo.leg.checkinStatus}: devuélvelo a pendiente para corregirlo`;
      const actual = despues.find(t => t.leg.id === id);
      if (!actual) { violaciones.push({ field: previo.ruta, message: aviso }); continue; }
      // Los datos, no la posición: moverse porque se quitó o agregó otro tramo no es un cambio.
      const campo = CAMPOS_DE_TRAMO.find(c => !igual(previo.leg[c], actual.leg[c]));
      if (campo) violaciones.push({ field: `${actual.ruta}.${campo}`, message: aviso });
    }
  }

  if (slug === 'plan') {
    for (const sentido of lock.planDirections || []) {
      for (const campo of CAMPOS_DE_SENTIDO[sentido]) {
        if (!igual(before[campo], after[campo])) {
          violaciones.push({ field: campo, message: `El vuelo de ${sentido} tiene el check-in hecho o cancelado: devuélvelo a pendiente para corregirlo` });
        }
      }
    }
  }

  const clave = PERSONAS[slug];
  if (lock.passengersLocked && clave) {
    if (clavesDePersonas(before[clave]).join() !== clavesDePersonas(after[clave]).join()) {
      violaciones.push({ field: clave, message: 'Con un check-in hecho o cancelado no se agregan ni se quitan pasajeros: devuélvelo a pendiente primero' });
    } else if (slug === 'ticket' && bloqueados.size) {
      const idsAntes = tramosDe(before).map(t => t.leg.id);
      const idsDespues = tramosDe(after).map(t => t.leg.id);
      const antes = new Map((before.passengers || []).map((p, i) => [claveDe(p, i), p]));
      (after.passengers || []).forEach((p, i) => {
        const previo = antes.get(claveDe(p, i));
        const a = asientosPorTramo(previo, idsAntes);
        const d = asientosPorTramo(p, idsDespues);
        if ([...bloqueados].some(id => (a.get(id) || '') !== (d.get(id) || ''))) {
          violaciones.push({ field: `passengers.${i}.asientos`, message: 'El asiento de un tramo con check-in hecho o cancelado no se cambia' });
        }
      });
    }
  }
  return violaciones;
}

const pesos = (n) => `$${aCentimos(n).toLocaleString('es-CO')}`;

/** Lo que el dinero no deja, comparado en céntimos: `string[]`. */
function moneyViolations({ total, paid, taTotal, grossCommission }) {
  const errores = [];
  if (aCentimos(total) < aCentimos(paid)) {
    errores.push(`El total de la venta (${pesos(total)}) quedaría por debajo de lo ya pagado (${pesos(paid)}); no hay devoluciones`);
  }
  if (aCentimos(taTotal) < aCentimos(grossCommission)) {
    errores.push(`La TA total (${pesos(taTotal)}) quedaría por debajo de la comisión (${pesos(grossCommission)})`);
  }
  return errores;
}

// Un valor sin la contabilidad de la pantalla, para guardarlo en el historial.
function limpio(v) {
  if (Array.isArray(v)) return v.map(limpio);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v).filter(([k]) => !IGNORADAS.has(k)).map(([k, x]) => [k, limpio(x)]));
  }
  return v ?? null;
}

/**
 * Los cambios entre dos formularios, campo por campo: `[{ campo, antes, despues }]`, con rutas
 * legibles (`legs.0.date`, `passengers.1.docNumber`). Un elemento de lista agregado o quitado es
 * una sola entrada con `antes` o `despues` en `null`.
 */
function formDiff(before, after, ruta = '') {
  const cambios = [];
  const esObjeto = (v) => v && typeof v === 'object';
  if (Array.isArray(before) || Array.isArray(after)) {
    const a = Array.isArray(before) ? before : [];
    const d = Array.isArray(after) ? after : [];
    for (let i = 0; i < Math.max(a.length, d.length); i++) {
      const sub = `${ruta}.${i}`;
      if (i >= a.length) cambios.push({ campo: sub, antes: null, despues: limpio(d[i]) });
      else if (i >= d.length) cambios.push({ campo: sub, antes: limpio(a[i]), despues: null });
      else cambios.push(...formDiff(a[i], d[i], sub));
    }
    return cambios;
  }
  if (esObjeto(before) || esObjeto(after)) {
    const a = esObjeto(before) ? before : {};
    const d = esObjeto(after) ? after : {};
    for (const k of new Set([...Object.keys(a), ...Object.keys(d)])) {
      if (IGNORADAS.has(k)) continue;
      cambios.push(...formDiff(a[k], d[k], ruta ? `${ruta}.${k}` : k));
    }
    return cambios;
  }
  if (!igual(before, after)) cambios.push({ campo: ruta, antes: before ?? null, despues: after ?? null });
  return cambios;
}

module.exports = { LOCKED_CHECKIN, lockState, lockViolations, moneyViolations, formDiff };
