-- Spec 076 (D6): la salida y la llegada de un tramo son opcionales. Hasta ahora eran obligatorias y, sin fecha,
-- se guardaba la hora del momento de guardar (y una hora más para la llegada): una fecha inventada que el
-- calendario de vuelos y el voucher mostraban como real. Los tramos ya guardados conservan lo que tienen.
ALTER TABLE "tramos_vuelo" ALTER COLUMN "salida" DROP NOT NULL;
ALTER TABLE "tramos_vuelo" ALTER COLUMN "llegada" DROP NOT NULL;

-- Sin fechas no se puede deducir qué tramos de un ida y vuelta son de ida y cuáles de regreso (se deducía por
-- el mayor hueco entre fechas): el sentido se guarda al escribir el tramo. Vacío en los tramos de antes, que
-- se siguen deduciendo por fechas.
ALTER TABLE "tramos_vuelo" ADD COLUMN "sentido" TEXT;
ALTER TABLE "tramos_vuelo" ADD CONSTRAINT "tramos_vuelo_sentido_check" CHECK ("sentido" IN ('ida', 'regreso'));
