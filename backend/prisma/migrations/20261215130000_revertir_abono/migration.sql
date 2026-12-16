-- Spec 074: corregir un abono ya aplicado. `pagos_venta` ya podía quedar `estado = 'revertido'`
-- (lo hace `balanceLoans.js::revertirPrestamo` cuando revierte un préstamo), pero nunca necesitó
-- su propia auditoría porque esa vivía en `balance_loans`. Revertir una aplicación normal
-- (financiada por un ingreso, no por un préstamo) es una acción propia, así que necesita las
-- mismas tres columnas que ya tienen `cash_receipts` y `balance_loans`.

ALTER TABLE "pagos_venta" ADD COLUMN "revertido_at" TIMESTAMP(3);
ALTER TABLE "pagos_venta" ADD COLUMN "revertido_por_id" INTEGER;
ALTER TABLE "pagos_venta" ADD COLUMN "motivo_reversion" TEXT;

-- `NOT VALID`: ya hay filas `revertido` de antes de esta spec (préstamos revertidos sin esta
-- auditoría, que no se puede inventar con datos reales) — rige para toda escritura nueva, sin
-- exigírselo a lo que ya existe.
ALTER TABLE "pagos_venta" ADD CONSTRAINT "pagos_venta_revertido_check" CHECK (
  ("estado" = 'revertido' AND "revertido_at" IS NOT NULL AND "revertido_por_id" IS NOT NULL AND "motivo_reversion" IS NOT NULL)
  OR ("estado" = 'vigente' AND "revertido_at" IS NULL AND "revertido_por_id" IS NULL AND "motivo_reversion" IS NULL)
) NOT VALID;
ALTER TABLE "pagos_venta" ADD CONSTRAINT "pagos_venta_motivo_reversion_check" CHECK (
  "motivo_reversion" IS NULL OR char_length(btrim("motivo_reversion")) BETWEEN 3 AND 255
);

ALTER TABLE "pagos_venta" ADD CONSTRAINT "pagos_venta_revertido_por_id_fkey"
  FOREIGN KEY ("revertido_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- `pagos_venta` ya concede SELECT/INSERT/UPDATE a app_nexus (migración 20261207120000): columnas
-- nuevas en una tabla ya concedida no necesitan GRANT aparte.
