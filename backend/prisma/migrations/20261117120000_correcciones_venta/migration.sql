-- Corregir los servicios de una venta (spec 045). Puramente aditiva.
--
-- 1. `ventas.version`: sube en TODO `UPDATE` de la venta (corrección, cabecera, pagos, revisión,
--    comisión, liquidación), por un disparador, así que ningún camino de escritura tiene que
--    acordarse de tocarla. Una corrección guardada con una versión que ya no es la actual es un 409:
--    la venta cambió mientras alguien la editaba.
-- 2. `correcciones_venta`: el historial de correcciones, una fila por guardado con sus cambios campo
--    por campo. Solo se inserta y se lee: el historial no se reescribe ni se borra.
--
-- Como el resto de tablas de inquilino: `empresa_id` por defecto sin respaldo a otra agencia
-- (spec 001, T4), claves ajenas con la empresa dentro (las comprobaciones de clave ajena se saltan
-- la RLS), RLS forzada y permisos solo para `app_nexus`.

ALTER TABLE "ventas" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;

CREATE FUNCTION app_subir_version_venta() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  -- Sobre la versión guardada, no sobre la que mande la sentencia: nadie la fija a mano.
  NEW.version := OLD.version + 1;
  RETURN NEW;
END;
$$;

CREATE TRIGGER ventas_version BEFORE UPDATE ON "ventas"
  FOR EACH ROW EXECUTE FUNCTION app_subir_version_venta();

CREATE TABLE "correcciones_venta" (
    "id" SERIAL NOT NULL,
    "venta_id" INTEGER NOT NULL,
    "detalle_venta_id" TEXT NOT NULL,
    -- Nulo durante una suplantación: el id de quien suplanta es de otra agencia (.claude/rules/security.md).
    "usuario_id" INTEGER,
    -- El nombre de quien corrigió en ese momento: se lee aunque el usuario cambie de nombre o sea nulo.
    "autor_nombre" TEXT NOT NULL,
    "categoria" "ProductCategory" NOT NULL,
    "estaba_revisada" BOOLEAN NOT NULL,
    -- `[{ campo, antes, despues }]`, con rutas del formulario (`legs.0.date`).
    "cambios" JSONB NOT NULL,
    "creado_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "empresa_id" INTEGER NOT NULL DEFAULT NULLIF(current_setting('app.empresa_id', true), '')::integer,

    CONSTRAINT "correcciones_venta_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "correcciones_venta_venta_id_idx" ON "correcciones_venta"("venta_id");
CREATE INDEX "correcciones_venta_empresa_id_idx" ON "correcciones_venta"("empresa_id");

ALTER TABLE "correcciones_venta" ADD CONSTRAINT "correcciones_venta_empresa_id_fkey"
  FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "correcciones_venta" ADD CONSTRAINT "correcciones_venta_venta_id_fkey"
  FOREIGN KEY ("venta_id") REFERENCES "ventas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "correcciones_venta" ADD CONSTRAINT "correcciones_venta_detalle_venta_id_fkey"
  FOREIGN KEY ("detalle_venta_id") REFERENCES "detalle_venta"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "correcciones_venta" ADD CONSTRAINT "correcciones_venta_usuario_id_fkey"
  FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Con la empresa dentro: ni la venta, ni la línea, ni el usuario pueden ser de otra agencia.
-- Con `usuario_id` nulo la compuesta no se comprueba (MATCH SIMPLE), que es lo que se quiere.
ALTER TABLE "correcciones_venta" ADD CONSTRAINT "correcciones_venta_venta_id_empresa_fkey"
  FOREIGN KEY ("venta_id", "empresa_id") REFERENCES "ventas" ("id", "empresa_id")
  ON UPDATE CASCADE ON DELETE RESTRICT;
ALTER TABLE "correcciones_venta" ADD CONSTRAINT "correcciones_venta_detalle_venta_id_empresa_fkey"
  FOREIGN KEY ("detalle_venta_id", "empresa_id") REFERENCES "detalle_venta" ("id", "empresa_id")
  ON UPDATE CASCADE ON DELETE RESTRICT;
ALTER TABLE "correcciones_venta" ADD CONSTRAINT "correcciones_venta_usuario_id_empresa_fkey"
  FOREIGN KEY ("usuario_id", "empresa_id") REFERENCES "usuarios" ("id", "empresa_id")
  ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE "correcciones_venta" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "correcciones_venta" FORCE ROW LEVEL SECURITY;
CREATE POLICY empresa_aislada ON "correcciones_venta"
  USING (empresa_id = app_empresa_actual()) WITH CHECK (empresa_id = app_empresa_actual());

-- Solo la aplicación, y solo leer e insertar: el historial no se reescribe ni se borra.
REVOKE ALL ON "correcciones_venta" FROM anon, authenticated;
GRANT SELECT, INSERT ON "correcciones_venta" TO app_nexus;
GRANT USAGE, SELECT ON SEQUENCE "correcciones_venta_id_seq" TO app_nexus;
