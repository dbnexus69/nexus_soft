-- Un plan de equipaje es único por aerolínea y tarifa, sin distinguir mayúsculas. Las ventas lo buscan
-- por el texto "<aerolínea> - <tarifa>" (`productValidation.js`) y, con dos iguales, se quedaban con
-- cualquiera. `config.service.js` lo comprueba antes para responder 422 con el campo; este índice lo
-- garantiza también ante dos altas simultáneas.
--
-- Es un índice de expresión: `schema.prisma` no lo puede declarar, igual que `usuarios_email_key`.
-- Si ya hay planes repetidos, la migración falla y Postgres dice cuáles: hay que unirlos antes.
CREATE UNIQUE INDEX "politicas_equipaje_aerolinea_tarifa_key"
  ON "politicas_equipaje" ("aerolinea_id", lower("tipo_tarifa"));
