-- Paquetes armados desde un documento de proveedor (spec 060). Puramente aditiva.
--
-- 1. `documentos_proveedor`: la cotización o el tarifario que manda un proveedor, guardado en el bucket
--    `adjuntos` y reutilizable por varios paquetes. No se edita ni se reemplaza; el borrado es lógico.
-- 2. `paquetes.origen` (`own`/`supplier`, los mismos valores que `prod_planes.tipo_paquete`) y
--    `paquetes.documento_proveedor_id`: un paquete por proveedor siempre tiene documento y uno propio nunca.
-- 3. `prod_planes.documento_proveedor_id`: la copia del documento que tenía el paquete al venderse.
-- 4. `vouchers_venta.incluyo_documentos`: si el correo del voucher llevó también esos documentos.
--
-- Como el resto de tablas de inquilino: `empresa_id` por defecto sin respaldo a otra agencia (spec 001, T4),
-- claves ajenas con la empresa dentro (las comprobaciones de clave ajena se saltan la RLS), RLS forzada,
-- número visible por agencia con `app_asignar_numero()` y permisos solo para `app_nexus`.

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

-- Con la empresa dentro: ni el proveedor ni quien sube pueden ser de otra agencia. Con `creado_por_id` nulo la
-- compuesta no se comprueba (MATCH SIMPLE), que es lo que se quiere.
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

-- ── Origen del paquete del catálogo ─────────────────────────────────────────────────────────────────────
-- Los paquetes que ya existen son todos propios: el default los deja en `own` sin documento.
ALTER TABLE "paquetes" ADD COLUMN "origen" TEXT NOT NULL DEFAULT 'own',
  ADD COLUMN "documento_proveedor_id" INTEGER;

ALTER TABLE "paquetes" ADD CONSTRAINT "paquetes_origen_check" CHECK ("origen" IN ('own', 'supplier'));
ALTER TABLE "paquetes" ADD CONSTRAINT "paquetes_origen_documento_check"
  CHECK (("origen" = 'supplier') = ("documento_proveedor_id" IS NOT NULL));

CREATE INDEX "paquetes_documento_proveedor_id_idx" ON "paquetes"("documento_proveedor_id");

ALTER TABLE "paquetes" ADD CONSTRAINT "paquetes_documento_proveedor_id_fkey"
  FOREIGN KEY ("documento_proveedor_id") REFERENCES "documentos_proveedor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "paquetes" ADD CONSTRAINT "paquetes_documento_proveedor_id_empresa_fkey"
  FOREIGN KEY ("documento_proveedor_id", "empresa_id") REFERENCES "documentos_proveedor" ("id", "empresa_id")
  ON UPDATE CASCADE ON DELETE RESTRICT;

-- ── Documento de la línea de venta ──────────────────────────────────────────────────────────────────────
ALTER TABLE "prod_planes" ADD COLUMN "documento_proveedor_id" INTEGER;

CREATE INDEX "prod_planes_documento_proveedor_id_idx" ON "prod_planes"("documento_proveedor_id");

ALTER TABLE "prod_planes" ADD CONSTRAINT "prod_planes_documento_proveedor_id_fkey"
  FOREIGN KEY ("documento_proveedor_id") REFERENCES "documentos_proveedor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prod_planes" ADD CONSTRAINT "prod_planes_documento_proveedor_id_empresa_fkey"
  FOREIGN KEY ("documento_proveedor_id", "empresa_id") REFERENCES "documentos_proveedor" ("id", "empresa_id")
  ON UPDATE CASCADE ON DELETE RESTRICT;

-- ── Constancia del envío ────────────────────────────────────────────────────────────────────────────────
ALTER TABLE "vouchers_venta" ADD COLUMN "incluyo_documentos" BOOLEAN NOT NULL DEFAULT false;
