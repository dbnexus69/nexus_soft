-- El nombre de una aerolínea es único sin distinguir mayúsculas. Los tiquetes nombran su plan de equipaje
-- como "<aerolínea> - <tarifa>" (`productValidation.js`) y las ventas buscan la aerolínea por su nombre: con
-- dos aerolíneas que se llamaran igual, el plan o la aerolínea salían de cualquiera de las dos. Junto con
-- `politicas_equipaje_aerolinea_tarifa_key`, ese texto ya nombra un solo plan.
--
-- Índice de expresión: `schema.prisma` no lo puede declarar. Si ya hay nombres repetidos, la migración
-- falla y Postgres dice cuáles: hay que unirlos antes.
CREATE UNIQUE INDEX "aerolineas_nombre_key" ON "aerolineas" (lower("nombre"));
