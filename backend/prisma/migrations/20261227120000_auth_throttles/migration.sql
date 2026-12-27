-- Intentos de acceso por cuenta (spec 077). Aditiva.
--
-- No lleva `empresa_id`: se escribe antes de saber quién entra, así que la política no filtra por agencia y lo que
-- protege la tabla es que solo `app_nexus` tiene permisos.

CREATE TABLE "auth_throttles" (
    "account_hash" TEXT NOT NULL,
    "ip_hash" TEXT NOT NULL,
    "failures" INTEGER NOT NULL,
    "window_started_at" TIMESTAMPTZ(3) NOT NULL,
    "blocked_until" TIMESTAMPTZ(3),

    CONSTRAINT "auth_throttles_pkey" PRIMARY KEY ("account_hash", "ip_hash")
);

-- Para la limpieza de filas vencidas.
CREATE INDEX "auth_throttles_window_started_at_idx" ON "auth_throttles"("window_started_at");

ALTER TABLE "auth_throttles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "auth_throttles" FORCE ROW LEVEL SECURITY;
CREATE POLICY app_only ON "auth_throttles" FOR ALL TO app_nexus USING (true) WITH CHECK (true);

REVOKE ALL ON "auth_throttles" FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON "auth_throttles" TO app_nexus;
