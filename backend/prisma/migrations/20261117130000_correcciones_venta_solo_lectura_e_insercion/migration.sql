-- El historial de correcciones no se reescribe ni se borra (spec 045).
--
-- `20261117120000_correcciones_venta` solo concede `SELECT, INSERT` a `app_nexus`, pero en la base
-- local los privilegios por defecto (`docker/postgres/init/01-roles.sql`) ya le dan `UPDATE` y
-- `DELETE` en toda tabla nueva, y un GRANT no los quita. Se retiran de forma explícita, para que la
-- regla valga igual en local y en producción (donde, sin esos privilegios por defecto, no hace nada).

REVOKE UPDATE, DELETE, TRUNCATE ON "correcciones_venta" FROM app_nexus;
