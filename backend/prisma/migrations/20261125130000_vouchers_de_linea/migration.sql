-- Varios vouchers del proveedor por línea de venta (spec 061).
--
-- `detalle_venta.voucher_url` guardaba uno solo por línea. Ahora cada voucher es una fila de `vouchers_linea`
-- (hasta 5 por línea, lo limita el servicio). Los que ya existían se copian aquí con el mismo `archivo`, así que
-- el objeto del bucket `adjuntos` no se toca. `voucher_url` queda sin uso y NO se borra en esta migración: si el
-- código anterior sigue desplegado un rato, todavía la escribe. Para que esas escrituras no se pierdan, un
-- disparador temporal las refleja en `vouchers_linea` (abajo); la columna, el disparador y sus funciones se
-- borran juntos en una migración posterior, una vez desplegado el código de la spec 061.
--
-- Como el resto de tablas de inquilino: `empresa_id` por defecto sin respaldo a otra agencia (spec 001, T4),
-- claves ajenas con la empresa dentro, RLS forzada y permisos solo para `app_nexus`. Sin `numero`: un voucher
-- no se nombra por número, y se borra de verdad (DELETE), no de forma lógica.

CREATE TABLE "vouchers_linea" (
    "id" SERIAL NOT NULL,
    "detalle_venta_id" TEXT NOT NULL,
    -- `/uploads/<fichero>` del bucket `adjuntos`, el mismo formato que `detalle_venta.voucher_url`.
    "archivo" TEXT NOT NULL,
    "nombre_original" TEXT NOT NULL,
    "tipo_mime" TEXT NOT NULL,
    -- Nulo en los copiados de `voucher_url`, que no guardaba el tamaño.
    "tamano_bytes" INTEGER,
    -- Nulo durante una suplantación (.claude/rules/security.md) y en los copiados.
    "creado_por_id" INTEGER,
    "creado_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "empresa_id" INTEGER NOT NULL DEFAULT NULLIF(current_setting('app.empresa_id', true), '')::integer,

    CONSTRAINT "vouchers_linea_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "vouchers_linea_detalle_venta_id_idx" ON "vouchers_linea"("detalle_venta_id");
CREATE INDEX "vouchers_linea_empresa_id_idx" ON "vouchers_linea"("empresa_id");

ALTER TABLE "vouchers_linea" ADD CONSTRAINT "vouchers_linea_empresa_id_fkey"
  FOREIGN KEY ("empresa_id") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "vouchers_linea" ADD CONSTRAINT "vouchers_linea_detalle_venta_id_fkey"
  FOREIGN KEY ("detalle_venta_id") REFERENCES "detalle_venta"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "vouchers_linea" ADD CONSTRAINT "vouchers_linea_creado_por_id_fkey"
  FOREIGN KEY ("creado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Con la empresa dentro: ni la línea ni quien sube pueden ser de otra agencia. Con `creado_por_id` nulo la
-- compuesta no se comprueba (MATCH SIMPLE), que es lo que se quiere.
ALTER TABLE "vouchers_linea" ADD CONSTRAINT "vouchers_linea_detalle_venta_id_empresa_fkey"
  FOREIGN KEY ("detalle_venta_id", "empresa_id") REFERENCES "detalle_venta" ("id", "empresa_id")
  ON UPDATE CASCADE ON DELETE RESTRICT;
ALTER TABLE "vouchers_linea" ADD CONSTRAINT "vouchers_linea_creado_por_id_empresa_fkey"
  FOREIGN KEY ("creado_por_id", "empresa_id") REFERENCES "usuarios" ("id", "empresa_id")
  ON UPDATE CASCADE ON DELETE RESTRICT;

-- El tipo de un voucher de antes de esta spec, deducido de la extensión de su ruta, que el middleware de subida
-- ya limitaba a estas. Lo usan la copia de abajo y el disparador de convivencia.
CREATE FUNCTION app_tipo_por_extension(ruta TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE lower(substring(ruta from '\.([A-Za-z0-9]+)$'))
    WHEN 'pdf' THEN 'application/pdf'
    WHEN 'jpg' THEN 'image/jpeg'
    WHEN 'jpeg' THEN 'image/jpeg'
    WHEN 'png' THEN 'image/png'
    WHEN 'doc' THEN 'application/msword'
    WHEN 'docx' THEN 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ELSE 'application/octet-stream'
  END
$$;

-- Los vouchers que ya existían. El nombre original no se guardaba: se usa el del objeto (`<uuid>.<ext>`).
INSERT INTO "vouchers_linea" ("detalle_venta_id", "archivo", "nombre_original", "tipo_mime", "creado_at", "empresa_id")
SELECT d."id", d."voucher_url", regexp_replace(d."voucher_url", '^.*/', ''), app_tipo_por_extension(d."voucher_url"),
       COALESCE(d."creado_at", CURRENT_TIMESTAMP), d."empresa_id"
FROM "detalle_venta" d
WHERE d."voucher_url" IS NOT NULL AND d."voucher_url" <> '';

-- Convivencia con el backend anterior, que todavía sube con `PUT …/voucher`: escribe `voucher_url` y, al
-- reemplazar, borra el archivo anterior del bucket. Cada cambio de `voucher_url` se refleja aquí: la fila del
-- archivo anterior se quita (su objeto ya no existe) y la del nuevo se agrega. Corre con los permisos de quien
-- escribe (`app_nexus`, con su empresa en el contexto), así que la RLS de `vouchers_linea` se cumple. El código
-- nuevo nunca escribe `voucher_url`, así que con él desplegado el disparador no se activa.
CREATE FUNCTION app_reflejar_voucher_url() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.voucher_url IS NOT NULL AND OLD.voucher_url IS DISTINCT FROM NEW.voucher_url THEN
    DELETE FROM "vouchers_linea" WHERE detalle_venta_id = OLD.id AND archivo = OLD.voucher_url;
  END IF;
  IF NEW.voucher_url IS NOT NULL AND NEW.voucher_url <> ''
     AND (TG_OP = 'INSERT' OR NEW.voucher_url IS DISTINCT FROM OLD.voucher_url) THEN
    INSERT INTO "vouchers_linea" (detalle_venta_id, archivo, nombre_original, tipo_mime, empresa_id)
    VALUES (NEW.id, NEW.voucher_url, regexp_replace(NEW.voucher_url, '^.*/', ''), app_tipo_por_extension(NEW.voucher_url), NEW.empresa_id);
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER detalle_venta_reflejar_voucher_url AFTER INSERT OR UPDATE OF voucher_url ON "detalle_venta"
  FOR EACH ROW EXECUTE FUNCTION app_reflejar_voucher_url();

ALTER TABLE "vouchers_linea" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "vouchers_linea" FORCE ROW LEVEL SECURITY;
CREATE POLICY empresa_aislada ON "vouchers_linea"
  USING (empresa_id = app_empresa_actual()) WITH CHECK (empresa_id = app_empresa_actual());

-- Sin UPDATE: un voucher no se edita; se sube otro y se borra el que sobra.
REVOKE ALL ON "vouchers_linea" FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON "vouchers_linea" TO app_nexus;
GRANT USAGE, SELECT ON SEQUENCE "vouchers_linea_id_seq" TO app_nexus;

-- Las funciones nuevas, solo para la aplicación (el disparador corre como `app_nexus` y llama a la de tipo).
REVOKE ALL ON FUNCTION app_tipo_por_extension(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_tipo_por_extension(TEXT) TO app_nexus;
REVOKE ALL ON FUNCTION app_reflejar_voucher_url() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_reflejar_voucher_url() TO app_nexus;
