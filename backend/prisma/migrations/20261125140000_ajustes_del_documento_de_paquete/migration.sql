-- Spec 060, ajustes del usuario tras probarla (2026-11-25). Sin datos que mover.
--
-- 1. El documento de un paquete por proveedor pasa a ser opcional. La migración 20261125120000_paquetes_por_proveedor
--    lo exigía con `supplier` y lo prohibía con `own`; ahora solo se prohíbe en un paquete propio.
-- 2. Un documento de proveedor puede ser una cotización con las tarifas netas de la agencia o una muestra de lo que
--    incluye el paquete. Quien lo sube marca si se puede enviar al cliente; por defecto no, para no mandar tarifas
--    netas por descuido. Los que ya existían quedan sin marcar.

ALTER TABLE "paquetes" DROP CONSTRAINT "paquetes_origen_documento_check";
ALTER TABLE "paquetes" ADD CONSTRAINT "paquetes_origen_documento_check"
  CHECK ("origen" = 'supplier' OR "documento_proveedor_id" IS NULL);

ALTER TABLE "documentos_proveedor" ADD COLUMN "enviable_al_cliente" BOOLEAN NOT NULL DEFAULT false;
