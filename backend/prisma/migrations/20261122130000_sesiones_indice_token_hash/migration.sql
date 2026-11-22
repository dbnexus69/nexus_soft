-- Índice para buscar una sesión por su token.
--
-- `middleware/auth.js` busca la sesión con `WHERE usuario_id = … AND token_hash = …` en cada fallo de su caché
-- (cada 5 minutos por usuario activo), y el único índice de `sesiones` era `sesiones_empresa_id_idx`: la consulta
-- recorría todas las sesiones de la agencia, una lista que además solo crecía porque las vencidas no se borraban
-- (ahora `auth.service.js::login` borra las del usuario que entra). `logout` y salir de una suplantación borran
-- también por `token_hash`. El hash es único en la práctica (SHA-256 de un JWT con `jwtid` aleatorio), así que
-- basta con esta columna; `usuario_id` sigue en el `WHERE` como comprobación, no como clave de búsqueda.
--
-- Sin `GRANT`: un índice no lo necesita.

CREATE INDEX IF NOT EXISTS "sesiones_token_hash_idx" ON "sesiones"("token_hash");
