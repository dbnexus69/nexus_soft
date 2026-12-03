-- Un plan de equipaje que usa un tiquete ya no se borra: antes la clave ajena era `ON DELETE SET NULL`, y
-- el superadministrador, que solo ve los usos de su agencia (RLS), podía borrar un plan que usaban tiquetes
-- de otras, que se quedaban sin plan sin que nadie lo supiera. Igual que `paquete_vuelo.plan_equipaje_id`:
-- es la base la que lo impide, y `config.service.js::deleteItem` lo responde como 409 `IN_USE`.
ALTER TABLE "prod_tiqueteria" DROP CONSTRAINT "prod_tiqueteria_planEquipajeId_fkey",
  ADD CONSTRAINT "prod_tiqueteria_planEquipajeId_fkey"
  FOREIGN KEY ("planEquipajeId") REFERENCES "politicas_equipaje"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "tramos_vuelo" DROP CONSTRAINT "tramos_vuelo_plan_equipaje_id_fkey",
  ADD CONSTRAINT "tramos_vuelo_plan_equipaje_id_fkey"
  FOREIGN KEY ("plan_equipaje_id") REFERENCES "politicas_equipaje"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
