-- Préstamos vigentes que una venta RECIBIÓ (destino), con lo que su cliente todavía tiene pendiente
-- de reponer en cada uno (spec 071): espejo de `prestamosOrigen.sql`, pero del otro lado. Es donde el
-- estado `prestamo` de la venta vive (`recibido_prestamo_pendiente` en `app_saldos_venta`), así que
-- «Devolver»/«Revertir» se ofrecen aquí, no en la venta que prestó: es la que muestra la deuda.
-- Un préstamo de la T.A (`origen = 'ta'`) no tiene venta de origen: sus columnas de origen llegan nulas.
-- También lista el ya repuesto del todo si le queda una devolución vigente, con la más reciente (la única que se
-- puede revertir, mismo orden que `app_es_devolucion_mas_reciente`): sin eso, deshacer una reposición —también la
-- que hace un cobro solo, spec 073— no tenía dónde ofrecerse. Quien solo quiera lo pendiente filtra `pendiente > 0`.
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
    ), 0) AS pendiente,
    ult.id AS ultima_devolucion_id,
    ult.monto AS ultima_devolucion_monto,
    ult.creado_at AS ultima_devolucion_at
  FROM balance_loans bl
  LEFT JOIN LATERAL (
    SELECT cr.id, cr.monto, cr.creado_at FROM cash_receipts cr
    WHERE cr.prestamo_id = bl.id AND cr.tipo IN ('devolucion_prestamo', 'traslado_saldo') AND cr.estado = 'vigente'
    ORDER BY cr.creado_at DESC, cr.id DESC
    LIMIT 1
  ) ult ON true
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
  pendiente::float AS "pendiente",
  ultima_devolucion_id AS "ultimaDevolucionId",
  ultima_devolucion_monto::float AS "ultimaDevolucionMonto",
  ultima_devolucion_at AS "ultimaDevolucionAt"
FROM prestamos
WHERE pendiente > 0 OR ultima_devolucion_id IS NOT NULL
ORDER BY id ASC;
