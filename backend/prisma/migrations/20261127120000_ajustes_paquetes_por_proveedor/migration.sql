-- Spec 060, ajustes tras probarlo en pantalla (2026-11-27). Sin datos que mover: todavía no hay ningún
-- paquete "supplier" real.
--
-- 1. El documento de un paquete "Por proveedor" pasa a ser opcional (antes era obligatorio). Se puede
--    crear el paquete primero y subir el documento después.
-- 2. El bloque financiero de un paquete "Por proveedor" pasa a ser el mismo de una línea de venta real
--    (costo del proveedor, ganancia, si lleva IVA) en vez de la tarifa por persona que usa uno "Propio".

ALTER TABLE "paquetes" DROP CONSTRAINT "paquetes_origen_documento_check";
ALTER TABLE "paquetes" ADD CONSTRAINT "paquetes_origen_documento_check"
  CHECK ("origen" = 'supplier' OR "documento_proveedor_id" IS NULL);

ALTER TABLE "paquete_tarifas" ADD COLUMN "costo_proveedor" DOUBLE PRECISION,
  ADD COLUMN "ta" DOUBLE PRECISION,
  ADD COLUMN "incluye_iva" BOOLEAN NOT NULL DEFAULT true;
