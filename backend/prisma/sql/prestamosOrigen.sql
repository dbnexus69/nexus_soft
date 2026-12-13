-- Préstamos vigentes que una venta prestó (origen), con lo que le queda pendiente por reponer en
-- cada uno (spec 071): lo que `SaleBalancePanel` necesita para ofrecer «Devolver»/«Revertir» sobre
-- un préstamo que no se creó en la visita actual del navegador (antes solo vivía en memoria de
-- React, se perdía al cerrar el panel o recargar la página).
--
-- `pendiente` replica, por préstamo en vez de por venta, la resta `prestado_saliente - devuelto` de
-- `app_saldos_venta` (migración `20261212120000_saldos_prestamos`): lo prestado menos sus
-- devoluciones vigentes. Solo se devuelven los préstamos con algo todavía pendiente.
WITH prestamos AS (
  SELECT
    bl.id,
    bl.venta_destino_id,
    vd.numero AS venta_destino_numero,
    vd.cliente_id,
    (p.nombres || ' ' || p.apellidos) AS cliente_name,
    bl.monto,
    bl.monto - COALESCE((
      SELECT SUM(cr.monto) FROM cash_receipts cr
      WHERE cr.prestamo_id = bl.id AND cr.tipo IN ('devolucion_prestamo', 'traslado_saldo') AND cr.estado = 'vigente'
    ), 0) AS pendiente
  FROM balance_loans bl
  JOIN ventas vd ON vd.id = bl.venta_destino_id
  JOIN clientes c ON c.id = vd.cliente_id
  JOIN personas p ON p.id = c.persona_id
  WHERE bl.venta_origen_id = $1::int AND bl.estado = 'vigente'
)
SELECT
  id AS "id",
  venta_destino_id AS "ventaDestinoId",
  venta_destino_numero AS "ventaDestinoNumero",
  cliente_id AS "clienteId",
  cliente_name AS "clienteName",
  monto::float AS "monto",
  pendiente::float AS "pendiente"
FROM prestamos
WHERE pendiente > 0
ORDER BY id ASC;
