const { Prisma } = require('@prisma/client');
const prisma = require('../config/db');
const flightsService = require('./flights.service');
const { soloLasSuyas } = require('./ventasAlcance');
const { noticeWindows } = require('../utils/noticeWindows');
const { fechaEnColombia, storedDay } = require('../utils/fechas');

/**
 * Avisos de la campana (spec 058): check-ins pendientes próximos y créditos vencidos o por vencer.
 *
 * No se guardan: se derivan al leer, como el panel «Requiere atención» y el estado «crítico», así que un
 * aviso desaparece solo cuando se resuelve (decisiones 1 y 3). Cada sección trae el conteo y hasta
 * `ITEMS_POR_SECCION` filas; la lista completa está en su pantalla (itinerarios, cartera).
 */
const ITEMS_POR_SECCION = 10;

/**
 * Check-ins: la misma consulta que `GET /flights/checkins?status=critico`, con la ventana de la agencia, así
 * que el número de la campana es el del filtro «crítico» de itinerarios. El rango de días solo acota la
 * lectura (sobre todo la de vuelos de paquete): el predicado de crítico decide al minuto.
 */
async function checkinNotices(alcance, ahora, horas) {
  const { data, meta } = await flightsService.listCheckins({
    pagination: { page: 1, perPage: ITEMS_POR_SECCION, skip: 0 },
    status: 'critico',
    dateFrom: fechaEnColombia(ahora),
    dateTo: fechaEnColombia(new Date(ahora.getTime() + horas * 60 * 60 * 1000)),
    ...alcance,
  });
  return { count: meta.total, windowHours: horas, items: data };
}

/**
 * Créditos con saldo de una venta vigente: vencidos (antes de hoy) y por vencer (de hoy a hoy + `dias`).
 * Misma definición de crédito y saldo que la cartera (`ventasCartera.js::ctesDeCredito`). «Hoy» es el día
 * de Bogotá, no `CURRENT_DATE`: la base está en UTC y desde las 19:00 de Bogotá ya sería mañana.
 * `fecha_vence_credito` es un día guardado a medianoche UTC (spec 048), así que `::date` da ese día.
 */
async function creditNotices(alcance, ahora, dias) {
  const hoy = fechaEnColombia(ahora);
  const propio = soloLasSuyas(alcance) ? Number(alcance.user.id) : null;

  // Un solo filtro para el resumen y las filas: si divergen, la campana cuenta lo que no lista.
  const filtro = Prisma.sql`
        WHERE v.deleted_at IS NULL
          AND v.status <> 'anulado'
          AND (v.es_credito = true OR v.status IN ('credito', 'abonado', 'prestamo'))
          AND v.fecha_vence_credito IS NOT NULL
          AND v.fecha_vence_credito::date <= ${hoy}::date + ${dias}::int
          AND app_sale_pending_balance(v.monto_total, v.monto_pagado_credito) > 0
          AND (${propio}::int IS NULL OR v.usuario_id = ${propio}::int)`;

  const [[resumen], filas] = await prisma.transaccion(async (tx) => {
    return Promise.all([
      tx.$queryRaw`
        SELECT
          COUNT(*) FILTER (WHERE v.fecha_vence_credito::date < ${hoy}::date)::int AS "overdueCount",
          COALESCE(SUM(app_sale_pending_balance(v.monto_total, v.monto_pagado_credito))
            FILTER (WHERE v.fecha_vence_credito::date < ${hoy}::date), 0)::float AS "overdueAmount",
          COUNT(*) FILTER (WHERE v.fecha_vence_credito::date >= ${hoy}::date)::int AS "dueSoonCount",
          COALESCE(SUM(app_sale_pending_balance(v.monto_total, v.monto_pagado_credito))
            FILTER (WHERE v.fecha_vence_credito::date >= ${hoy}::date), 0)::float AS "dueSoonAmount"
        FROM ventas v
        ${filtro}
      `,
      tx.$queryRaw`
        SELECT v.id AS "saleId", v.numero AS "saleNumber", v.cliente_id AS "clientId",
               NULLIF(btrim(COALESCE(cp.nombres, '') || ' ' || COALESCE(cp.apellidos, '')), '') AS "client",
               app_sale_pending_balance(v.monto_total, v.monto_pagado_credito)::float AS "balance",
               v.fecha_vence_credito AS "dueDate",
               (v.fecha_vence_credito::date < ${hoy}::date) AS "overdue"
        FROM ventas v
        LEFT JOIN clientes c ON c.id = v.cliente_id
        LEFT JOIN personas cp ON cp.id = c.persona_id
        ${filtro}
        ORDER BY v.fecha_vence_credito ASC, v.id ASC
        LIMIT ${ITEMS_POR_SECCION}
      `,
    ]);
  });

  return {
    overdue: { count: resumen.overdueCount, amount: resumen.overdueAmount },
    dueSoon: { count: resumen.dueSoonCount, amount: resumen.dueSoonAmount },
    windowDays: dias,
    items: filas.map(f => ({ ...f, dueDate: storedDay(f.dueDate) })),
  };
}

/**
 * `checkins` y `credits` son el alcance de ver `itineraries` y `sales` (`viewScopeOf`), o `null` si el
 * usuario no puede verlos: entonces esa sección ni se calcula ni viaja.
 */
async function getNotifications({ checkins, credits }) {
  const ahora = new Date();
  const { checkinHours, creditDays } = await noticeWindows();

  const [deCheckin, deCredito] = await Promise.all([
    checkins ? checkinNotices(checkins, ahora, checkinHours) : null,
    credits ? creditNotices(credits, ahora, creditDays) : null,
  ]);

  const result = {
    total: (deCheckin?.count || 0) + (deCredito ? deCredito.overdue.count + deCredito.dueSoon.count : 0),
  };
  if (deCheckin) result.checkins = deCheckin;
  if (deCredito) result.credits = deCredito;
  return result;
}

module.exports = { getNotifications, ITEMS_POR_SECCION };
