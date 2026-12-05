-- Spec 068: si un borrador ya cumple todo lo que exige una venta, para marcarlo «Listo para registrar» en la
-- pestaña Borradores y ofrecer registrarlo desde ahí. Lo calcula el asistente al guardar, con la misma validación
-- con la que deja finalizar una venta: es solo una indicación, porque `POST /sales` vuelve a validarlo todo.
-- Aditiva: los borradores ya guardados quedan como no listos hasta que se vuelvan a guardar.
ALTER TABLE "sale_drafts" ADD COLUMN "is_ready" BOOLEAN NOT NULL DEFAULT false;
