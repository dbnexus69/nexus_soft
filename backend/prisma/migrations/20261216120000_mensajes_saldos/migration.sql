-- Mensajes de las validaciones de saldos (spec 071) legibles para el asesor.
--
-- `balances.js::traducirErrorDeSaldo` pasa el texto del `RAISE EXCEPTION` tal cual a la pantalla, y estos llevaban
-- el `id` global de la venta, del préstamo o del ingreso («La venta 144 supera su total…») y cifras sin formato
-- («1478500.00»). El `id` global revela cuántas filas tienen las demás agencias y no es el número que ve la agencia.
-- Aquí solo cambian los textos: las condiciones, los SQLSTATE (`SA400`/`SA409`) y la firma de cada función son los
-- de su última versión (`20261212120000_saldos_prestamos` y, para los préstamos, `20261215120000_prestamo_ta`).

-- ───────────────────────── app_pesos ─────────────────────────
-- «$1.478.500» o «$1.478.500,50»: el formato de `formatPesos` en el frontend, sin depender de `lc_numeric`.
CREATE FUNCTION app_pesos(p_valor NUMERIC) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE WHEN p_valor < 0 THEN '-' ELSE '' END || '$'
    || replace(to_char(trunc(abs(ROUND(p_valor, 2))), 'FM999,999,999,999,990'), ',', '.')
    || CASE WHEN abs(ROUND(p_valor, 2)) = trunc(abs(ROUND(p_valor, 2))) THEN ''
            ELSE ',' || lpad((((abs(ROUND(p_valor, 2)) - trunc(abs(ROUND(p_valor, 2)))) * 100)::int)::text, 2, '0') END
$$;

-- ───────────────────────── app_validar_tope_venta ─────────────────────────
CREATE OR REPLACE FUNCTION app_validar_tope_venta(p_venta INTEGER) RETURNS boolean
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  s RECORD;
BEGIN
  SELECT * INTO s FROM app_saldos_venta(p_venta);
  IF s.total IS NULL THEN
    RAISE EXCEPTION 'La venta no existe' USING ERRCODE = 'SA400';
  END IF;
  IF s.aplicado + s.sin_aplicar + s.prestado_pendiente > s.total THEN
    RAISE EXCEPTION 'Supera el total de la venta (%): quedaría con % aplicado, % sin aplicar y % prestado sin reponer',
      app_pesos(s.total), app_pesos(s.aplicado), app_pesos(s.sin_aplicar), app_pesos(s.prestado_pendiente)
      USING ERRCODE = 'SA400';
  END IF;
  RETURN true;
END;
$$;

-- ───────────────────────── app_validar_prestamo ─────────────────────────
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
    RAISE EXCEPTION 'La venta de origen no existe' USING ERRCODE = 'SA400';
  END IF;
  IF sd.total IS NULL THEN
    RAISE EXCEPTION 'La venta de destino no existe' USING ERRCODE = 'SA400';
  END IF;
  ta_destino := app_ta_disponible_venta(p_destino);
  IF ta_destino > 0 THEN
    RAISE EXCEPTION 'La venta de destino todavía tiene % de T.A disponible para prestar: préstale primero de su T.A',
      app_pesos(ta_destino) USING ERRCODE = 'SA400';
  END IF;
  IF p_monto > so.sin_aplicar THEN
    RAISE EXCEPTION 'El préstamo (%) supera lo sin aplicar de la venta de origen (%)', app_pesos(p_monto), app_pesos(so.sin_aplicar)
      USING ERRCODE = 'SA400';
  END IF;
  IF sd.pendiente = 0 THEN
    RAISE EXCEPTION 'A la venta de destino no le falta nada por pagar' USING ERRCODE = 'SA400';
  END IF;
  IF p_monto > sd.pendiente THEN
    RAISE EXCEPTION 'El préstamo (%) supera lo que le falta a la venta de destino (%)', app_pesos(p_monto), app_pesos(sd.pendiente)
      USING ERRCODE = 'SA400';
  END IF;
  RETURN true;
END;
$$;

-- ───────────────────────── app_validar_prestamo_ta ─────────────────────────
CREATE OR REPLACE FUNCTION app_validar_prestamo_ta(p_venta INTEGER, p_monto NUMERIC) RETURNS boolean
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
    RAISE EXCEPTION 'La venta no existe' USING ERRCODE = 'SA400';
  END IF;
  disponible := app_ta_disponible_venta(p_venta);
  IF p_monto > disponible THEN
    RAISE EXCEPTION 'El préstamo (%) supera la T.A disponible para prestar de la venta (%)', app_pesos(p_monto), app_pesos(disponible)
      USING ERRCODE = 'SA400';
  END IF;
  IF s.pendiente = 0 THEN
    RAISE EXCEPTION 'A la venta no le falta nada por pagar' USING ERRCODE = 'SA400';
  END IF;
  IF p_monto > s.pendiente THEN
    RAISE EXCEPTION 'El préstamo (%) supera lo que le falta a la venta (%)', app_pesos(p_monto), app_pesos(s.pendiente)
      USING ERRCODE = 'SA400';
  END IF;
  RETURN true;
END;
$$;

-- ───────────────────────── app_validar_devolucion ─────────────────────────
CREATE OR REPLACE FUNCTION app_validar_devolucion(p_prestamo INTEGER, p_monto NUMERIC) RETURNS boolean
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  l RECORD;
  devuelto NUMERIC;
  pendiente NUMERIC;
BEGIN
  IF p_monto IS NULL OR p_monto <= 0 THEN
    RAISE EXCEPTION 'El monto de la devolución debe ser mayor que cero' USING ERRCODE = 'SA400';
  END IF;
  SELECT * INTO l FROM balance_loans WHERE id = p_prestamo;
  IF l.id IS NULL THEN
    RAISE EXCEPTION 'El préstamo no existe' USING ERRCODE = 'SA400';
  END IF;
  IF l.estado <> 'vigente' THEN
    RAISE EXCEPTION 'El préstamo ya no está vigente' USING ERRCODE = 'SA409';
  END IF;
  SELECT COALESCE(SUM(monto), 0) INTO devuelto FROM cash_receipts
  WHERE prestamo_id = p_prestamo AND tipo IN ('devolucion_prestamo', 'traslado_saldo') AND estado = 'vigente';
  pendiente := ROUND((l.monto - devuelto)::numeric, 2);
  IF p_monto > pendiente THEN
    RAISE EXCEPTION 'La devolución (%) supera lo pendiente del préstamo (%)', app_pesos(p_monto), app_pesos(pendiente)
      USING ERRCODE = 'SA400';
  END IF;
  RETURN true;
END;
$$;

-- ───────────────────────── app_validar_traslado_saldo ─────────────────────────
CREATE OR REPLACE FUNCTION app_validar_traslado_saldo(p_venta_fuente INTEGER, p_monto NUMERIC) RETURNS boolean
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  s RECORD;
BEGIN
  IF p_monto IS NULL OR p_monto <= 0 THEN
    RAISE EXCEPTION 'El monto a trasladar debe ser mayor que cero' USING ERRCODE = 'SA400';
  END IF;
  SELECT * INTO s FROM app_saldos_venta(p_venta_fuente);
  IF s.total IS NULL THEN
    RAISE EXCEPTION 'La venta no existe' USING ERRCODE = 'SA400';
  END IF;
  IF p_monto > s.sin_aplicar THEN
    RAISE EXCEPTION 'El traslado (%) supera lo sin aplicar de la venta que lo da (%)', app_pesos(p_monto), app_pesos(s.sin_aplicar)
      USING ERRCODE = 'SA400';
  END IF;
  RETURN true;
END;
$$;

-- ───────────────────────── app_validar_anulacion_ingreso ─────────────────────────
CREATE OR REPLACE FUNCTION app_validar_anulacion_ingreso(p_ingreso TEXT) RETURNS boolean
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  r RECORD;
  usado INTEGER;
  s RECORD;
BEGIN
  SELECT * INTO r FROM cash_receipts WHERE id = p_ingreso;
  IF r.id IS NULL THEN
    RAISE EXCEPTION 'El ingreso no existe' USING ERRCODE = 'SA400';
  END IF;
  IF r.estado <> 'vigente' THEN
    RAISE EXCEPTION 'El ingreso ya no está vigente' USING ERRCODE = 'SA409';
  END IF;
  SELECT COUNT(*) INTO usado FROM pagos_venta WHERE ingreso_id = p_ingreso AND estado = 'vigente';
  IF usado > 0 THEN
    RAISE EXCEPTION 'El ingreso ya tiene abonos aplicados: revierte primero esos abonos' USING ERRCODE = 'SA409';
  END IF;
  SELECT * INTO s FROM app_saldos_venta(r.venta_id);
  IF ROUND((s.sin_aplicar - r.monto)::numeric, 2) < 0 THEN
    RAISE EXCEPTION 'Anular este ingreso (%) dejaría en negativo lo sin aplicar de su venta (%)', app_pesos(r.monto), app_pesos(s.sin_aplicar)
      USING ERRCODE = 'SA409';
  END IF;
  RETURN true;
END;
$$;

-- `CREATE OR REPLACE` conserva los permisos de las demás; la función nueva necesita los suyos.
GRANT EXECUTE ON FUNCTION app_pesos(NUMERIC) TO app_nexus;
REVOKE ALL ON FUNCTION app_pesos(NUMERIC) FROM PUBLIC, anon, authenticated;
