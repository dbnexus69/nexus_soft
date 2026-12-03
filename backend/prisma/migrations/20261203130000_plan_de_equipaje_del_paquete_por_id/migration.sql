-- El plan de equipaje del vuelo de un paquete pasa de texto ("Avianca - Classic") a una referencia a
-- `politicas_equipaje`. Con texto, borrar o renombrar el plan dejaba al paquete con un nombre que ya no
-- existía, y el bloqueo de borrado no lo contaba. `ON DELETE RESTRICT`: el plan es compartido y quien lo
-- borra solo ve los paquetes de su agencia, así que es la base la que impide borrar el de otra.
--
-- `plan_equipaje` (el texto) se conserva sin usarse, como `tarifa_adulto`: un texto que no corresponde a
-- ningún plan queda sin referencia, y la columna guarda lo que decía.

-- Sin RLS para la conversión: si el rol no pudiera saltársela, falla en vez de convertir cero filas.
SET row_security = off;

ALTER TABLE "paquete_vuelo" ADD COLUMN "plan_equipaje_id" INTEGER;

-- Solo los textos que nombran un único plan: con dos aerolíneas del mismo nombre no se adivina.
UPDATE "paquete_vuelo" pv
   SET "plan_equipaje_id" = planes.id
  FROM (
    SELECT lower(a.nombre || ' - ' || pe.tipo_tarifa) AS texto, min(pe.id) AS id
      FROM "politicas_equipaje" pe
      JOIN "aerolineas" a ON a.id = pe.aerolinea_id
     GROUP BY 1
    HAVING count(*) = 1
  ) planes
 WHERE planes.texto = lower(btrim(pv."plan_equipaje"))
   AND pv."tipo_transporte" IS DISTINCT FROM 'Terrestre';

ALTER TABLE "paquete_vuelo" ADD CONSTRAINT "paquete_vuelo_plan_equipaje_id_fkey"
  FOREIGN KEY ("plan_equipaje_id") REFERENCES "politicas_equipaje"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "paquete_vuelo_plan_equipaje_id_idx" ON "paquete_vuelo"("plan_equipaje_id");

RESET row_security;
