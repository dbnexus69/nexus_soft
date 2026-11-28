-- `paquetes.origen` ('own' / 'supplier'): de dónde sale un paquete del catálogo (spec 060).
--
-- La creaba `20261125120000_paquetes_por_proveedor` (feat-bayrol), que el merge con feat-dario (8821b1c, 2026-11-28)
-- retiró. `20261126120000_paquetes_por_proveedor` la da por existente y le pone un CHECK, así que en una base nueva
-- `prisma migrate deploy` se detenía con «column "origen" does not exist». Esta migración va antes por nombre y la
-- crea.
--
-- Idempotente: en una base que ya la tiene (porque aplicó la migración retirada) no hace nada.

ALTER TABLE "paquetes" ADD COLUMN IF NOT EXISTS "origen" TEXT NOT NULL DEFAULT 'own';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'paquetes_origen_check' AND conrelid = '"paquetes"'::regclass
  ) THEN
    ALTER TABLE "paquetes" ADD CONSTRAINT "paquetes_origen_check" CHECK ("origen" IN ('own', 'supplier'));
  END IF;
END $$;
