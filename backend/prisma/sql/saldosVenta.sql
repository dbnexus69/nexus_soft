-- Lo recibido, aplicado, sin aplicar, prestado pendiente, recibido en préstamo pendiente de reponer
-- y pendiente de una venta (spec 071), calculado por `app_saldos_venta` (función de la migración
-- `20261212130000_prestamo_estado_venta`). Alias en camelCase, entre comillas para que Postgres no
-- los vuelva minúsculas. `taDisponible`: la T.A de la venta que todavía se puede prestar
-- (`app_ta_disponible_venta`, migración `20261215120000_prestamo_ta`).
--
-- @param {Int} $1:ventaId
-- `::float`, como el resto de agregados de dinero (`dashboardAggregates.sql`): sin el cast, NUMERIC
-- llega como texto y el navegador recibiría "150000.00" en vez de 150000.
SELECT
  total::float AS "total",
  aplicado::float AS "aplicado",
  sin_aplicar::float AS "sinAplicar",
  prestado_pendiente::float AS "prestadoPendiente",
  recibido_prestamo_pendiente::float AS "recibidoPrestamoPendiente",
  pendiente::float AS "pendiente",
  app_ta_disponible_venta($1::int)::float AS "taDisponible"
FROM app_saldos_venta($1::int);
