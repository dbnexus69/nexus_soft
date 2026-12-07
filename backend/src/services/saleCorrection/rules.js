// Reglas puras de la corrección de un servicio (spec 045): qué está bloqueado por el check-in,
// qué no deja el dinero y qué cambió. Sin base de datos: trabajan sobre la línea cargada y sobre
// la forma de formulario de `saleProducts.js::lineToForm`.
const { aCentimos } = require('../saleTotals');
const { normalizarDocumento } = require('../../utils/datosPersona');

/** Un tramo (o un sentido de un plan) con este check-in no se corrige: hay que devolverlo a pendiente. */
const LOCKED_CHECKIN = ['realizado', 'cancelado'];

// Los grupos de tramos del formulario de un tiquete, en el orden en que se guardan.
const GRUPOS = ['legs', 'outboundStops', 'returnLeg', 'returnStops'];
const CAMPOS_DE_TRAMO = ['origin', 'destination', 'date', 'time', 'arrivalDate', 'arrivalTime', 'flightNumber', 'ticketNumber', 'airline', 'baggagePlan'];
// Los vuelos de cada sentido de un plan.
const CAMPOS_DE_SENTIDO = {
  ida: ['flightDepartureDate', 'flightDepartureTime', 'flightDepartureArrivalDate', 'flightDepartureArrivalTime'],
  regreso: ['flightReturnDate', 'flightReturnTime', 'flightReturnArrivalDate', 'flightReturnArrivalTime'],
};
// Las mismas fechas en las columnas de `prod_planes`, lo que de verdad se guarda.
const COLUMNAS_DE_SENTIDO = {
  ida: ['fecha_salida_vuelo', 'fecha_llegada_vuelo'],
  regreso: ['fecha_regreso_vuelo', 'fecha_llegada_regreso_vuelo'],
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

/**
 * Spec 069: un servicio no puede quedar valiendo menos que lo ya abonado a cada parte. `line` trae `supplierCap`,
 * `agencyCap`, `paidSupplier` y `paidAgency` (`paymentAllocations.loadLineBalances`). `string[]`.
 */
function allocationViolations(line) {
  const errores = [];
  if (!line) return errores;
  if (aCentimos(line.supplierCap) < aCentimos(line.paidSupplier)) {
    errores.push(`El costo del proveedor (${pesos(line.supplierCap)}) quedaría por debajo de lo ya abonado al proveedor en este servicio (${pesos(line.paidSupplier)})`);
  }
  if (aCentimos(line.agencyCap) < aCentimos(line.paidAgency)) {
    errores.push(`La TA con IVA (${pesos(line.agencyCap)}) quedaría por debajo de lo ya abonado a la agencia en este servicio (${pesos(line.paidAgency)})`);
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

// Las listas de personas: se emparejan por documento, no por posición (`lineToForm` las ordena por nombre,
// así que agregar a alguien corre a los demás).
const LISTAS_DE_PERSONAS = new Set(['passengers', 'guests', 'members']);
const GRUPOS_DE_TRAMOS = new Set(GRUPOS);
const rutaDeTramo = (leg) => (leg?.origin && leg?.destination ? `${leg.origin} → ${leg.destination}` : null);
const nombreDe = (p) => String(p?.name || p?.fullName || '').trim() || null;

/**
 * La identidad de cada tramo de los dos formularios, para emparejarlos: el de antes con el mismo id,
 * esté en el grupo que esté (al guardar, `lineToForm` reparte otra vez: quitar el primer tramo pasa la
 * escala a `legs`). Dos ids distintos son dos tramos distintos, aunque ocupen el mismo lugar: uno se
 * quitó y otro se agregó. La posición solo empareja un tramo sin id, que en `correctLine` no hay
 * (los dos formularios salen de la base).
 */
function identidadDeTramos(before, after) {
  const antes = tramosDe(before);
  const despues = tramosDe(after);
  const canon = { antes: new Map(), despues: new Map() };
  antes.forEach((t, i) => canon.antes.set(t.leg, `t:${i}`));
  const libres = new Set(antes.map((_, i) => i));
  const porId = new Map();
  antes.forEach((t, i) => { if (t.leg.id) porId.set(t.leg.id, i); });
  const sinId = [];
  despues.forEach((t, j) => {
    if (!t.leg.id) { sinId.push(t); return; }
    const i = porId.get(t.leg.id);
    if (i !== undefined && libres.has(i)) { canon.despues.set(t.leg, `t:${i}`); libres.delete(i); } else canon.despues.set(t.leg, `nuevo:${j}`);
  });
  for (const t of sinId) {
    const i = antes.findIndex((a, k) => libres.has(k) && a.ruta === t.ruta);
    if (i >= 0) { canon.despues.set(t.leg, `t:${i}`); libres.delete(i); } else canon.despues.set(t.leg, `nuevo:${t.ruta}`);
  }
  return { canon, antes, despues };
}

// Los tramos de las dos versiones como una sola lista: un tramo emparejado se compara campo por campo
// con la ruta que tiene ahora; moverse de grupo no es un cambio. Sin pareja, una alta o una baja.
function diferenciasDeTramos(ident, ctx) {
  const cambios = [];
  const { antes, despues, canon } = ident;
  const pares = emparejar(antes, despues, (t, i) => canon.antes.get(t.leg) || `p:${i}`, (t, j) => canon.despues.get(t.leg) || `n:${j}`);
  for (const [i, j] of pares) {
    const ta = i === null ? null : antes[i];
    const td = j === null ? null : despues[j];
    const ctxTramo = { ...ctx, tramo: rutaDeTramo(td?.leg) || rutaDeTramo(ta?.leg) };
    if (!ta) cambios.push(cambio(td.ruta, null, limpio(td.leg), ctxTramo));
    else if (!td) cambios.push(cambio(ta.ruta, limpio(ta.leg), null, ctxTramo));
    else cambios.push(...diferencias(ta.leg, td.leg, td.ruta, ctxTramo, ident));
  }
  return cambios;
}

// El tramo de un asiento: por su `legId` si es de ese formulario, si no por su número de tramo.
function tramoDeAsiento(asiento, lado, ident) {
  const lista = ident[lado];
  return (asiento?.legId && lista.find(t => t.leg.id === asiento.legId)?.leg) || lista[Number(asiento?.tramo) - 1]?.leg || null;
}

// Pares `[i, j]` de dos listas con la misma clave; `null` del lado donde no está (agregado o quitado).
function emparejar(a, d, claveA, claveD) {
  const ka = a.map(claveA);
  const usados = new Set();
  const pares = d.map((x, j) => {
    const k = claveD(x, j);
    const i = ka.findIndex((y, n) => y === k && !usados.has(n));
    if (i < 0) return [null, j];
    usados.add(i);
    return [i, j];
  });
  ka.forEach((_, i) => { if (!usados.has(i)) pares.push([i, null]); });
  return pares;
}

// Un cambio, con el nombre del pasajero y la ruta del tramo de ese momento si los hay: lo que se lee
// después en el historial, aunque la venta cambie otra vez.
function cambio(campo, antes, despues, ctx) {
  const contexto = Object.fromEntries(Object.entries(ctx).filter(([, v]) => v));
  return { campo, antes, despues, ...(Object.keys(contexto).length ? { contexto } : {}) };
}

function diferencias(before, after, ruta, ctx, ident) {
  const cambios = [];
  const esObjeto = (v) => v && typeof v === 'object';
  const nombre = ruta.split('.').filter(p => !/^\d+$/.test(p)).pop() || '';

  if (Array.isArray(before) || Array.isArray(after)) {
    const a = Array.isArray(before) ? before : [];
    const d = Array.isArray(after) ? after : [];

    // Los asientos se comparan por tramo y solo por el asiento: su número de tramo cambia si se corre el tramo.
    if (nombre === 'asientos') {
      const clave = (lado) => (s, i) => (tramoDeAsiento(s, lado, ident) ? ident.canon[lado].get(tramoDeAsiento(s, lado, ident)) : `p:${i}`);
      for (const [i, j] of emparejar(a, d, clave('antes'), clave('despues'))) {
        const sa = i === null ? null : a[i];
        const sd = j === null ? null : d[j];
        if (igual(sa?.asiento, sd?.asiento)) continue;
        const leg = (sd && tramoDeAsiento(sd, 'despues', ident)) || (sa && tramoDeAsiento(sa, 'antes', ident));
        cambios.push(cambio(`${ruta}.${j ?? i}.asiento`, sa?.asiento ?? null, sd?.asiento ?? null, { ...ctx, tramo: rutaDeTramo(leg) }));
      }
      return cambios;
    }

    const personas = LISTAS_DE_PERSONAS.has(nombre);
    const clave = personas ? claveDe : (_, i) => `p:${i}`;
    for (const [i, j] of emparejar(a, d, clave, clave)) {
      const ea = i === null ? undefined : a[i];
      const ed = j === null ? undefined : d[j];
      const sub = `${ruta}.${j ?? i}`;
      const ctxElemento = personas ? { ...ctx, pasajero: nombreDe(ed) || nombreDe(ea) } : ctx;
      if (i === null) cambios.push(cambio(sub, null, limpio(ed), ctxElemento));
      else if (j === null) cambios.push(cambio(sub, limpio(ea), null, ctxElemento));
      else cambios.push(...diferencias(ea, ed, sub, ctxElemento, ident));
    }
    return cambios;
  }

  if (esObjeto(before) || esObjeto(after)) {
    const a = esObjeto(before) ? before : {};
    const d = esObjeto(after) ? after : {};
    // Los tramos de un tiquete, todos juntos (`diferenciasDeTramos`), no grupo por grupo.
    const conTramos = ruta === '' && GRUPOS.some(g => a[g] || d[g]);
    for (const k of new Set([...Object.keys(a), ...Object.keys(d)])) {
      if (IGNORADAS.has(k) || (conTramos && GRUPOS_DE_TRAMOS.has(k))) continue;
      cambios.push(...diferencias(a[k], d[k], ruta ? `${ruta}.${k}` : k, ctx, ident));
    }
    if (conTramos) cambios.push(...diferenciasDeTramos(ident, ctx));
    return cambios;
  }
  if (!igual(before, after)) cambios.push(cambio(ruta, before ?? null, after ?? null, ctx));
  return cambios;
}

/**
 * Los cambios entre dos formularios, campo por campo: `[{ campo, antes, despues, contexto? }]`, con
 * rutas del formulario (`legs.0.date`, `passengers.1.docNumber`). Un elemento de lista agregado o
 * quitado es una sola entrada con `antes` o `despues` en `null`. Las personas se emparejan por
 * documento, los tramos por id (todos los grupos juntos) y los asientos por su tramo, no por posición; `contexto` lleva el
 * nombre del pasajero y la ruta del tramo («MDE → CTG») para leer el historial.
 */
function formDiff(before, after) {
  return diferencias(before, after, '', {}, identidadDeTramos(before, after));
}

/**
 * Lo bloqueado de un plan, comparado con la fila que se va a guardar y no con el formulario recibido. La fila sale
 * después de derivar el tipo del paquete y normalizar (`withoutSupplierStay`): una petición que conserva las fechas
 * pero cambia a un paquete por proveedor pasa `lockViolations` y aun así borraría el vuelo con su check-in.
 */
function planRowViolations(guardada, nueva, lock) {
  const instante = (v) => (v ? new Date(v).getTime() : null);
  return (lock.planDirections || [])
    .filter(sentido => COLUMNAS_DE_SENTIDO[sentido].some(c => instante(guardada?.[c]) !== instante(nueva?.[c])))
    .map(sentido => ({ field: 'item', message: `El cambio alteraría el vuelo de ${sentido}, que tiene el check-in hecho o cancelado: devuélvelo a pendiente primero` }));
}

module.exports = {
  LOCKED_CHECKIN, lockState, lockViolations, planRowViolations, moneyViolations, allocationViolations, formDiff,
};
