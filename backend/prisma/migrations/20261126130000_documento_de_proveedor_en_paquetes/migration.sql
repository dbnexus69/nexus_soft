-- Spec 065: el documento del proveedor vuelve al catálogo de Paquetes, con el diseño de `feat-dario` (su spec 060,
-- commit 03d53d3). Junta sus dos migraciones (`20261126120000_paquetes_por_proveedor` y
-- `20261127120000_ajustes_paquetes_por_proveedor`) en una sola, con el estado final: documento opcional y bloque
-- financiero de venta en `paquete_tarifas`. Va después de la 063, que había quitado `documentos_proveedor`; con sus
-- nombres originales la primera se ordenaba antes de la 063 y, en una base nueva, chocaba con la tabla que crea la
-- 060 de esta rama. Puramente aditiva; no toca `prod_planes` ni `vouchers_venta`.
--
-- Como el resto de tablas de inquilino: `empresa_id` por defecto sin respaldo a otra agencia (spec 001,
-- T4), claves ajenas con la empresa dentro (las comprobaciones de clave ajena se saltan la RLS), RLS
-- forzada, número visible por agencia con `app_asignar_numero()` y permisos solo para `app_nexus`.

-- ── Documentos de proveedor ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE "documentos_proveedor" (
    "id" SERIAL NOT NULL,
    "numero" INTEGER,
    "proveedor_id" INTEGER NOT NULL,
    "nombre" TEXT NOT NULL,
    -- `/uploads/<fichero>` del bucket `adjuntos`, como `detalle_venta.voucher_url` (spec 031).
    "archivo" TEXT NOT NULL,
    "nombre_original" TEXT NOT NULL,
    "tipo_mime" TEXT NOT NULL,
    "tamano_bytes" INTEGER NOT NULL,
    -- Nulo durante una suplantación: el id de quien suplanta es de otra agencia (.claude/rules/security.md).
    "creado_por_id" INTEGER,
    "creado_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deleted_at" TIMESTAMP(3),
    "empresa_id" INTEGER NOT NULL DEFAULT NULLIF(current_setting('app.empresa_id', true), '')::integer,

    CONSTRAINT "documentos_proveedor_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "documentos_proveedor_empresa_id_proveedor_id_idx" ON "documentos_proveedor"("empresa_id", "proveedor_id");
CREATE UNIQUE INDEX "documentos_proveedor_id_empresa_id_key" ON "documentos_proveedor"("id", "empresa_id");
CREATE UNIQUE INDEX "documentos_proveedor_empresa_id_numero_key" ON "documentos_proveedor"("empresa_id", "numero");

ALTER TABLE "documentos_proveedor" ADD CONSTRAINT "documentos_proveedor_empresa_id_fkey"
  FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "documentos_proveedor" ADD CONSTRAINT "documentos_proveedor_proveedor_id_fkey"
  FOREIGN KEY ("proveedor_id") REFERENCES "proveedores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "documentos_proveedor" ADD CONSTRAINT "documentos_proveedor_creado_por_id_fkey"
  FOREIGN KEY ("creado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Con la empresa dentro: ni el proveedor ni quien sube pueden ser de otra agencia. Con `creado_por_id`
-- nulo la compuesta no se comprueba (MATCH SIMPLE), que es lo que se quiere.
ALTER TABLE "documentos_proveedor" ADD CONSTRAINT "documentos_proveedor_proveedor_id_empresa_fkey"
  FOREIGN KEY ("proveedor_id", "empresa_id") REFERENCES "proveedores" ("id", "empresa_id")
  ON UPDATE CASCADE ON DELETE RESTRICT;
ALTER TABLE "documentos_proveedor" ADD CONSTRAINT "documentos_proveedor_creado_por_id_empresa_fkey"
  FOREIGN KEY ("creado_por_id", "empresa_id") REFERENCES "usuarios" ("id", "empresa_id")
  ON UPDATE CASCADE ON DELETE RESTRICT;

CREATE TRIGGER documentos_proveedor_numero BEFORE INSERT ON "documentos_proveedor"
  FOR EACH ROW EXECUTE FUNCTION app_asignar_numero();

ALTER TABLE "documentos_proveedor" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "documentos_proveedor" FORCE ROW LEVEL SECURITY;
CREATE POLICY empresa_aislada ON "documentos_proveedor"
  USING (empresa_id = app_empresa_actual()) WITH CHECK (empresa_id = app_empresa_actual());

-- Sin DELETE: el borrado es lógico (`deleted_at`), para no reutilizar números.
REVOKE ALL ON "documentos_proveedor" FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON "documentos_proveedor" TO app_nexus;
GRANT USAGE, SELECT ON SEQUENCE "documentos_proveedor_id_seq" TO app_nexus;

-- ── Documento del paquete "Por proveedor" ───────────────────────────────────────────────────────────────
-- `paquetes.origen` y su `CHECK` ('own'/'supplier') ya existen (spec 060 de esta rama, conservados por la 063);
-- solo falta el documento al que apunta un paquete `supplier`.
ALTER TABLE "paquetes" ADD COLUMN "documento_proveedor_id" INTEGER;

-- El documento es opcional en un paquete `supplier` (se puede subir después); uno `own` nunca lo tiene.
ALTER TABLE "paquetes" ADD CONSTRAINT "paquetes_origen_documento_check"
  CHECK ("origen" = 'supplier' OR "documento_proveedor_id" IS NULL);

CREATE INDEX "paquetes_documento_proveedor_id_idx" ON "paquetes"("documento_proveedor_id");

-- `ON DELETE RESTRICT`: no deja borrar un documento mientras algún paquete lo tenga asignado (spec 060 de `feat-dario`,
-- decisión 11) — sin necesidad de una comprobación aparte en el servicio.
ALTER TABLE "paquetes" ADD CONSTRAINT "paquetes_documento_proveedor_id_fkey"
  FOREIGN KEY ("documento_proveedor_id") REFERENCES "documentos_proveedor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "paquetes" ADD CONSTRAINT "paquetes_documento_proveedor_id_empresa_fkey"
  FOREIGN KEY ("documento_proveedor_id", "empresa_id") REFERENCES "documentos_proveedor" ("id", "empresa_id")
  ON UPDATE CASCADE ON DELETE RESTRICT;

-- ── Bloque financiero de un paquete "Por proveedor" ───────────────────────────────────
-- El mismo de una línea de venta (costo del proveedor, ganancia y si lleva IVA), en vez de la tarifa por persona
-- que usa uno "Propio".
ALTER TABLE "paquete_tarifas" ADD COLUMN "costo_proveedor" DOUBLE PRECISION,
  ADD COLUMN "ta" DOUBLE PRECISION,
  ADD COLUMN "incluye_iva" BOOLEAN NOT NULL DEFAULT true;
