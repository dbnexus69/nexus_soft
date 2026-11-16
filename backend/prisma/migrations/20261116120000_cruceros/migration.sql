-- Cruceros, 16ª categoría de producto (spec 042). Un camarote por línea, con sus pasajeros
-- (como un tiquete es un vuelo con los suyos); el itinerario es JSON, no una tabla aparte.
--
-- El valor nuevo del enum nunca se usa dentro de esta misma migración (prod_cruceros no tiene
-- ninguna columna de ese tipo), así que agregarlo y crear la tabla en el mismo archivo es seguro.

ALTER TYPE "ProductCategory" ADD VALUE 'cruise';

CREATE TABLE "prod_cruceros" (
    "id" TEXT NOT NULL,
    "detalle_venta_id" TEXT NOT NULL,
    "naviera" TEXT,
    "nombre_barco" TEXT,
    "numero_reserva" TEXT,
    "categoria_camarote" TEXT,
    "numero_camarote" TEXT,
    "noches" INTEGER,
    "itinerario" JSONB,
    "plan_comidas" TEXT,
    "incluye_propinas" BOOLEAN DEFAULT false,
    "adultos_count" INTEGER DEFAULT 1,
    "menores_count" INTEGER DEFAULT 0,
    "telefono_contacto" TEXT,
    "observaciones" TEXT,
    "empresa_id" INTEGER NOT NULL DEFAULT NULLIF(current_setting('app.empresa_id', true), '')::integer,

    CONSTRAINT "prod_cruceros_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "prod_cruceros_detalle_venta_id_key" ON "prod_cruceros"("detalle_venta_id");
CREATE INDEX "prod_cruceros_empresa_id_idx" ON "prod_cruceros"("empresa_id");

ALTER TABLE "prod_cruceros" ADD CONSTRAINT "prod_cruceros_detalle_venta_id_fkey"
  FOREIGN KEY ("detalle_venta_id") REFERENCES "detalle_venta"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "prod_cruceros" ADD CONSTRAINT "prod_cruceros_empresa_id_fkey"
  FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Clave ajena compuesta con la empresa dentro (patrón de `20260912223500_integridad_entre_empresas`):
-- las comprobaciones de clave ajena se saltan la RLS, y sin esto un crucero podría colgar del
-- `detalle_venta` de otra agencia.
ALTER TABLE "prod_cruceros" ADD CONSTRAINT "prod_cruceros_detalle_venta_id_empresa_fkey"
  FOREIGN KEY ("detalle_venta_id", "empresa_id") REFERENCES "detalle_venta" ("id", "empresa_id")
  ON UPDATE CASCADE ON DELETE RESTRICT;

-- Aislamiento por agencia, igual que las demás tablas de producto.
ALTER TABLE "prod_cruceros" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "prod_cruceros" FORCE ROW LEVEL SECURITY;
CREATE POLICY empresa_aislada ON "prod_cruceros"
  USING (empresa_id = app_empresa_actual()) WITH CHECK (empresa_id = app_empresa_actual());

-- Solo la aplicación; nada para `anon` ni `authenticated` (20260924010000).
REVOKE ALL ON "prod_cruceros" FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON "prod_cruceros" TO app_nexus;
