-- Spec 067: si cada pieza de una política de equipaje va incluida, con costo o no incluida, en su propia
-- columna. Antes iba escrito a mano dentro del texto («Incluido 10 kg»), cada uno a su manera.
--
-- Las filas existentes quedan sin estado (NULL): no se deduce del texto, porque en un catálogo común a
-- todas las agencias adivinar podría guardar datos falsos. El superadministrador lo completa al editarlas.
-- Las políticas de fila de `politicas_equipaje` (spec 039) cubren la tabla entera: no cambian.
CREATE TYPE "BaggageAllowance" AS ENUM ('included', 'extra_cost', 'not_included');

ALTER TABLE "politicas_equipaje"
  ADD COLUMN "estado_articulo_personal" "BaggageAllowance",
  ADD COLUMN "estado_equipaje_mano" "BaggageAllowance",
  ADD COLUMN "estado_equipaje_bodega" "BaggageAllowance";
