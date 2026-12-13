-- Estado `prestamo`: una venta que recibió un préstamo de otra (spec 071) sigue mostrando que debe
-- algo mientras su cliente no repone esa plata a la venta que prestó, aunque sus propios servicios ya
-- queden del todo repartidos. Sin esto, `recalcularVenta` la dejaba en `pagado` apenas el préstamo
-- cubría el pendiente — "Finalizada" para una venta que en realidad sigue atada a una deuda ajena.
--
-- Un valor nuevo de enum no puede usarse en la misma transacción en que se agrega (restricción de
-- Postgres, no de este proyecto): esta migración solo lo agrega. Nada más aquí lo usa como literal.
ALTER TYPE "SaleStatus" ADD VALUE 'prestamo';

-- `app_saldos_venta` gana una columna: no se puede agregar con `CREATE OR REPLACE` porque cambia la
-- lista de columnas de retorno. Postgres no registra una dependencia por una función que solo LLAMA
-- a otra en su cuerpo (ni `sql` ni `plpgsql`; a diferencia de una vista) — `CASCADE` no tira a quien
-- la llama (`app_saldos_cliente`, abajo), así que no hace falta recrearla con `CREATE`, solo con
-- `CREATE OR REPLACE` (su firma no cambia).
DROP FUNCTION app_saldos_venta(INTEGER);

CREATE FUNCTION app_saldos_venta(p_venta INTEGER)
RETURNS TABLE(
  total NUMERIC(14,2), aplicado NUMERIC(14,2), sin_aplicar NUMERIC(14,2), prestado_pendiente NUMERIC(14,2),
  recibido_prestamo_pendiente NUMERIC(14,2), pendiente NUMERIC(14,2)
)
LANGUAGE sql STABLE SET search_path = public AS $$
  WITH recibido AS (
    SELECT COALESCE(SUM(monto), 0) AS v FROM cash_receipts WHERE venta_id = p_venta AND estado = 'vigente'
  ),
  aplicado_propio AS (
    SELECT COALESCE(SUM(monto), 0) AS v FROM pagos_venta
    WHERE venta_id = p_venta AND ingreso_id IS NOT NULL AND estado = 'vigente'
  ),
  prestado_saliente AS (
    SELECT COALESCE(SUM(monto), 0) AS v FROM balance_loans WHERE venta_origen_id = p_venta AND estado = 'vigente'
  ),
  trasladado_saliente AS (
    SELECT COALESCE(SUM(monto), 0) AS v FROM cash_receipts
    WHERE venta_origen_id = p_venta AND tipo = 'traslado_saldo' AND estado = 'vigente'
  ),
  devuelto AS (
    SELECT COALESCE(SUM(cr.monto), 0) AS v FROM cash_receipts cr
    JOIN balance_loans bl ON bl.id = cr.prestamo_id
    WHERE bl.venta_origen_id = p_venta AND cr.tipo IN ('devolucion_prestamo', 'traslado_saldo') AND cr.estado = 'vigente'
  ),
  -- Espejo de `prestado_saliente`/`devuelto`, mirando los préstamos que esta venta RECIBIÓ en vez de
  -- los que prestó: lo que su cliente todavía no repone a la venta que le prestó.
  recibido_entrante AS (
    SELECT COALESCE(SUM(monto), 0) AS v FROM balance_loans WHERE venta_destino_id = p_venta AND estado = 'vigente'
  ),
  repuesto AS (
    SELECT COALESCE(SUM(cr.monto), 0) AS v FROM cash_receipts cr
    JOIN balance_loans bl ON bl.id = cr.prestamo_id
    WHERE bl.venta_destino_id = p_venta AND cr.tipo IN ('devolucion_prestamo', 'traslado_saldo') AND cr.estado = 'vigente'
  ),
  aplicado_total AS (
    SELECT COALESCE(SUM(monto), 0) AS v FROM pagos_venta WHERE venta_id = p_venta AND estado = 'vigente'
  ),
  venta AS (
    SELECT monto_total AS v FROM ventas WHERE id = p_venta
  )
  SELECT
    ROUND(venta.v::numeric, 2),
    ROUND(aplicado_total.v::numeric, 2),
    ROUND((recibido.v - aplicado_propio.v - prestado_saliente.v - trasladado_saliente.v)::numeric, 2),
    ROUND((prestado_saliente.v - devuelto.v)::numeric, 2),
    ROUND((recibido_entrante.v - repuesto.v)::numeric, 2),
    ROUND((venta.v - aplicado_total.v)::numeric, 2)
  FROM venta, recibido, aplicado_propio, prestado_saliente, trasladado_saliente, devuelto, recibido_entrante, repuesto, aplicado_total
$$;

GRANT EXECUTE ON FUNCTION app_saldos_venta(INTEGER) TO app_nexus;

-- Sin cambios de cuerpo ni de firma: solo para que siga resolviendo contra la `app_saldos_venta`
-- de arriba (su definición vieja se perdió al dropearla, aunque el catálogo no la marque dependiente).
CREATE OR REPLACE FUNCTION app_saldos_cliente(p_cliente INTEGER)
RETURNS TABLE(disponible NUMERIC(14,2), pendiente_recuperar NUMERIC(14,2))
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT
    ROUND(COALESCE(SUM(s.sin_aplicar), 0)::numeric, 2),
    ROUND(COALESCE(SUM(s.prestado_pendiente), 0)::numeric, 2)
  FROM ventas v
  CROSS JOIN LATERAL app_saldos_venta(v.id) s
  WHERE v.cliente_id = p_cliente AND v.deleted_at IS NULL
$$;

GRANT EXECUTE ON FUNCTION app_saldos_cliente(INTEGER) TO app_nexus;
