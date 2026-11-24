-- Medios de pago de la agencia (docs/designs/medios-de-pago-de-la-agencia.md).
--
-- `tarjetas_agencia` deja de guardar solo tarjetas: cada fila es un medio del que sale el dinero de la agencia
-- (tarjeta, cuenta bancaria, caja de efectivo u otro) y lleva su tipo. Las ventas siguen apuntando a la misma
-- fila (`detalle_venta.tarjeta_proveedor_id`), así que ninguna pierde su dato. La tabla conserva su nombre.
--
-- Las liquidaciones de comisión guardan ahora el medio del que salió el pago (`medio_pago_id`);
-- `metodo_pago_id` se queda para las liquidaciones anteriores.
--
-- De `migrate diff` solo se toman el enum, las columnas, el índice y las claves ajenas. El diff trae además
-- `ALTER COLUMN "empresa_id" SET DEFAULT ... , 1)`, que reintroduciría el respaldo a la empresa 1 que la spec 001
-- (T4) quitó: no se aplica.
--
-- Sin `GRANT`: no se crea ninguna tabla, las columnas nuevas heredan los permisos de la suya y un tipo enum es
-- usable por `PUBLIC`.

CREATE TYPE "PaymentSourceType" AS ENUM ('credit_card', 'debit_card', 'bank_account', 'cash', 'other');

-- Sin valor por defecto: un medio nuevo tiene que declarar su tipo.
ALTER TABLE "tarjetas_agencia" ADD COLUMN "tipo" "PaymentSourceType";

-- Las tarjetas que ya existen reciben su tipo según el nombre de la forma de pago a la que están ligadas, en
-- minúsculas y sin tildes. El formulario de tarjeta pedía una forma de pago y ponía de ejemplo «Bancolombia
-- Principal»: una «tarjeta» ligada a Transferencia o Consignación es, en realidad, una cuenta.
UPDATE "tarjetas_agencia" t
SET "tipo" = CASE
  WHEN n.nombre LIKE '%debito%' THEN 'debit_card'
  WHEN n.nombre LIKE '%credito%' OR n.nombre LIKE '%tarjeta%' THEN 'credit_card'
  WHEN n.nombre = 'efectivo' THEN 'cash'
  WHEN n.nombre IN ('transferencia', 'consignacion', 'pse') THEN 'bank_account'
  ELSE 'other'
END::"PaymentSourceType"
FROM (
  SELECT t2.id, translate(lower(trim(mp.nombre)), 'áéíóú', 'aeiou') AS nombre
  FROM "tarjetas_agencia" t2
  LEFT JOIN "metodos_pago" mp ON mp.id = t2.metodo_pago_id
) n
WHERE n.id = t.id;

ALTER TABLE "tarjetas_agencia" ALTER COLUMN "tipo" SET NOT NULL;

ALTER TABLE "liquidaciones_comision" ADD COLUMN "medio_pago_id" INTEGER;

CREATE INDEX "liquidaciones_comision_medio_pago_id_idx" ON "liquidaciones_comision"("medio_pago_id");

ALTER TABLE "liquidaciones_comision" ADD CONSTRAINT "liquidaciones_comision_medio_pago_id_fkey"
  FOREIGN KEY ("medio_pago_id") REFERENCES "tarjetas_agencia"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- La clave ajena con la empresa dentro, como la de `detalle_venta.tarjeta_proveedor_id`: las comprobaciones de
-- clave ajena se saltan la RLS, y sin esto una liquidación podría apuntar al medio de otra agencia. El único
-- `(id, empresa_id)` de `tarjetas_agencia` ya existe (20260925150000_tarjeta_de_pago_al_proveedor).
ALTER TABLE "liquidaciones_comision" ADD CONSTRAINT "liquidaciones_comision_medio_pago_id_empresa_fkey"
  FOREIGN KEY ("medio_pago_id", "empresa_id") REFERENCES "tarjetas_agencia" ("id", "empresa_id")
  ON UPDATE CASCADE ON DELETE SET NULL ("medio_pago_id");
