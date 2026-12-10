-- Los catálogos compartidos (aerolíneas, aeropuertos, equipaje y tipos de documento) los puede ampliar cualquier
-- agencia: lo que crea una lo ven todas. Editar y borrar siguen siendo solo del superadministrador, porque cambiarían
-- datos que usan las demás agencias. La API exige además el permiso `config.edit`.

DROP POLICY catalogo_insertar ON "aerolineas";
CREATE POLICY catalogo_insertar ON "aerolineas" FOR INSERT WITH CHECK (true);

DROP POLICY catalogo_insertar ON "aeropuertos";
CREATE POLICY catalogo_insertar ON "aeropuertos" FOR INSERT WITH CHECK (true);

DROP POLICY catalogo_insertar ON "politicas_equipaje";
CREATE POLICY catalogo_insertar ON "politicas_equipaje" FOR INSERT WITH CHECK (true);

DROP POLICY catalogo_insertar ON "tipos_documento";
CREATE POLICY catalogo_insertar ON "tipos_documento" FOR INSERT WITH CHECK (true);
