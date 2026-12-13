-- Agregados de la cabecera del dashboard: doce cifras en UNA consulta.
--
-- Deliberadamente NO se parte en varias. Medido contra la base real, cuatro de
-- estos agregados en una sola consulta cuestan 408 ms, y las mismas cuatro como
-- consultas de objetos en paralelo, 889 ms. Con doce la diferencia es mayor: lo
-- que cuesta es el viaje a la base, no el cálculo.
--
-- Los filtros son opcionales sin dejar de ser SQL estático, con el patrón
-- `($n IS NULL OR ...)`. TypedSQL necesita una consulta fija para poder
-- analizarla, así que no se pueden concatenar condiciones en tiempo de
-- ejecución.
--
-- @param {DateTime} $1:dateFrom fecha inicial, o null para no filtrar
-- @param {DateTime} $2:dateTo fecha final, o null para no filtrar
-- @param {Int} $3:asesorId id del asesor con ámbito 'own', o null para ver todo
-- @param {Int} $4:currentYear año en curso, para la comparación interanual
SELECT
  COUNT(*)::int AS "totalOperations",

  -- Ingreso reconocido: completo si está pagada, proporcional a lo abonado si
  -- está a medias. Una venta en `prestamo` (spec 071: recibió un préstamo que su
  -- cliente no ha repuesto) oculta tras ese estado si, para SUS PROPIOS
  -- servicios, ya pagó del todo, a medias o nada — por eso aquí se mira
  -- `monto_pagado_credito` en vez de asumir una sola rama para `prestamo`.
  COALESCE(SUM(
    CASE
      WHEN status = 'pagado' OR (status = 'prestamo' AND monto_pagado_credito >= monto_total) THEN ta_total
      WHEN (status = 'abonado' OR status = 'prestamo') AND monto_total > 0
        THEN ta_total * (COALESCE(monto_pagado_credito, 0) / monto_total)
      ELSE 0
    END
  ), 0)::float AS "totalRevenue",

  COALESCE(SUM(
    CASE WHEN status IN ('credito', 'abonado', 'prestamo')
         THEN app_sale_pending_balance(monto_total, monto_pagado_credito) ELSE 0 END
  ), 0)::float AS "pendingBalance",

  COUNT(CASE WHEN status IN ('credito', 'abonado', 'prestamo') THEN 1 END)::int AS "pendingCount",

  COALESCE(SUM(
    CASE
      WHEN status = 'pagado' OR (status = 'prestamo' AND monto_pagado_credito >= monto_total) THEN costo_proveedor_total
      WHEN (status = 'abonado' OR status = 'prestamo') AND monto_total > 0
        THEN costo_proveedor_total * (COALESCE(monto_pagado_credito, 0) / monto_total)
      ELSE 0
    END
  ), 0)::float AS "suppliersTotal",

  -- Cartera (gráfico de pagado/abonado/pendiente): una venta en `prestamo` se
  -- cuenta en el cubo que de verdad le corresponde por sus propios pagos, no en
  -- uno aparte — el préstamo es un asunto entre ventas, no de cobro al cliente.
  COALESCE(SUM(CASE WHEN status = 'pagado' OR (status = 'prestamo' AND monto_pagado_credito >= monto_total) THEN monto_total ELSE 0 END), 0)::float AS "paids",
  COALESCE(SUM(CASE WHEN status = 'credito' OR (status = 'prestamo' AND COALESCE(monto_pagado_credito, 0) <= 0) THEN monto_total ELSE 0 END), 0)::float AS "credits",
  COALESCE(SUM(CASE WHEN status = 'abonado' OR (status = 'prestamo' AND monto_pagado_credito > 0 AND monto_pagado_credito < monto_total) THEN monto_total ELSE 0 END), 0)::float AS "partPaids",

  -- El año es el de Bogotá (spec 048), igual que la tendencia mensual: `creado_at` guarda la hora UTC sin zona,
  -- y en UTC una venta del 31 de diciembre desde las 19:00 contaba en el año siguiente.
  COALESCE(SUM(CASE WHEN EXTRACT(YEAR FROM (creado_at AT TIME ZONE 'UTC') AT TIME ZONE 'America/Bogota') = $4
                    THEN monto_total ELSE 0 END), 0)::float AS "currentYearSales",
  COALESCE(SUM(CASE WHEN EXTRACT(YEAR FROM (creado_at AT TIME ZONE 'UTC') AT TIME ZONE 'America/Bogota') = $4 - 1
                    THEN monto_total ELSE 0 END), 0)::float AS "prevYearSales",

  -- Parte pendiente de cobro repartida entre coste de proveedor y TA.
  COALESCE(SUM(
    CASE WHEN status IN ('credito', 'abonado', 'prestamo') AND monto_total > 0
         THEN costo_proveedor_total * (app_sale_pending_balance(monto_total, monto_pagado_credito) / monto_total)
         ELSE 0 END
  ), 0)::float AS "creditProveedores",

  COALESCE(SUM(
    CASE WHEN status IN ('credito', 'abonado', 'prestamo') AND monto_total > 0
         THEN ta_total * (app_sale_pending_balance(monto_total, monto_pagado_credito) / monto_total)
         ELSE 0 END
  ), 0)::float AS "creditTa"

FROM ventas
-- Una venta anulada no es una operación ni un ingreso: fuera de todas las cifras,
-- como ya hacen el detalle de un cliente y "requiere atención".
WHERE deleted_at IS NULL
  AND status <> 'anulado'
  AND ($1::timestamptz IS NULL OR creado_at >= $1)
  AND ($2::timestamptz IS NULL OR creado_at <= $2)
  AND ($3::int         IS NULL OR usuario_id = $3)
