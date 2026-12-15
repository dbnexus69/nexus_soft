-- Préstamos vigentes que una venta RECIBIÓ (destino), con lo que su cliente todavía tiene pendiente
-- de reponer en cada uno (spec 071): espejo de `prestamosOrigen.sql`, pero del otro lado. Es donde el
-- estado `prestamo` de la venta vive (`recibido_prestamo_pendiente` en `app_saldos_venta`), así que
-- «Devolver»/«Revertir» se ofrecen aquí, no en la venta que prestó: es la que muestra la deuda.
-- Un préstamo de la T.A (`origen = 'ta'`) no tiene venta de origen: sus columnas de origen llegan nulas.
WITH prestamos AS (
  SELECT
    bl.id,
    bl.origen,
    bl.venta_origen_id,
    vo.numero AS venta_origen_numero,
    (po.nombres || ' ' || po.apellidos) AS cliente_origen_name,
    bl.monto,
    bl.monto - COALESCE((
      SELECT SUM(cr.monto) FROM cash_receipts cr
      WHERE cr.prestamo_id = bl.id AND cr.tipo IN ('devolucion_prestamo', 'traslado_saldo') AND cr.estado = 'vigente'
    ), 0) AS pendiente
  FROM balance_loans bl
  LEFT JOIN ventas vo ON vo.id = bl.venta_origen_id
  LEFT JOIN clientes co ON co.id = vo.cliente_id
  LEFT JOIN personas po ON po.id = co.persona_id
  WHERE bl.venta_destino_id = $1::int AND bl.estado = 'vigente'
)
SELECT
  id AS "id",
  origen AS "origen",
  venta_origen_id AS "ventaOrigenId",
  venta_origen_numero AS "ventaOrigenNumero",
  cliente_origen_name AS "clienteOrigenName",
  monto::float AS "monto",
  pendiente::float AS "pendiente"
FROM prestamos
WHERE pendiente > 0
ORDER BY id ASC;
