-- El saldo disponible y el pendiente de recuperar de un cliente (spec 071), suma del sin aplicar
-- y del prestado pendiente de todas sus ventas (`app_saldos_cliente`).
--
-- @param {Int} $1:clienteId
-- `::float`: sin el cast, NUMERIC llega como texto (igual que `saldosVenta.sql`).
SELECT
  disponible::float AS "disponible",
  pendiente_recuperar::float AS "pendienteRecuperar"
FROM app_saldos_cliente($1::int);
