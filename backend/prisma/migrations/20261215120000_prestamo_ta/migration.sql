-- Préstamo desde la T.A (spec 071, cambio del 2026-12-15). Cuando una venta no tiene plata para pagarle al
-- proveedor, la agencia adelanta ese dinero con cargo a la T.A (Tarifa Administrativa, neta, sin IVA) de la
-- MISMA venta. Es el préstamo principal: el préstamo desde otra venta queda como último recurso y se rechaza
-- mientras la venta destino tenga T.A disponible para prestar.
--
-- Un préstamo de la T.A es una fila de `balance_loans` con `origen = 'ta'` y sin venta de origen. Su
-- aplicación en la venta (y su reparto, solo en la parte al proveedor) es la de siempre. Sus devoluciones son
-- `cash_receipts` con `venta_id` = la venta destino (la columna es obligatoria), pero ese dinero vuelve a la
-- agencia: no suma al sin aplicar de ninguna venta (`app_saldos_venta`, abajo).

-- ───────────────────────── balance_loans.origen ─────────────────────────
ALTER TABLE "balance_loans" ADD COLUMN "origen" TEXT NOT NULL DEFAULT 'venta';
ALTER TABLE "balance_loans" ALTER COLUMN "venta_origen_id" DROP NOT NULL;
ALTER TABLE "balance_loans" DROP CONSTRAINT "balance_loans_ventas_distintas_check";
ALTER TABLE "balance_loans" ADD CONSTRAINT "balance_loans_origen_check" CHECK (
  ("origen" = 'venta' AND "venta_origen_id" IS NOT NULL AND "venta_origen_id" <> "venta_destino_id")
  OR ("origen" = 'ta' AND "venta_origen_id" IS NULL)
);

-- ───────────────────────── app_saldos_venta ─────────────────────────
-- Igual que en `20261212130000_prestamo_estado_venta`, salvo `recibido`: las devoluciones de un préstamo de la
-- T.A no son dinero de la venta. Misma firma y mismas columnas, así que basta `CREATE OR REPLACE`.
-- `prestado_saliente` y `devuelto` miran `venta_origen_id`, que en un préstamo de la T.A es nulo: no lo
-- cuentan. `recibido_entrante` y `repuesto` sí lo cuentan, a propósito: la venta queda en `prestamo` hasta que
-- su cliente le repone la T.A a la agencia.
CREATE OR REPLACE FUNCTION app_saldos_venta(p_venta INTEGER)
RETURNS TABLE(
  total NUMERIC(14,2), aplicado NUMERIC(14,2), sin_aplicar NUMERIC(14,2), prestado_pendiente NUMERIC(14,2),
  recibido_prestamo_pendiente NUMERIC(14,2), pendiente NUMERIC(14,2)
)
LANGUAGE sql STABLE SET search_path = public AS $$
  WITH recibido AS (
    SELECT COALESCE(SUM(cr.monto), 0) AS v FROM cash_receipts cr
    LEFT JOIN balance_loans bl ON bl.id = cr.prestamo_id
    WHERE cr.venta_id = p_venta AND cr.estado = 'vigente' AND bl.origen IS DISTINCT FROM 'ta'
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

-- ───────────────────────── app_ta_disponible_venta ─────────────────────────
-- La T.A neta de la venta (`ta_total`, sin IVA: el IVA no es dinero de la agencia, spec 005) menos lo que se le
-- prestó de ella y sigue pendiente de recuperar. Lo devuelto libera cupo. Nunca menor que 0 (si la T.A de la
-- venta baja al corregir sus servicios, queda en 0). `NULL` si la venta no existe.
CREATE FUNCTION app_ta_disponible_venta(p_venta INTEGER) RETURNS NUMERIC(14,2)
LANGUAGE sql STABLE SET search_path = public AS $$
  WITH prestado AS (
    SELECT COALESCE(SUM(monto), 0) AS v FROM balance_loans
    WHERE venta_destino_id = p_venta AND origen = 'ta' AND estado = 'vigente'
  ),
  devuelto AS (
    SELECT COALESCE(SUM(cr.monto), 0) AS v FROM cash_receipts cr
    JOIN balance_loans bl ON bl.id = cr.prestamo_id
    WHERE bl.venta_destino_id = p_venta AND bl.origen = 'ta' AND bl.estado = 'vigente'
      AND cr.tipo IN ('devolucion_prestamo', 'traslado_saldo') AND cr.estado = 'vigente'
  )
  SELECT ROUND(GREATEST(0, COALESCE(v.ta_total, 0)::numeric - prestado.v + devuelto.v), 2)
  FROM ventas v, prestado, devuelto
  WHERE v.id = p_venta
$$;

-- ───────────────────────── app_validar_prestamo_ta ─────────────────────────
CREATE FUNCTION app_validar_prestamo_ta(p_venta INTEGER, p_monto NUMERIC) RETURNS boolean
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  s RECORD;
  disponible NUMERIC;
BEGIN
  IF p_monto IS NULL OR p_monto <= 0 THEN
    RAISE EXCEPTION 'El monto del préstamo debe ser mayor que cero' USING ERRCODE = 'SA400';
  END IF;
  SELECT * INTO s FROM app_saldos_venta(p_venta);
  IF s.total IS NULL THEN
    RAISE EXCEPTION 'La venta % no existe', p_venta USING ERRCODE = 'SA400';
  END IF;
  disponible := app_ta_disponible_venta(p_venta);
  IF p_monto > disponible THEN
    RAISE EXCEPTION 'El préstamo (%) supera la T.A disponible para prestar de la venta (%)', p_monto, disponible
      USING ERRCODE = 'SA400';
  END IF;
  IF s.pendiente = 0 THEN
    RAISE EXCEPTION 'La venta % no tiene pendiente', p_venta USING ERRCODE = 'SA400';
  END IF;
  IF p_monto > s.pendiente THEN
    RAISE EXCEPTION 'El préstamo (%) supera el pendiente de la venta (%)', p_monto, s.pendiente USING ERRCODE = 'SA400';
  END IF;
  RETURN true;
END;
$$;

-- ───────────────────────── app_validar_prestamo ─────────────────────────
-- El de `20261212120000_saldos_prestamos` más una regla: prestar desde otra venta es el último recurso, así que
-- se rechaza mientras la venta destino tenga T.A disponible para prestar.
CREATE OR REPLACE FUNCTION app_validar_prestamo(p_origen INTEGER, p_destino INTEGER, p_monto NUMERIC) RETURNS boolean
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  so RECORD;
  sd RECORD;
  ta_destino NUMERIC;
BEGIN
  IF p_origen = p_destino THEN
    RAISE EXCEPTION 'La venta de origen y la de destino de un préstamo no pueden ser la misma' USING ERRCODE = 'SA400';
  END IF;
  IF p_monto IS NULL OR p_monto <= 0 THEN
    RAISE EXCEPTION 'El monto del préstamo debe ser mayor que cero' USING ERRCODE = 'SA400';
  END IF;
  SELECT * INTO so FROM app_saldos_venta(p_origen);
  SELECT * INTO sd FROM app_saldos_venta(p_destino);
  IF so.total IS NULL THEN
    RAISE EXCEPTION 'La venta de origen % no existe', p_origen USING ERRCODE = 'SA400';
  END IF;
  IF sd.total IS NULL THEN
    RAISE EXCEPTION 'La venta de destino % no existe', p_destino USING ERRCODE = 'SA400';
  END IF;
  ta_destino := app_ta_disponible_venta(p_destino);
  IF ta_destino > 0 THEN
    RAISE EXCEPTION 'La venta de destino todavía tiene T.A disponible para prestar (%): préstale primero de su T.A', ta_destino
      USING ERRCODE = 'SA400';
  END IF;
  IF p_monto > so.sin_aplicar THEN
    RAISE EXCEPTION 'El préstamo (%) supera el sin aplicar de la venta de origen (%)', p_monto, so.sin_aplicar
      USING ERRCODE = 'SA400';
  END IF;
  IF sd.pendiente = 0 THEN
    RAISE EXCEPTION 'La venta de destino % no tiene pendiente', p_destino USING ERRCODE = 'SA400';
  END IF;
  IF p_monto > sd.pendiente THEN
    RAISE EXCEPTION 'El préstamo (%) supera el pendiente de la venta de destino (%)', p_monto, sd.pendiente
      USING ERRCODE = 'SA400';
  END IF;
  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION app_ta_disponible_venta(INTEGER) TO app_nexus;
GRANT EXECUTE ON FUNCTION app_validar_prestamo_ta(INTEGER, NUMERIC) TO app_nexus;
REVOKE ALL ON FUNCTION app_ta_disponible_venta(INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_validar_prestamo_ta(INTEGER, NUMERIC) FROM PUBLIC, anon, authenticated;
