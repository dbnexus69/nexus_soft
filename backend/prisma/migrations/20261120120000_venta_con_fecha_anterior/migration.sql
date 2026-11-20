-- Registrar una venta con fecha anterior (spec 047). Puramente aditiva.
--
-- `ventas.creado_at` pasa a ser la fecha de la venta, que quien tiene el permiso `sales.backdate` puede poner en
-- un día anterior al cargar ventas antiguas. Para no perder el momento real de la carga:
--   - `registrada_at`: cuándo se insertó de verdad. Las ventas existentes lo toman de `creado_at`.
--   - `fecha_ajustada_por_id`: quién le puso la fecha anterior; nulo en las de siempre y durante una suplantación
--     (el id de quien suplanta es de otra agencia, .claude/rules/security.md).
--
-- El UPDATE sube `version` de todas las ventas por el disparador `ventas_version`: un formulario de corrección
-- abierto mientras se aplica responderá 409 y habrá que recargarlo.

ALTER TABLE "ventas" ADD COLUMN "registrada_at" TIMESTAMP(3);
UPDATE "ventas" SET "registrada_at" = "creado_at";
ALTER TABLE "ventas" ALTER COLUMN "registrada_at" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "ventas" ALTER COLUMN "registrada_at" SET NOT NULL;

ALTER TABLE "ventas" ADD COLUMN "fecha_ajustada_por_id" INTEGER;
ALTER TABLE "ventas" ADD CONSTRAINT "ventas_fecha_ajustada_por_id_fkey"
  FOREIGN KEY ("fecha_ajustada_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- Con la empresa dentro: el usuario que ajustó la fecha es de la misma agencia que la venta.
ALTER TABLE "ventas" ADD CONSTRAINT "ventas_fecha_ajustada_por_id_empresa_fkey"
  FOREIGN KEY ("fecha_ajustada_por_id", "empresa_id") REFERENCES "usuarios" ("id", "empresa_id")
  ON UPDATE CASCADE ON DELETE RESTRICT;
