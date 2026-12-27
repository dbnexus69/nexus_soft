const { randomUUID: uuidv4 } = require('crypto');
const { ProductCategory } = require('@prisma/client');
const { enHoraColombia, momentFields } = require('../utils/fechas');
const { datosFinancieros } = require('./saleTotals');
const { normalizarDocumento } = require('../utils/datosPersona');
const { roundTripDirections } = require('../utils/flightDirections');

function cruiseRow(cruise) {
  const quantity = (value, fallback) => value == null || String(value).trim() === '' ? fallback : Number(value);
  return {
    naviera: cruise.cruiseLine || null, nombre_barco: cruise.shipName || null,
    numero_reserva: cruise.reservationNumber || null, categoria_camarote: cruise.cabinCategory || null,
    numero_camarote: cruise.cabinNumber || null, noches: quantity(cruise.nights, null),
    itinerario: Array.isArray(cruise.itinerary) ? cruise.itinerary : null,
    plan_comidas: cruise.diningPlan || null, incluye_propinas: cruise.gratuitiesIncluded ?? false,
    adultos_count: quantity(cruise.adultsCount, 2),
    menores_count: quantity(cruise.childrenCount, 0),
    telefono_contacto: cruise.phone || null, observaciones: cruise.observations || null,
  };
}

// Lo que `createSale` escribe de los productos de una venta, agrupado por tabla.
//
// Antes cada línea, cada detalle, cada tramo y cada pasajero era su propio `create`: una ida y vuelta al
// pooler de Supabase (0,6–1,2 s) por fila, en serie y dentro de la transacción. Una venta de grupo tardaba
// ~40 s y hubo que subir el tope a 120 s (spec 004 T9). Todos los ids se generan aquí, así que no hay nada
// que leer entre una fila y otra: se acumulan las filas y se escribe UNA vez por tabla (`createMany`).
// El número de viajes ya no depende del tamaño de la venta (spec 010 T5).

// El selector de tamaño de mascota envía "pequeño" con eñe, pero el enum
// TamanoMascota de Postgres es `pequeno`. Un valor fuera del enum hace fallar
// el insert entero, así que se normaliza aquí.
const TAMANOS_MASCOTA = { pequeno: 'pequeno', 'pequeño': 'pequeno', mediano: 'mediano', grande: 'grande', gigante: 'gigante' };
function normalizarTamanoMascota(valor) {
  if (!valor) return null;
  return TAMANOS_MASCOTA[String(valor).trim().toLowerCase()] || null;
}

const fecha = (v) => (v ? new Date(v) : null);

// La reserva va por pasajero (spec 012): la del titular, o la de arriba en un borrador de antes del cambio.
const titularDe = (t) => (t.passengers || []).find(p => p?.esTitular) || (t.passengers || [])[0];
const reservaDelTitular = (t) => titularDe(t)?.nroReserva || t.reservationNumber || null;
const asientosDe = (p) => {
  const lista = (Array.isArray(p?.asientos) ? p.asientos : [])
    .filter(a => a && String(a.asiento || '').trim())
    // `legId` (spec 045) solo viaja hasta `lineRows`, que lo cambia por el orden actual del tramo.
    .map(a => ({ tramo: Number(a.tramo), asiento: String(a.asiento).trim().toUpperCase(), ...(a.legId ? { legId: String(a.legId) } : {}) }));
  return lista.length ? lista : null;
};
const unaPersona = (name, docType, docNumber, extra = {}) => ({ name, docType, docNumber, extra });
const invitados = (lista) => (lista || []).map(g => unaPersona(g.name, g.docType, g.docNumber, { es_titular: false }));

// ── De la base al formulario (spec 045): la inversa de cada `fila`, para corregir un servicio.
// Cada formato es el que emite el campo de la pantalla, para que volver a guardar dé las mismas filas.
const txt = (v) => v ?? '';
const num = (v) => v ?? '';
// Un día del `DatePicker` ('AAAA-MM-DD'): `fecha()` lo guarda a medianoche UTC, así que se lee en UTC.
const dia = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
// Un momento como día + hora de Bogotá, en dos campos (spec 048): `startDate` + `startTime`.
const mf = (dayKey, instant) => {
  const fields = momentFields(dayKey, instant);
  return Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v ?? '']));
};
const lista = (v) => (v ? String(v).split(', ') : []);
const invitadosDe = (people) => people.map(({ name, docType, docNumber }) => ({ name, docType, docNumber }));
const nombrePlan = (pe) => (pe ? `${pe.aerolineas?.nombre ?? ''} - ${pe.tipo_tarifa}` : '');

/**
 * Spec 060: un paquete por proveedor no lleva hotel ni transporte (van en el voucher del proveedor). Si la línea llega con
 * esos datos —el formulario los ocultó pero conservaba lo escrito antes de cambiar de tipo, o un borrador viejo—
 * se descartan: si no, sus fechas de vuelo generaban vuelos y check-ins que nadie veía en el formulario.
 */
function withoutSupplierStay(row) {
  if (row.tipo_paquete !== 'supplier') return row;
  return {
    ...row,
    nombre_hotel: null, nro_reserva: null, fecha_viaje_inicio: null, fecha_viaje_fin: null,
    aerolineaId: null, nro_vuelo: null, nro_tiquete: null, numero_confirmacion: null,
    fecha_salida_vuelo: null, fecha_llegada_vuelo: null, fecha_regreso_vuelo: null, fecha_llegada_regreso_vuelo: null,
  };
}

// Una entrada por categoría, en el orden en que se escriben (los planes primero: sus hijos se cuelgan de ellos).
//  - `proveedor`: el campo del cuerpo que trae el nombre del proveedor (tiquete, hotel, seguro y plan usan `supplier`).
//  - `linea`: columnas extra de `detalle_venta`.   - `fila(x, c)`: la fila de la tabla propia de la categoría.
//  - `personas(x)`: quién viaja o se hospeda.   - `tramos(x, id, c)`: solo los tiquetes.
const CATEGORIAS = [
  {
    campo: 'planData', categoria: 'plan', tabla: 'prod_planes', proveedor: 'supplier', sinPadre: true,
    fila: (p, c) => withoutSupplierStay({
      nombre_plan: p.planName || null, nombre_hotel: p.hotelName || null,
      aerolineaId: c.aerolineaId(p.airline),
      nro_vuelo: p.flightNumber || null, nro_reserva: p.reservationNumber || null,
      nro_tiquete: p.ticketNumber || null,
      fecha_viaje_inicio: enHoraColombia(p.startDate, p.startTime),
      fecha_viaje_fin: enHoraColombia(p.endDate, p.endTime),
      // Las cuatro fechas de vuelo se perdían aquí. El asistente las exige —no deja continuar sin la de ida y la
      // de vuelta—, y un plan vendido sin ellas nacía sin vuelos: ni en el itinerario, ni en los check-ins, ni en
      // el detalle. En hora de Colombia, igual que los tramos: con `new Date('2026-11-01')` el vuelo se muestra el
      // día anterior en cuanto el servidor no está en Bogotá.
      fecha_salida_vuelo: enHoraColombia(p.flightDepartureDate, p.flightDepartureTime),
      fecha_llegada_vuelo: enHoraColombia(p.flightDepartureArrivalDate, p.flightDepartureArrivalTime),
      fecha_regreso_vuelo: enHoraColombia(p.flightReturnDate, p.flightReturnTime),
      fecha_llegada_regreso_vuelo: enHoraColombia(p.flightReturnArrivalDate, p.flightReturnArrivalTime),
      paquete_tarifa_id: p.packageRateId ? Number(p.packageRateId) : null,
      paqueteId: p.packageId ? Number(p.packageId) : null,
      numero_confirmacion: p.confirmationNumber || null,
      // Spec 060: con un paquete del catálogo, el tipo es el del paquete, nunca el del navegador.
      tipo_paquete: c.packageOf(p.packageId)?.origen ?? (p.packageType || 'own'),
      tipo_transporte: p.transportType || 'Aereo',
      adultos_count: Number(p.adultsCount || 1),
      menores_count: Number(p.childrenCount || 0),
      observaciones: p.observations || null,
    }),
    form: (p, d, people) => ({
      planName: txt(p.nombre_plan), hotelName: txt(p.nombre_hotel), airline: p.aerolineas?.nombre || '',
      flightNumber: txt(p.nro_vuelo), reservationNumber: txt(p.nro_reserva), ticketNumber: txt(p.nro_tiquete),
      ...mf('startDate', p.fecha_viaje_inicio), ...mf('endDate', p.fecha_viaje_fin),
      ...mf('flightDepartureDate', p.fecha_salida_vuelo), ...mf('flightDepartureArrivalDate', p.fecha_llegada_vuelo),
      ...mf('flightReturnDate', p.fecha_regreso_vuelo), ...mf('flightReturnArrivalDate', p.fecha_llegada_regreso_vuelo),
      packageRateId: p.paquete_tarifa_id ? String(p.paquete_tarifa_id) : '', packageId: p.paqueteId ? String(p.paqueteId) : '',
      confirmationNumber: txt(p.numero_confirmacion), packageType: p.tipo_paquete || 'own', transportType: p.tipo_transporte || 'Aereo',
      adultsCount: num(p.adultos_count), childrenCount: num(p.menores_count), observations: txt(p.observaciones),
      guests: invitadosDe(people),
    }),
    personas: (p) => invitados(p.guests),
  },
  {
    campo: 'ticketData', categoria: 'ticket', tabla: 'prod_tiqueteria', proveedor: 'supplier', proveedorIdCampo: 'supplierId',
    // Spec 076: el código del aeropuerto de la columna de texto sale del id elegido (`ctx`); sin él, el texto viejo.
    linea: (t, ctx) => ({
      observaciones: t.observations || null,
      origen: ctx?.codigoAeropuerto?.(t.legs?.[0]?.originId) || t.legs?.[0]?.origin || null,
      destino: ctx?.codigoAeropuerto?.(t.legs?.[t.legs.length - 1]?.destinationId) || t.legs?.[t.legs.length - 1]?.destination || null,
    }),
    fila: (t, c) => ({
      aerolineaId: t.airlineId ?? c.aerolineaId(t.airline),
      nro_reserva: reservaDelTitular(t),
      nro_vuelo: t.flightNumber || null,
      nro_tiquete: t.passengers?.[0]?.nroTiquete || null,
      modo_vuelo: t.flightMode || 'one_way',
      checkin_status: 'pendiente',
      planEquipajeId: c.planEquipajeId(t.baggagePlanId ?? t.baggagePlan),
    }),
    personas: (t) => (t.passengers || []).map(pax => ({ ...unaPersona(pax.name, pax.docType, pax.docNumber, {
      es_titular: pax.esTitular || false,
      // Sin reserva propia, la del titular: casi siempre van en la misma.
      nro_reserva: pax.nroReserva || reservaDelTitular(t),
      nro_tiquete: pax.nroTiquete || null,
      asientos: asientosDe(pax) ?? undefined,
    }), clienteId: pax.clientId ?? null })),
    tramos: (t, ticketId, c, keepLegIds = false) => {
      const todos = [...(t.legs || []), ...(t.outboundStops || []), ...(t.returnLeg ? [t.returnLeg] : []), ...(t.returnStops || [])];
      const aerolineaDelTiquete = t.airlineId ?? c.aerolineaId(t.airline);
      // El formulario trae partidos la ida (tramos y escalas) y el regreso: el sentido se guarda tal cual. Un ida y
      // vuelta con todos los tramos en `legs` (sin `returnLeg`) no dice cuál es cuál: sin sentido, se deduce al leer.
      const nIda = (t.legs || []).length + (t.outboundStops || []).length;
      const partido = Boolean(t.returnLeg || (t.returnStops || []).length);
      const sentidoDe = (i) => (t.flightMode !== 'round_trip' ? 'ida' : (partido ? (i < nIda ? 'ida' : 'regreso') : null));
      const filas = [];
      todos.forEach((leg, i) => {
        // Un tramo se guarda con sus aeropuertos por id (spec 076) o, en un dato viejo, con su código.
        if (!leg || !(leg.originId ?? leg.origin) || !(leg.destinationId ?? leg.destination)) return;
        // `enHoraColombia` en vez de `new Date('...T06:40:00')`: esa forma, sin designador de zona, se interpreta
        // como hora LOCAL DEL PROCESO, así que el instante guardado dependía de dónde corriera el servidor. En un
        // servidor UTC los vuelos se corrían cinco horas y los de madrugada cambiaban de día.
        // Spec 076 (D6): las fechas son opcionales; sin ellas el tramo queda sin fecha, nunca con una inventada.
        const salida = enHoraColombia(leg.date, leg.departureTime || leg.time);
        const llegada = enHoraColombia(leg.arrivalDate, leg.arrivalTime);
        filas.push({
          // Al corregir (spec 045) un tramo conserva su id; al crear, nunca se acepta uno del cliente.
          id: keepLegIds && leg.id ? String(leg.id) : uuidv4(), prod_tiqueteria_id: ticketId,
          // Del mapa precargado; que existan ya se comprobó en `_validarTiquetes`.
          aeropuerto_origen_id: leg.originId ?? c.aeropuertoId(leg.origin),
          aeropuerto_destino_id: leg.destinationId ?? c.aeropuertoId(leg.destination),
          salida, llegada,
          sentido: sentidoDe(i),
          nro_vuelo_tramo: leg.flightNumber || null,
          // El asiento es de cada pasajero en cada tramo (spec 012, `pasajeros_detalle.asientos`).
          orden: i + 1,
          nro_tiquete: leg.ticketNumber || null,
          aerolinea_id: leg.airlineId ?? (leg.airline && leg.airline !== t.airline ? (c.aerolineaId(leg.airline) ?? aerolineaDelTiquete) : aerolineaDelTiquete),
          plan_equipaje_id: leg.baggagePlanId ?? c.planEquipajeId(leg.baggagePlan) ?? t.baggagePlanId ?? c.planEquipajeId(t.baggagePlan),
        });
      });
      return filas;
    },
    // Los tramos se reparten como los arma el formulario, y su orden concatenado es `orden`.
    form: (t, d, people) => {
      const tramos = [...(t.tramos_vuelo || [])].sort((a, b) => (a.orden || 0) - (b.orden || 0));
      let ida = tramos;
      let regreso = [];
      if (t.modo_vuelo === 'round_trip') {
        const sentido = roundTripDirections(tramos);
        ida = tramos.filter(l => sentido[l.id] !== 'regreso');
        regreso = tramos.filter(l => sentido[l.id] === 'regreso');
      }
      const aTramo = (l) => ({
        id: l.id, checkinStatus: l.checkin_status || 'pendiente',
        origin: l.aeropuertos_tramos_vuelo_aeropuerto_origen_idToaeropuertos?.codigo_iata || '',
        destination: l.aeropuertos_tramos_vuelo_aeropuerto_destino_idToaeropuertos?.codigo_iata || '',
        ...mf('date', l.salida), ...mf('arrivalDate', l.llegada),
        flightNumber: txt(l.nro_vuelo_tramo), ticketNumber: txt(l.nro_tiquete), seat: '',
        airline: l.aerolineas?.nombre || '', baggagePlan: nombrePlan(l.politicas_equipaje),
        // Spec 076: los ids que el formulario de tiquetes elige por select.
        originId: l.aeropuerto_origen_id ?? null, destinationId: l.aeropuerto_destino_id ?? null,
        airlineId: l.aerolinea_id ?? null, baggagePlanId: l.plan_equipaje_id ?? null,
      });
      const idPorOrden = new Map(tramos.map(l => [l.orden, l.id]));
      return {
        airline: t.aerolineas?.nombre || '', airlineId: t.aerolineaId ?? null, supplierId: d.proveedor_id ?? null,
        baggagePlanId: t.planEquipajeId ?? null,
        flightNumber: txt(t.nro_vuelo), reservationNumber: txt(t.nro_reserva),
        ticketNumber: txt(t.nro_tiquete), flightMode: t.modo_vuelo || 'one_way', baggagePlan: nombrePlan(t.politicas_equipaje),
        observations: txt(d.observaciones),
        legs: ida.slice(0, 1).map(aTramo), outboundStops: ida.slice(1).map(aTramo), hasStops: ida.length > 1,
        returnLeg: regreso.length ? aTramo(regreso[0]) : undefined, returnStops: regreso.slice(1).map(aTramo), returnHasStops: regreso.length > 1,
        passengers: people.map(p => ({
          name: p.name, docType: p.docType, docNumber: p.docNumber, esTitular: Boolean(p.es_titular), clientId: p.clientId,
          nroReserva: txt(p.nro_reserva), nroTiquete: txt(p.nro_tiquete),
          // Cada asiento con el id de su tramo: así sigue a su tramo aunque cambie el orden (spec 045).
          asientos: (Array.isArray(p.asientos) ? p.asientos : []).map(a => ({ tramo: a.tramo, asiento: a.asiento, legId: idPorOrden.get(Number(a.tramo)) ?? null })),
        })),
      };
    },
  },
  {
    campo: 'hotelData', categoria: 'hotel', tabla: 'prod_hoteleria', proveedor: 'supplier',
    linea: (h) => ({ destino: h.destination || null }),
    fila: (h) => ({
      hotel_nombre: h.hotelName || null, tipo_hotel: h.hotelType === 'finca' ? 'fincas' : (h.hotelType || 'hotel'),
      destino: h.destination || null, nro_reserva: h.reservationNumber || null,
      fecha_entrada: enHoraColombia(h.startDate, h.startTime), fecha_salida: enHoraColombia(h.endDate, h.endTime),
      observaciones: h.observations || null,
    }),
    form: (h, d, people) => ({
      hotelName: txt(h.hotel_nombre), hotelType: h.tipo_hotel === 'fincas' ? 'finca' : (h.tipo_hotel || 'hotel'),
      destination: txt(h.destino), reservationNumber: txt(h.nro_reserva),
      ...mf('startDate', h.fecha_entrada), ...mf('endDate', h.fecha_salida), observations: txt(h.observaciones),
      guests: invitadosDe(people),
    }),
    personas: (h) => invitados(h.guests),
  },
  {
    campo: 'insuranceData', categoria: 'insurance', tabla: 'prod_seguros', proveedor: 'supplier',
    fila: (s) => ({
      tipo_seguro: s.insuranceType || null,
      cobertura_usd: Number(s.coverage || 0),
      dias_cobertura: Number(s.coverageDays || 0),
      fecha_inicio_vigencia: fecha(s.startDate), fecha_fin_vigencia: fecha(s.endDate),
      telefono_contacto: s.phone || null,
    }),
    form: (s, d, people) => ({
      insuranceType: txt(s.tipo_seguro), coverage: num(s.cobertura_usd), coverageDays: num(s.dias_cobertura),
      startDate: dia(s.fecha_inicio_vigencia), endDate: dia(s.fecha_fin_vigencia), phone: txt(s.telefono_contacto),
      members: invitadosDe(people),
    }),
    personas: (s) => invitados(s.members),
  },
  {
    campo: 'checkInData', categoria: 'checkin', tabla: 'prod_checkins',
    fila: (c) => ({
      nro_vuelo_reserva: c.flightOrReservation || null, fecha_viaje: enHoraColombia(c.travelDate, c.travelTime),
      asiento: c.seat || null, maletas_contadas: c.baggage || null,
      telefono_contacto: c.phone || null, necesidades_especiales: c.specialNeeds || null,
    }),
    form: (c, d, people) => ({
      flightOrReservation: txt(c.nro_vuelo_reserva), ...mf('travelDate', c.fecha_viaje), seat: txt(c.asiento),
      baggage: txt(c.maletas_contadas), phone: txt(c.telefono_contacto), specialNeeds: txt(c.necesidades_especiales),
      passengerName: people[0]?.name ?? '', docType: people[0]?.docType ?? '', docNumber: people[0]?.docNumber ?? '',
    }),
    personas: (c) => (c.passengerName ? [unaPersona(c.passengerName, c.docType, c.docNumber, { es_titular: true })] : []),
  },
  {
    campo: 'migrationData', categoria: 'migration', tabla: 'prod_migracion',
    fila: (m) => ({
      tipo_tramite_migratorio: m.requestedDocType || null, nacionalidad: m.nationality || null,
      tipo_documento: m.docType || 'Pasaporte', pasaporte_nro: m.docNumber || null,
      pasaporte_vence: fecha(m.passportExpiry), pais_destino: m.destinationCountry || null,
    }),
    form: (m) => ({
      requestedDocType: txt(m.tipo_tramite_migratorio), nationality: txt(m.nacionalidad), docType: m.tipo_documento || 'Pasaporte',
      docNumber: txt(m.pasaporte_nro), passportExpiry: dia(m.pasaporte_vence), destinationCountry: txt(m.pais_destino),
    }),
  },
  {
    campo: 'simCardData', categoria: 'simcard', tabla: 'prod_simcards',
    fila: (s) => ({
      pais_destino: s.destinationCountry || null, fecha_llegada: enHoraColombia(s.arrivalDate, s.arrivalTime),
      duracion_viaje: s.tripDuration ? String(s.tripDuration) : null,
      plan_datos: s.dataPlan || null, tipo_sim: s.simType || null, metodo_entrega: s.deliveryMethod || null,
    }),
    form: (s) => ({
      destinationCountry: txt(s.pais_destino), ...mf('arrivalDate', s.fecha_llegada), tripDuration: txt(s.duracion_viaje),
      dataPlan: txt(s.plan_datos), simType: txt(s.tipo_sim), deliveryMethod: txt(s.metodo_entrega),
    }),
  },
  {
    campo: 'carRentalData', categoria: 'car', tabla: 'prod_autos',
    fila: (c) => ({
      conductor_nombre: c.mainDriver || null, licencia_nro: c.licenseNumber || null,
      fecha_recogida: enHoraColombia(c.pickupDate, c.pickupTime), fecha_devolucion: enHoraColombia(c.returnDate, c.returnTime),
      lugar_recogida: c.pickupLocation || null, categoria_auto: c.vehicleCategory || null,
      conductores_adicionales: Number(c.additionalDrivers || 0),
      tipo_seguro: c.insuranceType || null, tarjeta_garantia_info: c.guaranteeCreditCard || null,
    }),
    form: (c) => ({
      mainDriver: txt(c.conductor_nombre), licenseNumber: txt(c.licencia_nro), ...mf('pickupDate', c.fecha_recogida),
      ...mf('returnDate', c.fecha_devolucion), pickupLocation: txt(c.lugar_recogida), vehicleCategory: txt(c.categoria_auto),
      additionalDrivers: num(c.conductores_adicionales), insuranceType: txt(c.tipo_seguro), guaranteeCreditCard: txt(c.tarjeta_garantia_info),
    }),
  },
  {
    campo: 'fincaData', categoria: 'finca', tabla: 'prod_fincas',
    fila: (f) => ({
      nombre_finca: f.fincaName || null, ciudad_pueblo: f.fincaCity || null, direccion_finca: f.fincaAddress || null,
      responsable_nombre: f.responsibleName || null, documento_responsable: f.docNumber || null,
      fecha_entrada: enHoraColombia(f.checkInDate, f.checkInTime), fecha_salida: enHoraColombia(f.checkOutDate, f.checkOutTime),
      adultos_count: Number(f.adultsCount || 1), ninos_count: Number(f.childrenCount || 0),
      tiene_mascotas: Boolean(f.hasPets), tipo_mascota: f.petType || null,
      observaciones: f.observations || null,
    }),
    form: (f) => ({
      fincaName: txt(f.nombre_finca), fincaCity: txt(f.ciudad_pueblo), fincaAddress: txt(f.direccion_finca),
      responsibleName: txt(f.responsable_nombre), docNumber: txt(f.documento_responsable),
      ...mf('checkInDate', f.fecha_entrada), ...mf('checkOutDate', f.fecha_salida),
      adultsCount: num(f.adultos_count), childrenCount: num(f.ninos_count), hasPets: Boolean(f.tiene_mascotas),
      petType: txt(f.tipo_mascota), observations: txt(f.observaciones),
    }),
  },
  {
    campo: 'tourData', categoria: 'tour', tabla: 'prod_tours',
    fila: (t) => ({
      tour_nombre: t.selectedTour || null, fecha_preferida: enHoraColombia(t.preferredDate, t.preferredTime),
      adultos_count: Number(t.adultsCount || 1), menores_count: Number(t.childrenCount || 0),
      edades_menores: t.childrenAges || null, idioma_guia: t.guideLanguage || null,
      requiere_transporte: t.needsTransport ?? false, punto_encuentro: t.pickupPoint || null,
      condiciones_medicas: t.medicalConditions || null, observaciones: t.observations || null,
      telefono_contacto: t.phone || null,
    }),
    form: (t, d, people) => ({
      selectedTour: txt(t.tour_nombre), ...mf('preferredDate', t.fecha_preferida),
      adultsCount: num(t.adultos_count), childrenCount: num(t.menores_count), childrenAges: txt(t.edades_menores),
      guideLanguage: txt(t.idioma_guia), needsTransport: Boolean(t.requiere_transporte), pickupPoint: txt(t.punto_encuentro),
      medicalConditions: txt(t.condiciones_medicas), observations: txt(t.observaciones), phone: txt(t.telefono_contacto),
      guests: invitadosDe(people),
    }),
    personas: (t) => invitados(t.guests),
  },
  {
    campo: 'cruiseData', categoria: 'cruise', tabla: 'prod_cruceros',
    fila: cruiseRow,
    form: (c, d, people) => ({
      cruiseLine: txt(c.naviera), shipName: txt(c.nombre_barco), reservationNumber: txt(c.numero_reserva),
      cabinCategory: txt(c.categoria_camarote), cabinNumber: txt(c.numero_camarote), nights: num(c.noches),
      itinerary: Array.isArray(c.itinerario) ? c.itinerario : [], diningPlan: txt(c.plan_comidas),
      gratuitiesIncluded: Boolean(c.incluye_propinas), adultsCount: num(c.adultos_count), childrenCount: num(c.menores_count),
      phone: txt(c.telefono_contacto), observations: txt(c.observaciones), guests: invitadosDe(people),
    }),
    personas: (c) => invitados(c.guests),
  },
  {
    campo: 'conventionData', categoria: 'convention', tabla: 'prod_eventos',
    fila: (c) => ({
      organizacion: c.organization || null, nombre_contacto: c.contactName || null,
      email_contacto: c.email || null,
      fechaInicio: enHoraColombia(c.startDate, c.startTime), fechaFin: enHoraColombia(c.endDate, c.endTime),
      asistencia_estimada: Number(c.estimatedAttendance || 0),
      espacio_requerido: c.requiredSpace || null, tipo_evento: c.eventType || null,
      equipos_av: c.avEquipment?.join(', ') || null,
      requiere_catering: c.hasCatering || false, notas_catering: c.cateringNotes || null,
      nombre_lugar: c.venueName || null, ciudad: c.city || null, direccion: c.address || null,
    }),
    form: (c) => ({
      organization: txt(c.organizacion), contactName: txt(c.nombre_contacto), email: txt(c.email_contacto),
      ...mf('startDate', c.fechaInicio), ...mf('endDate', c.fechaFin), estimatedAttendance: num(c.asistencia_estimada),
      requiredSpace: txt(c.espacio_requerido), eventType: txt(c.tipo_evento), avEquipment: lista(c.equipos_av),
      hasCatering: Boolean(c.requiere_catering), cateringNotes: txt(c.notas_catering),
      venueName: txt(c.nombre_lugar), city: txt(c.ciudad), address: txt(c.direccion),
    }),
  },
  {
    campo: 'restaurantData', categoria: 'restaurant', tabla: 'prod_restaurantes',
    fila: (r) => ({
      // Spec 048: `date` + `time`; `dateTime` es el formato anterior (borradores y cotizaciones guardadas antes).
      nombre_reserva: r.reservationName || null, fecha_hora_reserva: enHoraColombia(r.date ?? r.dateTime, r.time),
      personas_count: Number(r.peopleCount || 1), preferencia_mesa: r.tablePreference || null,
      tipo_menu: r.menuType || null, restricciones_dieta: r.dietaryRestrictions?.join(', ') || null,
      ocasion_especial: r.specialOccasion || null, telefono_contacto: r.phone || null,
    }),
    form: (r) => ({
      reservationName: txt(r.nombre_reserva), ...mf('date', r.fecha_hora_reserva), peopleCount: num(r.personas_count),
      tablePreference: txt(r.preferencia_mesa), menuType: txt(r.tipo_menu), dietaryRestrictions: lista(r.restricciones_dieta),
      specialOccasion: txt(r.ocasion_especial), phone: txt(r.telefono_contacto),
    }),
  },
  {
    campo: 'visaData', categoria: 'visa', tabla: 'prod_visas',
    fila: (v) => ({
      nombre_completo: v.fullName || null, nacionalidad: v.nationality || null,
      tipo_documento: v.docType || 'Pasaporte', nro_pasaporte: v.docNumber || null,
      vencimiento_pasaporte: fecha(v.passportExpiration),
      pais_aplicacion: v.countryApplying || null, tipo_visa: v.visaType || null,
      fecha_estimada_viaje: fecha(v.estimatedTravelDate), email_contacto: v.email || null,
    }),
    form: (v) => ({
      fullName: txt(v.nombre_completo), nationality: txt(v.nacionalidad), docType: v.tipo_documento || 'Pasaporte',
      docNumber: txt(v.nro_pasaporte), passportExpiration: dia(v.vencimiento_pasaporte), countryApplying: txt(v.pais_aplicacion),
      visaType: txt(v.tipo_visa), estimatedTravelDate: dia(v.fecha_estimada_viaje), email: txt(v.email_contacto),
    }),
  },
  {
    campo: 'passportData', categoria: 'passport', tabla: 'prod_pasaportes',
    fila: (p) => ({
      nombre_completo: p.fullName || null,
      // El formulario envía idNumber y processType; se aceptan ambos nombres.
      nro_documento: p.idNumber || p.docNumber || null,
      ciudad_residencia: p.residenceCity || null,
      tipo_tramite: p.processType || p.tramiteType || null,
      fecha_nacimiento: fecha(p.birthDate), fecha_estimada_viaje: fecha(p.estimatedTravelDate),
      telefono_contacto: p.phone || null,
    }),
    form: (p) => ({
      fullName: txt(p.nombre_completo), idNumber: txt(p.nro_documento), residenceCity: txt(p.ciudad_residencia),
      processType: txt(p.tipo_tramite), birthDate: dia(p.fecha_nacimiento), estimatedTravelDate: dia(p.fecha_estimada_viaje),
      phone: txt(p.telefono_contacto),
    }),
  },
  {
    campo: 'petServiceData', categoria: 'pet', tabla: 'prod_mascotas',
    fila: (m) => ({
      mascota_nombre: m.petName || null, especie: m.species || null,
      raza: m.breed || null, peso_kg: Number(m.weight || 0),
      // tamanoMascota es un enum de Postgres sin eñe y el formulario envía "pequeño": hay que normalizarlo.
      tamanoMascota: normalizarTamanoMascota(m.size),
      // travelType es cómo viaja (cabina/bodega/terrestre) y transportCompany la empresa: dos columnas distintas.
      transporte_tipo: m.travelType || null, empresa_transporte: m.transportCompany || null,
      fecha_viaje: fecha(m.travelDate), pais_destino: m.destinationCountry || null,
      condiciones_medicas: m.medicalConditions || null, observaciones: m.observations || null,
      telefono_contacto: m.phone || null,
    }),
    form: (m) => ({
      petName: txt(m.mascota_nombre), species: txt(m.especie), breed: txt(m.raza), weight: num(m.peso_kg),
      size: txt(m.tamanoMascota), travelType: txt(m.transporte_tipo), transportCompany: txt(m.empresa_transporte),
      travelDate: dia(m.fecha_viaje), destinationCountry: txt(m.pais_destino),
      medicalConditions: txt(m.condiciones_medicas), observations: txt(m.observaciones), phone: txt(m.telefono_contacto),
    }),
  },
];

/** La entrada de `CATEGORIAS` de cada categoría (`ticket`, `hotel`…). */
const CATEGORY_BY_SLUG = Object.fromEntries(CATEGORIAS.map(c => [c.categoria, c]));

/**
 * Las filas de UN servicio, sin escribir nada: la línea de `detalle_venta` (sin `venta_id` ni
 * `parentDetalleId`, que pone quien llama), la fila de su categoría, sus tramos y sus personas
 * (sin resolver: `people` es la salida de `personas`). Es el cuerpo de `escribirProductos`, y la
 * corrección de un servicio (spec 045) escribe con ella, así que los dos caminos dan las mismas filas.
 *
 * `ctx`: `aeropuertoId`, `aerolineaId`, `planEquipajeId`, `proveedorId`, `tarjetaDe` y `packageOf`.
 * `keepLegIds`: solo al corregir; cada tramo conserva el `id` que trae.
 */
function lineRows(cat, x, ctx, { detalleId, ownId, keepLegIds = false }) {
  const line = {
    id: detalleId, categoria: cat.categoria, tarjeta_proveedor_id: ctx.tarjetaDe(x),
    ...datosFinancieros(x),
    ...(cat.linea ? cat.linea(x, ctx) : {}),
    // Spec 076: el proveedor que llega por id (el formulario de tiquetes) se usa tal cual; si no, por nombre.
    proveedor_id: cat.proveedorIdCampo && x[cat.proveedorIdCampo] != null
      ? Number(x[cat.proveedorIdCampo])
      : ctx.proveedorId(x[cat.proveedor || 'supplierName']),
  };
  const own = { id: ownId, detalle_venta_id: detalleId, ...cat.fila(x, ctx) };
  const legs = cat.tramos ? cat.tramos(x, ownId, ctx, keepLegIds) : [];
  // Un asiento con `legId` sigue a su tramo: toma el orden que el tramo tiene ahora, y se pierde con él.
  const ordenPorId = new Map(legs.map(l => [l.id, l.orden]));
  const people = (cat.personas ? cat.personas(x) : []).map(p => {
    if (!p.extra.asientos) return p;
    const asientos = p.extra.asientos
      .filter(a => !a.legId || ordenPorId.has(a.legId))
      .map(({ legId, tramo, asiento }) => ({ tramo: legId ? ordenPorId.get(legId) : tramo, asiento }));
    return { ...p, extra: { ...p.extra, asientos: asientos.length ? asientos : undefined } };
  });
  return { line, own, legs, people };
}

const nombreDePersona = (pd) => (pd.personas ? `${pd.personas.nombres || ''} ${pd.personas.apellidos || ''}`.trim() : '');

/**
 * Un servicio guardado, en la forma del formulario con que se creó (spec 045): lo que acepta
 * `body[<campo>][i]` al crear, más `lineId`, el `id` y `checkinStatus` de cada tramo y el `legId`
 * de cada asiento. Nunca `total` ni `subtotal`: `precioProducto` los tomaría en vez de costo + TA + IVA.
 *
 * `loaded`: la línea de `detalle_venta` con el include de `PRODUCT_INCLUDES[slug]` (en un tiquete,
 * con `aerolineas` en `politicas_equipaje`), `proveedores` y `pasajeros_detalle` con `personas` y
 * su `tipos_documento`. Los pasajeros no guardan orden: el titular primero y luego por nombre.
 */
function lineToForm(slug, loaded) {
  const cat = CATEGORY_BY_SLUG[slug];
  const people = [...(loaded.pasajeros_detalle || [])]
    .sort((a, b) => Number(Boolean(b.es_titular)) - Number(Boolean(a.es_titular))
      || nombreDePersona(a).localeCompare(nombreDePersona(b)) || String(a.id).localeCompare(String(b.id)))
    .map(pd => ({
      ...pd, name: nombreDePersona(pd),
      docType: pd.personas?.tipos_documento?.abreviatura || '', docNumber: pd.personas?.documento || '',
      // Spec 076: si la persona guardada es un cliente, el formulario lo trae (la corrección no tiene que adivinarlo).
      clientId: pd.personas?.clientes?.id ?? null,
    }));
  return {
    lineId: loaded.id,
    ta: loaded.ta ?? 0, supplierCost: loaded.costo_proveedor ?? 0, incluyeIva: loaded.incluye_iva !== false,
    supplierPaymentMethod: loaded.tarjeta_proveedor_id ? String(loaded.tarjeta_proveedor_id) : '',
    [cat.proveedor || 'supplierName']: loaded.proveedores?.nombre || '',
    ...cat.form(loaded[cat.tabla] || {}, loaded, people),
  };
}

/**
 * Cómo `lineRows` resuelve nombres y códigos a ids, desde los catálogos precargados
 * (`productValidation.precargarCatalogos`). Lo comparten la creación y la corrección (spec 045).
 */
function rowsContext(catalogos, { tarjetaDe, planEquipajeId }) {
  const norm = (v) => String(v).trim().toUpperCase();
  return {
    planEquipajeId,
    tarjetaDe,
    aeropuertoId: (codigo) => catalogos.aeropuertos.get(norm(codigo)),
    // El código IATA de un aeropuerto por su id (spec 076), para las columnas de texto del tiquete.
    codigoAeropuerto: (id) => (id === undefined || id === null ? undefined : catalogos.aeropuertosPorId?.get(Number(id))?.codigo_iata),
    // Del catálogo precargado, sin distinguir mayúsculas: el nombre exacto primero y, si no hay, uno que lo
    // contenga (lo de siempre, para borradores viejos). Solo con `includes`, «Avianca» podía caer en «Avianca
    // Express» y volver a guardar un servicio le cambiaba la aerolínea (spec 045).
    aerolineaId: (nombre) => {
      if (!nombre) return null;
      const buscado = String(nombre).trim().toLowerCase();
      const de = (x) => (x.nombre || '').trim().toLowerCase();
      return (catalogos.aerolineas.find(x => de(x) === buscado) || catalogos.aerolineas.find(x => de(x).includes(buscado)))?.id ?? null;
    },
    proveedorId: (nombre) => {
      if (!nombre) return null;
      const buscado = String(nombre).toLowerCase();
      return catalogos.proveedores.find(x => (x.nombre || '').toLowerCase() === buscado)?.id ?? null;
    },
    // El paquete del catálogo (`origen`) de una línea de plan, o `undefined` sin paquete.
    packageOf: (packageId) => catalogos.paquetes?.get(Number(packageId)),
  };
}

/**
 * El id de `personas` de cada persona de la lista (la salida de `personas`), en el mismo orden;
 * `null` para una sin nombre ni documento, que no se guarda. Crea las que faltan, sin tocar las
 * que ya existen: el nombre de una persona existente no cambia desde una venta (spec 045).
 *
 * La clave de una persona es su documento, o una única si no tiene: dos pasajeros con el mismo
 * documento comparten la persona en vez de duplicarla.
 */
async function resolvePeople(tx, people, catalogos, tipoDocumento) {
  const personas = new Map(); // clave -> persona por crear; las ya conocidas están en `ids`
  const ids = new Map([...catalogos.personas].map(([doc, id]) => [`d:${doc}`, id]));
  const claves = people.map(({ name, docType, docNumber }) => {
    if (!name && !docNumber) return null;
    const doc = docNumber ? normalizarDocumento(docNumber) : null;
    const clave = doc ? `d:${doc}` : `n:${personas.size}`;
    if (!ids.has(clave) && !personas.has(clave)) {
      const partes = (name || '').trim().split(' ');
      personas.set(clave, {
        nombres: partes.slice(0, Math.ceil(partes.length / 2)).join(' ') || name || '',
        apellidos: partes.slice(Math.ceil(partes.length / 2)).join(' ') || '',
        documento: doc,
        tipo_documento_id: tipoDocumento(docType)?.id ?? null,
      });
    }
    return clave;
  });

  // Las personas nuevas. Con documento: `skipDuplicates` (ON CONFLICT DO NOTHING) y una lectura después, que es
  // lo que hacía el `upsert` —si alguien la creó entre la precarga y aquí, se reutiliza en vez de reventar la
  // venta con un 409—. Sin documento no hay con qué identificarla, así que se crea y se leen los ids.
  const nuevas = [...personas];
  const conDoc = nuevas.filter(([, p]) => p.documento);
  const sinDoc = nuevas.filter(([, p]) => !p.documento);
  if (conDoc.length) {
    await tx.personas.createMany({ data: conDoc.map(([, p]) => p), skipDuplicates: true });
    const halladas = await tx.personas.findMany({
      where: { documento: { in: conDoc.map(([, p]) => p.documento) } },
      select: { id: true, documento: true },
    });
    for (const h of halladas) ids.set(`d:${h.documento}`, h.id);
  }
  if (sinDoc.length) {
    const creadas = await tx.personas.createManyAndReturn({ data: sinDoc.map(([, p]) => p), select: { id: true } });
    sinDoc.forEach(([clave], i) => ids.set(clave, creadas[i].id));
  }
  return claves.map(c => (c ? ids.get(c) : null));
}

/**
 * Escribe todos los productos de la venta, a razón de una inserción por tabla.
 * Pone en cada producto del cuerpo su `_generatedId` (la línea de `detalle_venta`), que la respuesta devuelve
 * para subir los vouchers. Dentro de la transacción de `createSale`.
 */
async function escribirProductos(tx, { ventaId, body, catalogos, tarjetaDe, planEquipajeId, tipoDocumento }) {
  const ctx = rowsContext(catalogos, { tarjetaDe, planEquipajeId });
  const filas = { detalle_venta: [], tramos_vuelo: [], pasajeros_detalle: [] };
  const pendientes = []; // [persona, fila de pasajeros_detalle]

  for (const cat of CATEGORIAS) {
    const lista = Array.isArray(body[cat.campo]) ? body[cat.campo] : [];
    if (cat.tabla) filas[cat.tabla] = [];
    for (const x of lista) {
      const detalleId = uuidv4();
      x._generatedId = detalleId;
      // Los hijos de un plan (`linkedToPlanIndex`) se cuelgan de su línea; los planes se escriben antes.
      const padre = cat.sinPadre ? undefined : body.planData?.[x?.linkedToPlanIndex]?._generatedId;
      const { line, own, legs, people } = lineRows(cat, x, ctx, { detalleId, ownId: uuidv4() });
      filas.detalle_venta.push({ ...line, venta_id: ventaId, ...(cat.sinPadre ? {} : { parentDetalleId: padre ?? null }) });
      filas[cat.tabla].push(own);
      filas.tramos_vuelo.push(...legs);
      for (const p of people) pendientes.push([p, { detalle_venta_id: detalleId, ...p.extra }]);
    }
  }

  // Spec 076: un pasajero de tiquete con cliente es la persona de ese cliente; sin cliente, como antes (por documento).
  const sinCliente = pendientes.filter(([p]) => !p.clienteId).map(([p]) => p);
  const personasSinCliente = await resolvePeople(tx, sinCliente, catalogos, tipoDocumento);
  let k = 0;
  pendientes.forEach(([p, fila]) => {
    const personaId = p.clienteId ? catalogos.clientesPorId.get(p.clienteId)?.persona_id : personasSinCliente[k++];
    if (personaId) filas.pasajeros_detalle.push({ id: uuidv4(), persona_id: personaId, ...fila });
  });

  // Orden estable de las líneas. Todas nacen en la misma transacción, así que el `creado_at` por defecto
  // (`now()`) empata entre ellas, y quien las lee (`paymentAllocations.js::loadLineBalances`: creado_at,
  // categoría, id) caía en el `id`, un UUID al azar: dos servicios de la misma categoría salían en cualquier
  // orden. Un `creado_at` creciente las deja como el enum ordena las categorías (lo que ya se veía) y, dentro
  // de cada una, en el orden en que llegaron en el formulario. El arreglo no se reordena: los planes se
  // escriben antes que sus hijos.
  const rangoCategoria = new Map(Object.values(ProductCategory).map((c, i) => [c, i]));
  const base = Date.now();
  [...filas.detalle_venta]
    .sort((a, b) => rangoCategoria.get(a.categoria) - rangoCategoria.get(b.categoria))
    .forEach((linea, i) => { linea.creado_at = new Date(base + i); });

  // En el orden de las claves ajenas: la línea, luego lo que cuelga de ella.
  const orden = ['detalle_venta', ...CATEGORIAS.map(c => c.tabla), 'tramos_vuelo', 'pasajeros_detalle'];
  for (const tabla of orden) {
    if (filas[tabla]?.length) await tx[tabla].createMany({ data: filas[tabla] });
  }
}

module.exports = { escribirProductos, cruiseRow, lineRows, lineToForm, CATEGORY_BY_SLUG, rowsContext, resolvePeople };
