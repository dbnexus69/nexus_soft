-- Reparto de abonos entre proveedor y agencia (spec 069). Aditiva: no cambia columnas de `pagos_venta` ni de
-- `detalle_venta`.
--
-- Cada fila dice cuánto de un abono del cliente fue a un servicio de la venta, separado en la parte del
-- proveedor (hasta su `costo_proveedor`) y la de la agencia (hasta su `ta + iva`). Un abono sin filas es uno
-- anterior a esta spec, que se muestra «sin repartir».
--
-- Nombres en inglés, como `sale_drafts` (spec 068); `empresa_id` sigue la convención de tenencia.

-- La clave ajena compuesta hacia el abono necesita este único (detalle_venta ya lo tiene).
CREATE UNIQUE INDEX "pagos_venta_id_empresa_id_key" ON "pagos_venta"("id", "empresa_id");

CREATE TABLE "sale_payment_allocations" (
    "id" SERIAL NOT NULL,
    "payment_id" TEXT NOT NULL,
    "detalle_venta_id" TEXT NOT NULL,
    "supplier_amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "agency_amount" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "empresa_id" INTEGER NOT NULL DEFAULT NULLIF(current_setting('app.empresa_id', true), '')::integer,

    CONSTRAINT "sale_payment_allocations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "sale_payment_allocations_amounts_check"
      CHECK ("supplier_amount" >= 0 AND "agency_amount" >= 0 AND "supplier_amount" + "agency_amount" > 0)
);

CREATE UNIQUE INDEX "sale_payment_allocations_payment_id_detalle_venta_id_key"
  ON "sale_payment_allocations"("payment_id", "detalle_venta_id");
CREATE INDEX "sale_payment_allocations_detalle_venta_id_idx" ON "sale_payment_allocations"("detalle_venta_id");
CREATE INDEX "sale_payment_allocations_empresa_id_idx" ON "sale_payment_allocations"("empresa_id");

ALTER TABLE "sale_payment_allocations" ADD CONSTRAINT "sale_payment_allocations_empresa_id_fkey"
  FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- Borrar un abono (solo un administrador, en una venta no pagada) borra su reparto.
ALTER TABLE "sale_payment_allocations" ADD CONSTRAINT "sale_payment_allocations_payment_id_fkey"
  FOREIGN KEY ("payment_id") REFERENCES "pagos_venta"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "sale_payment_allocations" ADD CONSTRAINT "sale_payment_allocations_detalle_venta_id_fkey"
  FOREIGN KEY ("detalle_venta_id") REFERENCES "detalle_venta"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- Con la empresa dentro: ni el abono ni el servicio pueden ser de otra agencia (las claves ajenas se saltan la RLS).
ALTER TABLE "sale_payment_allocations" ADD CONSTRAINT "sale_payment_allocations_payment_id_empresa_fkey"
  FOREIGN KEY ("payment_id", "empresa_id") REFERENCES "pagos_venta" ("id", "empresa_id")
  ON UPDATE CASCADE ON DELETE CASCADE;
ALTER TABLE "sale_payment_allocations" ADD CONSTRAINT "sale_payment_allocations_detalle_venta_id_empresa_fkey"
  FOREIGN KEY ("detalle_venta_id", "empresa_id") REFERENCES "detalle_venta" ("id", "empresa_id")
  ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE "sale_payment_allocations" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "sale_payment_allocations" FORCE ROW LEVEL SECURITY;
CREATE POLICY empresa_aislada ON "sale_payment_allocations"
  USING (empresa_id = app_empresa_actual()) WITH CHECK (empresa_id = app_empresa_actual());

REVOKE ALL ON "sale_payment_allocations" FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON "sale_payment_allocations" TO app_nexus;
GRANT USAGE, SELECT ON SEQUENCE "sale_payment_allocations_id_seq" TO app_nexus;
