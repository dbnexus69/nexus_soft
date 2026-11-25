-- Spec 063: un solo campo de vouchers. Se retira el documento del proveedor del catálogo (spec 060): lo que entrega
-- el proveedor es el voucher con la tarifa de la reserva, y vive en `vouchers_linea` (spec 061). Se conservan
-- `paquetes.origen` y `prod_planes.tipo_paquete`, que deciden el formulario. Ninguna de las migraciones de la
-- spec 060 llegó a producción, así que no hay datos reales que conservar.

-- ── Paquete del catálogo ────────────────────────────────────────────────────────────────────────────────
ALTER TABLE "paquetes" DROP CONSTRAINT "paquetes_origen_documento_check";
ALTER TABLE "paquetes" DROP CONSTRAINT "paquetes_documento_proveedor_id_fkey";
ALTER TABLE "paquetes" DROP CONSTRAINT "paquetes_documento_proveedor_id_empresa_fkey";
DROP INDEX "paquetes_documento_proveedor_id_idx";
ALTER TABLE "paquetes" DROP COLUMN "documento_proveedor_id";

-- ── Línea de venta ──────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE "prod_planes" DROP CONSTRAINT "prod_planes_documento_proveedor_id_fkey";
ALTER TABLE "prod_planes" DROP CONSTRAINT "prod_planes_documento_proveedor_id_empresa_fkey";
DROP INDEX "prod_planes_documento_proveedor_id_idx";
ALTER TABLE "prod_planes" DROP COLUMN "documento_proveedor_id";

-- ── Constancia del envío ────────────────────────────────────────────────────────────────────────────────
ALTER TABLE "vouchers_venta" DROP COLUMN "incluyo_documentos";

-- ── La tabla ────────────────────────────────────────────────────────────────────────────────────────────
-- Arrastra su disparador de número, su política RLS, sus índices, su secuencia y sus GRANT.
-- `app_asignar_numero()` la comparten otras tablas y se queda.
DROP TABLE "documentos_proveedor";
