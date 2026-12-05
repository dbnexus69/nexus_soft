-- Borradores de venta en el servidor (spec 068). Puramente aditiva: no toca `ventas` ni `SaleStatus`.
--
-- Un borrador no es una venta: guarda el formulario del asistente tal cual (JSONB, todos los campos
-- opcionales) y la fila de `ventas` nace solo al completarlo, por `POST /sales` con `draftId`. Por eso no
-- lleva `numero` (un borrador descartado no deja hueco en la numeración), ni disparador, ni `deleted_at`:
-- descartar es un borrado real.
--
-- Nombres en inglés por decisión del usuario (spec 068). Única excepción: `empresa_id`, la columna de
-- tenencia, que sigue la convención de todas las tablas (default, RLS, FK compuestas) y por la que la
-- desmontura de las pruebas (`tests/montaje.js`) encuentra las tablas de cada agencia.

CREATE TABLE "sale_drafts" (
    "id" SERIAL NOT NULL,
    -- Su dueño: solo él lo ve y lo completa. Nunca nulo, así que no se guardan borradores suplantando.
    "user_id" INTEGER NOT NULL,
    "data" JSONB NOT NULL,
    -- Resumen para el listado, calculado al guardar (`services/saleDrafts/summary.js`): leer el JSON entero de
    -- cada borrador solo para enseñar tres datos sería mover megas por nada.
    "client_name" TEXT,
    "total" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "services_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "empresa_id" INTEGER NOT NULL DEFAULT NULLIF(current_setting('app.empresa_id', true), '')::integer,

    CONSTRAINT "sale_drafts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "sale_drafts_empresa_id_user_id_updated_at_idx" ON "sale_drafts"("empresa_id", "user_id", "updated_at" DESC);
CREATE UNIQUE INDEX "sale_drafts_id_empresa_id_key" ON "sale_drafts"("id", "empresa_id");

ALTER TABLE "sale_drafts" ADD CONSTRAINT "sale_drafts_empresa_id_fkey"
  FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- En cascada: borrar una cuenta (users.service) no puede quedar bloqueado por sus ventas a medias, ni
-- dejarlas huérfanas sin nadie que pueda verlas.
ALTER TABLE "sale_drafts" ADD CONSTRAINT "sale_drafts_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- Con la empresa dentro: el dueño no puede ser de otra agencia (las claves ajenas se saltan la RLS).
ALTER TABLE "sale_drafts" ADD CONSTRAINT "sale_drafts_user_id_empresa_fkey"
  FOREIGN KEY ("user_id", "empresa_id") REFERENCES "usuarios" ("id", "empresa_id")
  ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE "sale_drafts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sale_drafts" FORCE ROW LEVEL SECURITY;
CREATE POLICY empresa_aislada ON "sale_drafts"
  USING (empresa_id = app_empresa_actual()) WITH CHECK (empresa_id = app_empresa_actual());

-- Con DELETE: sin número que conservar, descartar un borrador es borrarlo.
REVOKE ALL ON "sale_drafts" FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON "sale_drafts" TO app_nexus;
GRANT USAGE, SELECT ON SEQUENCE "sale_drafts_id_seq" TO app_nexus;
