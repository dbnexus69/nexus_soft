const prisma = require('../config/db');
// SQL tipado: la consulta vive en `prisma/sql/dashboardAggregates.sql` y Prisma
// la valida contra la base al generar (`prisma generate --sql`), así que una
// columna mal escrita rompe el build en vez de la petición.
const { dashboardAggregates } = require('@prisma/client/sql');
const { vuelosDePlan } = require('./flights.service');
const { noticeWindows } = require('../utils/noticeWindows');
const { buildMeta } = require('../utils/paginationHelper');
const { paymentShares } = require('../utils/ranking');
const { rangoDeDias, bogotaParts, storedDay, momentFields, fechaEnColombia, previousPeriod } = require('../utils/fechas');

// `creado_at` es `timestamp` sin zona con la hora UTC: se lee como UTC y se pasa a la hora de Bogotá.
const CREADO_EN_BOGOTA = `((creado_at AT TIME ZONE 'UTC') AT TIME ZONE 'America/Bogota')`;

// `limit` llega de la URL. Sin el piso de 1, `?limit=-5` acababa en un
// `LIMIT -5` que Postgres rechaza con un 500.
const topeDe = (limit, max = 50) => Math.min(Math.max(Number(limit) || 6, 1), max);

/**
 * El filtro de fechas como días de Bogotá, ambos incluidos. `hasta` es EXCLUSIVO (medianoche del día
 * siguiente); `findo` es el último milisegundo incluido, para el SQL tipado que compara con `<=`.
 * Un valor sin forma de día se ignora en vez de dar 500.
 */
function limitesDeDias(dateFrom, dateTo) {
  const { desde, hasta } = rangoDeDias(dateFrom, dateTo);
  return { desde, hasta, findo: hasta ? new Date(hasta.getTime() - 1) : null };
}

class StatsService {
  async getDashboardStats({ dateFrom, dateTo, permissionScope, user }) {
    // El año y los meses de la tendencia son los de Bogotá (spec 048): en UTC, una venta del 31 de enero a las
    // 20:00 contaba en febrero, y el año dependía de la zona del servidor.
    const currentYear = Number(fechaEnColombia(new Date()).slice(0, 4));
    const scopeUserId = permissionScope === 'own' ? user.id : null;
    const { desde, hasta, findo } = limitesDeDias(dateFrom, dateTo);

    /**
     * Condiciones de fecha y de ámbito con parámetros posicionales.
     *
     * Antes los valores se metían en el texto del SQL: las fechas con
     * `toISOString()` y el id con `'${user.id}'`. No había hueco de inyección
     * —el id viene del JWT y la fecha pasa por `Date`— pero era seguro por
     * accidente de la coerción, no por construcción, y una fecha inválida
     * hacía que `toISOString()` lanzara un RangeError con un 500 ilegible (eso
     * ahora lo corta `validateQuery(dateRangeSchema)` en la ruta, con un 422).
     *
     * Cada consulta necesita su propia numeración de placeholders, así que se
     * construye una vez por consulta, con el prefijo de alias que le toque.
     * Antes esto se resolvía con un `dateCondition.replace(/creado_at/g, ...)`
     * sobre el SQL ya construido.
     */
    const condiciones = (prefijo = '') => {
      const filtros = [];
      const params = [];
      const push = (sql, ...valores) => {
        filtros.push(sql.replace(/\?/g, () => `$${params.push(valores.shift())}`));
      };
      if (desde) push(`${prefijo}creado_at >= ?`, desde);
      if (hasta) push(`${prefijo}creado_at < ?`, hasta);
      if (scopeUserId !== null) push(`${prefijo}usuario_id = ?`, scopeUserId);
      return { sql: filtros.length ? 'AND ' + filtros.join(' AND ') : '', params };
    };

    const cDetalle = condiciones('v.'); // JOIN ventas v


    // `count` son los productos de cada categoría; `personas`, cuántas personas viajan en ellos (sus
    // pasajeros, y 1 si no se registró ninguno). Un tiquete se emite por persona: una venta con un
    // tiquete y dos pasajeros son dos tiquetes, no uno.
    const categorySql = `
      SELECT categoria, COUNT(d.id)::int as count, COALESCE(SUM(d.subtotal), 0)::float as revenue,
             COALESCE(SUM(GREATEST(px.n, 1)), 0)::int as personas
      FROM detalle_venta d
      JOIN ventas v ON d.venta_id = v.id
      LEFT JOIN LATERAL (
        SELECT COUNT(*)::int AS n FROM pasajeros_detalle p WHERE p.detalle_venta_id = d.id
      ) px ON true
      WHERE v.deleted_at IS NULL AND v.status <> 'anulado' ${cDetalle.sql}
      GROUP BY categoria
    `;

    // La tendencia compara dos años completos de Bogotá: no lleva el filtro de fechas de la pantalla, pero
    // sí empieza el 1 de enero del año anterior. Sin ese límite recorría toda la historia de la agencia para
    // sumar solo dos años; con él, la base puede usar el índice de `creado_at`.
    const trendConditions = (() => {
      const params = [];
      const param = (value) => `$${params.push(value)}`;
      const previousYearStart = param(rangoDeDias(`${currentYear - 1}-01-01`).desde);
      const userFilter = scopeUserId !== null ? `AND usuario_id = ${param(scopeUserId)}` : '';
      return { params, param, sql: `AND creado_at >= ${previousYearStart} ${userFilter}` };
    })();
    const currentYearParam = trendConditions.param(currentYear);

    const monthlyTrendSql = `
      SELECT
        EXTRACT(MONTH FROM ${CREADO_EN_BOGOTA})::int as month,
        SUM(CASE WHEN EXTRACT(YEAR FROM ${CREADO_EN_BOGOTA}) = ${currentYearParam} THEN monto_total ELSE 0 END)::float as "currentYear",
        SUM(CASE WHEN EXTRACT(YEAR FROM ${CREADO_EN_BOGOTA}) = ${currentYearParam} - 1 THEN monto_total ELSE 0 END)::float as "previousYear"
      FROM ventas
      WHERE deleted_at IS NULL AND status <> 'anulado' ${trendConditions.sql}
      GROUP BY 1
      ORDER BY month ASC
    `;

    let clientsWhere = { deleted_at: null };
    if (permissionScope === 'own') {
      clientsWhere.creado_por_id = user.id;
    }
    if (desde || hasta) {
      clientsWhere.fecha_registro = {};
      if (desde) clientsWhere.fecha_registro.gte = desde;
      if (hasta) clientsWhere.fecha_registro.lt = hasta;
    }

    // Se retiró `recentSales`. Era una consulta más por petición para alimentar
    // la tabla "Últimas Ventas Aprobadas", que ni filtraba por aprobadas —no
    // había filtro de estado— ni aportaba nada: mismas columnas que /sales, con
    // cinco filas y sin búsqueda ni filtros. El dashboard ahora usa
    // GET /stats/attention, que responde algo que /sales no responde.
    const [aggResult, activeClientsCount, totalClientsCount, categoryResult, trendResult, suppliersCount] = await prisma.transaccion(async (tx) => {
      return Promise.all([
        tx.$queryRawTyped(dashboardAggregates(
          desde,
          findo, // el SQL compara con `<=`
          scopeUserId,
          currentYear,
        )),
        tx.clientes.count({ where: { ...clientsWhere, personas: { status: 'active' } } }),
        tx.clientes.count({ where: clientsWhere }),
        tx.$queryRawUnsafe(categorySql, ...cDetalle.params),
        tx.$queryRawUnsafe(monthlyTrendSql, ...trendConditions.params),
        tx.proveedores.count({ where: { status: 'active' } }),
      ]);
    });

    const agg = aggResult[0] || {};
    const currentSales = Number(agg.currentYearSales) || 0;
    const prevSales = Number(agg.prevYearSales) || 0;
    const salesGrowth = prevSales > 0 ? Number((((currentSales - prevSales) / prevSales) * 100).toFixed(2)) : 0;

    const categoryBreakdown = {};
    let totalFlights = 0;
    categoryResult.forEach(c => {
      categoryBreakdown[c.categoria] = { count: c.count, revenue: c.revenue, personas: c.personas };
      // Tiquetes emitidos: uno por pasajero (ver `categorySql`). El nombre del campo es histórico.
      if (c.categoria === 'ticket') totalFlights = c.personas;
    });

    return {
      totalOperations: agg.totalOperations || 0,
      totalRevenue: Number(agg.totalRevenue) || 0,
      activeClients: activeClientsCount,
      totalClients: totalClientsCount,
      pendingBalance: Number(agg.pendingBalance) || 0,
      pendingCount: agg.pendingCount || 0,
      suppliersTotal: Number(agg.suppliersTotal) || 0,
      supplierCount: suppliersCount,
      totalFlights,
      categoryBreakdown,
      monthlyTrend: trendResult || [],
      salesGrowth,
      carteraStatus: [
        { name: "Pagado", value: Number(agg.paids) || 0, color: "#10b981" },
        { name: "Abonado", value: Number(agg.partPaids) || 0, color: "#3b82f6" },
        { name: "Pendiente", value: Number(agg.credits) || 0, color: "#f59e0b" }
      ],
      salesDistribution: {
        paids: Number(agg.paids) || 0,
        credits: Number(agg.credits) || 0,
        partPaids: Number(agg.partPaids) || 0,
        creditProveedores: Number(agg.creditProveedores) || 0,
        creditTa: Number(agg.creditTa) || 0
      }
    };
  }

  /**
   * Los tres listados de gestión aceptan ámbito.
   *
   * Antes ignoraban `permissionScope`: sus rutas no tenían `authorize`, así que
   * `req.permissionScope` llegaba undefined y devolvían datos globales. Un
   * asesor con `dashboard: view: 'own'` veía el rendimiento de todos los demás
   * asesores y la lista global de mejores clientes.
   *
   * `$queryRaw` con plantilla etiquetada parametriza sola, así que interpolar
   * `${...}` aquí es seguro: Prisma lo convierte en un placeholder.
   */
  /**
   * De lo que deben los clientes, cuánto es de la agencia.
   *
   * La pregunta que responde: la cartera son 17 millones, pero la mayor parte
   * no es dinero de la oficina —es el coste de servicios ya comprados que hay
   * que pagar a los proveedores—. Ver el pendiente sin ese reparto da una idea
   * equivocada de la caja disponible.
   *
   * Desde la spec 070 el reparto sale de lo que de verdad se abonó a cada parte
   * de cada servicio (spec 069). Los abonos anteriores, sin repartir, se
   * descuentan en proporción a lo que queda, que era el criterio de siempre. La
   * parte de la agencia es TA + IVA, la misma que reparte un abono; antes el IVA
   * caía en «sin desglosar».
   *
   * Las tres partes SIEMPRE suman el pendiente. `unclassified` no es un relleno:
   * hay ventas cuyo `ta_total + costo_proveedor_total` no llega al total —datos
   * antiguos donde el precio se guardó sin desglose—, y su dinero tiene que
   * aparecer en algún sitio. Medido en esta base: 2 ventas y 4.585.000 sin
   * desglosar. Esconderlo dejaría un cuadro que no cuadra.
   */
  async getCreditBreakdown({ dateFrom, dateTo, permissionScope, user, limit = 6 } = {}) {
    const tope = topeDe(limit, 20);
    const scopeUserId = permissionScope === 'own' ? user.id : null;

    const filtros = [];
    const params = [];
    const push = (sql, ...valores) => {
      filtros.push(sql.replace(/\?/g, () => `$${params.push(valores.shift())}`));
    };
    const { desde, hasta } = limitesDeDias(dateFrom, dateTo);
    if (desde) push('v.creado_at >= ?', desde);
    if (hasta) push('v.creado_at < ?', hasta);
    if (scopeUserId !== null) push('v.usuario_id = ?', scopeUserId);
    const extraSql = filtros.length ? 'AND ' + filtros.join(' AND ') : '';

    // EXACTAMENTE el mismo predicado que `pendingBalance` del dashboard.
    //
    // Esta modal es el detalle de esa cifra, así que las dos tienen que salir
    // del mismo filtro. Estaba escrito de otra forma —añadía `es_credito` y
    // `pagado < total`— y daba el mismo resultado, pero por cómo están los
    // datos, no por construcción: dos definiciones que coinciden hoy y pueden
    // dejar de coincidir mañana son justo lo que hace que una pantalla
    // contradiga a otra.
    //
    // Desde 8006dfa el estado se deriva del dinero —`pagado >= total` es
    // 'pagado'—, así que `status IN ('credito','abonado')` ya significa "queda
    // algo por cobrar", y las condiciones que se quitan eran redundantes.
    const vigencia = `
      v.deleted_at IS NULL
      AND v.status IN ('credito', 'abonado', 'prestamo')
      ${extraSql}`;

    // Spec 070: lo que falta de cada servicio sale del reparto real de los abonos (spec 069). A cada servicio le
    // queda su costo menos lo abonado al proveedor, y su TA + IVA menos lo abonado a la agencia; `resto` es lo que el
    // total de la venta tiene de más sobre sus servicios (ventas antiguas sin desglose). Los abonos sin repartir
    // (anteriores a la 069) se descuentan en proporción a lo que queda: `fraccion` = pendiente / lo que queda.
    // Sin ningún reparto, `fraccion` es pendiente / total y sale el reparto proporcional de siempre.
    const lineasPendientes = `
      ventas_v AS (
        SELECT v.id, v.cliente_id, v.fecha_vence_credito, v.monto_total,
               app_sale_pending_balance(v.monto_total, v.monto_pagado_credito) AS pendiente
        FROM ventas v
        WHERE ${vigencia}
      ),
      abonado AS (
        SELECT a.detalle_venta_id, SUM(a.supplier_amount) AS proveedor, SUM(a.agency_amount) AS agencia
        FROM sale_payment_allocations a
        -- Spec 071: el reparto de un pago revertido (un préstamo revertido) ya no es dinero abonado; su fila sigue.
        JOIN pagos_venta pv ON pv.id = a.payment_id AND pv.estado = 'vigente'
        JOIN detalle_venta d ON d.id = a.detalle_venta_id
        JOIN ventas_v vv ON vv.id = d.venta_id
        GROUP BY a.detalle_venta_id
      ),
      lineas AS (
        SELECT d.venta_id, d.proveedor_id,
               COALESCE(d.costo_proveedor, 0) AS costo,
               COALESCE(d.ta, 0) + COALESCE(d.iva, 0) AS agencia,
               GREATEST(COALESCE(d.costo_proveedor, 0) - COALESCE(ab.proveedor, 0), 0) AS falta_proveedor,
               GREATEST(COALESCE(d.ta, 0) + COALESCE(d.iva, 0) - COALESCE(ab.agencia, 0), 0) AS falta_agencia
        FROM detalle_venta d
        JOIN ventas_v vv ON vv.id = d.venta_id
        LEFT JOIN abonado ab ON ab.detalle_venta_id = d.id
      ),
      por_venta AS (
        SELECT vv.id, vv.pendiente,
               COALESCE(SUM(l.falta_proveedor), 0) AS falta_proveedor,
               COALESCE(SUM(l.falta_agencia), 0) AS falta_agencia,
               GREATEST(vv.monto_total - COALESCE(SUM(l.costo + l.agencia), 0), 0) AS resto
        FROM ventas_v vv
        LEFT JOIN lineas l ON l.venta_id = vv.id
        GROUP BY vv.id, vv.pendiente, vv.monto_total
      ),
      fracciones AS (
        SELECT pv.*, pv.pendiente / NULLIF(pv.falta_proveedor + pv.falta_agencia + pv.resto, 0) AS fraccion
        FROM por_venta pv
      )`;

    const [compositionRows, supplierRows, clientRows] = await prisma.transaccion(async (tx) => {
      return Promise.all([
        tx.$queryRawUnsafe(`
          WITH ${lineasPendientes}
          SELECT
            COALESCE(SUM(pendiente), 0)::float                              AS "pending",
            -- Las tres partes cierran contra el pendiente: se multiplican por la misma fracción que lo define.
            COALESCE(SUM(falta_proveedor * fraccion), 0)::float             AS "supplier",
            COALESCE(SUM(falta_agencia * fraccion), 0)::float               AS "agency",
            COALESCE(SUM(resto * fraccion), 0)::float                       AS "unclassified",
            COUNT(*)::int                                                   AS "salesCount",
            -- Desde un peso: la suma de líneas en coma flotante puede dejar restos de céntimos.
            COUNT(*) FILTER (WHERE resto >= 1)::int                         AS "salesWithoutBreakdown"
          FROM fracciones
        `, ...params),

        tx.$queryRawUnsafe(`
          WITH ${lineasPendientes},
          por_proveedor AS (
            SELECT l.proveedor_id,
                   SUM(l.falta_proveedor * COALESCE(f.fraccion, 0)) AS pendiente,
                   SUM(l.costo) AS costo,
                   COUNT(DISTINCT l.venta_id) AS ventas
            FROM lineas l
            JOIN fracciones f ON f.id = l.venta_id
            GROUP BY l.proveedor_id
          )
          SELECT
            pp.proveedor_id AS id,
            pr.nombre       AS name,
            COALESCE(pp.pendiente, 0)::float AS pending,
            -- Lo que ya se le cobró al cliente para ese proveedor en estas ventas (no lo que se le pagó).
            GREATEST(COALESCE(pp.costo, 0) - COALESCE(pp.pendiente, 0), 0)::float AS collected,
            pp.ventas::int AS "salesCount",
            -- Cuántos proveedores hay en total: el listado va topado y la pantalla no debe presentarlo como si
            -- fuera la lista completa. La ventana se evalúa tras el WHERE y antes del LIMIT.
            COUNT(*) OVER ()::int AS "totalSuppliers"
          FROM por_proveedor pp
          LEFT JOIN proveedores pr ON pr.id = pp.proveedor_id
          WHERE COALESCE(pp.pendiente, 0) > 0
          ORDER BY pending DESC, "salesCount" DESC
          LIMIT $${params.length + 1}
        `, ...params, tope),

        // Quién debe: de las MISMAS ventas (mismo filtro, rango y alcance), así que suman el pendiente de arriba.
        // Salían de `/sales/credit`, que se acota con el permiso de ver ventas y no con el del dashboard: con
        // alcances distintos, la lista contradecía al total, y sin permiso de ventas tumbaba la ventana entera.
        // La mora es la de la cartera: vencida antes de hoy en Bogotá.
        tx.$queryRawUnsafe(`
          WITH ${lineasPendientes},
          por_cliente AS (
            SELECT vv.cliente_id,
                   SUM(vv.pendiente) AS pendiente,
                   SUM(vv.pendiente) FILTER (
                     WHERE vv.fecha_vence_credito IS NOT NULL
                       AND vv.fecha_vence_credito::date < (now() AT TIME ZONE 'America/Bogota')::date
                   ) AS mora,
                   COUNT(*) AS creditos
            FROM ventas_v vv
            WHERE vv.pendiente > 0
            GROUP BY vv.cliente_id
          )
          SELECT
            pc.cliente_id AS id,
            cp.nombres || ' ' || cp.apellidos AS name,
            pc.pendiente::float AS pending,
            COALESCE(pc.mora, 0)::float AS overdue,
            pc.creditos::int AS "activeCredits",
            COUNT(*) OVER ()::int AS "totalClients"
          FROM por_cliente pc
          JOIN clientes c ON c.id = pc.cliente_id
          JOIN personas cp ON cp.id = c.persona_id
          ORDER BY pending DESC, pc.cliente_id ASC
          LIMIT $${params.length + 1}
        `, ...params, tope),
      ]);
    });

    const c = compositionRows[0] || {};

    // El reparto se redondea al peso ANTES de salir, y el redondeo se cierra
    // contra el pendiente: redondear cada parte por su cuenta puede dejar un
    // peso de diferencia, y una pantalla donde tres cifras no suman su total es
    // exactamente lo que no debe ocurrir en una vista de dinero. La diferencia
    // se le añade a la parte mayor, donde un peso no cambia nada, en vez de
    // dejar que aparezca como un negativo absurdo en una parte que era cero.
    const pending = Math.round(c.pending || 0);
    const partes = {
      supplier: Math.round(c.supplier || 0),
      agency: Math.round(c.agency || 0),
      unclassified: Math.round(c.unclassified || 0),
    };
    const desvio = pending - (partes.supplier + partes.agency + partes.unclassified);
    if (desvio !== 0) {
      const mayor = Object.keys(partes).reduce((a, b) => (partes[a] >= partes[b] ? a : b));
      partes[mayor] += desvio;
    }

    return {
      pending,
      composition: partes,
      salesCount: c.salesCount || 0,
      salesWithoutBreakdown: c.salesWithoutBreakdown || 0,
      suppliersCount: supplierRows[0]?.totalSuppliers || 0,
      // `id: null` es real: hay líneas de venta sin proveedor asignado, y su
      // coste forma parte de la deuda igual. Se devuelve tal cual para que la
      // pantalla pueda nombrarlo en vez de sumarlo a otro proveedor.
      suppliers: supplierRows.map(p => ({
        id: p.id,
        name: p.name,
        pending: Math.round(p.pending),
        collected: Math.round(p.collected),
        salesCount: p.salesCount,
      })),
      clientsCount: clientRows[0]?.totalClients || 0,
      clients: clientRows.map(cl => ({
        id: cl.id,
        name: cl.name,
        pending: Math.round(cl.pending),
        overdue: Math.round(cl.overdue),
        activeCredits: cl.activeCredits,
      })),
    };
  }

  /**
   * El informe de la pestaña Estadísticas (spec 053), en un solo viaje: las cifras del periodo y del periodo
   * con el que se compara (`previousPeriod`, «los mismos días»), y los rankings de asesores, clientes y
   * métodos de pago del periodo. Mismas reglas que el resto del dashboard: sin ventas borradas ni anuladas,
   * solo las propias con alcance `own`, y la agencia la pone la RLS.
   *
   * Sustituye a `getTopClients`, `getAsesorPerformance` y `getCategoryDistribution`, que sumaban toda la
   * historia; el último contaba métodos de pago aunque la pantalla lo llamaba «categorías».
   */
  async getPeriodReport({ dateFrom, dateTo, permissionScope, user } = {}) {
    const own = permissionScope === 'own' && user ? Number(user.id) : null;
    const { current, previous } = previousPeriod(dateFrom, dateTo);
    const currentBounds = limitesDeDias(current.dateFrom, current.dateTo);
    const previousBounds = previous ? limitesDeDias(previous.dateFrom, previous.dateTo) : null;
    const LIMIT = 6;

    // Cada consulta numera sus propios parámetros; los valores nunca van en el texto del SQL.
    const query = () => {
      const params = [];
      const param = (value) => `$${params.push(value)}`;
      const inRange = (bounds, alias = '') => {
        if (!bounds) return 'FALSE';
        const parts = [];
        if (bounds.desde) parts.push(`${alias}creado_at >= ${param(bounds.desde)}`);
        if (bounds.hasta) parts.push(`${alias}creado_at < ${param(bounds.hasta)}`);
        return parts.length ? parts.join(' AND ') : 'TRUE';
      };
      const live = (alias = '') =>
        `${alias}deleted_at IS NULL AND ${alias}status <> 'anulado'${own !== null ? ` AND ${alias}usuario_id = ${param(own)}` : ''}`;
      return { params, inRange, live };
    };

    const summary = query();
    const summarySql = `
      SELECT COUNT(*) FILTER (WHERE ${summary.inRange(currentBounds)})::int AS sales,
             COALESCE(SUM(monto_total) FILTER (WHERE ${summary.inRange(currentBounds)}), 0)::float AS billed,
             COALESCE(SUM(ta_total) FILTER (WHERE ${summary.inRange(currentBounds)}), 0)::float AS ta,
             COUNT(*) FILTER (WHERE ${summary.inRange(previousBounds)})::int AS "previousSales",
             COALESCE(SUM(monto_total) FILTER (WHERE ${summary.inRange(previousBounds)}), 0)::float AS "previousBilled",
             COALESCE(SUM(ta_total) FILTER (WHERE ${summary.inRange(previousBounds)}), 0)::float AS "previousTa"
      FROM ventas
      WHERE ${summary.live()}`;

    const advisors = query();
    const advisorsSql = `
      SELECT p.nombres || ' ' || p.apellidos AS name,
             COALESCE(SUM(v.ta_total), 0)::float AS ta,
             COUNT(v.id)::int AS sales
      FROM ventas v
      JOIN usuarios u ON v.usuario_id = u.id
      JOIN personas p ON u.persona_id = p.id
      WHERE ${advisors.live('v.')} AND ${advisors.inRange(currentBounds, 'v.')}
      GROUP BY u.id, p.nombres, p.apellidos
      ORDER BY ta DESC, sales DESC
      LIMIT ${LIMIT}`;

    const clients = query();
    const clientsSql = `
      SELECT p.nombres || ' ' || p.apellidos AS name,
             COALESCE(SUM(v.monto_total), 0)::float AS total,
             COUNT(v.id)::int AS purchases
      FROM ventas v
      JOIN clientes c ON v.cliente_id = c.id
      JOIN personas p ON c.persona_id = p.id
      WHERE ${clients.live('v.')} AND ${clients.inRange(currentBounds, 'v.')}
      GROUP BY c.id, p.nombres, p.apellidos
      ORDER BY total DESC, purchases DESC
      LIMIT ${LIMIT}`;

    const payments = query();
    const paymentsSql = `
      SELECT mp.nombre AS name, COUNT(v.id)::int AS sales, (mp.id IS NOT NULL) AS registered
      FROM ventas v
      LEFT JOIN metodos_pago mp ON v.metodo_pago_principal_id = mp.id
      WHERE ${payments.live('v.')} AND ${payments.inRange(currentBounds, 'v.')}
      GROUP BY mp.id, mp.nombre
      ORDER BY sales DESC, mp.nombre ASC`;

    const [[totals], advisorRows, clientRows, paymentRows] = await prisma.transaccion(async (tx) => Promise.all([
      tx.$queryRawUnsafe(summarySql, ...summary.params),
      tx.$queryRawUnsafe(advisorsSql, ...advisors.params),
      tx.$queryRawUnsafe(clientsSql, ...clients.params),
      tx.$queryRawUnsafe(paymentsSql, ...payments.params),
    ]));

    const figures = (sales, billed, ta) => ({ sales, billed, ta, avgTicket: sales ? Math.round(billed / sales) : 0 });
    return {
      range: current,
      previousRange: previous,
      summary: figures(totals.sales, totals.billed, totals.ta),
      previous: previous ? figures(totals.previousSales, totals.previousBilled, totals.previousTa) : null,
      advisors: advisorRows,
      clients: clientRows,
      // Todos los métodos (son pocos, un catálogo de la agencia), el resto en «Otros métodos» y las ventas sin
      // método en su propia fila: los porcentajes de la pantalla se calculan sobre esta lista, así que suma
      // todas las ventas del periodo (`LEFT JOIN`).
      paymentMethods: paymentShares(paymentRows, LIMIT),
    };
  }

  /**
   * Lo que requiere atención hoy: créditos vencidos, check-ins inminentes y
   * ventas sin revisar.
   *
   * Va en un solo endpoint y en tres consultas paralelas a propósito. Con la
   * base a decenas o cientos de milisegundos, tres peticiones HTTP separadas
   * costarían tres veces la latencia; aquí es un viaje.
   *
   * Cada bloque devuelve el conteo, el importe y lo justo para pintar una
   * línea. La lista completa se ve en su pantalla, que es donde se resuelve.
   */
  async getAttention({ permissionScope, user } = {}) {
    const propio = permissionScope === 'own' && user ? Number(user.id) : null;
    const ahora = new Date();
    // La ventana de crítico es la de la agencia (spec 058), la misma que usa GET /flights/checkins.
    const { checkinHours } = await noticeWindows();
    const finVentana = new Date(ahora.getTime() + checkinHours * 60 * 60 * 1000);

    const ventaVigente = {
      deleted_at: null,
      status: { not: 'anulado' },
      ...(propio !== null ? { usuario_id: propio } : {}),
    };

    // El filtro de check-ins críticos se escribe UNA vez y lo comparten la fila
    // de muestra y el conteo. Los dos van dentro del mismo Promise.all: dejar
    // el conteo fuera lo volvía secuencial y la respuesta pasaba de ~400 ms a
    // ~1100 ms por un viaje de más.
    const whereCheckin = {
      OR: [{ checkin_status: 'pendiente' }, { checkin_status: null }],
      salida: { gte: ahora, lte: finVentana },
      prod_tiqueteria: { detalle_venta: { ventas: ventaVigente } },
    };

    // Los vuelos de un paquete también tienen check-in, y el panel no los contaba (spec 004, T7): se usa la
    // misma regla que GET /flights/checkins?status=critico. Va en paralelo con lo demás.
    const criticosDePlan = vuelosDePlan({
      status: 'critico', dateFrom: ahora.toISOString(), dateTo: finVentana.toISOString(), permissionScope, user,
    }, ahora, checkinHours);

    const [vencidos, checkins, sinRevisar, checkinsCount] = await prisma.transaccion(async (tx) => {
      return Promise.all([
        // Crédito vencido: la fecha de vencimiento ya pasó y queda saldo. «Hoy» es el día de Bogotá: la base
        // está en UTC y con CURRENT_DATE, desde las 19:00 de Bogotá, ya era mañana (spec 058).
        tx.$queryRaw`
          SELECT COUNT(*)::int AS count,
                 COALESCE(SUM(app_sale_pending_balance(v.monto_total, v.monto_pagado_credito)), 0)::float AS amount,
                 MIN(v.fecha_vence_credito) AS oldest
          FROM ventas v
          WHERE v.deleted_at IS NULL
            AND v.status <> 'anulado'
            AND (v.es_credito = true OR v.status IN ('credito', 'abonado', 'prestamo'))
            AND v.fecha_vence_credito IS NOT NULL
            AND v.fecha_vence_credito::date < (now() AT TIME ZONE 'America/Bogota')::date
            AND app_sale_pending_balance(v.monto_total, v.monto_pagado_credito) > 0
            AND (${propio}::int IS NULL OR v.usuario_id = ${propio})
        `,
        // Check-ins críticos: pendientes con salida dentro de la ventana de la agencia. Misma
        // regla que usa GET /flights/checkins?status=critico.
        tx.tramos_vuelo.findMany({
          where: whereCheckin,
          orderBy: { salida: 'asc' },
          take: 1,
          select: {
            salida: true,
            aeropuertos_tramos_vuelo_aeropuerto_origen_idToaeropuertos: { select: { codigo_iata: true } },
            aeropuertos_tramos_vuelo_aeropuerto_destino_idToaeropuertos: { select: { codigo_iata: true } },
          },
        }),
        tx.ventas.aggregate({
          where: { ...ventaVigente, is_reviewed: false },
          _count: { _all: true },
          _sum: { monto_total: true },
        }),
        tx.tramos_vuelo.count({ where: whereCheckin }),
      ]);
    });

    const v = vencidos[0] || {};
    const { filas: criticalPlans } = await criticosDePlan;
    // El próximo, de entre los tramos y los vuelos de paquete. Un vuelo de paquete
    // puede no tener ruta —el plan no guarda aeropuertos: el origen nunca se
    // captura y el destino solo existe con un paquete del catálogo—, así que se
    // manda también con qué nombrarlo cuando falta (el panel pintaba «??? → ???»).
    const candidates = [
      ...(checkins[0] ? [{
        source: 'ticket',
        departure: checkins[0].salida,
        origin: checkins[0].aeropuertos_tramos_vuelo_aeropuerto_origen_idToaeropuertos?.codigo_iata || null,
        destination: checkins[0].aeropuertos_tramos_vuelo_aeropuerto_destino_idToaeropuertos?.codigo_iata || null,
        planName: null,
        airline: null,
        flightNumber: null,
      }] : []),
      ...criticalPlans.slice(0, 1).map(p => ({
        source: 'plan',
        departure: p._salida,
        origin: p.origin || null,
        destination: p.destination || null,
        planName: p.planName || null,
        airline: p.airline || null,
        flightNumber: p.flightNumber || null,
      })),
    ].sort((a, b) => a.departure - b.departure);
    const nextFlight = candidates[0];

    return {
      overdueCredit: {
        count: Number(v.count) || 0,
        amount: Number(v.amount) || 0,
        // Spec 048: un vencimiento es un día sin hora.
        oldestDueDate: storedDay(v.oldest),
      },
      criticalCheckins: {
        count: checkinsCount + criticalPlans.length,
        windowHours: checkinHours,
        next: nextFlight ? (({ departure, ...rest }) => ({ ...rest, ...momentFields('departure', departure) }))(nextFlight) : null,
      },
      unreviewedSales: {
        count: sinRevisar._count._all,
        amount: Number(sinRevisar._sum.monto_total) || 0,
      },
    };
  }

  /**
   * IVA de las ventas vigentes del rango: el total y la lista paginada de esas ventas.
   * Mismo filtro de fechas y de alcance que el dashboard. Anuladas y borradas no cuentan.
   */
  async getIva({ dateFrom, dateTo, permissionScope, user, pagination }) {
    const { page, perPage, skip } = pagination;
    const { desde, hasta } = limitesDeDias(dateFrom, dateTo);
    const where = {
      deleted_at: null,
      status: { not: 'anulado' },
      ...((desde || hasta) && {
        creado_at: {
          ...(desde && { gte: desde }),
          ...(hasta && { lt: hasta }),
        },
      }),
      ...(permissionScope === 'own' && { usuario_id: user.id }),
    };

    const [agregado, ventas] = await Promise.all([
      prisma.ventas.aggregate({ where, _count: { _all: true }, _sum: { iva_total: true, monto_total: true } }),
      prisma.ventas.findMany({
        where,
        orderBy: { creado_at: 'desc' },
        skip,
        take: perPage,
        select: {
          id: true, numero: true, creado_at: true, monto_total: true, iva_total: true, status: true,
          clientes: { select: { personas: { select: { nombres: true, apellidos: true } } } },
        },
      }),
    ]);

    const total = agregado._count._all;
    return {
      data: ventas.map(v => ({
        id: v.id,
        numero: v.numero,
        // Spec 048: día y hora de Bogotá por separado.
        fecha: bogotaParts(v.creado_at).day,
        hora: bogotaParts(v.creado_at).time,
        cliente: [v.clientes?.personas?.nombres, v.clientes?.personas?.apellidos].filter(Boolean).join(' '),
        total: Number(v.monto_total) || 0,
        iva: Number(v.iva_total) || 0,
        estado: v.status,
      })),
      meta: {
        ...buildMeta(total, page, perPage),
        totals: {
          iva: Number(agregado._sum.iva_total) || 0,
          ventas: total,
          total: Number(agregado._sum.monto_total) || 0,
        },
      },
    };
  }

}

module.exports = new StatsService();
